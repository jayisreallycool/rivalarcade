import { createHash } from 'node:crypto';
import type { Store } from './store';

/**
 * First-party product analytics and error monitoring. Nothing leaves your own database and no
 * third-party account is needed.
 *
 *   metrics/{day}_{shard}   { day, c: { "<event>": n, "<event>:<game>": n } }   (10 shards/day, so
 *                           busy days don't fight over one document)
 *   active/{day}_{who}      { day, at, guest }    one row per device (or account) per day → DAU
 *   errors/{fingerprint}    { msg, stack, where, kind, count, first, last, ua, url, game, release }
 *
 * The browser sends batches to /api/events; the server adds trusted events itself
 * (signups, purchases, runs submitted) through `serverEvent`.
 */

/** Event names the browser may send. Anything else is dropped. */
export const CLIENT_EVENTS = new Set([
  'app_open',
  'guest_start',
  'signin_view',
  'game_open',
  'game_start',
  'game_finish',
  'game_quit',
  'spin_open',
  'shop_open',
  'push_prompt',
  'push_enabled',
  'onboard_step',
  'onboard_done',
  'onboard_skip',
  'quick_match',
  'invite_share',
  'settings_change',
  'install_prompt',
]);
/** Recorded by the server only. */
export const SERVER_EVENTS = new Set(['signup', 'guest_saved', 'run_submitted', 'duel_settled', 'cup_join', 'purchase_item', 'purchase_cash', 'spin', 'referral', 'quick_match_paired', 'clan_join', 'bracket_join']);

const SHARDS = 10;
export const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);
const GAME = /^[a-z0-9_]{2,32}$/;

export interface ClientEvent {
  n: string;
  g?: string;
}
export interface ClientError {
  msg: string;
  stack?: string;
  kind?: string;
  url?: string;
  game?: string;
}

function tally(events: ClientEvent[], allowed: Set<string>) {
  const c: Record<string, number> = {};
  let total = 0;
  for (const e of events.slice(0, 60)) {
    if (!e || typeof e.n !== 'string' || !allowed.has(e.n)) continue;
    c[e.n] = (c[e.n] ?? 0) + 1;
    if (typeof e.g === 'string' && GAME.test(e.g)) c[`${e.n}:${e.g}`] = (c[`${e.n}:${e.g}`] ?? 0) + 1;
    total++;
  }
  return { c, total };
}

async function addCounts(store: Store, c: Record<string, number>, now: number) {
  if (!Object.keys(c).length) return;
  const day = dayKey(now);
  const path = `metrics/${day}_${Math.floor(Math.random() * SHARDS)}`;
  await store.run(async (tx) => {
    const cur = (await tx.get<{ c?: Record<string, number> }>(path))?.c ?? {};
    for (const [k, v] of Object.entries(c)) cur[k] = (cur[k] ?? 0) + v;
    tx.set(path, { day, c: cur, at: now });
  });
}

const seen = new Map<string, string>(); // who → day already marked active (per server instance)

async function markActive(store: Store, who: string, guest: boolean, now: number) {
  const day = dayKey(now);
  if (seen.get(who) === day) return;
  if (seen.size > 100_000) seen.clear();
  seen.set(who, day);
  const id = createHash('sha256').update(who).digest('hex').slice(0, 24);
  await store.run(async (tx) => {
    tx.set(`active/${day}_${id}`, { day, at: now, guest });
  });
}

export async function recordClient(store: Store, input: { sid: string; uid: string | null; events: ClientEvent[] }, now: number) {
  const { c, total } = tally(input.events, CLIENT_EVENTS);
  await Promise.all([addCounts(store, c, now), markActive(store, input.uid ?? `s:${input.sid}`, !input.uid, now)]);
  return total;
}

/** Trusted event from server code. Never throws (analytics must not break gameplay). */
export async function serverEvent(store: Store, name: string, game?: string, now = Date.now()) {
  try {
    const { c } = tally([{ n: name, g: game }], SERVER_EVENTS);
    await addCounts(store, c, now);
  } catch (e) {
    console.warn('[insights]', (e as Error).message);
  }
}

// --------------------------------------------------------------------------------- errors

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, n) : '');

