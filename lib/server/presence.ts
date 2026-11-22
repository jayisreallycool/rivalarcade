import type { Data, Store } from './store';

/**
 * Live presence: the "players online" count, and the Admin → Live players list.
 *
 * Every open, visible copy of the app (signed-in or guest) sends a heartbeat every
 * HEARTBEAT_MS with a random session id only it knows, plus what it's doing (screen, game, mode,
 * opponent) and the round-trip time of its previous heartbeat (connection latency). The server
 * adds the country / region / city from Vercel's edge headers and a short device label from the
 * user agent. A player counts as online while their last heartbeat is newer than WINDOW_MS.
 * Closing the tab, switching apps or locking the screen sends a "leave" so they drop off at once.
 *
 * Admins can put a KICK or a MESSAGE on a session; the next heartbeat that writes delivers it
 * (within ~30 s) and clears it. A kicked session is removed from the list.
 *
 *   presence/{sid}   PresenceDoc   (server-only; Firestore rules deny all browser access)
 *   seen/{uid}       last country / device a signed-in player was seen with (Admin → Players)
 */
export const HEARTBEAT_MS = 30_000;
/** Two missed heartbeats plus slack. */
export const WINDOW_MS = 75_000;

const SID = /^[A-Za-z0-9_-]{20,64}$/;
export const validSid = (sid: unknown): sid is string => typeof sid === 'string' && SID.test(sid);

export interface Signal {
  reason: string;
  at: number;
  /** The account was suspended (the app signs out). */
  ban?: boolean;
}
export interface PresenceInfo {
  /** Session start (this device), clamped to the last day. */
  t0?: number;
  country?: string | null;
  region?: string | null;
  city?: string | null;
  /** Masked IP (last part hidden). */
  ip?: string | null;
  /** "iPhone · Safari", "Windows · Chrome"… */
  dev?: string | null;
  /** Screen: play, leagues, shop, wardrobe… */
  where?: string | null;
  game?: string | null;
  mode?: string | null;
  /** Opponent's name in a live 1v1. */
  opp?: string | null;
  /** Round-trip time of the previous heartbeat, ms. */
  rtt?: number | null;
}
export interface PresenceDoc extends PresenceInfo {
  at: number;
  uid: string | null;
  kick?: Signal | null;
  msg?: Signal | null;
}

let cache: { at: number; n: number } | null = null;

export async function onlineCount(store: Store, now: number, fresh = false) {
  if (!fresh && cache && Math.abs(now - cache.at) < 5_000) return cache.n;
  const n = await store.count('presence', [['at', '>=', now - WINDOW_MS]]);
  cache = { at: now, n };
  return n;
}

/**
 * Record a heartbeat. Returns the live count, plus a kick or a message an admin left for this
 * session (each delivered once). A kicked session is removed instead of refreshed.
 */
export async function heartbeat(store: Store, sid: string, uid: string | null, now: number, info: PresenceInfo = {}) {
  const out = await store.run(async (tx) => {
    const cur = await tx.get<PresenceDoc>(`presence/${sid}`);
    if (cur?.kick) {
      tx.del(`presence/${sid}`);
      return { kick: cur.kick };
    }
    const doc: Data = { ...clean(info), at: now, uid };
    tx.set(`presence/${sid}`, doc);
    return { msg: cur?.msg ?? null };
  });
  // Always a fresh count (a cached number could miss the player who just arrived). A count
  // query reads index entries, not documents, so this stays cheap.
  const online = Math.max(1, await onlineCount(store, now, true));
  return { online, ...out };
}

const clean = (i: PresenceInfo) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined));

export async function leave(store: Store, sid: string) {
  await store.run(async (tx) => {
    const cur = await tx.get<PresenceDoc>(`presence/${sid}`);
    // Keep a pending kick so it's still delivered if the player comes straight back.
    if (cur?.kick) tx.set(`presence/${sid}`, { ...cur, at: 0 } as unknown as Data);
    else tx.del(`presence/${sid}`);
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

/** Everyone online now (newest heartbeat first). */
export async function liveSessions(store: Store, now: number, limit = 500) {
  const rows = await store.query<PresenceDoc>('presence', { where: [['at', '>=', now - WINDOW_MS]], orderBy: ['at', 'desc'], limit });
  return rows.map((r) => ({ sid: r.id, ...r.data }));
}

/**
 * Leave a kick (or a message) on sessions: one session by id, or every session of an account.
 * Returns how many sessions it reached.
 */
export async function signalSessions(store: Store, target: { sid?: string; uid?: string }, kind: 'kick' | 'msg', sig: Signal, now: number) {
  const sids: string[] = [];
  if (target.sid && validSid(target.sid)) sids.push(target.sid);
  if (target.uid) {
    const rows = await store.query<PresenceDoc>('presence', { where: [['uid', '==', target.uid]], limit: 20 });
    for (const r of rows) if (!sids.includes(r.id) && (r.data.at ?? 0) >= now - 3_600_000) sids.push(r.id);
  }
  if (!sids.length) return 0;
  return await store.run(async (tx) => {
    const docs = await tx.getAll<PresenceDoc>(sids.map((s) => `presence/${s}`));
    let n = 0;
    docs.forEach((d, i) => {
      if (!d) return;
      tx.merge(`presence/${sids[i]}`, { [kind]: sig });
      n++;
    });
    return n;
  });
}

// ------------------------------------------------------------------------------ request parsing

/** Short device label from a user agent: "iPhone · Safari", "Android · Chrome", "Mac · Firefox". */
export function deviceLabel(ua: string | null) {
  if (!ua) return null;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'Chromebook' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const inApp = /Instagram|FBAN|FBAV|TikTok|Snapchat/.test(ua) ? ' (in-app)' : '';
  return `${os} · ${br}${inApp}`;
}

/** 203.0.113.42 → 203.0.113.x · 2001:db8:85a3:… → 2001:db8:85a3::x */
export function maskIp(ip: string | null) {
  if (!ip) return null;
  if (ip.includes('.')) return ip.split('.').slice(0, 3).join('.') + '.x';
  if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':') + '::x';
  return null;
}

const SCREEN = /^[a-z][a-z0-9_-]{0,23}$/;
const GAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** What the browser says it's doing, cleaned (anything odd is dropped). */
export function clientActivity(body: Record<string, unknown>, now: number): PresenceInfo {
  const s = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : null);
  const t0 = Number(body.t0);
  const rtt = Number(body.rtt);
  const opp = typeof body.o === 'string' ? body.o.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 24) || null : null;
  return {
    t0: Number.isFinite(t0) && t0 <= now && t0 > now - 86_400_000 ? Math.round(t0) : now,
    where: s(body.w, SCREEN),
    game: s(body.g, GAME),
    mode: s(body.m, SCREEN),
    opp,
    rtt: Number.isFinite(rtt) && rtt >= 0 && rtt < 30_000 ? Math.round(rtt) : null,
  };
}
