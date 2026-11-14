import type { Store } from './store';
import { fail, notify, P, post, putUser, type Engine, type UserDoc } from './engine';
import { GAME_NAMES } from '../game-types';

/**
 * Knockout: free 8-player single-elimination brackets.
 *
 * Players enter a queue; when 8 have joined the bracket starts. Each round is a private 1v1
 * (same secret seed for both, ROUND_HOURS to play). Winners advance; a tie or a no-show goes to
 * the higher seed (better rating). Round 1 → quarter-finals, then semis, then the final.
 * Prizes: champion CHAMPION_RC, runner-up RUNNER_UP_RC, semi-finalists SEMI_RC.
 *
 *   brackets/{id}  { id, gameId, status: 'filling'|'running'|'done', size, players: [{uid, username, rating, devices}],
 *                    rounds: [[{ a, b, contestId, winner }]], round, createdAt, startedAt, champion }
 *
 * Advancing happens in `sweepBrackets` (after match submissions and from the cron sweep).
 */
export const SIZE = 8;
export const ROUND_HOURS = 8;
export const CHAMPION_RC = 3000;
export const RUNNER_UP_RC = 1000;
export const SEMI_RC = 300;
const GAMES = Object.keys(GAME_NAMES);
const ROUND_NAMES = ['Quarter-final', 'Semi-final', 'Final'];

interface Seat {
  uid: string;
  username: string;
  rating: number;
  devices: string[];
}
interface Pairing {
  a: string;
  b: string;
  contestId: string;
  winner: string | null;
}
export interface BracketDoc {
  id: string;
  gameId: string;
  status: 'filling' | 'running' | 'done';
  size: number;
  players: Seat[];
  rounds: Pairing[][];
  round: number;
  createdAt: number;
  startedAt: number | null;
  champion: string | null;
}
type BUser = UserDoc & { bracket?: string | null };

const pick = <T,>(a: T[]) => a[globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % a.length];
const seedOrder = (players: Seat[]) => [...players].sort((x, y) => y.rating - x.rating); // seed 1 = best rating
/** Standard 8-player seeding: 1v8, 4v5, 3v6, 2v7 (top seeds meet as late as possible). */
const FIRST_ROUND = [
  [0, 7],
  [3, 4],
  [2, 5],
  [1, 6],
];

export class Brackets {
  constructor(private eng: Engine) {}
  private get store(): Store {
    return this.eng.store;
  }
  private get now() {
    return this.eng.time();
  }

