import { createHash } from 'node:crypto';
import type { Store } from './store';
import { AppError } from './engine';

/**
 * Web Push (VAPID), no third-party push service account needed. Devices subscribe from the app
 * (users/{uid}/push/{id}); notifications marked `push` are queued in pushOutbox/{…} inside the
 * same transaction that creates them, and sent after it commits.
 */
export interface PushSub {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  at: number;
  ua: string;
}
export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
}
/** Send one message; resolve 'gone' when the device unsubscribed (the subscription is removed). */
export type Sender = (sub: PushSub, payload: PushPayload) => Promise<void | 'gone'>;

const MAX_DEVICES = 8;
const subId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);

export const vapidPublicKey = () => process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
export const pushConfigured = () => !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/** Where tapping the notification takes the player. */
export function pushUrl(type: string, ref: string) {
  if (type === 'room' && /^[A-HJ-NP-Z2-9]{6}$/.test(ref)) return `/?room=${ref}`;
  if (type === 'friend') return '/?open=friends';
  if (type === 'spin') return '/?open=spin';
  if (type === 'streak') return '/?open=rewards';
  if (type === 'cup') return '/?open=cups';
  if (type === 'bracket') return '/?open=knockout';
  if (type === 'clan') return '/?open=crews';
  if (type === 'referral') return '/?open=friends';
  return '/?open=results';
}

export function cleanSubscription(input: unknown): { endpoint: string; keys: { p256dh: string; auth: string } } {
  const bad = (): never => {
    throw new AppError('bad_subscription', 400);
  };
  const s = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof s?.endpoint === 'string' ? s.endpoint : bad();
  let host = '';
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') bad();
    host = u.hostname;
  } catch {
    bad();
  }
  // Only the browsers' own push services (stops the server being used to call arbitrary URLs).
  const allowed = [/\.googleapis\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/];
  if (!allowed.some((r) => r.test(host)) || endpoint.length > 1024) bad();
  const p256dh = s!.keys?.p256dh;
  const auth = s!.keys?.auth;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !/^[\w-]{40,140}$/.test(p256dh) || !/^[\w-]{10,40}$/.test(auth)) bad();
  return { endpoint, keys: { p256dh: p256dh as string, auth: auth as string } };
}

export async function subscribe(store: Store, uid: string, input: unknown, ua: string, now: number) {
  const { endpoint, keys } = cleanSubscription(input);
  const id = subId(endpoint);
  const devices = await store.run(async (tx) => {
    const rows = await tx.query<PushSub>(`users/${uid}/push`, { limit: 50 });
    // Keep the most recent devices; the oldest drop off past the cap.
    const others = rows.filter((r) => r.id !== id).sort((a, b) => b.data.at - a.data.at);
    for (const r of others.slice(MAX_DEVICES - 1)) tx.del(r.path);
    tx.set(`users/${uid}/push/${id}`, { id, endpoint, keys, at: now, ua: ua.slice(0, 160) });
    return Math.min(others.length + 1, MAX_DEVICES);
  });
  return { ok: true, devices };
}

export async function unsubscribe(store: Store, uid: string, endpoint: unknown) {
  if (typeof endpoint !== 'string') return { ok: true };
  await store.run(async (tx) => {
    tx.del(`users/${uid}/push/${subId(endpoint)}`);
  });
  return { ok: true };
}

export async function deviceCount(store: Store, uid: string) {
  return (await store.query(`users/${uid}/push`, { limit: 50 })).length;
}

/** Claims up to `max` queued pushes (deleting them so no other instance sends them) and sends them. */
export async function flushPush(store: Store, send: Sender | null, max = 60) {
  const claimed = await store.run(async (tx) => {
    const rows = await tx.query<{ uid: string; type: string; title: string; body: string; ref: string; at: number }>('pushOutbox', { limit: max });
    for (const r of rows) tx.del(r.path);
    return rows.map((r) => r.data);
  });
  if (!send || !claimed.length) return { sent: 0, queued: claimed.length };
  let sent = 0;
  const byUser = new Map<string, typeof claimed>();
  for (const n of claimed) byUser.set(n.uid, [...(byUser.get(n.uid) ?? []), n]);
  await Promise.all(
    [...byUser].map(async ([uid, notes]) => {
      const subs = (await store.query<PushSub>(`users/${uid}/push`, { limit: MAX_DEVICES })).map((r) => r.data);
      if (!subs.length) return;
      const gone = new Set<string>();
      for (const n of notes.slice(-5)) {
        const payload: PushPayload = { title: n.title, body: n.body, tag: `${n.type}_${n.ref}`, url: pushUrl(n.type, n.ref) };
        await Promise.all(
          subs.map(async (s) => {
            if (gone.has(s.id)) return;
            try {
              if ((await send(s, payload)) === 'gone') gone.add(s.id);
              else sent += 1;
            } catch (e) {
              console.error('[push]', (e as Error).message);
            }
          }),
        );
      }
      if (gone.size)
        await store.run(async (tx) => {
          for (const id of gone) tx.del(`users/${uid}/push/${id}`);
        });
    }),
  );
  return { sent, queued: claimed.length };
}

/** The real sender (web-push), or null when VAPID keys aren't set. */
export async function webPushSender(): Promise<Sender | null> {
  if (!pushConfigured()) return null;
  const webpush = (await import('web-push')).default;
  const subject = `mailto:${process.env.VAPID_SUBJECT_EMAIL || 'support@rivalarcade.app'}`;
  webpush.setVapidDetails(subject, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  return async (sub, payload) => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'high', topic: payload.tag.replace(/[^\w-]/g, '').slice(0, 32) });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) return 'gone';
      throw e;
    }
  };
}
