import { caller, clientIp, engine, json, siteOrigin, testBackend } from '@/lib/server/backend';
import { validSid } from '@/lib/server/presence';
import { recordClient, recordError, type ClientError, type ClientEvent } from '@/lib/server/insights';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST { sid, events: [{ n, g? }], errors: [{ msg, stack, kind, url, game }] }
 * Sent by lib/client/insights.ts every ~20 s and with sendBeacon when the app is hidden.
 * Same-origin only, 12 KB max, and each IP may send 40 batches per 10 minutes.
 */
const perIp = new Map<string, { at: number; n: number }>();

export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && origin !== siteOrigin(req) && origin !== new URL(req.url).origin) return json({ error: 'bad_origin' }, 403);
    const raw = await req.text();
    if (raw.length > 12_000) return json({ error: 'too_large' }, 413);
    const body = JSON.parse(raw || '{}') as { sid?: unknown; events?: unknown; errors?: unknown };
    if (!validSid(body.sid)) return json({ error: 'bad_request' }, 400);

    const now = Date.now();
    const ip = clientIp(req) ?? 'local';
    if (perIp.size > 20_000) perIp.clear();
    let slot = perIp.get(ip);
    if (!slot || now - slot.at > 600_000) perIp.set(ip, (slot = { at: now, n: 0 }));
    if (++slot.n > 40 && !testBackend()) return json({ error: 'rate_limited' }, 429);

    let uid: string | null = null;
    if (req.headers.get('authorization')) uid = (await caller(req).catch(() => null))?.uid ?? null;

    const eng = engine();
    const events = Array.isArray(body.events) ? (body.events as ClientEvent[]) : [];
    const errors = Array.isArray(body.errors) ? (body.errors as ClientError[]).slice(0, 5) : [];
    const ua = req.headers.get('user-agent') ?? '';
    const tracked = await recordClient(eng.store, { sid: body.sid, uid, events }, now);
    let reported = 0;
    for (const e of errors) if (e && typeof e.msg === 'string' && (await recordError(eng.store, { ...e, ua }, 'client', now))) reported++;
    return json({ ok: true, tracked, reported });
  } catch (e) {
    if (e instanceof SyntaxError) return json({ error: 'bad_request' }, 400);
    console.error('[events]', e);
    return json({ error: 'server_error' }, 500);
  }
}
