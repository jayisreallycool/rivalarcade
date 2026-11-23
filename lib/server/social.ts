import type { Store } from './store';
import { fail, notify, P, post, publicView, putUser, type Engine, type UserDoc } from './engine';
import type { Data } from './store';
import { isoWeek } from '../progression';
import { rankFor } from '../rivalrank';
import { GAME_IDS } from '../game-types';
import { BUILT_IN, CATEGORIES, RARITIES, cleanCatalogEdit, invalidateCatalog, loadCatalog, mergeItem, publicCatalog, type CatalogDoc } from './catalog';
import { adminRole, adminUids, DENIED, SESSION_HOURS } from './admin-security';
import { RARITY } from '../cosmetics-catalog';
import { liveSessions, onlineCount, signalSessions } from './presence';
import { aiStatus, designItems, refineItem, type DesignOptions, type ItemDraft } from './ai-items';
import { ADS_RE, checkServiceAccount, gaDashboard, gaSettings, MEASUREMENT_RE, PROPERTY_RE, saveGaSettings, tagHealth } from './ga';
import type { CosmeticCategory, Rarity } from '../avatar-types';
import { insights, resolveError } from './insights';
import { redeemReferral, referralInfo } from './referrals';
import { Crews } from './crews';
import { Brackets } from './brackets';
import { saveTimeline, videoStorage, viewReplays } from './replays';
import { ECONOMY } from '../economy';

/**
 * Friends, notifications, reports, leaderboards and the admin back office.
 * Everything is checked here on the server; the app only renders what these return.
 *
 * Data:
 *   users/{uid}/friends/{otherUid}      { uid, status: pending_out | pending_in | friends | blocked, at }
 *   users/{uid}/notifications/{id}      { type, title, body, ref, at, read }
 *   reports/{id}                        { reporter, target, reason, detail, ref, status, at, resolution }
 *   audit/{id}                          { admin, action, target, detail, at }   (admin actions)
 */

type Pub = ReturnType<typeof publicView>;
const AI_STATUS_CALLS = new Map<string, number[]>();
const AI_CALLS = new Map<string, number[]>();
type FriendStatus = 'pending_out' | 'pending_in' | 'friends' | 'blocked';
interface FriendDoc {
  uid: string;
  status: FriendStatus;
  at: number;
}
const F = (uid: string, other: string) => `users/${uid}/friends/${other}`;
const ONLINE_MS = 5 * 60_000;
const TOUCHED = new Map<string, number>();
export const REPORT_REASONS = ['cheating', 'harassment', 'exploit', 'spam', 'suspicious_result', 'other'] as const;

/** Limits on guest progress moved to a new account (it was played on-device, so it's unverified). */
export const GUEST_CARRY = { rc: 5_000, xp: 2_000, windowMs: 24 * 3_600_000 };

/** Owners (ADMIN_UIDS) and moderators (MODERATOR_UIDS) — server env only. See admin-security.ts. */
export const isAdmin = (uid: string) => adminRole(uid) !== null;

const card = (p: Pub, now: number) => ({
  uid: p.uid,
  username: p.username,
  avatar: p.avatar,
  rating: p.rating,
  tier: p.tier,
  level: p.level,
  wins: p.wins,
  losses: p.losses,
  matches: p.matches,
  online: now - (p.lastSeen ?? 0) < ONLINE_MS,
});

export class Social {
  constructor(private eng: Engine) {}
  private get store() {
    return this.eng.store;
  }
  private get now() {
    return this.eng.time();
  }

  // ------------------------------------------------------------ presence

  /** Marks the player as seen (at most every 2 minutes, so it's cheap). */
  async touch(uid: string) {
    const now = this.now;
    const last = TOUCHED.get(uid) ?? 0;
    if (now - last < 110_000) return; // this server instance touched them recently: no read at all
    TOUCHED.set(uid, now);
    if (TOUCHED.size > 20_000) TOUCHED.clear();
    const u = await this.store.get<UserDoc>(P.user(uid));
    if (!u || !u.username || now - (u.lastSeen ?? 0) < 120_000) return;
    await this.store.run(async (tx) => {
      const cur = await tx.get<UserDoc>(P.user(uid));
      if (!cur) return;
      cur.lastSeen = now;
      putUser(tx, cur, cur.updatedAt);
    });
  }

  // ------------------------------------------------------------ players