  /** Join the next knockout (one at a time). Starts the bracket when it fills. */
  async join(uid: string) {
    const now = this.now;
    const filling = (await this.store.query<BracketDoc>('brackets', { where: [['status', '==', 'filling']], limit: 5 })).map((r) => r.data);
    return this.store.run(async (tx) => {
      const u = (await tx.get<BUser>(P.user(uid))) ?? fail('no_profile', 403);
      if (!u.username) fail('no_profile', 403);
      if (u.banned) fail('account_suspended', 403);
      if (u.bracket) {
        const cur = await tx.get<BracketDoc>(`brackets/${u.bracket}`);
        // Still in it: waiting to start, or alive in the current round. Knocked-out players may join another.
        const alive = cur && (cur.status === 'filling' || (cur.status === 'running' && (cur.rounds[cur.round] ?? []).some((m) => m.a === uid || m.b === uid)));
        if (alive) fail('already_in_knockout', 409);
      }
      const open = filling.sort((a, b) => a.createdAt - b.createdAt).find((b) => b.players.length < SIZE && !b.players.some((p) => p.uid === uid || p.devices.some((d) => u.devices.includes(d))));
      let b: BracketDoc | null = open ? await tx.get<BracketDoc>(`brackets/${open.id}`) : null;
      if (b && (b.status !== 'filling' || b.players.length >= SIZE)) b = null;
      const fresh = !b;
      if (!b) b = { id: globalThis.crypto.randomUUID(), gameId: pick(GAMES), status: 'filling', size: SIZE, players: [], rounds: [], round: 0, createdAt: now, startedAt: null, champion: null };
      // When this player fills the bracket, every other player is read now (all reads before writes).
      const others = b.players.length + 1 === SIZE ? ((await tx.getAll<BUser>(b.players.map((p) => P.user(p.uid)))) as (BUser | null)[]) : [];
      b.players = [...b.players, { uid, username: u.username!, rating: u.rating, devices: u.devices.slice(0, 5) }];
      u.bracket = b.id;
      if (b.players.length < SIZE) {
        putUser(tx, u, now);
        if (fresh) tx.create(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
        else tx.set(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
        return { id: b.id, started: false, players: b.players.length };
      }
      // Full: seed and open the quarter-finals.
      const users = new Map<string, BUser>([[uid, u]]);
      others.forEach((x) => x && users.set(x.uid, x));
      const seeded = seedOrder(b.players);
      b.players = seeded;
      b.status = 'running';
      b.startedAt = now;
      b.round = 0;
      b.rounds = [FIRST_ROUND.map(([i, j]) => this.pair(tx, users, b!, seeded[i].uid, seeded[j].uid, 0, now))];
      for (const p of seeded) if (!users.get(p.uid)) fail('try_again', 503);
      // pairDuel wrote every user; the joiner's bracket field is on `u` (same object) so it's saved too.
      if (fresh) tx.create(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
      else tx.set(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
      for (const p of seeded) notify(tx, p.uid, { type: 'bracket', title: 'Your knockout has started', body: `${GAME_NAMES[b.gameId as keyof typeof GAME_NAMES]} · Quarter-final · ${ROUND_HOURS}h to play`, ref: b.id, push: true }, now, `br_${b.id}_r0_${p.uid}`);
      return { id: b.id, started: true, players: SIZE };
    });
  }

  private pair(tx: Parameters<Parameters<Store['run']>[0]>[0], users: Map<string, BUser>, b: BracketDoc, a: string, c: string, round: number, now: number): Pairing {
    const ua = users.get(a);
    const ub = users.get(c);
    if (!ua || !ub) fail('try_again', 503);
    const contestId = this.eng.pairDuel(tx, ua!, ub!, b.gameId, ROUND_HOURS, `Knockout · ${ROUND_NAMES[round]}`, b.id, now);
    return { a, b: c, contestId, winner: null };
  }

  /** Leave a bracket that hasn't started. */
  async leave(uid: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = (await tx.get<BUser>(P.user(uid))) ?? fail('no_profile', 403);
      if (!u.bracket) fail('not_in_knockout', 409);
      const b = await tx.get<BracketDoc>(`brackets/${u.bracket}`);
      if (b && b.status !== 'filling') fail('knockout_started', 409);
      u.bracket = null;
      putUser(tx, u, now);
      if (b) {
        b.players = b.players.filter((p) => p.uid !== uid);
        if (b.players.length) tx.set(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
        else tx.del(`brackets/${b.id}`);
      }
      return { ok: true };
    });
  }

  /** The player's current (or last) bracket with names and match states, plus queue size. */
  async view(uid: string) {
    const u = await this.store.get<BUser>(P.user(uid));
    const b = u?.bracket ? await this.store.get<BracketDoc>(`brackets/${u.bracket}`) : null;
    const queue = (await this.store.query<BracketDoc>('brackets', { where: [['status', '==', 'filling']], limit: 5 })).map((r) => r.data).reduce((m, x) => Math.max(m, x.players.length), 0);
    if (!b) return { bracket: null, queue };
    const names = new Map(b.players.map((p, i) => [p.uid, { username: p.username, seed: i + 1, rating: p.rating }]));
    const contests = await Promise.all(b.rounds.flat().map((m) => this.store.get<{ status: string; closesAt: number }>(P.contest(m.contestId))));
    const entries = await Promise.all(b.rounds.flat().map((m) => this.store.get<{ startedAt: number | null; score: number | null }>(`contests/${m.contestId}/entries/${uid}`)));
    let k = 0;
    const rounds = b.rounds.map((r) =>
      r.map((m) => {
        const c = contests[k];
        const e = entries[k++];
        const mine = m.a === uid || m.b === uid;
        return { a: { uid: m.a, ...names.get(m.a) }, b: { uid: m.b, ...names.get(m.b) }, contestId: m.contestId, winner: m.winner, closesAt: c?.closesAt ?? null, mine, canPlay: mine && !m.winner && !!c && c.status !== 'settled' && c.status !== 'cancelled' && !e?.startedAt, played: mine && !!e?.startedAt };
      }),
    );
    return { queue, bracket: { id: b.id, gameId: b.gameId, status: b.status, size: b.size, joined: b.players.length, round: b.round, rounds, champion: b.champion ? names.get(b.champion)?.username ?? null : null, players: b.players.map((p) => p.username) } };
  }

  /** Advance every running bracket whose current round has finished. Returns how many moved on. */
  async sweep() {
    const running = (await this.store.query<BracketDoc>('brackets', { where: [['status', '==', 'running']], limit: 50 })).map((r) => r.data);
    let moved = 0;
    for (const b0 of running) {
      const round = b0.rounds[b0.round] ?? [];
      const results = await Promise.all(round.map((m) => this.store.get<{ standings: { uid: string; rank: number | null; score: number | null }[] }>(`results/${m.contestId}`)));
      if (results.some((r) => !r)) continue; // round still being played
      const ok = await this.store
        .run(async (tx) => {
          const b = await tx.get<BracketDoc>(`brackets/${b0.id}`);
          if (!b || b.status !== 'running' || b.round !== b0.round) return false;
          const seedOf = (id: string) => b.players.findIndex((p) => p.uid === id);
          const cur = b.rounds[b.round];
          cur.forEach((m, i) => {
            const st = results[i]!.standings;
            const top = st.filter((x) => x.rank === 1 && (x.score ?? 0) > 0);
            m.winner = top.length === 1 ? top[0].uid : seedOf(m.a) <= seedOf(m.b) ? m.a : m.b; // tie / no-show → higher seed
          });
          const winners = cur.map((m) => m.winner!);
          const now = this.now;
          if (winners.length === 1) {
            // Final played: pay out and close.
            const final = cur[0];
            const runnerUp = final.winner === final.a ? final.b : final.a;
            const semis = (b.rounds[1] ?? []).map((m) => (m.winner === m.a ? m.b : m.a));
            const ids = [final.winner!, runnerUp, ...semis];
            const users = (await tx.getAll<BUser>(ids.map((id) => P.user(id)))) as (BUser | null)[];
            const prize = [CHAMPION_RC, RUNNER_UP_RC, SEMI_RC, SEMI_RC];
            users.forEach((u, i) => {
              if (!u) return;
              post(tx, u, 'coins', prize[i], 'knockout', `${b.id}:${i}`, now);
              if (i === 0) u.crowns += 3;
              putUser(tx, u, now);
              notify(tx, u.uid, { type: 'bracket', title: i === 0 ? 'Knockout champion! 🏆' : i === 1 ? 'Knockout runner-up 🥈' : 'Knockout semi-finalist', body: `+${prize[i].toLocaleString('en-US')} RC${i === 0 ? ' · +3 crowns' : ''}`, ref: b.id, push: true }, now, `br_${b.id}_done_${u.uid}`);
            });
            b.status = 'done';
            b.champion = final.winner;
            tx.set(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
            return true;
          }
          // Next round: winners in bracket order.
          const users = new Map<string, BUser>();
          const loaded = (await tx.getAll<BUser>(winners.map((id) => P.user(id)))) as (BUser | null)[];
          loaded.forEach((u) => u && users.set(u.uid, u));
          const next: Pairing[] = [];
          for (let i = 0; i < winners.length; i += 2) next.push(this.pair(tx, users, b, winners[i], winners[i + 1], b.round + 1, now));
          b.rounds = [...b.rounds, next];
          b.round += 1;
          tx.set(`brackets/${b.id}`, b as unknown as Record<string, unknown>);
          const losers = cur.map((m) => (m.winner === m.a ? m.b : m.a));
          for (const id of winners) notify(tx, id, { type: 'bracket', title: `Through to the ${ROUND_NAMES[b.round].toLowerCase()}!`, body: `${ROUND_HOURS}h to play your next match.`, ref: b.id, push: true }, now, `br_${b.id}_r${b.round}_${id}`);
          for (const id of losers) notify(tx, id, { type: 'bracket', title: 'Knocked out', body: 'Good run. Join another knockout from Leagues.', ref: b.id }, now, `br_${b.id}_out_${id}`);
          return true;
        })
        .catch((e) => {
          console.warn('[brackets]', (e as Error).message);
          return false;
        });
      if (ok) moved++;
    }
    return moved;
  }
}
