import type { Store } from './store';
import { fail, notify, post, putUser, type UserDoc } from './engine';

/**
 * Invite a friend.
 *
 * Every player has a short code (rivalarcade.app/?ref=CODE). A brand-new player who signs up
 * through it gets WELCOME_RC straight away. Once they've played QUALIFY_GAMES games, the
 * inviter gets INVITER_RC plus the invite-only "Rival Link" banner (both players get the
 * banner), and five qualified invites unlock the "Ally Aegis" shield.
 *
 * Anti-abuse: codes only work on accounts less than 7 days old, once per account, never from
 * a device the inviter has used, and an inviter earns coins for at most MONTHLY_CAP friends a
 * month (items still unlock). Phone verification already makes each account one real number.
 *
 *   refcodes/{CODE}     { uid }
 *   referrals/{newUid}  { by, uid, username, at, games, status: 'pending' | 'rewarded', paidAt }
 */
export const WELCOME_RC = 500;
export const INVITER_RC = 1000;
export const QUALIFY_GAMES = 3;
export const MONTHLY_CAP = 20;
export const LINK_ITEM = 'banner_rival_link';
export const ALLY_ITEM = 'back_ally_aegis';
export const ALLY_AT = 5;
const NEW_ACCOUNT_MS = 7 * 86_400_000;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const validCode = (c: unknown): c is string => typeof c === 'string' && /^[A-HJ-KM-NP-Z2-9]{6}$/.test(c);

type RefUser = UserDoc & { refCode?: string; referredBy?: string; refCount?: number; refMonth?: { month: string; n: number } };
interface ReferralDoc {
  by: string;
  uid: string;
  username: string;
  at: number;
  games: number;
  status: 'pending' | 'rewarded';
  paidAt: number | null;
}