  async search(uid: string, q: string) {
    const term = q.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16);
    if (term.length < 2) return [];
    const rows = await this.store.query<Pub>('public', { where: [['uname', '>=', term], ['uname', '<=', `${term}`]], orderBy: ['uname', 'asc'], limit: 12 });
    const now = this.now;
    return rows.map((r) => r.data).filter((p) => p.uid !== uid && !p.banned).map((p) => card(p, now));
  }

  /** Another player's public profile (private profiles show only the basics to non-friends). */
  async profile(uid: string, other: string) {
    const p = await this.store.get<Pub>(P.pub(other));
    if (!p || p.banned) fail('not_found', 404);
    const rel = await this.store.get<FriendDoc>(F(uid, other));
    const theyBlocked = await this.store.get<FriendDoc>(F(other, uid));
    const now = this.now;
    const base = { ...card(p!, now), relation: rel?.status ?? null, blockedYou: theyBlocked?.status === 'blocked' };
    if (p!.private && rel?.status !== 'friends' && uid !== other) return { ...base, private: true };
    return {
      ...base,
      private: false,
      crowns: p!.crowns,
      bestStreak: p!.bestStreak,
      peakRating: p!.peakRating,
      xp: p!.xp,
      highScores: p!.highScores,
      ratedMatches: p!.ratedMatches,
      memberSince: p!.createdAt ?? null,
    };
  }

  // ------------------------------------------------------------ friends

  /** Friends' recent activity (each friend's latest few entries, newest first). */
  async feed(uid: string) {
    const friends = (await this.store.query<FriendDoc>(`users/${uid}/friends`, { orderBy: ['at', 'desc'], limit: 300 })).map((r) => r.data).filter((f) => f.status === 'friends');
    const lists = await Promise.all(friends.slice(0, 60).map((f) => this.store.query<Data>(`users/${f.uid}/activity`, { orderBy: ['at', 'desc'], limit: 4 })));
    const now = this.now;
    return lists
      .flat()
      .map((r) => r.data)
      .filter((a) => now - Number(a.at) < 14 * 86_400_000)
      .sort((a, b) => Number(b.at) - Number(a.at))
      .slice(0, 40);
  }

  async friends(uid: string) {
    const rows = (await this.store.query<FriendDoc>(`users/${uid}/friends`, { orderBy: ['at', 'desc'], limit: 300 })).map((r) => r.data);
    const pubs = await Promise.all(rows.map((r) => this.store.get<Pub>(P.pub(r.uid))));
    const now = this.now;
    return rows
      .map((r, i) => (pubs[i] ? { status: r.status, since: r.at, ...card(pubs[i]!, now) } : null))
      .filter((x): x is NonNullable<typeof x> => !!x);
  }

  async requestFriend(uid: string, other: string) {
    if (uid === other) fail('cannot_friend_self');
    const now = this.now;
    const recent = await this.store.query<FriendDoc>(`users/${uid}/friends`, { where: [['at', '>=', now - 3_600_000]], limit: 31 });
    if (recent.filter((r) => r.data.status === 'pending_out').length >= 30) fail('rate_limited', 429);
    return this.store.run(async (tx) => {
      const [me, them, mine, theirs] = await tx.getAll([P.user(uid), P.user(other), F(uid, other), F(other, uid)]);
      if (!me?.username) fail('no_profile');
      if (!them?.username || them.banned) fail('not_found', 404);
      if (theirs?.status === 'blocked') fail('not_found', 404); // don't reveal blocks
      if (mine?.status === 'blocked') fail('unblock_first');
      if (mine?.status === 'friends') fail('already_friends', 409);
      if (mine?.status === 'pending_out') fail('already_requested', 409);
      if (mine?.status === 'pending_in') return this.accept(tx, me as UserDoc, them as UserDoc, now);
      tx.set(F(uid, other), { uid: other, status: 'pending_out', at: now });
      tx.set(F(other, uid), { uid, status: 'pending_in', at: now });
      notify(tx, other, { type: 'friend', title: 'Friend request', body: `${me!.username} wants to be friends.`, ref: uid, push: true }, now, `fr_${uid}`);
      return { status: 'pending_out' as FriendStatus };
    });
  }

  private accept(tx: Parameters<Parameters<Engine['store']['run']>[0]>[0], me: UserDoc, them: UserDoc, now: number) {
    tx.set(F(me.uid, them.uid), { uid: them.uid, status: 'friends', at: now });
    tx.set(F(them.uid, me.uid), { uid: me.uid, status: 'friends', at: now });
    me.friendsCount = (me.friendsCount ?? 0) + 1;
    them.friendsCount = (them.friendsCount ?? 0) + 1;
    putUser(tx, me, now);
    putUser(tx, them, now);
    notify(tx, them.uid, { type: 'friend', title: 'Friend request accepted', body: `${me.username} is now your friend.`, ref: me.uid, push: true }, now, `fa_${me.uid}`);
    return { status: 'friends' as FriendStatus };
  }

  async respondFriend(uid: string, other: string, accept: boolean) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const [me, them, mine] = await tx.getAll([P.user(uid), P.user(other), F(uid, other)]);
      if (mine?.status !== 'pending_in') fail('no_request', 404);
      if (!accept || !them) {
        tx.del(F(uid, other));
        tx.del(F(other, uid));
        return { status: null };
      }
      return this.accept(tx, me as UserDoc, them as UserDoc, now);
    });
  }

  /** Unfriend, cancel a request, or unblock. */
  async removeFriend(uid: string, other: string) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const [me, them, mine, theirs] = await tx.getAll([P.user(uid), P.user(other), F(uid, other), F(other, uid)]);
      if (!mine) return;
      tx.del(F(uid, other));
      if (theirs && theirs.status !== 'blocked') tx.del(F(other, uid));
      if (mine.status === 'friends') {
        if (me) {
          me.friendsCount = Math.max(0, (me.friendsCount ?? 1) - 1);
          putUser(tx, me as UserDoc, now);
        }
        if (them) {
          them.friendsCount = Math.max(0, (them.friendsCount ?? 1) - 1);
          putUser(tx, them as UserDoc, now);
        }
      }
    });
  }

  async block(uid: string, other: string) {
    if (uid === other) fail('cannot_block_self');
    const now = this.now;
    await this.store.run(async (tx) => {
      const [me, them, mine, theirs] = await tx.getAll([P.user(uid), P.user(other), F(uid, other), F(other, uid)]);
      if (!them) fail('not_found', 404);
      if (mine?.status === 'friends') {
        me!.friendsCount = Math.max(0, (me!.friendsCount ?? 1) - 1);
        them!.friendsCount = Math.max(0, (them!.friendsCount ?? 1) - 1);
        putUser(tx, me as UserDoc, now);
        putUser(tx, them as UserDoc, now);
      }
      tx.set(F(uid, other), { uid: other, status: 'blocked', at: now });
      if (theirs && theirs.status !== 'blocked') tx.del(F(other, uid));
    });
  }

  // ------------------------------------------------------------ notifications

  async notifications(uid: string) {
    const rows = (await this.store.query<Data>(`users/${uid}/notifications`, { orderBy: ['at', 'desc'], limit: 50 })).map((r) => r.data);
    return { rows, unread: rows.filter((r) => !r.read).length };
  }

  async markRead(uid: string, ids: string[] | 'all') {
    const rows = (await this.store.query<{ id: string; read: boolean }>(`users/${uid}/notifications`, { orderBy: ['at', 'desc'], limit: 50 })).map((r) => r.data);
    const target = rows.filter((r) => !r.read && (ids === 'all' || ids.includes(r.id)));
    if (!target.length) return;
    await this.store.run(async (tx) => {
      for (const r of target) tx.merge(`users/${uid}/notifications/${r.id}`, { read: true });
    });
  }

  async clearNotifications(uid: string) {
    const rows = await this.store.query<{ id: string }>(`users/${uid}/notifications`, { orderBy: ['at', 'desc'], limit: 50 });
    await this.store.run(async (tx) => {
      for (const r of rows) tx.del(`users/${uid}/notifications/${r.data.id}`);
    });
  }

  // ------------------------------------------------------------ reports

  async report(uid: string, target: string, reason: string, detail: string, ref: string) {
    if (!(REPORT_REASONS as readonly string[]).includes(reason)) fail('bad_reason');
    if (uid === target) fail('cannot_report_self');
    const now = this.now;
    const day = new Date(now).toISOString().slice(0, 10);
    return this.store.run(async (tx) => {
      const [me, them, meta] = await tx.getAll([P.user(uid), P.pub(target), `users/${uid}/meta/reports`]);
      if (!me?.username) fail('no_profile');
      if (!them) fail('not_found', 404);
      const count = meta?.day === day ? (meta.count as number) : 0;
      if (count >= 10) fail('rate_limited', 429);
      tx.set(`users/${uid}/meta/reports`, { day, count: count + 1 });
      const id = `${now.toString(36)}${uid.slice(0, 6)}`;
      tx.set(`reports/${id}`, { id, reporter: uid, reporterName: me.username, target, targetName: them.username, reason, detail: detail.slice(0, 500), ref: ref.slice(0, 80), status: 'open', at: now, resolution: null });
      return { id };
    });
  }

  // ------------------------------------------------------------ leaderboards

  /**
   * Real, verified data only. Boards: rating (this season's RivalRank), peak (all-time), wins,
   * streak, xp, weekly / monthly wins, friends, and game:<id> (per-game 1v1 rating).
   */
  async leaderboard(uid: string, board: string) {
    const now = this.now;
    const take = (rows: Pub[]) =>
      rows
        .filter((p) => !p.banned && !p.hold && p.username)
        .slice(0, 50)
        .map((p, i) => ({ ...card(p, now), place: i + 1, crowns: p.crowns, bestStreak: p.bestStreak, xp: p.xp, value: 0 }));
    const q = async (field: string) => (await this.store.query<Pub>('public', { orderBy: [field, 'desc'], limit: 200 })).map((r) => r.data);
    let rows: Pub[] = [];
    let field = 'rating';
    if (board === 'friends') {
      const fr = (await this.store.query<FriendDoc>(`users/${uid}/friends`, { where: [['status', '==', 'friends']], limit: 300 })).map((r) => r.data.uid);
      rows = (await Promise.all([uid, ...fr].map((id) => this.store.get<Pub>(P.pub(id))))).filter((p): p is Pub => !!p).sort((a, b) => b.rating - a.rating);
    } else if (board === 'weekly') {
      field = 'wkWins';
      const wk = isoWeek(now);
      rows = (await q('wkWins')).filter((p) => p.wk === wk && p.wkWins > 0);
    } else if (board === 'monthly') {
      field = 'moWins';
      const mo = new Date(now).toISOString().slice(0, 7);
      rows = (await q('moWins')).filter((p) => p.mo === mo && p.moWins > 0);
    } else if (board.startsWith('game:')) {
      const g = board.slice(5);
      if (!(GAME_IDS as readonly string[]).includes(g)) fail('bad_board');
      field = `gr_${g.replace(/-/g, '_')}`;
      rows = (await q(field)).filter((p) => typeof (p as Record<string, unknown>)[field] === 'number');
    } else {
      field = { rating: 'rating', peak: 'peakRating', wins: 'wins', streak: 'bestStreak', xp: 'xp' }[board] ?? fail('bad_board');
      rows = (await q(field)).filter((p) => (board === 'rating' || board === 'peak' ? p.ratedMatches > 0 : ((p as Record<string, unknown>)[field] as number) > 0));
    }
    return take(rows).map((r, i) => ({ ...r, value: Number((rows[i] as Record<string, unknown>)[field] ?? 0) }));
  }

  // ------------------------------------------------------------ global per-game rankings

  /** Top 3 players (best verified score) in every game — the rankings overview. */
  async gameTops() {
    const now = this.now;
    const out: Record<string, (ReturnType<typeof card> & { place: number; score: number })[]> = {};
    await Promise.all(
      (GAME_IDS as readonly string[]).map(async (g) => {
        const f = `hs_${g.replace(/-/g, '_')}`;
        const rows = (await this.store.query<Pub>('public', { orderBy: [f, 'desc'], limit: 10 })).map((r) => r.data).filter((p) => !p.banned && !p.hold && p.username);
        out[g] = rows.slice(0, 3).map((p, i) => ({ ...card(p, now), place: i + 1, score: Number((p as Record<string, unknown>)[f]) }));
      }),
    );
    return out;
  }

  /**
   * Everyone with a verified score in one game, best first, PAGE players at a time. Equal scores
   * share a place. Also returns the total and the caller's own place.
   */
  async gameRanking(uid: string, gameId: string, page: number) {
    if (!(GAME_IDS as readonly string[]).includes(gameId)) fail('bad_board');
    const PAGE = 50;
    page = Math.max(0, Math.min(400, Math.floor(page) || 0));
    const now = this.now;
    const f = `hs_${gameId.replace(/-/g, '_')}`;
    const score = (p: Pub | null) => Number((p as Record<string, unknown> | null)?.[f] ?? 0);
    const [raw, total, mine] = await Promise.all([
      this.store.query<Pub>('public', { orderBy: [f, 'desc'], limit: PAGE, offset: page * PAGE }),
      this.store.count('public', [[f, '>', 0]]),
      this.store.get<Pub>(P.pub(uid)),
    ]);
    const list = raw.map((r) => r.data);
    // Place of the first row on this page = players with a strictly higher score + 1.
    const firstPlace = list.length ? (page === 0 ? 1 : (await this.store.count('public', [[f, '>', score(list[0])]])) + 1) : 0;
    let place = firstPlace;
    const rows = list
      .map((p, i) => {
        if (i > 0 && score(p) < score(list[i - 1])) place = firstPlace + i;
        return { p, place };
      })
      .filter(({ p }) => !p.banned && !p.hold && p.username)
      .map(({ p, place }) => ({ ...card(p, now), place, score: score(p), level: p.level, crowns: p.crowns }));
    const myScore = score(mine);
    const me = myScore > 0 ? { place: (await this.store.count('public', [[f, '>', myScore]])) + 1, score: myScore } : null;
    return { gameId, page, pageSize: PAGE, total, rows, hasMore: (page + 1) * PAGE < total, me };
  }

  /** Find players by name on one game's ranking (place + best score for each match). */
  async gameRankSearch(gameId: string, q: string) {
    if (!(GAME_IDS as readonly string[]).includes(gameId)) fail('bad_board');
    const term = q.trim().toLowerCase();
    if (term.length < 2) return [];
    const now = this.now;
    const f = `hs_${gameId.replace(/-/g, '_')}`;
    const hits = (await this.store.query<Pub>('public', { where: [['uname', '>=', term], ['uname', '<=', term + '\uf8ff']], limit: 25 }))
      .map((r) => r.data)
      .filter((p) => !p.banned && !p.hold && p.username && Number((p as Record<string, unknown>)[f] ?? 0) > 0);
    return Promise.all(
      hits.slice(0, 15).map(async (p) => {
        const score = Number((p as Record<string, unknown>)[f]);
        return { ...card(p, now), score, level: p.level, crowns: p.crowns, place: (await this.store.count('public', [[f, '>', score]])) + 1 };
      }),
    ).then((rows) => rows.sort((a, b) => a.place - b.place));
  }

  // ------------------------------------------------------------ privacy: export & delete

  /** Everything stored about the player, as JSON (GDPR/CCPA-style access request). */
  async exportData(uid: string) {
    const u = await this.store.get<UserDoc>(P.user(uid));
    if (!u) fail('not_found', 404);
    const sub = async (c: string, n = 5000) => (await this.store.query<Data>(`users/${uid}/${c}`, { orderBy: ['at', 'desc'], limit: n })).map((r) => r.data);
    const { rate: _rate, devices: _dev, ...account } = u!;
    void _rate;
    void _dev;
    return {
      exportedAt: new Date(this.now).toISOString(),
      account,
      transactions: await sub('ledger'),
      matches: await sub('matches'),
      friends: await sub('friends', 1000),
      notifications: await sub('notifications', 200),
      reportsFiled: (await this.store.query<Data>('reports', { where: [['reporter', '==', uid]], limit: 500 })).map((r) => r.data),
    };
  }

  /**
   * Delete the account. Removes the profile, public card, friends (both sides), notifications,
   * match list, ledger and name/phone reservations, then the Firebase sign-in itself. Settled
   * result records keep only the score and an anonymous id so other players' results stay valid.
   */
  async deleteAccount(uid: string, confirmUsername: string, deleteAuth: (uid: string) => Promise<void>) {
    const u = await this.store.get<UserDoc>(P.user(uid));
    if (!u) fail('not_found', 404);
    if (!u!.username || confirmUsername.trim().toLowerCase() !== u!.username.toLowerCase()) fail('confirm_username');
    const friends = (await this.store.query<FriendDoc>(`users/${uid}/friends`, { limit: 1000 })).map((r) => r.data);
    const subs = ['ledger', 'matches', 'notifications', 'friends', 'meta', 'push'];
    const docs: string[] = [];
    for (const c of subs) {
      const rows = await this.store.query<Data>(`users/${uid}/${c}`, { limit: 5000 });
      for (const r of rows) docs.push(`users/${uid}/${c}/${r.id}`);
    }
    // Delete in chunks (Firestore transactions are limited to 500 writes).
    for (let i = 0; i < docs.length; i += 400) {
      const chunk = docs.slice(i, i + 400);
      await this.store.run(async (tx) => {
        for (const d of chunk) tx.del(d);
      });
    }
    const now = this.now;
    await this.store.run(async (tx) => {
      const others = await tx.getAll<UserDoc>(friends.filter((f) => f.status === 'friends').map((f) => P.user(f.uid)));
      for (const o of others) {
        if (!o) continue;
        o.friendsCount = Math.max(0, (o.friendsCount ?? 1) - 1);
        putUser(tx, o, now);
      }
      for (const f of friends) tx.del(F(f.uid, uid));
      if (u!.usernameLower) tx.del(`usernames/${u!.usernameLower}`);
      if (u!.phone) tx.del(`phones/${u!.phone}`);
      tx.del(P.pub(uid));
      tx.set(P.user(uid), { uid, deleted: true, deletedAt: now });
    });
    await deleteAuth(uid);
  }

  // ------------------------------------------------------------ admin (role-checked on every call)

  /** Second, independent role check inside every handler (the route gate is the first). */
  private admin(uid: string, need: 'moderator' | 'owner' = 'moderator') {
    const role = adminRole(uid);
    if (!role) fail('forbidden', 403);
    if (need === 'owner' && role !== 'owner') fail('forbidden_role', 403);
  }

  private audit(tx: Parameters<Parameters<Engine['store']['run']>[0]>[0], admin: string, action: string, target: string, detail: Data) {
    const now = this.now;
    const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    tx.set(`audit/${id}`, { id, admin, action, target, detail, at: now });
  }

  /** Platform metrics computed from stored records (no estimates). */
  /** Analytics + error monitoring (lib/server/insights.ts). Moderators can view; owners resolve. */
  async adminInsights(uid: string, days: number) {
    this.admin(uid);
    return await insights(this.eng.store, days, this.now);
  }

  async adminResolveError(uid: string, id: string) {
    this.admin(uid, 'owner');
    if (!(await resolveError(this.eng.store, id))) fail('not_found', 404);
    await this.eng.store.run(async (tx) => this.audit(tx, uid, 'resolve_error', id, {}));
    return { ok: true };
  }

  async adminOverview(uid: string) {
    this.admin(uid);
    const now = this.now;
    const DAY = 86_400_000;
    const pubs = (await this.store.query<Pub>('public', { orderBy: ['rating', 'desc'], limit: 10_000 })).map((r) => r.data);
    const users = (await this.store.query<UserDoc>('users', { orderBy: ['createdAt', 'desc'], limit: 10_000 })).map((r) => r.data).filter((u) => u.username);
    const shop = (await this.store.query<{ sold: number }>('shopStats', { orderBy: ['sold', 'desc'], limit: 500 })).map((r) => r.data);
    const reports = await this.store.query<Data>('reports', { where: [['status', '==', 'open']], limit: 500 });
    const active = (ms: number) => pubs.filter((p) => now - (p.lastSeen ?? 0) < ms).length;
    // Retention: of players who signed up at least N days ago, the share seen again N+ days after signing up.
    const retention = (n: number) => {
      const cohort = pubs.filter((p) => p.createdAt && now - p.createdAt >= n * DAY);
      if (!cohort.length) return null;
      return Math.round((cohort.filter((p) => (p.lastSeen ?? 0) - p.createdAt! >= n * DAY).length / cohort.length) * 1000) / 10;
    };
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const players = users.length;
    return {
      players,
      newLast7d: users.filter((u) => now - u.createdAt < 7 * DAY).length,
      dau: active(DAY),
      wau: active(7 * DAY),
      mau: active(30 * DAY),
      competitiveMatches: sum(pubs.map((p) => p.matches)),
      rcEarned: sum(users.map((u) => u.rcEarned ?? 0)),
      rcSpent: sum(users.map((u) => u.rcSpent ?? 0)),
      rcCirculating: sum(users.map((u) => u.coins)),
      cosmeticsSold: sum(shop.map((s) => s.sold)),
      openReports: reports.length,
      bannedPlayers: users.filter((u) => u.banned).length,
      retentionPct: { d1: retention(1), d7: retention(7), d30: retention(30) },
      avgRcPerPlayer: players ? Math.round(sum(users.map((u) => u.rcEarned ?? 0)) / players) : 0,
      onlineNow: await onlineCount(this.store, now, true),
      generatedAt: now,
    };
  }

  async adminSearch(uid: string, q: string) {
    this.admin(uid);
    const exact = await this.store.get<Pub>(P.pub(q.trim()));
    if (exact) return [card(exact, this.now)].map((c) => ({ ...c, banned: exact.banned }));
    const term = q.trim().toLowerCase();
    const rows = await this.store.query<Pub>('public', { where: [['uname', '>=', term], ['uname', '<=', `${term}`]], orderBy: ['uname', 'asc'], limit: 25 });
    return rows.map((r) => ({ ...card(r.data, this.now), banned: r.data.banned }));
  }

  async adminUser(uid: string, target: string) {
    this.admin(uid);
    const u = await this.store.get<UserDoc>(P.user(target));
    if (!u) fail('not_found', 404);
    const ledger = (await this.store.query<Data>(`users/${target}/ledger`, { orderBy: ['at', 'desc'], limit: 40 })).map((r) => r.data);
    const against = (await this.store.query<Data>('reports', { where: [['target', '==', target]], limit: 50 })).map((r) => r.data);
    const x = u!;
    const now = this.now;
    const seen = await this.store.get<Data>(`seen/${target}`);
    const sessions = (await liveSessions(this.store, now)).filter((r) => r.uid === target).map((r) => ({ sid: r.sid, where: r.where ?? null, game: r.game ?? null, mode: r.mode ?? null, opp: r.opp ?? null, rtt: r.rtt ?? null, country: r.country ?? null, city: r.city ?? null, dev: r.dev ?? null, t0: r.t0 ?? r.at }));
    return {
      sessions, seen: seen ?? null, banUntil: x.banned ? (x.banUntil ?? null) : null, isAdmin: !!adminRole(target),
      uid: x.uid, username: x.username, createdAt: x.createdAt, lastSeen: x.lastSeen ?? null, banned: x.banned, banReason: x.banReason,
      riskFlags: x.riskFlags, devices: x.devices.length, coins: x.coins, rcEarned: x.rcEarned ?? null, rcSpent: x.rcSpent ?? null,
      rating: x.rating, rank: rankFor(x.rating, x.ratedMatches ?? x.matches).tier.name, matches: x.matches, wins: x.wins, losses: x.losses,
      inventory: x.inventory.length, items: [...x.inventory].reverse(), hold: x.hold === true, ledger, reports: against,
    };
  }

  /** Suspend (optionally for `hours`, 0 = until restored) or restore. Suspending also kicks every open session. */
  async adminSetBan(uid: string, target: string, banned: boolean, reason: string, hours = 0) {
    this.admin(uid);
    if (!reason.trim()) fail('reason_required');
    if (banned && (target === uid || adminRole(target))) fail('bad_target');
    if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 366) fail('bad_hours');
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(target));
      if (!u) fail('not_found', 404);
      u!.banned = banned;
      u!.banReason = banned ? reason : null;
      u!.banUntil = banned && hours > 0 ? now + Math.round(hours * 3_600_000) : null;
      putUser(tx, u!, now);
      this.audit(tx, uid, banned ? 'suspend' : 'restore', target, banned ? { reason, hours: hours || 'permanent' } : { reason });
    });
    let kicked = 0;
    if (banned) kicked = await signalSessions(this.store, { uid: target }, 'kick', { reason, at: now, ban: true }, now).catch(() => 0);
    return { kicked };
  }

  // ------------------------------------------------------------ live operations

  /** Everyone online right now: who, where, doing what, on what, how fast. */
  async adminLive(uid: string) {
    this.admin(uid);
    const now = this.now;
    const rows = await liveSessions(this.store, now);
    const uids = [...new Set(rows.map((r) => r.uid).filter((x): x is string => !!x))];
    const pubs: (Pub | null)[] = [];
    for (let i = 0; i < uids.length; i += 100) pubs.push(...(await this.store.run((tx) => tx.getAll<Pub>(uids.slice(i, i + 100).map((u) => P.pub(u))))));
    const byUid = new Map(uids.map((u, i) => [u, pubs[i]]));
    return {
      now,
      rows: rows.map((r) => {
        const p = r.uid ? byUid.get(r.uid) : null;
        return {
          sid: r.sid, uid: r.uid, name: p?.username ?? null, level: p?.level ?? null, rating: p?.rating ?? null, tier: p?.tier ?? null, banned: p?.banned ?? false, admin: r.uid ? !!adminRole(r.uid) : false,
          at: r.at, t0: r.t0 ?? r.at, country: r.country ?? null, region: r.region ?? null, city: r.city ?? null, ip: r.ip ?? null, dev: r.dev ?? null,
          where: r.where ?? null, game: r.game ?? null, mode: r.mode ?? null, opp: r.opp ?? null, rtt: r.rtt ?? null, kickPending: !!r.kick,
        };
      }),
    };
  }

  /** Disconnect a session (or every session of a player). Lands within one heartbeat (~30 s). */
  async adminKick(uid: string, target: { sid?: string; uid?: string }, reason: string) {
    this.admin(uid);
    if (!reason.trim()) fail('reason_required');
    if (!target.sid && !target.uid) fail('bad_target');
    if (target.uid && (target.uid === uid || adminRole(target.uid))) fail('bad_target');
    const now = this.now;
    const n = await signalSessions(this.store, target, 'kick', { reason, at: now }, now);
    if (!n) fail('not_online', 404);
    await this.store.run(async (tx) => this.audit(tx, uid, 'kick', target.uid ?? `session:${(target.sid ?? '').slice(0, 10)}`, { reason, sessions: n }));
    return { sessions: n };
  }

  /** A message that pops up on the player's screen (next heartbeat). */
  async adminMessage(uid: string, target: { sid?: string; uid?: string }, text: string) {
    this.admin(uid);
    const t = text.replace(/[\u0000-\u001f]/g, ' ').trim();
    if (t.length < 2 || t.length > 200) fail('bad_message');
    if (!target.sid && !target.uid) fail('bad_target');
    const now = this.now;
    const n = await signalSessions(this.store, target, 'msg', { reason: t, at: now }, now);
    if (!n) fail('not_online', 404);
    await this.store.run(async (tx) => this.audit(tx, uid, 'message', target.uid ?? `session:${(target.sid ?? '').slice(0, 10)}`, { text: t }));
    return { sessions: n };
  }

  /** Every registered player, a page at a time, with where they were last seen and whether they're online now. */
  async adminPlayers(uid: string, sort: string, page: number) {
    this.admin(uid);
    const now = this.now;
    const field = ({ active: 'lastSeen', newest: 'createdAt', rating: 'rating', matches: 'matches', level: 'xp' } as Record<string, string>)[sort] ?? 'lastSeen';
    const size = 50;
    const p = Math.max(0, Math.min(200, Math.floor(page) || 0));
    const pubs = (await this.store.query<Pub>('public', { orderBy: [field, 'desc'], limit: size, offset: p * size })).map((r) => r.data).filter((x) => x.username);
    const seen = pubs.length ? await this.store.run((tx) => tx.getAll<{ country?: string; region?: string; city?: string; dev?: string; at?: number }>(pubs.map((x) => `seen/${x.uid}`))) : [];
    const live = new Map<string, { game: string | null; where: string | null; rtt: number | null }>();
    for (const r of await liveSessions(this.store, now)) if (r.uid && !live.has(r.uid)) live.set(r.uid, { game: r.game ?? null, where: r.where ?? null, rtt: r.rtt ?? null });
    const total = await this.store.count('public', []);
    return {
      page: p,
      size,
      total,
      rows: pubs.map((x, i) => ({
        uid: x.uid, username: x.username, level: x.level, rating: x.rating, tier: x.tier, wins: x.wins, losses: x.losses, matches: x.matches, lastSeen: x.lastSeen ?? null, createdAt: x.createdAt ?? null,
        banned: x.banned, hold: x.hold, country: seen[i]?.country ?? null, region: seen[i]?.region ?? null, city: seen[i]?.city ?? null, dev: seen[i]?.dev ?? null,
        online: live.has(x.uid), game: live.get(x.uid)?.game ?? null, where: live.get(x.uid)?.where ?? null, rtt: live.get(x.uid)?.rtt ?? null,
      })),
    };
  }

  /** AI item studio: revise one draft from a change request ("darker, add flames, legendary"). */
  /** Owner: which AI keys are set, and does a real request work? (shows the provider's exact error + fix) */
  async adminAiStatus(uid: string) {
    this.admin(uid, 'owner');
    const t = Date.now();
    const recent = (AI_STATUS_CALLS.get(uid) ?? []).filter((x) => x > t - 60_000);
    if (recent.length >= 10) fail('rate_limited', 429);
    recent.push(t);
    AI_STATUS_CALLS.set(uid, recent);
    return await aiStatus();
  }

  /** Google Analytics dashboard (realtime + reports) next to our own live presence numbers. */
  async adminAnalytics(uid: string, days: number, realtimeOnly: boolean) {
    this.admin(uid);
    const d = [1, 7, 28, 90].includes(days) ? days : 7;
    const [ga, live, health] = await Promise.all([gaDashboard(this.store, d, { realtimeOnly }), liveSessions(this.store, this.now), tagHealth(this.store, this.now)]);
    const byGame: Record<string, number> = {};
    const byCountry: Record<string, number> = {};
    let inGame = 0;
    for (const r of live) {
      if (r.game) {
        inGame++;
        byGame[r.game] = (byGame[r.game] ?? 0) + 1;
      }
      const c = r.country ?? '??';
      byCountry[c] = (byCountry[c] ?? 0) + 1;
    }
    return { ga, health, live: { now: this.now, online: live.length, signedIn: live.filter((r) => r.uid).length, inGame, byGame, byCountry } };
  }

  /** Owner: save the GA measurement ID / property ID / service-account key (key is write-only). */
  async adminAnalyticsConfig(uid: string, a: { measurementId?: unknown; propertyId?: unknown; adsId?: unknown; serviceAccount?: unknown; clearKey?: unknown }) {
    this.admin(uid, 'owner');
    const patch: { measurementId?: string; propertyId?: string; adsId?: string; serviceAccount?: string | null } = {};
    if (typeof a.adsId === 'string') {
      const ads = a.adsId.trim().toUpperCase();
      if (ads && !ADS_RE.test(ads)) fail('bad_ads_id');
      patch.adsId = ads;
    }
    if (typeof a.measurementId === 'string') {
      const m = a.measurementId.trim().toUpperCase();
      if (m && !MEASUREMENT_RE.test(m)) fail('bad_measurement_id');
      patch.measurementId = m;
    }
    if (typeof a.propertyId === 'string') {
      const pid = a.propertyId.trim().replace(/^properties\//, '');
      if (pid && !PROPERTY_RE.test(pid)) fail('bad_property_id');
      patch.propertyId = pid;
    }
    if (a.clearKey === true) patch.serviceAccount = null;
    else if (typeof a.serviceAccount === 'string' && a.serviceAccount.trim()) {
      const raw = a.serviceAccount.trim().slice(0, 8000);
      if (checkServiceAccount(raw)) fail('bad_service_account');
      patch.serviceAccount = raw;
    }
    await saveGaSettings(this.store, uid, patch, this.now);
    await this.store.run(async (tx) => this.audit(tx, uid, 'analytics_config', 'google-analytics', { measurementId: patch.measurementId ?? null, propertyId: patch.propertyId ?? null, adsId: patch.adsId ?? null, key: patch.serviceAccount === null ? 'cleared' : patch.serviceAccount ? 'set' : 'kept' }));
    return await gaSettings(this.store);
  }

  async adminAiRefine(uid: string, draft: Record<string, unknown>, instruction: string) {
    this.admin(uid, 'owner');
    const ins = instruction.trim();
    if (ins.length < 2) fail('bad_prompt');
    const t = Date.now();
    const recent = (AI_CALLS.get(uid) ?? []).filter((x) => x > t - 60_000);
    if (recent.length >= 20) fail('rate_limited', 429);
    recent.push(t);
    AI_CALLS.set(uid, recent);
    const id = typeof draft.id === 'string' && /^[a-z0-9_]{3,48}$/.test(draft.id) ? draft.id : fail('bad_id');
    const cur = { ...draft, id } as unknown as ItemDraft;
    if (!CATEGORIES.includes(cur.category) || typeof cur.name !== 'string') fail('bad_item');
    return await refineItem(cur, ins);
  }

  /** AI item studio: drafts from a brief (nothing is saved until an owner publishes one). */
  async adminAiItems(uid: string, prompt: string, opts: DesignOptions) {
    this.admin(uid, 'owner');
    const p = prompt.trim();
    if (p.length < 3) fail('bad_prompt');
    const t = Date.now();
    const recent = (AI_CALLS.get(uid) ?? []).filter((x) => x > t - 60_000);
    if (recent.length >= 8) fail('rate_limited', 429);
    recent.push(t);
    AI_CALLS.set(uid, recent);
    const existing = new Set([...BUILT_IN.keys(), ...(await loadCatalog(this.store, true)).keys()]);
    const o: DesignOptions = { ...opts, category: opts.category && CATEGORIES.includes(opts.category) && opts.category !== 'pose' ? opts.category : null, rarity: opts.rarity && RARITIES.includes(opts.rarity) ? opts.rarity : null };
    return await designItems(p, o, existing);
  }

  /** Admin currency correction: requires a reason, writes a ledger entry and an audit record. */
  async adminAdjustCoins(uid: string, target: string, amount: number, reason: string, confirm = '') {
    this.admin(uid, 'owner');
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000) fail('bad_amount');
    // Big corrections need the amount typed again (stops a slip of the finger).
    if (Math.abs(amount) > 10_000 && confirm !== String(amount)) fail('confirm_required');
    if (!reason.trim()) fail('reason_required');
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(target));
      if (!u) fail('not_found', 404);
      const bal = u!.coins + amount;
      if (bal < 0) fail('insufficient_funds', 402);
      u!.coins = bal;
      if (amount > 0 && u!.rcEarned !== undefined) u!.rcEarned += amount;
      const ref = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      tx.create(`users/${target}/ledger/admin:${ref}`, { uid: target, currency: 'coins', amount, balanceAfter: bal, kind: 'admin', ref: `admin:${ref}`, at: now, by: uid, reason });
      putUser(tx, u!, now);
      this.audit(tx, uid, 'adjust_coins', target, { amount, reason });
    });
  }

  async adminReports(uid: string, status: 'open' | 'resolved') {
    this.admin(uid);
    return (await this.store.query<Data>('reports', { where: [['status', '==', status]], limit: 100 })).map((r) => r.data).sort((a, b) => (b.at as number) - (a.at as number));
  }

  async adminResolveReport(uid: string, id: string, resolution: string) {
    this.admin(uid);
    const now = this.now;
    await this.store.run(async (tx) => {
      const r = await tx.get<Data>(`reports/${id}`);
      if (!r) fail('not_found', 404);
      tx.merge(`reports/${id}`, { status: 'resolved', resolution: resolution.slice(0, 300), resolvedBy: uid, resolvedAt: now });
      this.audit(tx, uid, 'resolve_report', String(r!.target), { id, resolution });
    });
  }

  /** Moderation queue: accounts with automated or manual integrity flags. */
  async adminSuspicious(uid: string) {
    this.admin(uid);
    const rows = (await this.store.query<UserDoc>('users', { where: [['flagged', '==', true]], limit: 200 })).map((r) => r.data);
    return rows
      .map((u) => ({ uid: u.uid, username: u.username, riskFlags: u.riskFlags, hold: u.hold === true, banned: u.banned, rating: u.rating, wins: u.wins, losses: u.losses, matches: u.matches, lastSeen: u.lastSeen ?? null }))
      .sort((a, b) => b.riskFlags.length - a.riskFlags.length);
  }

  /** Manual moderation: add a flag, clear all flags, or hold/release from leaderboards. Audited. */
  async adminModerate(uid: string, target: string, action: 'flag' | 'clear' | 'hold' | 'release', note: string) {
    this.admin(uid);
    if (!note.trim()) fail('reason_required');
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(target));
      if (!u) fail('not_found', 404);
      const x = u!;
      if (action === 'flag') {
        if (!x.riskFlags.includes('manual')) x.riskFlags.push('manual');
        x.flagged = true;
      } else if (action === 'clear') {
        x.riskFlags = [];
        x.flagged = false;
      } else x.hold = action === 'hold';
      putUser(tx, x, now);
      this.audit(tx, uid, `moderate_${action}`, target, { note });
    });
  }

  /** The immutable result record for a contest (written once at settlement). */
  async adminResult(uid: string, contestId: string) {
    this.admin(uid);
    return (await this.store.get<Data>(`results/${contestId}`)) ?? fail('not_found', 404);
  }

  // ------------------------------------------------------------ marketplace administration

  /** Every item (built-in + admin-made) with its current admin changes and sales count. */
  async adminCatalog(uid: string) {
    this.admin(uid);
    const ov = await loadCatalog(this.store, true);
    const sold = new Map((await this.store.query<{ itemId: string; sold: number }>('shopStats', { orderBy: ['sold', 'desc'], limit: 2000 })).map((r) => [r.data.itemId, r.data.sold]));
    const ids = new Set([...BUILT_IN.keys(), ...ov.keys()]);
    ids.delete('none');
    return [...ids].map((id) => {
      const it = mergeItem(id, ov.get(id))!;
      return { ...it, custom: !BUILT_IN.has(id), edited: ov.has(id), image: ov.get(id)?.image ?? null, sold: sold.get(id) ?? 0 };
    });
  }

  /** Create or edit an item (validated; audited). Purchases read the change immediately. */
  async adminCatalogSave(uid: string, input: Record<string, unknown>) {
    this.admin(uid, 'owner');
    const now = this.now;
    const id = String(input.id ?? '');
    const existing = await this.store.get<CatalogDoc>(`catalog/${id}`);
    let doc: CatalogDoc;
    try {
      doc = cleanCatalogEdit(input, uid, now, existing);
    } catch (e) {
      fail((e as { code?: string }).code ?? 'bad_item');
    }
    await this.store.run(async (tx) => {
      tx.set(`catalog/${doc!.id}`, doc! as unknown as Data);
      this.audit(tx, uid, existing ? 'catalog_edit' : 'catalog_create', doc!.id, { cost: doc!.cost ?? null, rarity: doc!.rarity ?? null, disabled: doc!.disabled ?? false });
    });
    invalidateCatalog();
    return { id: doc!.id };
  }

  /** Remove an admin change (built-in items return to their defaults; admin items are retired). */
  async adminCatalogRevert(uid: string, id: string) {
    this.admin(uid, 'owner');
    await this.store.run(async (tx) => {
      const cur = await tx.get<CatalogDoc>(`catalog/${id}`);
      if (!cur) fail('not_found', 404);
      if (cur!.custom) tx.set(`catalog/${id}`, { ...cur!, disabled: true, updatedAt: this.now, updatedBy: uid } as unknown as Data);
      else tx.del(`catalog/${id}`);
      this.audit(tx, uid, 'catalog_revert', id, {});
    });
    invalidateCatalog();
  }

  /** Upload item artwork (PNG/JPEG/WebP data URL, up to ~400 KB), served from /api/item-image/{id}. */
  async adminCatalogImage(uid: string, id: string, dataUrl: string) {
    this.admin(uid, 'owner');
    const m = /^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) fail('bad_image');
    if (m![3].length > 560_000) fail('image_too_large');
    // The bytes must really be the declared format (no HTML/SVG disguised as an image).
    const head = Buffer.from(m![3].slice(0, 24), 'base64');
    const real =
      m![1] === 'image/png' ? head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) : m![1] === 'image/jpeg' ? head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff : head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP';
    if (!real) fail('bad_image');
    const now = this.now;
    await this.store.run(async (tx) => {
      const cur = await tx.get<CatalogDoc>(`catalog/${id}`);
      if (!cur && !BUILT_IN.has(id)) fail('not_found', 404);
      tx.set(`catalogAssets/${id}`, { id, type: m![1], data: m![3], at: now });
      tx.set(`catalog/${id}`, { ...(cur ?? { id, custom: false }), image: now, updatedAt: now, updatedBy: uid } as unknown as Data);
      this.audit(tx, uid, 'catalog_image', id, { bytes: Math.round((m![3].length * 3) / 4) });
    });
    invalidateCatalog();
  }

  /** Purchases in a date range (newest first) with totals per item. */
  async adminSales(uid: string, from: number, to: number) {
    this.admin(uid, 'owner');
    const rows = (await this.store.query<{ itemId: string; uid: string; price: number; rarity: string; at: number }>('sales', { where: [['at', '>=', from], ['at', '<', to]], orderBy: ['at', 'desc'], limit: 2000 })).map((r) => r.data);
    const byItem = new Map<string, { itemId: string; count: number; rc: number }>();
    for (const r of rows) {
      const x = byItem.get(r.itemId) ?? { itemId: r.itemId, count: 0, rc: 0 };
      x.count += 1;
      x.rc += r.price;
      byItem.set(r.itemId, x);
    }
    return { rows: rows.slice(0, 200), totals: [...byItem.values()].sort((a, b) => b.rc - a.rc), count: rows.length, rc: rows.reduce((a, r) => a + r.price, 0) };
  }

  /**
   * Move guest progress (played on this device before signing up) onto a NEW account. The guest
   * game ran on the player's device, so the numbers can't be trusted: it's accepted once, only
   * within a day of the account being created, and capped at GUEST_CARRY.rc worth of coins and
   * items (cheapest items first) plus GUEST_CARRY.xp season XP. Duplicate welcome bonus excluded.
   */
  async claimGuestProgress(uid: string, snap: { coins: number; inventory: string[]; xp: number }) {
    const now = this.now;
    const cat = await loadCatalog(this.store);
    return this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(uid));
      if (!u || !u.username) fail('profile_required', 409);
      if (u!.guestClaimed) fail('already_claimed', 409);
      if (now - u!.createdAt > GUEST_CARRY.windowMs) fail('claim_window_closed', 409);
      let budget = GUEST_CARRY.rc;
      const items: string[] = [];
      const wanted = [...new Set(snap.inventory)]
        .filter((id) => !u!.inventory.includes(id))
        .map((id) => mergeItem(id, cat.get(id)))
        .filter((it): it is NonNullable<typeof it> => !!it && !it.isUnlockedDefault && it.id !== 'none' && it.cost > 0)
        .sort((a, b) => a.cost - b.cost);
      for (const it of wanted) {
        if (it.cost > budget) break;
        budget -= it.cost;
        items.push(it.id);
      }
      const coins = Math.max(0, Math.min(budget, Math.floor(snap.coins) - ECONOMY.signupBonus));
      const xp = Math.max(0, Math.min(GUEST_CARRY.xp, Math.floor(snap.xp)));
      u!.inventory.push(...items);
      u!.xp += xp;
      if (coins > 0) post(tx, u!, 'coins', coins, 'guest_carryover', 'once', now);
      u!.guestClaimed = { at: now, coins, items, xp };
      putUser(tx, u!, now);
      return { coins, items: items.length, xp };
    });
  }

  /** Audit log, newest first, optionally filtered by action, admin or target. */
  async adminAudit(uid: string, f: { action?: string; admin?: string; target?: string } = {}) {
    this.admin(uid);
    const rows = (await this.store.query<Data>('audit', { orderBy: ['at', 'desc'], limit: 500 })).map((r) => r.data);
    return rows
      .filter((r) => (!f.action || String(r.action).startsWith(f.action)) && (!f.admin || r.admin === f.admin) && (!f.target || String(r.target).includes(f.target)))
      .slice(0, 200);
  }

  // ------------------------------------------------------------ owner tools

  /** Give a player an item (support, prizes, refunds). Notifies them; audited. */
  async adminGrantItem(uid: string, target: string, itemId: string, reason: string) {
    this.admin(uid, 'owner');
    if (!reason.trim()) fail('reason_required');
    const it = mergeItem(itemId, (await loadCatalog(this.store)).get(itemId));
    if (!it || itemId === 'none') fail('unknown_item', 404);
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(target));
      if (!u) fail('not_found', 404);
      if (u!.inventory.includes(itemId)) fail('already_owned', 409);
      u!.inventory.push(itemId);
      putUser(tx, u!, now);
      notify(tx, target, { type: 'gift', title: 'You got a new item', body: `${it!.name} is in your wardrobe.`, ref: itemId, push: true }, now);
      this.audit(tx, uid, 'grant_item', target, { itemId, reason });
    });
  }

  /** Take an item back (e.g. granted by mistake). A look that used it is repaired on next load. */
  async adminRevokeItem(uid: string, target: string, itemId: string, reason: string) {
    this.admin(uid, 'owner');
    if (!reason.trim()) fail('reason_required');
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(target));
      if (!u) fail('not_found', 404);
      if (!u!.inventory.includes(itemId)) fail('not_owned', 404);
      u!.inventory = u!.inventory.filter((x) => x !== itemId);
      putUser(tx, u!, now);
      this.audit(tx, uid, 'revoke_item', target, { itemId, reason });
    });
  }

  /**
   * Re-price or retire many items at once. Prices are always kept inside the item's rarity band.
   *   mode 'percent': change by value% (e.g. -20 for a sale)   'set': exact price
   *   mode 'band': value 0–100 = position inside the rarity band (0 = floor, 100 = ceiling)
   *   mode 'retire' / 'restore': hide from / return to the shop
   */
  async adminCatalogBulk(uid: string, ids: string[], mode: string, value: number, reason: string) {
    this.admin(uid, 'owner');
    if (!reason.trim()) fail('reason_required');
    if (!ids.length || ids.length > 200) fail('bad_ids');
    if (!['percent', 'set', 'band', 'retire', 'restore'].includes(mode)) fail('bad_mode');
    if (!Number.isFinite(value)) fail('bad_value');
    if (mode === 'percent' && (value < -90 || value > 300)) fail('bad_value');
    if (mode === 'band' && (value < 0 || value > 100)) fail('bad_value');
    const now = this.now;
    const ov = await loadCatalog(this.store, true);
    const changes: { id: string; from: number; to: number }[] = [];
    const docs: CatalogDoc[] = [];
    for (const id of [...new Set(ids)]) {
      const cur = ov.get(id) ?? null;
      const it = mergeItem(id, cur);
      if (!it || id === 'none') fail('unknown_item', 404);
      const doc: CatalogDoc = { ...(cur ?? { id, custom: false, image: null }), updatedAt: now, updatedBy: uid } as CatalogDoc;
      if (mode === 'retire' || mode === 'restore') doc.disabled = mode === 'retire';
      else if (!it!.isUnlockedDefault) {
        const [lo, hi] = RARITY[it!.rarity].price;
        const raw = mode === 'percent' ? it!.cost * (1 + value / 100) : mode === 'set' ? value : lo + ((hi - lo) * value) / 100;
        const to = Math.min(hi, Math.max(lo, Math.round(raw / 50) * 50));
        changes.push({ id, from: it!.cost, to });
        doc.cost = to;
      } else continue;
      docs.push(doc);
    }
    for (let k = 0; k < docs.length; k += 150) {
      const part = docs.slice(k, k + 150);
      await this.store.run(async (tx) => {
        for (const d of part) tx.set(`catalog/${d.id}`, d as unknown as Data);
        if (k === 0) this.audit(tx, uid, 'catalog_bulk', `${docs.length} items`, { mode, value, reason, ids: docs.map((d) => d.id).slice(0, 60) });
      });
    }
    invalidateCatalog();
    return { updated: docs.length, changes };
  }

  /** Send an in-app message (optionally a push) to every player, or only those active this week. */
  async adminBroadcast(uid: string, title: string, body: string, audience: 'all' | 'active', push: boolean) {
    this.admin(uid, 'owner');
    const now = this.now;
    const last = (await this.store.query<Data>('broadcasts', { orderBy: ['at', 'desc'], limit: 1 }))[0]?.data;
    if (last && now - Number(last.at) < 5 * 60_000) fail('broadcast_too_soon', 429);
    const where = audience === 'active' ? ([['lastSeen', '>=', now - 7 * 86_400_000]] as [string, '>=', number][]) : undefined;
    const pubs = (await this.store.query<Pub>('public', { ...(where && { where }), limit: 10_000 })).map((r) => r.data).filter((p) => !p.banned);
    const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    for (let k = 0; k < pubs.length; k += 150) {
      const part = pubs.slice(k, k + 150);
      await this.store.run(async (tx) => {
        for (const p of part) notify(tx, p.uid, { type: 'broadcast', title, body, ref: id, push }, now, `bc_${id}`);
      });
    }
    await this.store.run(async (tx) => {
      tx.set(`broadcasts/${id}`, { id, title, body, audience, push, sent: pubs.length, at: now, by: uid });
      this.audit(tx, uid, 'broadcast', audience, { title, sent: pubs.length, push });
    });
    return { id, sent: pubs.length };
  }

  async adminBroadcasts(uid: string) {
    this.admin(uid);
    return (await this.store.query<Data>('broadcasts', { orderBy: ['at', 'desc'], limit: 30 })).map((r) => r.data);
  }

  /** Site-wide notice strip (maintenance, events). Empty text clears it. */
  async adminNotice(uid: string, text: string, level: 'info' | 'warning', hours: number) {
    this.admin(uid, 'owner');
    const now = this.now;
    await this.store.run(async (tx) => {
      if (!text) tx.del('config/notice');
      else tx.set('config/notice', { text, level, until: now + Math.max(1, Math.min(24 * 30, hours)) * 3_600_000, at: now, by: uid });
      this.audit(tx, uid, text ? 'notice_set' : 'notice_clear', 'site', { text, level, hours });
    });
  }

  /** Who can administer, how long this session has left, and recently refused attempts. */
  async adminSecurity(uid: string, sessionAgeMs: number) {
    this.admin(uid, 'owner');
    const { owners, moderators } = adminUids();
    const names = await Promise.all([...owners, ...moderators].map((id) => this.store.get<Pub>(P.pub(id))));
    const nameOf = new Map(names.filter(Boolean).map((p) => [p!.uid, p!.username]));
    return {
      admins: [...owners.map((id) => ({ uid: id, role: 'owner' })), ...moderators.map((id) => ({ uid: id, role: 'moderator' }))].map((a) => ({ ...a, username: nameOf.get(a.uid) ?? null })),
      sessionHours: SESSION_HOURS(),
      sessionLeftMs: Math.max(0, SESSION_HOURS() * 3_600_000 - sessionAgeMs),
      ipAllowlist: (process.env.ADMIN_IP_ALLOWLIST ?? '').split(',').filter(Boolean).length,
      denied: DENIED.slice(0, 30),
    };
  }
}

