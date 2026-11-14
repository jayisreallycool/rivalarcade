import { caller, clientIp, engine, errorResponse, json, siteOrigin, testBackend } from '@/lib/server/backend';
import { HEARTBEAT_MS, heartbeat, leave, onlineCount, validSid } from '@/lib/server/presence';
import { sweepReminders, sweepSoon } from '@/lib/server/reminders';
import { flushPush, webPushSender } from '@/lib/server/push';
import { after } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST { sid }               heartbeat → { online, every }   (signed-in callers send their token too)
 * POST { sid, leave: true }  this session closed (sent with sendBeacon when the app is hidden/closed)
 *
 * Abuse limits (per server instance) keep the counter honest: same-origin only, one write per
 * session per 15 s, and at most 8 sessions per IP address per 10 minutes.
 */
const lastWrite = new Map<string, number>();
const sessionsByIp = new Map<string, { at: number; sids: Set<string> }>();

export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && origin !== siteOrigin(req) && origin !== new URL(req.url).origin) return json({ error: 'bad_origin' }, 403);
    const raw = await req.text();
    if (raw.length > 300) return json({ error: 'too_large' }, 413);
    const body = JSON.parse(raw || '{}') as { sid?: unknown; leave?: unknown };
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

    if (now - (lastWrite.get(sid) ?? 0) < 15_000) {
      return json({ online: Math.max(1, await onlineCount(eng.store, now)), every: HEARTBEAT_MS });
    }
    if (lastWrite.size > 50_000) lastWrite.clear();
    lastWrite.set(sid, now);
    return json({ online: await heartbeat(eng.store, sid, uid, now), every: HEARTBEAT_MS });
  } catch (e) {
    return errorResponse(e);
  }
}
