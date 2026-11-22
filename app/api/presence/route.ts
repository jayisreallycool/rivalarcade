import { caller, clientIp, engine, errorResponse, geo, json, siteOrigin, testBackend } from '@/lib/server/backend';
import { HEARTBEAT_MS, clientActivity, deviceLabel, heartbeat, leave, maskIp, onlineCount, validSid } from '@/lib/server/presence';
import { catalogVersion } from '@/lib/server/catalog';
import { sweepReminders, sweepSoon } from '@/lib/server/reminders';
import { flushPush, webPushSender } from '@/lib/server/push';
import { after } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST { sid, t0, w, g, m, o, rtt }   heartbeat → { online, every, cv, kick?, msg? }
 *     t0 session start · w screen · g game · m mode · o opponent · rtt last heartbeat round trip (ms)
 *     cv = catalog version (the app re-syncs the shop when it changes) · kick / msg from an admin
 *     (signed-in callers send their token too)
 * POST { sid, leave: true }  this session closed (sent with sendBeacon when the app is hidden/closed)
 *
 * Abuse limits (per server instance) keep the counter honest: same-origin only, one write per
 * session per 15 s, and at most 8 sessions per IP address per 10 minutes.
 */
const lastWrite = new Map<string, number>();
const sessionsByIp = new Map<string, { at: number; sids: Set<string> }>();
const seenAt = new Map<string, number>();

export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && origin !== siteOrigin(req) && origin !== new URL(req.url).origin) return json({ error: 'bad_origin' }, 403);
    const raw = await req.text();
    if (raw.length > 600) return json({ error: 'too_large' }, 413);
    const body = JSON.parse(raw || '{}') as Record<string, unknown> & { sid?: unknown; leave?: unknown };
    if (!validSid(body.sid)) return json({ error: 'bad_request' }, 400);
    const sid = body.sid;
    const eng = engine();
    const now = Date.now();

    if (body.leave === true) {
      lastWrite.delete(sid);
      await leave(eng.store, sid);
      return json({ ok: true });
    }

    // Heartbeats arrive all the time, so they also send reminders that came due (once a minute).
    if (sweepSoon(now))
      after(async () => {
        const r = await sweepReminders(eng.store, Date.now()).catch(() => null);
        if (r?.sent && !testBackend()) await flushPush(eng.store, await webPushSender()).catch(() => null);
      });

    const ip = clientIp(req) ?? 'local';
    if (sessionsByIp.size > 20_000) sessionsByIp.clear();
    let slot = sessionsByIp.get(ip);
    if (!slot || now - slot.at > 600_000) sessionsByIp.set(ip, (slot = { at: now, sids: new Set() }));
    if (!slot.sids.has(sid)) {
      if (slot.sids.size >= 8 && !testBackend()) return json({ error: 'rate_limited' }, 429);
      slot.sids.add(sid);
    }

    // Signed-in players are linked to their account (optional — guests count too).
    let uid: string | null = null;
    if (req.headers.get('authorization')) uid = (await caller(req).catch(() => null))?.uid ?? null;

    const cv = await catalogVersion(eng.store).catch(() => 0);
    if (now - (lastWrite.get(sid) ?? 0) < 15_000) {
      return json({ online: Math.max(1, await onlineCount(eng.store, now)), every: HEARTBEAT_MS, cv });
    }
    if (lastWrite.size > 50_000) lastWrite.clear();
    lastWrite.set(sid, now);

    // Where and on what (for Admin → Live players): Vercel's edge geo headers + the user agent.
    const g = geo(req);
    const cityRaw = req.headers.get('x-vercel-ip-city');
    let city: string | null = null;
    try {
      city = cityRaw ? decodeURIComponent(cityRaw).slice(0, 40) : null;
    } catch {
      city = null;
    }
    const info = { ...clientActivity(body, now), country: g.country, region: g.region, city, ip: maskIp(clientIp(req)), dev: deviceLabel(req.headers.get('user-agent')) };
    const r = await heartbeat(eng.store, sid, uid, now, info);
    // Remember where a signed-in player was last seen (Admin → Players), at most every 6 h per instance.
    if (uid) {
      const key = `${uid}:${info.country}:${info.dev}`;
      const last = seenAt.get(key) ?? 0;
      if (now - last > 6 * 3_600_000) {
        if (seenAt.size > 20_000) seenAt.clear();
        seenAt.set(key, now);
        after(() => eng.store.run(async (tx) => tx.merge(`seen/${uid}`, { uid, country: info.country, region: info.region, city: info.city, dev: info.dev, at: now })).catch(() => {}));
      }
    }
    return json({ online: r.online, every: HEARTBEAT_MS, cv, ...(r.kick ? { kick: r.kick } : {}), ...(r.msg ? { msg: r.msg } : {}) });
  } catch (e) {
    return errorResponse(e);
  }
}
