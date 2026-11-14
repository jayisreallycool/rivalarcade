import type { Store } from './store';
import { fail, notify, P, post, putUser, type UserDoc } from './engine';
import { isoWeek } from '../progression';

/**
 * Crews (clans): up to MAX_MEMBERS players with a name, a 2–4 letter tag and a colour, and a
 * weekly crew leaderboard. Crew points for the week are the members' weekly results:
 * 3 per 1v1 win + 1 per match or cup run played.
 *
 *   crews/{id}          { id, name, nameLower, tag, color, owner, members, size, open, code, about,
 *                         createdAt, week, points, rankKey }
 *   crewNames/{lower}   { id }       (unique names)
 *   users/{uid}.crew    crew id
 *
 * rankKey = week number × 1,000,000 + points, so one single-field index ranks the current week
 * first (no composite index needed).
 */
export const MAX_MEMBERS = 20;
export const CREATE_COST = 2000;
const COLORS = ['#f59e0b', '#22d3ee', '#a855f7', '#ef4444', '#22c55e', '#ec4899', '#3b82f6', '#f97316'];
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

type CrewUser = UserDoc & { crew?: string | null };
export interface CrewDoc {
  id: string;
  name: string;
  nameLower: string;
  tag: string;
  color: string;
  owner: string;
  members: string[];
  size: number;
  open: boolean;
  code: string;
  about: string;
  createdAt: number;
  week: string;
  points: number;
  rankKey: number;
}

const weekNo = (wk: string) => {
  const [y, w] = wk.split('-W').map(Number);
  return y * 100 + w;
};
const rand = (n: number) => [...globalThis.crypto.getRandomValues(new Uint8Array(n))].map((b) => ALPHABET[b % ALPHABET.length]).join('');
const pointsOf = (u: UserDoc | null, wk: string) => (u?.weekly?.week === wk ? u.weekly.h2hWins * 3 + u.weekly.contests + u.weekly.cupRuns : 0);

export function cleanCrewInput(name: unknown, tag: unknown, color: unknown, about: unknown) {
  const n = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9 ]{1,18}[A-Za-z0-9]$/.test(n)) fail('bad_crew_name');
  const t = typeof tag === 'string' ? tag.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{2,4}$/.test(t)) fail('bad_crew_tag');
  const c = typeof color === 'string' && COLORS.includes(color) ? color : COLORS[0];
  const a = typeof about === 'string' ? about.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 120) : '';
  return { name: n, tag: t, color: c, about: a };
}

export class Crews {
  constructor(
    private store: Store,
    private now: () => number,
  ) {}

  async create(uid: string, input: { name: unknown; tag: unknown; color: unknown; about: unknown; open: unknown }) {
    const { name, tag, color, about } = cleanCrewInput(input.name, input.tag, input.color, input.about);
    const now = this.now();
    const id = rand(10);
    return this.store.run(async (tx) => {
      const [u0, taken] = await tx.getAll([P.user(uid), `crewNames/${name.toLowerCase()}`]);
      const u = u0 as CrewUser | null;
      if (!u?.username) fail('no_profile', 403);
      if (u!.banned) fail('account_suspended', 403);
      if (u!.crew) fail('already_in_crew', 409);
      if (taken) fail('crew_name_taken', 409);
      post(tx, u!, 'coins', -CREATE_COST, 'crew', id, now);
      u!.crew = id;
      putUser(tx, u!, now);
      const wk = isoWeek(now);
      const pts = pointsOf(u!, wk);
      const c: CrewDoc = { id, name, nameLower: name.toLowerCase(), tag, color, owner: uid, members: [uid], size: 1, open: input.open !== false, code: rand(6), about, createdAt: now, week: wk, points: pts, rankKey: weekNo(wk) * 1_000_000 + pts };
      tx.create(`crewNames/${c.nameLower}`, { id });
      tx.create(`crews/${id}`, c as unknown as Record<string, unknown>);
      return { id };
    });
  }

  /** Join an open crew, or any crew with its invite code. */
  async join(uid: string, crewId: string | null, code: string | null) {
    const now = this.now();
    let id = crewId;
    if (!id && code) {
      const hit = await this.store.query<CrewDoc>('crews', { where: [['code', '==', code.toUpperCase()]], limit: 1 });
      id = hit[0]?.id ?? fail('crew_not_found', 404);
    }
    if (!id || !/^[A-Z0-9]{10}$/.test(id)) fail('crew_not_found', 404);
    return this.store.run(async (tx) => {
      const [u0, c0] = await tx.getAll([P.user(uid), `crews/${id}`]);
      const u = u0 as CrewUser | null;
      const c = c0 as CrewDoc | null;
      if (!u?.username) fail('no_profile', 403);
      if (u!.banned) fail('account_suspended', 403);
      if (!c) fail('crew_not_found', 404);
      if (u!.crew === c!.id) return { id: c!.id };
      if (u!.crew) fail('already_in_crew', 409);
      if (!c!.open && code?.toUpperCase() !== c!.code) fail('crew_invite_only', 403);
      if (c!.members.length >= MAX_MEMBERS) fail('crew_full', 409);
      c!.members = [...c!.members, uid];
      c!.size = c!.members.length;
      u!.crew = c!.id;
      putUser(tx, u!, now);
      tx.set(`crews/${c!.id}`, c as unknown as Record<string, unknown>);
      notify(tx, c!.owner, { type: 'clan', title: `${u!.username} joined ${c!.name}`, body: `${c!.size}/${MAX_MEMBERS} members.` }, now, `crew_join_${c!.id}_${uid}`);
      return { id: c!.id };
    });
  }