const s = (v: unknown, name: string, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail(`bad_${name}`);
  return (v as string).trim();
};

/** Signed-in-only calls (not available in on-device guest mode). Undefined = not a social call. */
export async function socialDispatch(eng: Engine, uid: string, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const so = new Social(eng);
  switch (fn) {
    case 'searchPlayers':
      return { rows: await so.search(uid, s(args.q, 'query', 32)) };
    case 'playerProfile':
      return await so.profile(uid, s(args.uid, 'uid', 128));
    case 'friends':
      return { rows: await so.friends(uid) };
    case 'friendRequest':
      return await so.requestFriend(uid, s(args.uid, 'uid', 128));
    case 'friendRespond':
      return await so.respondFriend(uid, s(args.uid, 'uid', 128), args.accept === true);
    case 'friendRemove':
      await so.removeFriend(uid, s(args.uid, 'uid', 128));
      return { ok: true };
    case 'block':
      await so.block(uid, s(args.uid, 'uid', 128));
      return { ok: true };
    case 'notifications':
      return await so.notifications(uid);
    case 'notificationsRead':
      await so.markRead(uid, Array.isArray(args.ids) ? (args.ids as unknown[]).map(String).slice(0, 50) : 'all');
      return { ok: true };
    case 'notificationsClear':
      await so.clearNotifications(uid);
      return { ok: true };
    case 'report':
      return await so.report(uid, s(args.uid, 'uid', 128), s(args.reason, 'reason', 32), typeof args.detail === 'string' ? args.detail : '', typeof args.ref === 'string' ? args.ref : '');
    case 'board':
      return { rows: await so.leaderboard(uid, s(args.board, 'board', 40)) };
    // admin
    case 'exportData':
      return await so.exportData(uid);
    case 'adminOverview':
      return await so.adminOverview(uid);
    case 'adminSearch':
      return { rows: await so.adminSearch(uid, s(args.q, 'query', 128)) };
    case 'adminUser':
      return await so.adminUser(uid, s(args.uid, 'uid', 128));
    case 'adminSetBan':
      return { ok: true, ...(await so.adminSetBan(uid, s(args.uid, 'uid', 128), args.banned === true, s(args.reason, 'reason', 300), Number(args.hours) || 0)) };
    case 'adminLive':
      return await so.adminLive(uid);
    case 'adminKick':
    case 'adminMessage': {
      const target = { sid: typeof args.sid === 'string' ? args.sid.slice(0, 64) : undefined, uid: typeof args.uid === 'string' && args.uid ? s(args.uid, 'uid', 128) : undefined };
      return fn === 'adminKick' ? await so.adminKick(uid, target, s(args.reason, 'reason', 300)) : await so.adminMessage(uid, target, s(args.text, 'text', 220));
    }
    case 'adminPlayers':
      return await so.adminPlayers(uid, typeof args.sort === 'string' ? args.sort : 'active', Number(args.page) || 0);
    case 'adminAiStatus':
      return await so.adminAiStatus(uid);
    case 'adminAnalytics':
      return await so.adminAnalytics(uid, Number(args.days) || 7, args.realtimeOnly === true);
    case 'adminAnalyticsConfig':
      return await so.adminAnalyticsConfig(uid, args);
    case 'adminAiRefine':
      return await so.adminAiRefine(uid, (args.draft && typeof args.draft === 'object' ? args.draft : {}) as Record<string, unknown>, s(args.instruction, 'instruction', 300));
    case 'adminAiItems': {
      const cat = typeof args.category === 'string' && args.category ? (args.category as CosmeticCategory) : null;
      const rar = typeof args.rarity === 'string' && args.rarity ? (args.rarity as Rarity) : null;
      return await so.adminAiItems(uid, s(args.prompt, 'prompt', 400), { category: cat, rarity: rar, count: Number(args.count) || 1, collection: typeof args.collection === 'string' ? args.collection.slice(0, 40) : null });
    }
    case 'adminAdjustCoins':
      await so.adminAdjustCoins(uid, s(args.uid, 'uid', 128), Number(args.amount), s(args.reason, 'reason', 300), typeof args.confirm === 'string' ? args.confirm : '');
      return { ok: true };
    case 'adminReports':
      return { rows: await so.adminReports(uid, args.status === 'resolved' ? 'resolved' : 'open') };
    case 'adminResolveReport':
      await so.adminResolveReport(uid, s(args.id, 'id', 80), s(args.resolution, 'resolution', 300));
      return { ok: true };
    case 'adminSuspicious':
      return { rows: await so.adminSuspicious(uid) };
    case 'adminModerate': {
      const action = s(args.action, 'action', 10) as 'flag' | 'clear' | 'hold' | 'release';
      if (!['flag', 'clear', 'hold', 'release'].includes(action)) fail('bad_action');
      await so.adminModerate(uid, s(args.uid, 'uid', 128), action, s(args.reason, 'reason', 300));
      return { ok: true };
    }
    case 'adminResult':
      return await so.adminResult(uid, s(args.contestId, 'contest', 80));
    case 'adminCatalog':
      return { rows: await so.adminCatalog(uid) };
    case 'adminCatalogSave':
      return await so.adminCatalogSave(uid, (args.item ?? {}) as Record<string, unknown>);
    case 'adminCatalogRevert':
      await so.adminCatalogRevert(uid, s(args.id, 'id', 48));
      return { ok: true };
    case 'adminCatalogImage':
      await so.adminCatalogImage(uid, s(args.id, 'id', 48), typeof args.dataUrl === 'string' ? args.dataUrl : '');
      return { ok: true };
    case 'adminSales': {
      const to = Number(args.to) || Date.now() + 1;
      const from = Number(args.from) || to - 30 * 86_400_000;
      return await so.adminSales(uid, from, to);
    }
    case 'catalog':
      return { rows: publicCatalog(await loadCatalog(eng.store)) };
    case 'adminAudit': {
      const o = (k: string, max: number) => (typeof args[k] === 'string' && args[k] ? String(args[k]).slice(0, max) : undefined);
      return { rows: await so.adminAudit(uid, { action: o('action', 40), admin: o('admin', 128), target: o('target', 128) }) };
    }
    case 'claimGuestProgress':
      return await so.claimGuestProgress(uid, {
        coins: Number(args.coins) || 0,
        xp: Number(args.xp) || 0,
        inventory: Array.isArray(args.inventory) ? (args.inventory as unknown[]).map(String).filter((x) => /^[a-z0-9_]{1,48}$/.test(x)).slice(0, 200) : [],
      });
    case 'adminGrantItem':
      await so.adminGrantItem(uid, s(args.uid, 'uid', 128), s(args.itemId, 'item', 48), s(args.reason, 'reason', 300));
      return { ok: true };
    case 'adminRevokeItem':
      await so.adminRevokeItem(uid, s(args.uid, 'uid', 128), s(args.itemId, 'item', 48), s(args.reason, 'reason', 300));
      return { ok: true };
    case 'adminCatalogBulk':
      return await so.adminCatalogBulk(
        uid,
        Array.isArray(args.ids) ? (args.ids as unknown[]).map(String).filter((x) => /^[a-z0-9_]{1,48}$/.test(x)) : [],
        s(args.mode, 'mode', 10),
        Number(args.value ?? 0),
        s(args.reason, 'reason', 300),
      );
    case 'adminBroadcast':
      return await so.adminBroadcast(uid, s(args.title, 'title', 60), s(args.body, 'body', 280), args.audience === 'active' ? 'active' : 'all', args.push === true);
    case 'adminBroadcasts':
      return { rows: await so.adminBroadcasts(uid) };
    case 'knockout': {
      const br = new Brackets(eng);
      await br.sweep().catch(() => 0);
      return await br.view(uid);
    }
    case 'knockoutJoin':
      return await new Brackets(eng).join(uid);
    case 'knockoutLeave':
      return await new Brackets(eng).leave(uid);
    case 'replayConfig':
      return { video: !!videoStorage() };
    case 'replayTimeline':
      return await saveTimeline(eng.store, uid, s(args.runToken, 'runToken', 80), args.timeline, args.durMs, eng.time());
    case 'replays':
      return await viewReplays(eng.store, uid, s(args.contestId, 'contestId', 80));
    case 'gameTops':
      return { games: await so.gameTops() };
    case 'gameRankSearch':
      return { rows: await so.gameRankSearch(s(args.gameId, 'gameId', 40), s(args.q, 'query', 24)) };
    case 'gameRanking':
      return await so.gameRanking(uid, s(args.gameId, 'gameId', 40), Number(args.page) || 0);
    case 'feed':
      return { rows: await so.feed(uid) };
    case 'crewInfo':
      return await new Crews(eng.store, () => eng.time()).info(uid, typeof args.id === 'string' ? s(args.id, 'id', 12) : null);
    case 'crewBoard':
      return { rows: await new Crews(eng.store, () => eng.time()).board() };
    case 'crewSearch':
      return { rows: await new Crews(eng.store, () => eng.time()).search(s(args.q, 'query', 24)) };
    case 'crewCreate':
      return await new Crews(eng.store, () => eng.time()).create(uid, { name: args.name, tag: args.tag, color: args.color, about: args.about, open: args.open });
    case 'crewJoin':
      return await new Crews(eng.store, () => eng.time()).join(uid, typeof args.id === 'string' ? s(args.id, 'id', 12) : null, typeof args.code === 'string' ? s(args.code, 'code', 6) : null);
    case 'crewLeave':
      return await new Crews(eng.store, () => eng.time()).leave(uid);
    case 'crewKick':
      return await new Crews(eng.store, () => eng.time()).leave(uid, s(args.uid, 'uid', 128));
    case 'crewUpdate':
      return await new Crews(eng.store, () => eng.time()).update(uid, { about: args.about, open: args.open, color: args.color, newCode: args.newCode });
    case 'referralInfo':
      return await referralInfo(eng.store, uid, eng.time());
    case 'redeemReferral':
      return await redeemReferral(eng.store, uid, s(args.code, 'code', 6).toUpperCase(), eng.time());
    case 'adminInsights':
      return await so.adminInsights(uid, Number(args.days) || 14);
    case 'adminResolveError':
      return await so.adminResolveError(uid, s(args.id, 'id', 40));
    case 'adminNotice':
      await so.adminNotice(uid, typeof args.text === 'string' ? args.text.trim().slice(0, 160) : '', args.level === 'warning' ? 'warning' : 'info', Number(args.hours) || 24);
      return { ok: true };
    default:
      return undefined;
  }
}