function newCode() {
  const a = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return [...a].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** The player's code (created on first use), their invites and what they've earned. */
export async function referralInfo(store: Store, uid: string, now: number) {
  let code = (await store.get<RefUser>(`users/${uid}`))?.refCode;
  for (let i = 0; !code && i < 5; i++) {
    const c = newCode();
    code = await store
      .run(async (tx) => {
        const u = (await tx.get<RefUser>(`users/${uid}`)) ?? fail('no_profile', 403);
        if (!u.username) fail('no_profile', 403);
        if (u.refCode) return u.refCode;
        if (await tx.get(`refcodes/${c}`)) return undefined; // taken: try another
        tx.create(`refcodes/${c}`, { uid });
        u.refCode = c;
        putUser(tx, u, now);
        return c;
      })
      .catch((e) => {
        if (/already exists|ALREADY_EXISTS/i.test(String((e as Error).message))) return undefined;
        throw e;
      });
  }
  if (!code) fail('try_again', 503);
  const u = (await store.get<RefUser>(`users/${uid}`))!;
  const rows = (await store.query<ReferralDoc>('referrals', { where: [['by', '==', uid]], limit: 60 })).map((r) => r.data).sort((a, b) => b.at - a.at);
  return {
    code,
    invited: rows.length,
    rewarded: u.refCount ?? 0,
    friends: rows.slice(0, 30).map((r) => ({ username: r.username, status: r.status, games: Math.min(r.games, QUALIFY_GAMES), at: r.at })),
    referredBy: u.referredBy ? true : false,
    canRedeem: !u.referredBy && now - (u.createdAt ?? 0) < NEW_ACCOUNT_MS,
    rules: { welcome: WELCOME_RC, inviter: INVITER_RC, games: QUALIFY_GAMES, allyAt: ALLY_AT, linkItem: LINK_ITEM, allyItem: ALLY_ITEM },
  };
}

/** A new player enters a friend's code (done automatically after signing up through a link). */
export async function redeemReferral(store: Store, uid: string, code: string, now: number) {
  if (!validCode(code)) fail('bad_code');
  return store.run(async (tx) => {
    const [u0, ref] = await tx.getAll<RefUser | { uid: string }>([`users/${uid}`, `refcodes/${code}`]);
    const u = u0 as RefUser | null;
    if (!u?.username) fail('no_profile', 403);
    if (u!.banned) fail('account_suspended', 403);
    if (!ref) fail('bad_code', 404);
    const by = (ref as { uid: string }).uid;
    if (by === uid) fail('own_code', 409);
    if (u!.referredBy) fail('already_referred', 409);
    if (now - (u!.createdAt ?? 0) > NEW_ACCOUNT_MS) fail('too_late', 409);
    const r = await tx.get<RefUser>(`users/${by}`);
    if (!r?.username || r.banned) fail('bad_code', 404);
    if (r!.devices.some((d) => u!.devices.includes(d))) fail('same_device', 403);
    // (all reads done)
    u!.referredBy = by;
    post(tx, u!, 'coins', WELCOME_RC, 'referral_welcome', by, now);
    putUser(tx, u!, now);
    tx.create(`referrals/${uid}`, { by, uid, username: u!.username!, at: now, games: 0, status: 'pending', paidAt: null } satisfies ReferralDoc as unknown as Record<string, unknown>);
    notify(tx, by, { type: 'referral', title: `${u!.username} joined with your invite`, body: `When they’ve played ${QUALIFY_GAMES} games you get ${INVITER_RC.toLocaleString('en-US')} RC + the Rival Link banner.`, push: true }, now, `ref_join_${uid}`);
    return { coins: WELCOME_RC, inviter: r!.username };
  });
}

/** After each game a referred player finishes: count it, and reward the inviter at QUALIFY_GAMES. */
export async function referralProgress(store: Store, uid: string, now: number) {
  try {
    const peek = await store.get<ReferralDoc>(`referrals/${uid}`);
    if (!peek || peek.status !== 'pending') return null;
    return await store.run(async (tx) => {
      const [d0, u0, r0] = await tx.getAll([`referrals/${uid}`, `users/${uid}`, `users/${peek.by}`]);
      const d = d0 as ReferralDoc | null;
      const u = u0 as RefUser | null;
      const r = r0 as RefUser | null;
      if (!d || d.status !== 'pending' || !u) return null;
      d.games += 1;
      if (d.games < QUALIFY_GAMES || !r || r.banned) {
        tx.set(`referrals/${uid}`, d as unknown as Record<string, unknown>);
        return { games: d.games, rewarded: false };
      }
      const month = new Date(now).toISOString().slice(0, 7);
      const m = r.refMonth?.month === month ? r.refMonth : { month, n: 0 };
      const coins = m.n < MONTHLY_CAP ? INVITER_RC : 0;
      if (coins) post(tx, r, 'coins', coins, 'referral', uid, now);
      r.refMonth = { month, n: m.n + 1 };
      r.refCount = (r.refCount ?? 0) + 1;
      const got: string[] = [];
      if (!r.inventory.includes(LINK_ITEM)) {
        r.inventory.push(LINK_ITEM);
        got.push('Rival Link banner');
      }
      if (r.refCount >= ALLY_AT && !r.inventory.includes(ALLY_ITEM)) {
        r.inventory.push(ALLY_ITEM);
        got.push('Ally Aegis back item');
      }
      if (!u.inventory.includes(LINK_ITEM)) u.inventory.push(LINK_ITEM);
      putUser(tx, r, now);
      putUser(tx, u, now);
      tx.set(`referrals/${uid}`, { ...d, status: 'rewarded', paidAt: now } as unknown as Record<string, unknown>);
      const reward = [coins ? `+${coins.toLocaleString('en-US')} RC` : '', ...got].filter(Boolean).join(' · ') || 'Thanks for inviting!';
      notify(tx, peek.by, { type: 'referral', title: `${u.username} is a real rival now 🎉`, body: reward, push: true }, now, `ref_paid_${uid}`);
      notify(tx, uid, { type: 'referral', title: 'You unlocked the Rival Link banner', body: 'A thank-you for joining through a friend. Find it in your wardrobe.' }, now, `ref_link_${uid}`);
      return { games: d.games, rewarded: true, coins };
    });
  } catch (e) {
    console.warn('[referrals]', (e as Error).message);
    return null;
  }
}
