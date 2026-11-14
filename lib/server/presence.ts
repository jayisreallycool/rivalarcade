import type { Store } from './store';

/**
 * Live "players online" count.
 *
 * Every open, visible copy of the app (signed-in or guest) sends a heartbeat every
 * HEARTBEAT_MS with a random session id only it knows. A player counts as online while their
 * last heartbeat is newer than WINDOW_MS. Closing the tab, switching apps on a phone or locking
 * the screen sends a "leave" so they drop off immediately; if that's lost (crash, no signal),
 * they drop off when the window runs out.
 *
 *   presence/{sid}   { at, uid | null }      (server-only; Firestore rules deny all browser access)
 */
export const HEARTBEAT_MS = 30_000;
/** Two missed heartbeats plus slack. */
export const WINDOW_MS = 75_000;

const SID = /^[A-Za-z0-9_-]{20,64}$/;
export const validSid = (sid: unknown): sid is string => typeof sid === 'string' && SID.test(sid);

let cache: { at: number; n: number } | null = null;

export async function onlineCount(store: Store, now: number, fresh = false) {
  if (!fresh && cache && Math.abs(now - cache.at) < 5_000) return cache.n;
  const n = await store.count('presence', [['at', '>=', now - WINDOW_MS]]);
  cache = { at: now, n };
  return n;
}

export async function heartbeat(store: Store, sid: string, uid: string | null, now: number) {
  await store.run(async (tx) => {
    tx.set(`presence/${sid}`, { at: now, uid });
  });
  // Always a fresh count (a cached number could miss the player who just arrived). A count
  // query reads index entries, not documents, so this stays cheap.
  return Math.max(1, await onlineCount(store, now, true));
}

export async function leave(store: Store, sid: string) {
  await store.run(async (tx) => {
    tx.del(`presence/${sid}`);
  });
  cache = null;
}

/** Daily cleanup of sessions that never said goodbye. */
export async function sweepPresence(store: Store, now: number) {
  const old = await store.query<{ at: number }>('presence', { where: [['at', '<', now - 3_600_000]], limit: 400 });
  if (!old.length) return 0;
  await store.run(async (tx) => {
    for (const r of old) tx.del(`presence/${r.id}`);
  });
  return old.length;
}