/** Same bug → same fingerprint, even with different numbers/ids in the message or URLs in the stack. */
export function fingerprint(msg: string, stack: string) {
  const norm = msg.replace(/\d+/g, '#').replace(/https?:\/\/\S+/g, '<url>').slice(0, 200);
  const frame =
    stack
      .split('\n')
      .map((l) => l.trim())
      .find((l) => /at |@/.test(l))
      ?.replace(/https?:\/\/[^/]+/g, '')
      .replace(/[?#]\S*/g, '')
      .replace(/:\d+:\d+/g, '') ?? '';
  return createHash('sha1').update(`${norm}|${frame}`).digest('hex').slice(0, 20);
}

export interface ErrorRow {
  msg: string;
  stack: string;
  kind: string;
  where: 'client' | 'server';
  count: number;
  first: number;
  last: number;
  ua: string;
  url: string;
  game: string;
  release: string;
  users: number;
}

const release = () => (process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7);
let errBudget = { at: 0, n: 0 };

export async function recordError(store: Store, e: ClientError & { ua?: string }, where: 'client' | 'server', now: number) {
  // Per-instance ceiling so a crash loop on thousands of phones can't run up the database bill.
  if (now - errBudget.at > 60_000) errBudget = { at: now, n: 0 };
  if (++errBudget.n > 300) return false;
  const msg = clip(e.msg, 300) || 'Unknown error';
  const stack = clip(e.stack, 2000);
  const fp = fingerprint(msg, stack);
  const path = `errors/${fp}`;
  await store.run(async (tx) => {
    const cur = await tx.get<ErrorRow>(path);
    tx.set(path, {
      msg,
      stack: cur?.stack || stack,
      kind: clip(e.kind, 30) || 'error',
      where,
      count: (cur?.count ?? 0) + 1,
      first: cur?.first ?? now,
      last: now,
      ua: clip(e.ua, 200),
      url: clip(e.url, 200).replace(/[?#].*$/, ''),
      game: GAME.test(e.game ?? '') ? e.game! : cur?.game ?? '',
      release: release(),
      users: (cur?.users ?? 0) + 1,
      resolved: false,
    });
  });
  return true;
}

export async function serverError(store: Store, err: unknown, where: string) {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    await recordError(store, { msg: `${where}: ${e.message}`, stack: e.stack ?? '', kind: 'server' }, 'server', Date.now());
  } catch {
    // never let error reporting throw
  }
}

// ---------------------------------------------------------------------------------- admin

export async function insights(store: Store, days: number, now: number) {
  days = Math.max(1, Math.min(30, Math.floor(days)));
  const dayList = Array.from({ length: days }, (_, i) => dayKey(now - (days - 1 - i) * 86_400_000));
  const shards = await Promise.all(dayList.map((d) => store.query<{ c: Record<string, number> }>('metrics', { where: [['day', '==', d]], limit: SHARDS * 2 })));
  const dau = await Promise.all(dayList.map((d) => store.count('active', [['day', '==', d]])));
  const guests = await Promise.all(dayList.map((d) => store.count('active', [['day', '==', d], ['guest', '==', true]])));
  const series = dayList.map((day, i) => {
    const c: Record<string, number> = {};
    for (const r of shards[i]) for (const [k, v] of Object.entries(r.data.c ?? {})) c[k] = (c[k] ?? 0) + v;
    return { day, dau: dau[i], guests: guests[i], c };
  });
  const totals: Record<string, number> = {};
  for (const s of series) for (const [k, v] of Object.entries(s.c)) totals[k] = (totals[k] ?? 0) + v;
  const errors = (await store.query<ErrorRow & { resolved?: boolean }>('errors', { orderBy: ['last', 'desc'], limit: 60 })).filter((r) => !r.data.resolved).map((r) => ({ id: r.id, ...r.data }));
  return { series, totals, errors };
}

export async function resolveError(store: Store, id: string) {
  if (!/^[a-f0-9]{20}$/.test(id)) return false;
  await store.run(async (tx) => {
    if (await tx.get(`errors/${id}`)) tx.merge(`errors/${id}`, { resolved: true, count: 0, users: 0 });
  });
  return true;
}

/** Old rows go after 45 days (metrics) / 14 days (active devices). */
export async function sweepInsights(store: Store, now: number) {
  const oldMetrics = await store.query('metrics', { where: [['at', '<', now - 45 * 86_400_000]], limit: 200 });
  const oldActive = await store.query('active', { where: [['at', '<', now - 14 * 86_400_000]], limit: 400 });
  if (!oldMetrics.length && !oldActive.length) return 0;
  await store.run(async (tx) => {
    for (const r of [...oldMetrics, ...oldActive]) tx.del(r.path);
  });
  return oldMetrics.length + oldActive.length;
}