  /** Leave (or, for the owner, kick `target`). The last member leaving closes the crew. */
  async leave(uid: string, target?: string) {
    const now = this.now();
    const who = target ?? uid;
    return this.store.run(async (tx) => {
      const [me0, u0] = await tx.getAll([P.user(uid), P.user(who)]);
      const me = me0 as CrewUser | null;
      const u = u0 as CrewUser | null;
      if (!me?.crew) fail('not_in_crew', 409);
      const c = await tx.get<CrewDoc>(`crews/${me!.crew}`);
      if (!c) fail('crew_not_found', 404);
      if (target && target !== uid && c!.owner !== uid) fail('forbidden', 403);
      if (!u || u.crew !== c!.id) fail('not_in_crew', 409);
      c!.members = c!.members.filter((m) => m !== who);
      c!.size = c!.members.length;
      u!.crew = null;
      putUser(tx, u!, now);
      if (!c!.members.length) {
        tx.del(`crews/${c!.id}`);
        tx.del(`crewNames/${c!.nameLower}`);
        return { closed: true };
      }
      if (c!.owner === who) c!.owner = c!.members[0];
      tx.set(`crews/${c!.id}`, c as unknown as Record<string, unknown>);
      if (target && target !== uid) notify(tx, who, { type: 'clan', title: `You were removed from ${c!.name}`, body: 'You can join or start another crew any time.' }, now, `crew_kick_${c!.id}_${who}`);
      return { closed: false };
    });
  }

  async update(uid: string, input: { about: unknown; open: unknown; color: unknown; newCode: unknown }) {
    const now = this.now();
    return this.store.run(async (tx) => {
      const me = (await tx.get<CrewUser>(P.user(uid))) ?? fail('no_profile', 403);
      if (!me.crew) fail('not_in_crew', 409);
      const c = (await tx.get<CrewDoc>(`crews/${me.crew}`)) ?? fail('crew_not_found', 404);
      if (c.owner !== uid) fail('forbidden', 403);
      if (typeof input.about === 'string') c.about = cleanCrewInput(c.name, c.tag, c.color, input.about).about;
      if (typeof input.open === 'boolean') c.open = input.open;
      if (typeof input.color === 'string' && COLORS.includes(input.color)) c.color = input.color;
      if (input.newCode === true) c.code = rand(6);
      tx.set(`crews/${c.id}`, c as unknown as Record<string, unknown>);
      void now;
      return { ok: true };
    });
  }

  /** A crew page: members with this week's points (refreshes the crew's leaderboard score). */
  async info(uid: string, crewId?: string | null) {
    const now = this.now();
    const me = await this.store.get<CrewUser>(P.user(uid));
    const id = crewId || me?.crew;
    if (!id) return { crew: null, mine: null };
    const c = await this.store.get<CrewDoc>(`crews/${id}`);
    if (!c) return { crew: null, mine: me?.crew ?? null };
    const wk = isoWeek(now);
    const users = await Promise.all(c.members.map((m) => this.store.get<UserDoc>(P.user(m))));
    const members = c.members
      .map((m, i) => {
        const u = users[i];
        if (!u?.username) return null;
        return { uid: m, username: u.username, avatar: u.avatar ?? null, rating: u.rating, points: pointsOf(u, wk), wins: u.weekly?.week === wk ? u.weekly.h2hWins : 0, owner: m === c.owner, online: now - (u.lastSeen ?? 0) < 5 * 60_000 };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.points - a.points || b.rating - a.rating);
    const points = members.reduce((a, m) => a + m.points, 0);
    if (c.week !== wk || c.points !== points) {
      await this.store
        .run(async (tx) => {
          const cur = await tx.get<CrewDoc>(`crews/${c.id}`);
          if (cur) tx.merge(`crews/${c.id}`, { week: wk, points, rankKey: weekNo(wk) * 1_000_000 + points });
        })
        .catch(() => {});
    }
    const mineId = me?.crew ?? null;
    const isMember = mineId === c.id;
    return {
      mine: mineId,
      crew: { id: c.id, name: c.name, tag: c.tag, color: c.color, about: c.about, open: c.open, size: c.members.length, max: MAX_MEMBERS, points, week: wk, owner: c.owner, code: isMember ? c.code : null, isOwner: c.owner === uid, isMember },
      members,
    };
  }

  /** This week's crew leaderboard (+ crews you can join). */
  async board() {
    const wk = isoWeek(this.now());
    const rows = (await this.store.query<CrewDoc>('crews', { orderBy: ['rankKey', 'desc'], limit: 50 })).map((r) => r.data);
    return rows.map((c) => ({ id: c.id, name: c.name, tag: c.tag, color: c.color, size: c.members.length, max: MAX_MEMBERS, open: c.open, points: c.week === wk ? c.points : 0 })).sort((a, b) => b.points - a.points);
  }

  async search(q: string) {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const rows = await this.store.query<CrewDoc>('crews', { where: [['nameLower', '>=', s], ['nameLower', '<=', s + '']], limit: 10 });
    const wk = isoWeek(this.now());
    return rows.map((r) => r.data).map((c) => ({ id: c.id, name: c.name, tag: c.tag, color: c.color, size: c.members.length, max: MAX_MEMBERS, open: c.open, points: c.week === wk ? c.points : 0 }));
  }
}
