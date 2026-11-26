/**
 * RivalArcade game server: accounts, wallets, matchmaking, anti-cheat, settlement, rewards and
 * cash. Runs only on the server (Next.js route handlers) with admin access to the store; the
 * client can never write data directly. Every balance change is a ledger entry written in the
 * same transaction as the balance, with a deterministic id so a retried request can't pay twice.
 */
import type { AvatarConfig } from '../avatar-types';
import { COSMETICS_CATALOG } from '../cosmetics-catalog';
import { itemsOn } from '../avatar-slots';
import { SEASON_TIERS } from '../season';
import { questsForDay } from '../quests';
import { ECONOMY, loginReward, practiceReward } from '../economy';
import { BOOST_MAX_MS, SPIN_COOLDOWN_MS, SPIN_SEGMENTS, SPIN_TOTAL_WEIGHT, boostLeft, pickSegment, type BoostKind } from '../spin';
import { mergeItem, type CatalogDoc } from './catalog';
import { GAME_NAMES } from '../game-types';
import { FIRST_BONUS_PCT, LIMITS, packById } from '../coin-packs';
import { START_RATING, elo, levelFor, rankFor, rankSeasonOf, seasonReset } from '../rivalrank';
import { ACHIEVEMENTS, freshWeekly, isoWeek, weeklyFor, weeklyProgress, type WeeklyStats } from '../progression';
import type { Data, Row, Store, Tx } from './store';

// ============================================================================ config

export const CONFIG = {
  /** States where paid skill contests are commonly restricted. Have counsel confirm before launch. */
  blockedRegions: (process.env.CASH_BLOCKED_REGIONS ?? 'US-AZ,US-AR,US-CT,US-DE,US-LA,US-MT,US-SC,US-SD,US-TN').split(',').map((s) => s.trim()).filter(Boolean),
  allowedCountries: ['US'],
  minCashAge: 18,
  minAge: 13,
  rakeBps: 1000, // 10% service fee on paid pots
  maxDailyDepositCents: 50_000,
  maxAccountsPerDevice: 2,
  practiceCoinCapDaily: ECONOMY.practice.dailyCap,
  signupCoins: ECONOMY.signupBonus,
  vipCost: ECONOMY.vipCost,
  minWithdrawalCents: 500,
  /** Rival Coins are never staked: every coin contest is free to enter and pays from the house. */
  coinEntries: [0],
  cashEntries: [100, 200, 500, 1000, 2000],
  contestHours: 24,
};

export interface GameRule {
  timed: boolean;
  roundSeconds: number;
  maxScore: number;
  maxPointsPerSec: number;
  maxDurationS: number;
  baseline: number;
}
/** Per-game limits used to reject impossible scores. Timed games run 60s. */
export const GAME_RULES: Record<string, GameRule> = {
  'dunk-rush': { timed: true, roundSeconds: 60, maxScore: 700, maxPointsPerSec: 12, maxDurationS: 600, baseline: 40 },
  'neon-dash': { timed: false, roundSeconds: 60, maxScore: 650, maxPointsPerSec: 12, maxDurationS: 600, baseline: 70 },
  'cyber-reflex': { timed: true, roundSeconds: 60, maxScore: 900, maxPointsPerSec: 16, maxDurationS: 600, baseline: 90 },
  // Ends on the clock (2 min + time gems) or when you run out of moves, so it isn't strictly timed.
  'gem-surge': { timed: false, roundSeconds: 0, maxScore: 6000, maxPointsPerSec: 40, maxDurationS: 900, baseline: 300 },
  'brick-blitz': { timed: false, roundSeconds: 0, maxScore: 7000, maxPointsPerSec: 11, maxDurationS: 3600, baseline: 220 },
  'canopy-swing': { timed: false, roundSeconds: 0, maxScore: 30000, maxPointsPerSec: 32, maxDurationS: 3600, baseline: 150 },
  // 3 rounds × 45 s, ends early on a knockout.
  'fight-night': { timed: false, roundSeconds: 0, maxScore: 900, maxPointsPerSec: 9, maxDurationS: 900, baseline: 60 },
  'sky-stack': { timed: false, roundSeconds: 0, maxScore: 1800, maxPointsPerSec: 7, maxDurationS: 1800, baseline: 30 },
  'axe-spin': { timed: false, roundSeconds: 0, maxScore: 3200, maxPointsPerSec: 10, maxDurationS: 1800, baseline: 30 },
  'beat-tiles': { timed: false, roundSeconds: 0, maxScore: 7000, maxPointsPerSec: 18, maxDurationS: 1800, baseline: 90 },
  'slice-storm': { timed: false, roundSeconds: 0, maxScore: 6000, maxPointsPerSec: 16, maxDurationS: 1800, baseline: 60 },
  'prism-hop': { timed: false, roundSeconds: 0, maxScore: 2500, maxPointsPerSec: 7, maxDurationS: 1800, baseline: 12 },
  // Ladder of 60 s fights, ends when you lose one.
  'street-clash': { timed: false, roundSeconds: 0, maxScore: 60000, maxPointsPerSec: 8, maxDurationS: 3600, baseline: 45 },
  // Waves of 10 ducks, ends when you miss a wave's quota.
  'duck-blast': { timed: false, roundSeconds: 0, maxScore: 2500, maxPointsPerSec: 6, maxDurationS: 1200, baseline: 45 },
  // Side-scrolling missions with battle screens and a ×2 HIGH ROAD, ends when your hearts run out.
  'gunner-rush': { timed: false, roundSeconds: 0, maxScore: 30000, maxPointsPerSec: 18, maxDurationS: 3600, baseline: 60 },
  // Exactly 10 frames.
  'strike-bowling': { timed: false, roundSeconds: 0, maxScore: 400, maxPointsPerSec: 5, maxDurationS: 900, baseline: 90 },
  // Rounds of 5 kicks, ends when you miss a round's quota.
  'penalty-kick': { timed: false, roundSeconds: 0, maxScore: 1500, maxPointsPerSec: 4, maxDurationS: 1200, baseline: 25 },
};

export interface CupTemplate {
  id: string;
  gameId: string;
  title: string;
  badge: string;
  description: string;
  entry: number;
  size: number;
  hours: number;
  prizeItem?: string;
  /** Coin pool for free cups (paid cups pay out the entry pot). */
  freePool: number;
}
export const CUPS: CupTemplate[] = [
  { id: 'neon-gp', gameId: 'neon-dash', title: 'Neon Dash Grand Prix', badge: 'Daily Cup', description: 'Best run on the cup seed takes 1st and the Phoenix Crimson Flare trail.', entry: 0, size: 64, hours: 6, prizeItem: 'trail_crimson_burn', freePool: ECONOMY.cupPool },
  { id: 'dunk-shootout', gameId: 'dunk-rush', title: 'Sub-Zero 3-Point Shootout', badge: 'Pro Bracket', description: 'Moving-hoop swish frenzy. The champion takes Aureus Court Cleats.', entry: 0, size: 32, hours: 12, prizeItem: 'shoes_gold_cleats', freePool: ECONOMY.cupPool },
  { id: 'reflex-major', gameId: 'cyber-reflex', title: 'Matrix Reflex Championship', badge: 'Weekly Major', description: 'Same targets for the whole field. Fastest hands win.', entry: 0, size: 64, hours: 24, prizeItem: 'eyewear_speed_shades', freePool: ECONOMY.cupPool },
  { id: 'gem-flash', gameId: 'gem-surge', title: 'Gem Surge Flash Cup', badge: 'Flash', description: 'A short sprint cup on one shared board.', entry: 0, size: 32, hours: 3, prizeItem: 'shirt_retro_tracksuit', freePool: ECONOMY.cupPool },
  { id: 'canopy-classic', gameId: 'canopy-swing', title: 'Canopy Swing Classic', badge: 'New Game Cup', description: 'Same jungle for everyone. Swing the furthest to take the Jade Spirit Blade.', entry: 0, size: 32, hours: 8, prizeItem: 'back_jade_blade', freePool: ECONOMY.cupPool },
];
const CUP_BPS = [3500, 2200, 1500, 1000, 800, 600, 400];

const QUEST_METRIC: Record<string, string> = {
  'neon-score': 'neon-dash:score:max',
  'neon-distance': 'neon-dash:distance:max',
  'dunk-baskets': 'dunk-rush:baskets:sum',
  'dunk-streak': 'dunk-rush:maxCombo:max',
  'reflex-combo': 'cyber-reflex:maxCombo:max',
  'gem-cascade': 'gem-surge:maxCombo:max',
  'gem-score': 'gem-surge:score:max',
  'swing-vines': 'canopy-swing:vines:max',
  'swing-fire': 'canopy-swing:vines:max',
  'duel-wins': 'h2hWins',
  'play-three': 'runs',
  'tourney-run': 'cupRuns',
};

// ============================================================================ types

export class AppError extends Error {
  constructor(public code: string, public status = 400) {
    super(code);
  }
}
export const fail = (code: string, status = 400): never => {
  throw new AppError(code, status);
};

export type Currency = 'coins' | 'usd';
export type ContestKind = 'h2h' | 'arena' | 'cup';

export interface Daily {
  day: string;
  runs: number;
  h2hWins: number;
  cupRuns: number;
  practiceCoins: number;
  stat: Record<string, number>;
  claimed: string[];
  /** RC earned from rewards today (counts toward ECONOMY.dailyCap). */
  earned?: number;
  /** Rewarded matches against each opponent today. */
  vs?: Record<string, number>;
  /** Rejected or under-review runs today. */
  rejects?: number;
  /** Rating at the start of the day (for rapid-climb detection). */
  ratingStart?: number;
}

export interface UserDoc {
  uid: string;
  phone: string;
  email: string | null;
  username: string | null;
  usernameLower: string | null;
  dob: string | null;
  avatar: AvatarConfig | null;
  coins: number;
  cashCents: number;
  inventory: string[];
  rating: number;
  crowns: number;
  xp: number;
  wins: number;
  losses: number;
  matches: number;
  streak: number;
  bestStreak: number;
  cupsWon: number;
  highScores: Record<string, number>;
  isVip: boolean;
  seasonClaims: { free: number[]; vip: number[] };
  kycStatus: 'none' | 'pending' | 'verified' | 'rejected';
  kycDob: string | null;
  stripeCustomerId: string | null;
  stripeAccountId: string | null;
  payoutsEnabled: boolean;
  depositLimitCents: number | null;
  selfExcludedUntil: number | null;
  banned: boolean;
  banReason: string | null;
  /** Timed suspension: lifts itself at this time (null = until restored). */
  banUntil?: number | null;
  riskFlags: string[];
  devices: string[];
  lastRegion: string | null;
  lineType: string | null;
  daily: Daily;
  /** Lifetime RC earned / spent (undefined until migrated from the ledger). */
  rcEarned?: number;
  rcSpent?: number;
  weekly?: WeeklyStats;
  login?: { last: string; streak: number };
  achievements?: string[];
  /** When each achievement was claimed. */
  achievementsAt?: Record<string, number>;
  // RivalRank
  ratedMatches?: number;
  peakRating?: number;
  rankSeason?: string;
  rankSeasons?: { season: string; rating: number; peak: number }[];
  rankHistory?: { at: number; rating: number }[];
  /** Per-game Elo (1v1s in that game only). */
  gameRatings?: Record<string, number>;
  /** Wins this ISO week / month (for weekly & monthly boards). */
  period?: { wk: string; wkWins: number; mo: string; moWins: number };
  settings?: { publicProfile: boolean; showActivity: boolean; reminders?: boolean };
  friendsCount?: number;
  role?: 'admin';
  /** Has any risk flag (indexable for the moderation queue). */
  flagged?: boolean;
  /** Moderator hold: hidden from leaderboards until cleared. */
  hold?: boolean;
  phoneChangedAt?: number;
  lastSeen?: number;
  /** Lucky Spin: when the next free spin unlocks, and a pending free respin. */
  spin?: { nextAt: number; free?: boolean; total: number };
  /** Timed power-ups from the spinner: when each one ends. */
  boosts?: Partial<Record<BoostKind, number>>;
  /** Real-money coin pack purchases in the last 30 days (spending limits) + first-purchase bonus used. */
  coinBuys?: { at: number; cents: number }[];
  packBonusUsed?: boolean;
  /** Crew (clan) id — lib/server/crews.ts. */
  crew?: string | null;
  /** Welcome tour: the one-time starter bonus after the first finished game. */
  starterClaimed?: boolean;
  /** Streak Shield charges: a 1v1 loss uses one instead of resetting the win streak. */
  shields?: number;
  /** Guest progress moved onto this account (once). */
  guestClaimed?: { at: number; coins: number; items: string[]; xp: number };
  rate: Record<string, number[]>;
  deposits: { at: number; cents: number }[];
  createdAt: number;
  updatedAt: number;
}

export interface RoomDoc {
  code: string;
  host: string;
  gameId: string;
  size: number;
  private: boolean;
  status: 'lobby' | 'playing';
  startAt: number | null;
  contestId: string | null;
  rematch: string | null;
  invited?: string[];
  createdAt: number;
  closesAt: number;
  players: { uid: string; username: string; avatar: AvatarConfig | null; ready: boolean }[];
}

/** Games played as real-time 1v1s only (both players live at once) — never async, never vs bots. */
export const LIVE_VERSUS_GAMES = ['street-clash'];

/** Live 1v1 matchmaking queue entry (vsq/{uid}). */
interface VsQueueDoc {
  uid: string;
  gameId: string;
  at: number;
  room: string | null;
  devices: string[];
  rating: number;
}

/** 6-character room code without look-alike characters. */
function roomCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

export interface ContestDoc {
  id: string;
  kind: ContestKind;
  gameId: string;
  currency: Currency;
  entry: number;
  size: number;
  rakeBps: number;
  payoutBps: number[];
  status: 'open' | 'full' | 'settled' | 'cancelled';
  /** Matchmaking pool key while joinable (null once full/closed). */
  openKey: string | null;
  /** closesAt while unsettled (for the settle-due query). */
  activeCloses: number | null;
  title: string | null;
  badge: string | null;
  description: string | null;
  templateId: string | null;
  prizeItem: string | null;
  freePool: number;
  startsAt: number;
  closesAt: number;
  createdAt: number;
  settledAt: number | null;
  count: number;
  players: string[];
  devices: string[];
  /** Friend challenge: the one player allowed to join (never in public matchmaking). */
  invite?: string | null;
  challenger?: string | null;
  /** Live room that started this contest (synchronized start). */
  live?: string | null;
  /** Rating of the player who opened it (Quick Match pairs players of similar skill). */
  hostRating?: number;
  hostName?: string;
  /** Knockout bracket this 1v1 belongs to (lib/server/brackets.ts). */
  bracket?: string | null;
}

export interface EntryDoc {
  uid: string;
  username: string;
  avatar: AvatarConfig | null;
  joinedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  score: number | null;
  flagged: string | null;
  rank: number | null;
  payout: number;
  ratingDelta: number;
  runToken: string | null;
}

export interface MatchDoc {
  id: string;
  contestId: string | null;
  kind: ContestKind | 'practice';
  gameId: string;
  currency: Currency;
  entry: number;
  title: string | null;
  /** joined → playing → waiting (for others) → settled | cancelled; practice runs are 'settled'. */
  status: 'joined' | 'playing' | 'waiting' | 'settled' | 'cancelled';
  at: number;
  closesAt: number | null;
  score: number | null;
  flagged: string | null;
  rank: number | null;
  size: number;
  payout: number;
  ratingDelta: number;
  coins: number;
  xp: number;
  crowns: number;
  prizeItem: string | null;
  opponents: { uid: string; username: string; avatar: AvatarConfig | null; score: number | null; rank: number | null }[];
}

export interface RunDoc {
  token: string;
  uid: string;
  gameId: string;
  mode: ContestKind | 'practice';
  contestId: string | null;
  seed: number;
  startedAt: number;
  finishedAt: number | null;
  score: number | null;
  flagged: string | null;
}

// ============================================================================ helpers

const ITEMS = new Map(COSMETICS_CATALOG.map((c) => [c.id, c]));
const uuid = () => globalThis.crypto.randomUUID();
const newSeed = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
export const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
export const P = {
  user: (uid: string) => `users/${uid}`,
  pub: (uid: string) => `public/${uid}`,
  match: (uid: string, id: string) => `users/${uid}/matches/${id}`,
  ledger: (uid: string, id: string) => `users/${uid}/ledger/${id.replace(/[/.#$[\]]/g, '_')}`,
  contest: (id: string) => `contests/${id}`,
  seed: (id: string) => `contestSeeds/${id}`,
  entry: (cid: string, uid: string) => `contests/${cid}/entries/${uid}`,
  run: (t: string) => `runs/${t}`,
};

export function ageOn(dob: string, now: number) {
  const d = new Date(`${dob}T00:00:00Z`);
  const n = new Date(now);
  let age = n.getUTCFullYear() - d.getUTCFullYear();
  if (n.getUTCMonth() < d.getUTCMonth() || (n.getUTCMonth() === d.getUTCMonth() && n.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

function freshDaily(day: string): Daily {
  return { day, runs: 0, h2hWins: 0, cupRuns: 0, practiceCoins: 0, stat: {}, claimed: [] };
}
function daily(u: UserDoc, now: number) {
  const day = utcDay(now);
  if (!u.daily || u.daily.day !== day) u.daily = freshDaily(day);
  return u.daily;
}

function newUser(uid: string, phone: string, email: string | null, now: number): UserDoc {
  return {
    uid, phone, email, username: null, usernameLower: null, dob: null, avatar: null,
    coins: 0, cashCents: 0, inventory: [], rating: 1200, crowns: 0, xp: 0, wins: 0, losses: 0, matches: 0, streak: 0, bestStreak: 0, cupsWon: 0,
    highScores: {}, isVip: false, seasonClaims: { free: [], vip: [] },
    kycStatus: 'none', kycDob: null, stripeCustomerId: null, stripeAccountId: null, payoutsEnabled: false,
    depositLimitCents: null, selfExcludedUntil: null, banned: false, banReason: null, riskFlags: [], devices: [], lastRegion: null, lineType: null,
    daily: freshDaily(utcDay(now)), rcEarned: 0, rcSpent: 0, weekly: freshWeekly(isoWeek(now)), login: undefined, achievements: [],
    rate: {}, deposits: [], createdAt: now, updatedAt: now,
  };
}

let banClock: () => number = () => Date.now();
/** Suspended right now (a timed suspension counts only until it runs out). */
export const isBanned = (u: Pick<UserDoc, 'banned' | 'banUntil'>, now = banClock()) => u.banned && !(u.banUntil && u.banUntil <= now);

function player(u: UserDoc | null, needProfile = true): UserDoc {
  if (!u) return fail('no_profile', 403);
  if (isBanned(u)) fail('account_suspended', 403);
  if (needProfile && !u.username) fail('profile_incomplete', 403);
  return u;
}

function rate(u: UserDoc, action: string, max: number, windowMs: number, now: number) {
  const list = (u.rate[action] ?? []).filter((t) => t > now - windowMs);
  if (list.length >= max) fail('rate_limited', 429);
  list.push(now);
  u.rate[action] = list;
}

const flag = (u: UserDoc, f: string) => {
  if (!u.riskFlags.includes(f)) u.riskFlags.push(f);
  u.flagged = true;
};

/** Automated integrity signals — they flag for human review, they never punish on their own. */
export const INTEGRITY = {
  /** Settled 1v1s against the same opponent in one day before both get flagged (win-trading). */
  pairMatchesPerDay: 6,
  /** Rejected / under-review runs in one day. */
  rejectedRunsPerDay: 3,
  /** Rating gained within one UTC day. */
  ratingGainPerDay: 250,
};

export function publicView(u: UserDoc) {
  const gr: Record<string, number> = {};
  for (const [g, r] of Object.entries(u.gameRatings ?? {})) gr[`gr_${g.replace(/-/g, '_')}`] = r;
  // Best verified score per game → global per-game rankings (one single-field index each).
  for (const [g, sc] of Object.entries(u.highScores ?? {})) if (typeof sc === 'number' && sc > 0) gr[`hs_${g.replace(/-/g, '_')}`] = sc;
  return {
    uid: u.uid, username: u.username, uname: (u.username ?? '').toLowerCase(), avatar: u.avatar, rating: u.rating, crowns: u.crowns, wins: u.wins, losses: u.losses,
    matches: u.matches, bestStreak: u.bestStreak, highScores: u.highScores, banned: u.banned,
    xp: u.xp, level: levelFor(u.xp).level, ratedMatches: u.ratedMatches ?? u.matches, peakRating: u.peakRating ?? u.rating,
    tier: rankFor(u.rating, u.ratedMatches ?? u.matches).tier.id,
    wk: u.period?.wk ?? '', wkWins: u.period?.wkWins ?? 0, mo: u.period?.mo ?? '', moWins: u.period?.moWins ?? 0,
    hold: u.hold === true, private: u.settings?.publicProfile === false, lastSeen: u.lastSeen ?? u.updatedAt, createdAt: u.createdAt,
    ...gr,
  };
}

/** Season rollover for RivalRank: archive the season, soft-reset the rating halfway to 1200. */
function rankSeasonCheck(u: UserDoc, now: number) {
  const season = rankSeasonOf(now);
  if (!u.rankSeason) u.rankSeason = season;
  if (u.rankSeason === season) return;
  u.rankSeasons = [...(u.rankSeasons ?? []), { season: u.rankSeason, rating: u.rating, peak: u.peakRating ?? u.rating }].slice(-12);
  u.rankSeason = season;
  u.rating = seasonReset(u.rating);
  u.peakRating = u.rating;
  u.rankHistory = [{ at: now, rating: u.rating }];
}

function setRating(u: UserDoc, rating: number, now: number) {
  const d = daily(u, now);
  if (d.ratingStart === undefined) d.ratingStart = u.rating;
  if (rating - d.ratingStart > INTEGRITY.ratingGainPerDay) flag(u, 'rapid_rating');
  u.rating = Math.max(500, rating);
  u.ratedMatches = (u.ratedMatches ?? u.matches) + 1;
  u.peakRating = Math.max(u.peakRating ?? START_RATING, u.rating);
  u.rankHistory = [...(u.rankHistory ?? []), { at: now, rating: u.rating }].slice(-40);
}

/**
 * Friends' activity feed entry (users/{uid}/activity/{id}): wins, promotions, cup podiums and
 * big unlocks. Only for players who share activity (Settings → Privacy) and aren't held.
 */
export type ActivityKind = 'win' | 'rank' | 'cup' | 'item' | 'level' | 'streak';
export function activity(tx: Tx, u: UserDoc, kind: ActivityKind, text: string, now: number, id: string, extra: { game?: string; item?: string } = {}) {
  if (!u.username || u.settings?.showActivity === false || u.hold || u.banned) return;
  tx.set(`users/${u.uid}/activity/${id}`, { id, uid: u.uid, username: u.username, avatar: u.avatar ?? null, kind, text, at: now, game: extra.game ?? null, item: extra.item ?? null });
}

/** In-app notification (users/{uid}/notifications). */
/** A public winners-ticker entry, written once when a contest settles. */
export type Announcement = {
  id: string;
  at: number;
  username: string;
  gameId: ContestDoc['gameId'];
  type: '1v1' | 'Arena' | 'Cup' | 'Live room' | 'Challenge';
  players: number;
  score: number;
  prize: number;
  currency: string;
  item: string | null;
};

/** Latest wins for the ticker (newest first). */
export async function recentAnnouncements(store: Store, limit = 20) {
  const rows = await store.query<Announcement>('announcements', { orderBy: ['at', 'desc'], limit });
  return rows.map((r) => r.data);
}

/** Set when a push was queued, so the request that queued it flushes the outbox afterwards. */
export const pushQueue = { pending: false };

export function notify(tx: Tx, uid: string, n: { type: string; title: string; body: string; ref?: string; push?: boolean }, now: number, id?: string) {
  const nid = id ?? `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const { push, ...note } = n;
  tx.set(`users/${uid}/notifications/${nid}`, { id: nid, ...note, ref: note.ref ?? '', at: now, read: false });
  // Time-sensitive ones also go to the player's devices (sent after the transaction commits).
  if (push) {
    tx.set(`pushOutbox/${uid}__${nid}`, { uid, type: note.type, title: note.title, body: note.body, ref: note.ref ?? '', at: now });
    pushQueue.pending = true;
  }
}

export function putUser(tx: Tx, u: UserDoc, now: number) {
  u.updatedAt = now;
  tx.set(P.user(u.uid), u as unknown as Data);
  if (u.username) tx.set(P.pub(u.uid), publicView(u) as Data);
}

/** The ONLY way balances change. Fails the whole transaction on overdraft or a repeated (kind, ref). */
export function post(tx: Tx, u: UserDoc, currency: Currency, amount: number, kind: string, ref: string, now: number) {
  if (!Number.isInteger(amount)) fail('bad_amount');
  const field = currency === 'usd' ? 'cashCents' : 'coins';
  const bal = u[field] + amount;
  if (bal < 0) fail('insufficient_funds', 402);
  u[field] = bal;
  if (currency === 'coins' && u.rcEarned !== undefined && u.rcSpent !== undefined) {
    if (amount < 0) u.rcSpent += -amount;
    else if (kind === 'refund') u.rcSpent = Math.max(0, u.rcSpent - amount);
    else u.rcEarned += amount;
  }
  tx.create(P.ledger(u.uid, `${kind}:${ref}`), { uid: u.uid, currency, amount, balanceAfter: bal, kind, ref, at: now });
  return bal;
}

/** RC still earnable today. */
function allowance(u: UserDoc, now: number) {
  return Math.max(0, ECONOMY.dailyCap - (daily(u, now).earned ?? 0));
}

/**
 * Pay a gameplay reward in Rival Coins, within today's earning cap. Automatic rewards are
 * trimmed to what's left; claimed rewards (`strict`) fail instead, so they can be claimed tomorrow.
 * Returns what was actually paid.
 */
function earn(tx: Tx, u: UserDoc, amount: number, kind: string, ref: string, now: number, strict = false) {
  if (amount <= 0) return 0;
  const room = allowance(u, now);
  if (strict && room < amount) fail('daily_limit', 429);
  const got = Math.min(amount, room);
  if (got <= 0) return 0;
  post(tx, u, 'coins', got, kind, ref, now);
  const d = daily(u, now);
  d.earned = (d.earned ?? 0) + got;
  // 2× Coins power-up: the same again as a bonus (outside the daily cap — the boost is the point).
  if (boostLeft(u.boosts, 'coins2x', now) > 0) {
    post(tx, u, 'coins', got, 'boost', `${kind}:${ref}`, now);
    return got * 2;
  }
  return got;
}

/** Add XP (doubled while a 2× XP power-up is running). Returns what was added. */
function gainXp(u: UserDoc, xp: number, now: number) {
  const add = boostLeft(u.boosts, 'xp2x', now) > 0 ? xp * 2 : xp;
  u.xp += add;
  return add;
}

function achievementValue(u: UserDoc, metric: (typeof ACHIEVEMENTS)[number]['metric']) {
  if (metric === 'level') return levelFor(u.xp).level;
  if (metric === 'peakRating') return Math.max(u.peakRating ?? u.rating, u.rating);
  if (metric === 'friends') return u.friendsCount ?? 0;
  return metric === 'rating' ? u.rating : u[metric] ?? 0;
}

function weekly(u: UserDoc, now: number) {
  const wk = isoWeek(now);
  if (!u.weekly || u.weekly.week !== wk) u.weekly = freshWeekly(wk);
  return u.weekly;
}

/** Server verdict on a finished run: null = fine, 'review:…' = held for review, else rejected. */
export function judgeRun(gameId: string, score: number, startedAt: number, now: number, best: number): string | null {
  const r = GAME_RULES[gameId];
  const elapsed = (now - startedAt) / 1000;
  if (!Number.isInteger(score) || score < 0) return 'negative';
  if (score === 0) return null; // a forfeit / empty run is never suspicious
  if (score > r.maxScore) return 'over_max';
  if (elapsed > r.maxDurationS) return 'too_late';
  if (r.timed && elapsed < r.roundSeconds - 3) return 'too_fast';
  if (score > Math.max(5, elapsed * r.maxPointsPerSec)) return 'impossible_rate';
  if (best > 0 && score > best * 3 && score > r.baseline * 3) return 'review:leap';
  return null;
}

function cleanStats(stats: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!stats || typeof stats !== 'object') return out;
  for (const [k, v] of Object.entries(stats as Data).slice(0, 40)) {
    if (/^[A-Za-z]{1,24}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(-1e7, Math.min(1e7, Math.round(v)));
  }
  return out;
}

/** Shared bookkeeping for any finished run: xp, high score, quest stats, risk flags. */
function finishRun(u: UserDoc, run: RunDoc, score: number, stats: Record<string, number>, verdict: string | null, now: number) {
  const rejected = verdict !== null && !verdict.startsWith('review:');
  const xp = gainXp(u, rejected ? 0 : run.mode === 'practice' ? 30 : run.mode === 'cup' ? 60 : 40, now);
  const d = daily(u, now);
  d.runs += 1;
  if (run.mode === 'cup') d.cupRuns += 1;
  if (!rejected) {
    const w = weekly(u, now);
    w.runs += 1;
    if (run.mode !== 'practice') w.contests += 1;
    if (run.mode === 'cup') w.cupRuns += 1;
    if (!w.days.includes(d.day)) w.days = [...w.days, d.day];
  }
  if (verdict === null) {
    if (score > (u.highScores[run.gameId] ?? 0)) u.highScores[run.gameId] = score;
    const g = run.gameId;
    d.stat[`${g}:score:max`] = Math.max(d.stat[`${g}:score:max`] ?? 0, score);
    for (const [k, v] of Object.entries(stats)) {
      d.stat[`${g}:${k}:max`] = Math.max(d.stat[`${g}:${k}:max`] ?? 0, v);
      d.stat[`${g}:${k}:sum`] = (d.stat[`${g}:${k}:sum`] ?? 0) + v;
    }
  } else {
    flag(u, `run:${verdict.split(':')[0]}`);
    d.rejects = (d.rejects ?? 0) + 1;
    if (d.rejects >= INTEGRITY.rejectedRunsPerDay) flag(u, 'repeat_rejects');
  }
  return xp;
}

function questProgress(u: UserDoc, questId: string, now: number) {
  const d = u.daily && u.daily.day === utcDay(now) ? u.daily : freshDaily(utcDay(now));
  const m = QUEST_METRIC[questId];
  if (!m) return 0;
  if (m === 'h2hWins' || m === 'runs' || m === 'cupRuns') return d[m];
  return d.stat[m] ?? 0;
}

/** Welcome-tour bonus after the first game (on top of that game's normal reward). */
export const STARTER_RC = 250;
const matchKey = (kind: string, gameId: string, currency: Currency, entry: number) => `${kind}|${gameId}|${currency}|${entry}`;
const payoutBps = (kind: ContestKind) => (kind === 'h2h' ? [10000] : kind === 'arena' ? [5000, 3000, 2000] : CUP_BPS);

function validAvatar(a: unknown): a is AvatarConfig {
  if (!a || typeof a !== 'object') return false;
  const keys = ['gender', 'skinToneId', 'hairStyleId', 'hairColorId', 'eyeColor', 'expression', 'shirtId', 'pantsId', 'shoesId', 'headwearId', 'eyewearId', 'backId', 'trailId', 'pose', 'bannerId'];
  const o = a as Data;
  return Object.keys(o).every((k) => keys.includes(k)) && keys.every((k) => typeof o[k] === 'string' && (o[k] as string).length <= 48);
}

// ============================================================================ the engine

export interface Clock {
  now(): number;
}

export class Engine {
  constructor(readonly store: Store, private clock: Clock = { now: () => Date.now() }) {
    // Timed suspensions are checked against the engine's clock (tests run on a fixed clock).
    banClock = () => this.clock.now();
  }
  private get now() {
    return this.clock.now();
  }
  /** Current time from the engine clock (shared with the social / admin modules). */
  time() {
    return this.clock.now();
  }

  // ---------------------------------------------------------------- accounts

  /**
   * Create or refresh the account for a signed-in Firebase user. A verified phone number is
   * required, and one phone number can only ever belong to one account.
   * `vetPhone` (optional) rejects number types that aren't real mobile lines (VoIP, toll-free…).
   */
  async ensureUser(uid: string, phone: string | null, email: string | null, vetPhone?: (phone: string) => Promise<string | null>) {
    if (!phone) return fail('phone_required', 403);
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) fail('bad_phone');
    const existing = await this.store.get<UserDoc>(P.user(uid));
    if (existing && existing.phone === phone) return existing;
    const lineType = vetPhone ? await vetPhone(phone) : null;
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, owner] = await tx.getAll([P.user(uid), `phones/${phone}`]);
      let u = u0 as UserDoc | null;
      if (owner && owner.uid !== uid) fail('phone_in_use', 409);
      if (u && u.phone === phone) return u;
      if (!u) u = newUser(uid, phone, email, now);
      else if (u.phone) {
        // number changed (verified by SMS on the new number): move it, keep the account, tell them
        tx.del(`phones/${u.phone}`);
        u.phoneChangedAt = now;
        notify(tx, uid, { type: 'security', title: 'Phone number changed', body: `Your account now signs in with the number ending ${phone.slice(-4)}. Not you? Contact support.`, push: true }, now, `phone_${now}`);
      }
      u.phone = phone;
      u.lineType = lineType;
      tx.set(`phones/${phone}`, { uid, at: now });
      putUser(tx, u, now);
      return u;
    });
  }

  async completeProfile(uid: string, username: string, dob: string, avatar: unknown) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) fail('invalid_username');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob))) fail('invalid_dob');
    const now = this.now;
    const age = ageOn(dob, now);
    if (age < CONFIG.minAge || age > 120) fail(age < CONFIG.minAge ? 'too_young' : 'invalid_dob');
    if (!validAvatar(avatar)) fail('bad_avatar');
    const lower = username.toLowerCase();
    return this.store.run(async (tx) => {
      const [u0, taken] = await tx.getAll([P.user(uid), `usernames/${lower}`]);
      const u = player(u0 as UserDoc | null, false);
      if (u.username) fail('profile_exists', 409);
      if (taken && taken.uid !== uid) fail('username_taken', 409);
      u.username = username;
      u.usernameLower = lower;
      u.dob = dob;
      u.avatar = this.ownedOnly(u, avatar as AvatarConfig);
      tx.set(`usernames/${lower}`, { uid });
      post(tx, u, 'coins', CONFIG.signupCoins, 'signup_bonus', 'welcome', now);
      putUser(tx, u, now);
      return u;
    });
  }

  async setUsername(uid: string, username: string) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) fail('invalid_username');
    const lower = username.toLowerCase();
    const now = this.now;
    await this.store.run(async (tx) => {
      const [u0, taken] = await tx.getAll([P.user(uid), `usernames/${lower}`]);
      const u = player(u0 as UserDoc | null);
      if (taken && taken.uid !== uid) fail('username_taken', 409);
      if (u.username === username) return;
      rate(u, 'rename', 3, 86_400_000, now);
      if (u.usernameLower && u.usernameLower !== lower) tx.del(`usernames/${u.usernameLower}`);
      tx.set(`usernames/${lower}`, { uid });
      u.username = username;
      u.usernameLower = lower;
      putUser(tx, u, now);
    });
  }

  private owns(u: UserDoc, id: string) {
    const it = ITEMS.get(id);
    return id === 'none' || (!!it && it.isUnlockedDefault) || u.inventory.includes(id);
  }
  /** Only owned items can be equipped (built-in defaults count as owned; unknown ids never do). */
  private ownedOnly(u: UserDoc, a: AvatarConfig) {
    for (const s of itemsOn(a)) if (!this.owns(u, s.id)) fail(`item_not_owned:${s.id}`);
    return a;
  }

  async saveAvatar(uid: string, avatar: unknown) {
    if (!validAvatar(avatar)) fail('bad_avatar');
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      rate(u, 'avatar', 60, 600_000, now);
      u.avatar = this.ownedOnly(u, avatar as AvatarConfig);
      putUser(tx, u, now);
    });
  }

  /**
   * Buy a cosmetic with Rival Coins. Atomic: the balance check, the debit, the ledger entry and the
   * inventory change commit together or not at all; a repeat purchase fails on the ledger id.
   */
  async buyItem(uid: string, itemId: string) {
    if (!/^[a-z0-9_]{1,48}$/.test(itemId)) fail('unknown_item');
    const now = this.now;
    return this.store.run(async (tx) => {
      // Price, rarity and availability come from the built-in catalog + admin changes, read in
      // the same transaction as the debit (an admin edit can't race a purchase).
      const [u0, s0, ov] = await tx.getAll([P.user(uid), `shopStats/${itemId}`, `catalog/${itemId}`]);
      const it = mergeItem(itemId, ov as CatalogDoc | null) ?? fail('unknown_item');
      if (it.disabled) fail('no_longer_available', 409);
      if (!(it.cost > 0) || it.isUnlockedDefault || it.exclusive) fail('not_for_sale');
      if (it.availableFrom && now < Date.parse(it.availableFrom)) fail('not_available_yet', 409);
      if (it.availableUntil && now >= Date.parse(it.availableUntil)) fail('no_longer_available', 409);
      const u = player(u0 as UserDoc | null);
      if (this.owns(u, itemId)) fail('already_owned', 409);
      rate(u, 'buy', 20, 60_000, now);
      post(tx, u, 'coins', -it.cost, 'purchase', `item:${itemId}`, now);
      u.inventory.push(itemId);
      if (['epic', 'legendary', 'mythic'].includes(it.rarity)) activity(tx, u, 'item', `unlocked ${it.name}`, now, `item_${itemId}`, { item: itemId });
      tx.set(`shopStats/${itemId}`, { itemId, sold: ((s0 as { sold?: number } | null)?.sold ?? 0) + 1, at: now });
      tx.create(`sales/${now.toString(36)}_${uid.slice(0, 8)}_${itemId}`, { itemId, uid, price: it.cost, rarity: it.rarity, at: now });
      putUser(tx, u, now);
      return u.coins;
    });
  }

  /** Most-bought cosmetics (for the shop's Best Sellers row). */
  async bestSellers() {
    return (await this.store.query<{ itemId: string; sold: number }>('shopStats', { orderBy: ['sold', 'desc'], limit: 8 })).map((r) => r.data);
  }

  /** Device fingerprint (hashed on the client). Too many accounts on one device flags them all. */
  async registerDevice(uid: string, hash: string) {
    if (!/^[a-f0-9]{32,128}$/.test(hash)) fail('bad_device');
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, d0] = await tx.getAll([P.user(uid), `devices/${hash}`]);
      const u = player(u0 as UserDoc | null, false);
      const uids = new Set<string>((d0?.uids as string[]) ?? []);
      uids.add(uid);
      if (!u.devices.includes(hash)) u.devices = [...u.devices, hash].slice(-10);
      if (uids.size > CONFIG.maxAccountsPerDevice) flag(u, 'shared_device');
      tx.set(`devices/${hash}`, { uids: [...uids], lastSeen: now });
      putUser(tx, u, now);
      return uids.size;
    });
  }

  /** Responsible play: deposit limits can only be lowered; self-exclusion only extended. */
  async setLimits(uid: string, dailyDepositCents: number | null, selfExcludeDays: number) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      if (dailyDepositCents != null) {
        if (!Number.isInteger(dailyDepositCents) || dailyDepositCents < 0) fail('invalid_limit');
        if (u.depositLimitCents == null || dailyDepositCents <= u.depositLimitCents) u.depositLimitCents = dailyDepositCents;
      }
      if (selfExcludeDays > 0) u.selfExcludedUntil = Math.max(u.selfExcludedUntil ?? now, now + Math.min(3650, selfExcludeDays) * 86_400_000);
      putUser(tx, u, now);
    });
  }

  // ---------------------------------------------------------------- practice (solo, free)

  async startPractice(uid: string, gameId: string) {
    if (!GAME_RULES[gameId]) fail('unknown_game');
    const now = this.now;
    const token = uuid();
    const seed = newSeed();
    await this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      rate(u, 'start_run', 40, 600_000, now);
      tx.create(P.run(token), { token, uid, gameId, mode: 'practice', contestId: null, seed, startedAt: now, finishedAt: null, score: null, flagged: null } satisfies RunDoc as unknown as Data);
      putUser(tx, u, now);
    });
    return { runToken: token, seed };
  }

  async submitPractice(uid: string, token: string, score: number, rawStats: unknown) {
    const stats = cleanStats(rawStats);
    const now = this.now;
    return this.store.run(async (tx) => {
      const [r0, u0] = await tx.getAll([P.run(token), P.user(uid)]);
      const run = r0 as RunDoc | null;
      const u = player(u0 as UserDoc | null);
      if (!run || run.uid !== uid || run.mode !== 'practice') fail('unknown_run', 404);
      if (run!.finishedAt) fail('already_submitted', 409);
      const verdict = judgeRun(run!.gameId, score, run!.startedAt, now, u.highScores[run!.gameId] ?? 0);
      const xp = finishRun(u, run!, score, stats, verdict, now);
      let coins = 0;
      if (verdict === null) {
        const d = daily(u, now);
        coins = practiceReward(score, GAME_RULES[run!.gameId].baseline);
        coins = Math.max(0, Math.min(coins, CONFIG.practiceCoinCapDaily - d.practiceCoins));
        coins = earn(tx, u, coins, 'reward', `practice:${token}`, now);
        d.practiceCoins += coins;
      }
      tx.merge(P.run(token), { finishedAt: now, score, flagged: verdict });
      const m: MatchDoc = {
        id: token, contestId: null, kind: 'practice', gameId: run!.gameId, currency: 'coins', entry: 0, title: null, status: 'settled', at: now, closesAt: null,
        score, flagged: verdict, rank: null, size: 1, payout: 0, ratingDelta: 0, coins, xp, crowns: 0, prizeItem: null, opponents: [],
      };
      tx.set(P.match(uid, token), m as unknown as Data);
      putUser(tx, u, now);
      return { score, flagged: verdict, coins, xp };
    });
  }

  // ---------------------------------------------------------------- contests (PvP)

  /**
   * Join a head-to-head (2) or arena (5) contest, async: you're matched into the oldest open
   * contest with the same game and entry that you're not in and whose players never shared a
   * device with you; otherwise a new one opens and waits for opponents.
   * Cash (usd) contests also need: cash enabled, age 18+, an allowed location, no review flags.
   */
  async joinContest(uid: string, kind: ContestKind, gameId: string, currency: Currency, entry: number, opts: { region?: string | null; country?: string | null; cashEnabled?: boolean } = {}) {
    if (kind !== 'h2h' && kind !== 'arena') fail('bad_kind');
    if (!GAME_RULES[gameId]) fail('unknown_game');
    if (kind === 'h2h' && LIVE_VERSUS_GAMES.includes(gameId)) fail('live_only');
    if (currency === 'coins' && !CONFIG.coinEntries.includes(entry)) fail('bad_entry'); // coins are never staked
    if (currency === 'usd' && !CONFIG.cashEntries.includes(entry)) fail('bad_entry');
    const now = this.now;
    const key = matchKey(kind, gameId, currency, entry);
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      if (currency === 'usd') this.checkCash(u, opts, now);
      if (entry > 0 && u.selfExcludedUntil && u.selfExcludedUntil > now) fail('self_excluded', 403);
      rate(u, 'join', 30, 600_000, now);
      const open = await tx.query<ContestDoc>('contests', { where: [['openKey', '==', key]], limit: 25 });
      let c = open
        .map((r) => r.data)
        .filter((x) => x.closesAt > now + 600_000 && !x.players.includes(uid) && !x.devices.some((d) => u.devices.includes(d)))
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      const isNew = !c;
      if (!c) {
        c = {
          id: uuid(), kind, gameId, currency, entry, size: kind === 'h2h' ? 2 : 5, rakeBps: entry === 0 ? 0 : CONFIG.rakeBps, payoutBps: payoutBps(kind),
          status: 'open', openKey: key, activeCloses: now + CONFIG.contestHours * 3_600_000, title: null, badge: null, description: null, templateId: null, prizeItem: null,
          freePool: kind === 'h2h' ? 40 : 120, startsAt: now, closesAt: now + CONFIG.contestHours * 3_600_000, createdAt: now, settledAt: null, count: 0, players: [], devices: [],
          hostRating: u.rating, hostName: u.username ?? undefined,
        };
        tx.create(P.seed(c.id), { seed: newSeed() });
      }
      this.addEntry(tx, u, c, now, isNew);
      putUser(tx, u, now);
      return { contestId: c.id };
    });
  }

  /**
   * Quick Match: one tap → a free 1v1 against the closest-rated rival who is waiting in any
   * game (preferring the game asked for, if any). Nobody waiting → opens a new duel in that
   * game (or one of the player's favourites) for the next Quick Match player to take.
   */
  async quickMatch(uid: string, prefer?: string | null) {
    if (prefer && !GAME_RULES[prefer]) fail('unknown_game');
    if (prefer && LIVE_VERSUS_GAMES.includes(prefer)) fail('live_only');
    const now = this.now;
    const games = Object.keys(GAME_RULES).filter((g) => !LIVE_VERSUS_GAMES.includes(g));
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      rate(u, 'join', 30, 600_000, now);
      const keys = games.map((g) => matchKey('h2h', g, 'coins', 0));
      const rows: ContestDoc[] = [];
      for (let i = 0; i < keys.length; i += 10) rows.push(...(await tx.query<ContestDoc>('contests', { where: [['openKey', 'in', keys.slice(i, i + 10)]], limit: 40 })).map((r) => r.data));
      const gap = (c: ContestDoc) => Math.abs((c.hostRating ?? u.rating) - u.rating);
      const cost = (c: ContestDoc) => gap(c) + (prefer && c.gameId !== prefer ? 150 : 0) + Math.min(100, (now - c.createdAt) / 3_600_000) * -1; // older waits get a small boost
      const pool = rows.filter((c) => c.status === 'open' && !c.invite && c.closesAt > now + 600_000 && !c.players.includes(uid) && !c.devices.some((d) => u.devices.includes(d)) && gap(c) <= 400).sort((a, b) => cost(a) - cost(b));
      let c = pool[0];
      const found = !!c;
      if (!c) {
        const favourites = Object.entries(u.highScores ?? {})
          .filter(([g]) => GAME_RULES[g] && !LIVE_VERSUS_GAMES.includes(g))
          .map(([g]) => g);
        const pickFrom = favourites.length ? favourites : games;
        const gameId = prefer ?? pickFrom[globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % pickFrom.length];
        c = {
          id: uuid(), kind: 'h2h', gameId, currency: 'coins', entry: 0, size: 2, rakeBps: 0, payoutBps: payoutBps('h2h'),
          status: 'open', openKey: matchKey('h2h', gameId, 'coins', 0), activeCloses: now + CONFIG.contestHours * 3_600_000, title: null, badge: null, description: null, templateId: null, prizeItem: null,
          freePool: 40, startsAt: now, closesAt: now + CONFIG.contestHours * 3_600_000, createdAt: now, settledAt: null, count: 0, players: [], devices: [],
          hostRating: u.rating, hostName: u.username ?? undefined,
        };
        tx.create(P.seed(c.id), { seed: newSeed() });
      }
      const rival = found ? { username: c.hostName ?? 'A rival', rating: c.hostRating ?? null } : null;
      this.addEntry(tx, u, c, now, !found);
      putUser(tx, u, now);
      return { contestId: c.id, gameId: c.gameId, found, rival };
    });
  }

  /**
   * Challenge a friend to a free Rival Coin 1v1 in one game. Only friends, never from a shared
   * device; the challenge isn't in public matchmaking and only the invited friend can join.
   * Unanswered challenges close after CONFIG.contestHours like any 1v1 (nothing is staked).
   */
  async challengeFriend(uid: string, friendUid: string, gameId: string) {
    if (!GAME_RULES[gameId]) fail('unknown_game');
    if (LIVE_VERSUS_GAMES.includes(gameId)) fail('live_only');
    if (uid === friendUid) fail('cannot_challenge_self');
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, f0, rel, back] = await tx.getAll([P.user(uid), P.user(friendUid), `users/${uid}/friends/${friendUid}`, `users/${friendUid}/friends/${uid}`]);
      const u = player(u0 as UserDoc | null);
      const f = f0 as UserDoc | null;
      if (!f?.username || f.banned) fail('not_found', 404);
      if (rel?.status !== 'friends' || back?.status !== 'friends') fail('not_friends', 403);
      if (f!.devices.some((d) => u.devices.includes(d))) fail('same_device', 403);
      rate(u, 'challenge', 20, 3_600_000, now);
      const c: ContestDoc = {
        id: uuid(), kind: 'h2h', gameId, currency: 'coins', entry: 0, size: 2, rakeBps: 0, payoutBps: payoutBps('h2h'),
        status: 'open', openKey: null, activeCloses: now + CONFIG.contestHours * 3_600_000, title: `Challenge from ${u.username}`, badge: null, description: null, templateId: null, prizeItem: null,
        freePool: 0, startsAt: now, closesAt: now + CONFIG.contestHours * 3_600_000, createdAt: now, settledAt: null, count: 0, players: [], devices: [], invite: friendUid, challenger: uid,
      };
      tx.create(P.seed(c.id), { seed: newSeed() });
      this.addEntry(tx, u, c, now, true);
      putUser(tx, u, now);
      notify(tx, friendUid, { type: 'challenge', title: `${u.username} challenged you`, body: `${(GAME_NAMES as Record<string, string>)[gameId] ?? gameId} · free 1v1 · open for ${CONFIG.contestHours}h`, ref: c.id, push: true }, now, `ch_${c.id}`);
      return { contestId: c.id };
    });
  }

  /** Challenges waiting for this player (still open, not yet joined). */
  async challenges(uid: string) {
    const now = this.now;
    const rows = await this.store.query<ContestDoc>('contests', { where: [['invite', '==', uid]], limit: 30 });
    const open = rows.map((r) => r.data).filter((c) => c.status === 'open' && c.closesAt > now && !c.players.includes(uid));
    const names = await Promise.all(open.map((c) => this.store.get<ReturnType<typeof publicView>>(P.pub(c.challenger ?? ''))));
    return open
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((c, i) => ({ contestId: c.id, gameId: c.gameId, from: c.challenger, fromName: names[i]?.username ?? 'A friend', fromAvatar: names[i]?.avatar ?? null, closesAt: c.closesAt, at: c.createdAt }));
  }

  async acceptChallenge(uid: string, contestId: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, c0] = await tx.getAll([P.user(uid), P.contest(contestId)]);
      const u = player(u0 as UserDoc | null);
      const c = c0 as ContestDoc | null;
      if (!c || c.invite !== uid) fail('unknown_contest', 404);
      if (c!.players.includes(uid)) return { contestId };
      if (c!.status !== 'open' || c!.closesAt <= now + 60_000) fail('contest_closed', 409);
      this.addEntry(tx, u, c!, now, false);
      putUser(tx, u, now);
      notify(tx, c!.challenger!, { type: 'challenge', title: `${u.username} accepted your challenge`, body: 'The match settles when you’ve both played.', ref: c!.id, push: true }, now, `cha_${c!.id}`);
      return { contestId };
    });
  }

  /** Decline: the challenge closes now and the challenger's match is cancelled (nothing was staked). */
  async declineChallenge(uid: string, contestId: string) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const [u0, c0] = await tx.getAll([P.user(uid), P.contest(contestId)]);
      const u = player(u0 as UserDoc | null);
      const c = c0 as ContestDoc | null;
      if (!c || c.invite !== uid || c.players.includes(uid) || c.status !== 'open') fail('unknown_contest', 404);
      tx.set(P.contest(c!.id), { ...c!, closesAt: now, activeCloses: now, openKey: null } as unknown as Data);
      notify(tx, c!.challenger!, { type: 'challenge', title: `${u.username} declined your challenge`, body: 'Try another game or another time.', ref: c!.id }, now, `chd_${c!.id}`);
    });
    await this.settle(contestId).catch(() => {});
  }

  // ------------------------------------------------------------ live rooms
  //
  // A live room is a lobby (rooms/{code}) where 2–4 players ready up; the host starts it and the
  // server creates a private contest with one start time for everyone (5 s countdown). Each player's
  // live score is published to rooms/{code}/live/{uid} about once a second for the scoreboard and
  // spectators; the official result still comes from the server-judged run, settled like any match.

  async createRoom(uid: string, gameId: string, size: number, isPrivate: boolean) {
    if (!GAME_RULES[gameId]) fail('unknown_game');
    if (!Number.isInteger(size) || size < 2 || size > 4) fail('bad_size');
    if (LIVE_VERSUS_GAMES.includes(gameId) && size !== 2) fail('bad_size'); // fighting games are 1v1
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      rate(u, 'room', 20, 3_600_000, now);
      const code = roomCode();
      const room: RoomDoc = {
        code, host: uid, gameId, size, private: isPrivate, status: 'lobby', startAt: null, contestId: null, rematch: null, createdAt: now, closesAt: now + 30 * 60_000,
        players: [{ uid, username: u.username!, avatar: u.avatar, ready: true }],
      };
      tx.create(`rooms/${code}`, room as unknown as Data);
      putUser(tx, u, now);
      return room;
    });
  }

  async joinRoom(uid: string, code: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, r0] = await tx.getAll([P.user(uid), `rooms/${code}`]);
      const u = player(u0 as UserDoc | null);
      const r = r0 as RoomDoc | null;
      if (!r || r.closesAt < now) fail('room_not_found', 404);
      if (r!.players.some((p) => p.uid === uid)) return r!;
      if (r!.status !== 'lobby') fail('room_started', 409);
      if (r!.players.length >= r!.size) fail('room_full', 409);
      if (r!.private) {
        const rel = await tx.get<{ status: string }>(`users/${r!.host}/friends/${uid}`);
        const invited = (r!.invited ?? []).includes(uid);
        if (rel?.status !== 'friends' && !invited) fail('room_private', 403);
      }
      const host = await tx.get<UserDoc>(P.user(r!.host));
      if (host && host.devices.some((d) => u.devices.includes(d))) fail('same_device', 403);
      r!.players = [...r!.players, { uid, username: u.username!, avatar: u.avatar, ready: false }];
      tx.set(`rooms/${code}`, r! as unknown as Data);
      return r!;
    });
  }

  async leaveRoom(uid: string, code: string) {
    await this.store.run(async (tx) => {
      const r = await tx.get<RoomDoc>(`rooms/${code}`);
      if (!r || r.status !== 'lobby' || !r.players.some((p) => p.uid === uid)) return;
      r.players = r.players.filter((p) => p.uid !== uid);
      if (!r.players.length) r.closesAt = this.now;
      else if (r.host === uid) r.host = r.players[0].uid;
      tx.set(`rooms/${code}`, r as unknown as Data);
    });
  }

  async readyRoom(uid: string, code: string, ready: boolean) {
    await this.store.run(async (tx) => {
      const r = await tx.get<RoomDoc>(`rooms/${code}`);
      if (!r || r.status !== 'lobby') fail('room_started', 409);
      const p = r!.players.find((x) => x.uid === uid) ?? fail('not_in_room', 403);
      p.ready = ready;
      tx.set(`rooms/${code}`, r! as unknown as Data);
    });
  }

  /** Invite friends (notification with the room code). */
  async inviteToRoom(uid: string, code: string, friendUid: string) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const [r0, rel, u0] = await tx.getAll([`rooms/${code}`, `users/${uid}/friends/${friendUid}`, P.user(uid)]);
      const r = r0 as RoomDoc | null;
      if (!r || r.status !== 'lobby' || !r.players.some((p) => p.uid === uid)) fail('room_not_found', 404);
      if (rel?.status !== 'friends') fail('not_friends', 403);
      r!.invited = [...new Set([...(r!.invited ?? []), friendUid])];
      tx.set(`rooms/${code}`, r! as unknown as Data);
      notify(tx, friendUid, { type: 'room', title: `${(u0 as UserDoc).username} invited you to a live match`, body: `${(GAME_NAMES as Record<string, string>)[r!.gameId] ?? r!.gameId} · room ${code}`, ref: code, push: true }, now, `room_${code}_${friendUid}`);
    });
  }

  /** Host starts: everyone must be ready; one private contest, one start time. */
  async startRoom(uid: string, code: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const r = await tx.get<RoomDoc>(`rooms/${code}`);
      if (!r || r.status !== 'lobby') fail('room_started', 409);
      if (r!.host !== uid) fail('host_only', 403);
      if (r!.players.length < 2) fail('need_players', 409);
      if (!r!.players.every((p) => p.ready || p.uid === uid)) fail('not_all_ready', 409);
      const users = (await tx.getAll<UserDoc>(r!.players.map((p) => P.user(p.uid)))).map((x) => player(x));
      const n = users.length;
      const kind: ContestKind = n === 2 ? 'h2h' : 'arena';
      const startAt = now + 5_000;
      const c: ContestDoc = {
        id: uuid(), kind, gameId: r!.gameId, currency: 'coins', entry: 0, size: n, rakeBps: 0, payoutBps: payoutBps(kind),
        status: 'open', openKey: null, activeCloses: startAt + 20 * 60_000, title: `Live room ${code}`, badge: null, description: null, templateId: null, prizeItem: null,
        freePool: 0, startsAt: startAt, closesAt: startAt + 20 * 60_000, createdAt: now, settledAt: null, count: 0, players: [], devices: [], live: code,
      };
      tx.create(P.seed(c.id), { seed: newSeed() });
      users.forEach((u, i) => {
        this.addEntry(tx, u, c, now, i === 0);
        putUser(tx, u, now);
      });
      r!.status = 'playing';
      r!.startAt = startAt;
      r!.contestId = c.id;
      r!.closesAt = startAt + 20 * 60_000;
      tx.set(`rooms/${code}`, r! as unknown as Data);
      return r!;
    });
  }

  /**
   * Heartbeat from a player (≈1/s): publishes their live score for the scoreboard. The live score
   * is display-only and clamped to what the game allows; official results come from the judged run.
   */
  async roomPulse(uid: string, code: string, score: number | null, finished: boolean) {
    const now = this.now;
    const r = await this.store.get<RoomDoc>(`rooms/${code}`);
    if (!r) fail('room_not_found', 404);
    if (!r!.players.some((p) => p.uid === uid)) fail('not_in_room', 403);
    const rules = GAME_RULES[r!.gameId];
    const elapsed = r!.startAt ? Math.max(0, (now - r!.startAt) / 1000) : 0;
    const cap = Math.min(rules.maxScore, Math.max(5, elapsed * rules.maxPointsPerSec));
    const live = typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(Math.round(score), Math.round(cap))) : null;
    await this.store.run(async (tx) => {
      const prev = await tx.get<{ score: number | null; finished: boolean }>(`rooms/${code}/live/${uid}`);
      tx.set(`rooms/${code}/live/${uid}`, { uid, at: now, score: live ?? prev?.score ?? null, finished: finished || prev?.finished === true });
    });
    return this.roomState(uid, code);
  }

  /** Room + live scoreboard; anyone with the code can watch a public room, friends of the host a private one. */
  async roomState(uid: string, code: string) {
    const now = this.now;
    const r = await this.store.get<RoomDoc>(`rooms/${code}`);
    if (!r) fail('room_not_found', 404);
    const member = r!.players.some((p) => p.uid === uid);
    if (!member && r!.private) {
      const rel = await this.store.get<{ status: string }>(`users/${r!.host}/friends/${uid}`);
      if (rel?.status !== 'friends') fail('room_private', 403);
    }
    const live = (await this.store.query<{ uid: string; at: number; score: number | null; finished: boolean }>(`rooms/${code}/live`, { limit: 10 })).map((x) => x.data);
    let result: { uid: string; score: number | null; rank: number | null }[] | null = null;
    if (r!.contestId) {
      const c = await this.store.get<ContestDoc>(P.contest(r!.contestId));
      if (c && c.status === 'open' && c.closesAt <= now) await this.settle(c.id).catch(() => {});
      const entries = (await this.store.query<EntryDoc>(`contests/${r!.contestId}/entries`, { limit: 10 })).map((x) => x.data);
      // Everyone done → settle now rather than waiting for the close.
      if (c && c.status === 'open' && entries.length && entries.every((e) => e.finishedAt)) await this.settle(c.id).catch(() => {});
      const settled = (await this.store.get<ContestDoc>(P.contest(r!.contestId)))?.status === 'settled';
      const fresh = settled ? (await this.store.query<EntryDoc>(`contests/${r!.contestId}/entries`, { limit: 10 })).map((x) => x.data) : entries;
      if (settled) result = fresh.map((e) => ({ uid: e.uid, score: e.score, rank: e.rank }));
      for (const e of fresh) {
        const l = live.find((x) => x.uid === e.uid);
        if (l && e.finishedAt) l.finished = true;
        if (l && e.score != null && e.finishedAt) l.score = e.score;
      }
    }
    return {
      ...r!,
      invited: undefined,
      now,
      member,
      players: r!.players.map((p) => {
        const l = live.find((x) => x.uid === p.uid);
        return { ...p, score: l?.score ?? null, finished: l?.finished ?? false, online: !!l && now - l.at < 6_000 };
      }),
      result,
    };
  }

  // ------------------------------------------------------------ live 1v1 (real-time fighting)
  //
  // Real people only: you wait in a queue (vsq/{uid}, refreshed by polling) until another real
  // player looks for the same game; the second one pairs both into a 2-player live room with a
  // private free 1v1 contest that starts in 6 s. The fight itself runs peer-to-peer (WebRTC);
  // versusSync carries the connection setup and, if a direct connection can't be made, relays the
  // fight messages. The result is settled like any 1v1 from both players' judged runs.

  async versusFind(uid: string, gameId: string) {
    if (!LIVE_VERSUS_GAMES.includes(gameId)) fail('unknown_game');
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, q0] = await tx.getAll([P.user(uid), `vsq/${uid}`]);
      const u = player(u0 as UserDoc | null);
      const mine = q0 as VsQueueDoc | null;
      if (mine?.room) {
        const r = await tx.get<RoomDoc>(`rooms/${mine.room}`);
        if (r && r.closesAt > now && r.players.some((p) => p.uid === uid)) return { status: 'matched' as const, code: r.code, contestId: r.contestId };
      }
      if (!mine || now - mine.at > 15_000) rate(u, 'vs', 60, 3_600_000, now); // a new search
      const waiting = (await tx.query<VsQueueDoc>('vsq', { where: [['gameId', '==', gameId]], limit: 30 })).map((r) => r.data);
      const ok = (q: VsQueueDoc) => q.uid !== uid && !q.room && now - q.at < 6_000 && !q.devices.some((d) => u.devices.includes(d));
      const opp = waiting.filter(ok).sort((a, b) => Math.abs(a.rating - u.rating) - Math.abs(b.rating - u.rating) || a.at - b.at)[0];
      if (!opp) {
        tx.set(`vsq/${uid}`, { uid, gameId, at: now, room: null, devices: u.devices, rating: u.rating } as unknown as Data);
        putUser(tx, u, now);
        return { status: 'waiting' as const };
      }
      const o = player(await tx.get<UserDoc>(P.user(opp.uid)));
      const code = roomCode();
      const startAt = now + 6_000;
      const c: ContestDoc = {
        id: uuid(), kind: 'h2h', gameId, currency: 'coins', entry: 0, size: 2, rakeBps: 0, payoutBps: payoutBps('h2h'),
        status: 'open', openKey: null, activeCloses: startAt + 60 * 60_000, title: 'Live 1v1', badge: null, description: null, templateId: null, prizeItem: null,
        freePool: 0, startsAt: startAt, closesAt: startAt + 60 * 60_000, createdAt: now, settledAt: null, count: 0, players: [], devices: [], live: code,
      };
      tx.create(P.seed(c.id), { seed: newSeed() });
      // the player who waited longest hosts (runs the fight simulation)
      const [h, g] = [o, u];
      this.addEntry(tx, h, c, now, true, false);
      this.addEntry(tx, g, c, now, false, false);
      tx.create(P.contest(c.id), c as unknown as Data);
      const room: RoomDoc = {
        code, host: h.uid, gameId, size: 2, private: true, status: 'playing', startAt, contestId: c.id, rematch: null, createdAt: now, closesAt: startAt + 60 * 60_000,
        players: [h, g].map((x) => ({ uid: x.uid, username: x.username!, avatar: x.avatar, ready: true })),
      };
      tx.create(`rooms/${code}`, room as unknown as Data);
      tx.set(`vsq/${uid}`, { uid, gameId, at: now, room: code, devices: u.devices, rating: u.rating } as unknown as Data);
      tx.set(`vsq/${opp.uid}`, { ...opp, room: code } as unknown as Data);
      putUser(tx, u, now);
      putUser(tx, o, now);
      return { status: 'matched' as const, code, contestId: c.id };
    });
  }

  async versusCancel(uid: string) {
    await this.store.run(async (tx) => {
      const q = await tx.get<VsQueueDoc>(`vsq/${uid}`);
      if (q && !q.room) tx.del(`vsq/${uid}`);
    });
  }

  /** The two fighters of a live room (host first) — what the game needs to set up the fight. */
  async versusInfo(uid: string, code: string) {
    const r = await this.store.get<RoomDoc>(`rooms/${code}`);
    if (!r || !r.players.some((p) => p.uid === uid)) fail('room_not_found', 404);
    if (!LIVE_VERSUS_GAMES.includes(r!.gameId) || r!.players.length !== 2) fail('not_versus');
    const players = [...r!.players].sort((a) => (a.uid === r!.host ? -1 : 1));
    return { code: r!.code, host: r!.host, contestId: r!.contestId, startAt: r!.startAt, now: this.now, players: players.map((p) => ({ uid: p.uid, username: p.username, avatar: p.avatar })) };
  }

  /**
   * Message channel between the two fighters of a live room: sends `out` (connection setup, or
   * fight messages when relaying) and returns the opponent's messages after `since`.
   */
  async versusSync(uid: string, code: string, out: unknown[], since: number) {
    if (!Array.isArray(out) || out.length > 40) fail('bad_messages');
    const size = JSON.stringify(out).length;
    if (size > 64_000) fail('bad_messages');
    const now = this.now;
    return this.store.run(async (tx) => {
      const r = await tx.get<RoomDoc>(`rooms/${code}`);
      if (!r || !r.players.some((p) => p.uid === uid)) fail('room_not_found', 404);
      const other = r!.players.find((p) => p.uid !== uid)?.uid ?? '';
      const [m0, o0] = await tx.getAll([`rooms/${code}/sig/${uid}`, `rooms/${code}/sig/${other}`]);
      const mine = (m0 as { n: number; msgs: { n: number; d: unknown }[]; at: number } | null) ?? { n: 0, msgs: [], at: 0 };
      if (out.length || now - mine.at > 2_000) {
        let n = mine.n;
        const msgs = [...mine.msgs, ...out.map((d) => ({ n: ++n, d }))].slice(-80);
        tx.set(`rooms/${code}/sig/${uid}`, { n, msgs, at: now } as unknown as Data);
      }
      const theirs = (o0 as { n: number; msgs: { n: number; d: unknown }[]; at: number } | null) ?? { n: 0, msgs: [], at: 0 };
      return { msgs: theirs.msgs.filter((m) => m.n > since), last: theirs.n, seen: theirs.at ? now - theirs.at : null };
    });
  }

  /** Rematch: a new room with the same game and size; the old room points to it. */
  async rematchRoom(uid: string, code: string) {
    const r = await this.store.get<RoomDoc>(`rooms/${code}`);
    if (!r || !r.players.some((p) => p.uid === uid)) fail('room_not_found', 404);
    if (r!.rematch) return this.joinRoom(uid, r!.rematch);
    const next = await this.createRoom(uid, r!.gameId, r!.size, r!.private);
    await this.store.run(async (tx) => {
      const [c0, n0] = await tx.getAll([`rooms/${code}`, `rooms/${next.code}`]);
      const cur = c0 as RoomDoc | null;
      const nx = n0 as RoomDoc | null;
      if (cur && !cur.rematch) tx.set(`rooms/${code}`, { ...cur, rematch: next.code } as unknown as Data);
      if (nx) tx.set(`rooms/${next.code}`, { ...nx, invited: r!.players.map((p) => p.uid) } as unknown as Data);
    });
    return next;
  }

  private checkCash(u: UserDoc, opts: { region?: string | null; country?: string | null; cashEnabled?: boolean }, now: number) {
    if (!opts.cashEnabled) fail('cash_disabled', 403);
    if (!u.dob || ageOn(u.dob, now) < CONFIG.minCashAge) fail('underage', 403);
    if (!opts.country || !CONFIG.allowedCountries.includes(opts.country)) fail('region_blocked', 403);
    if (!opts.region || CONFIG.blockedRegions.includes(opts.region)) fail('region_blocked', 403);
    if (u.riskFlags.includes('shared_device')) fail('account_review', 403);
    u.lastRegion = opts.region ?? null;
  }

  private addEntry(tx: Tx, u: UserDoc, c: ContestDoc, now: number, isNew: boolean, writeContest = true) {
    if (c.entry > 0) post(tx, u, c.currency, -c.entry, 'entry', c.id, now);
    const e: EntryDoc = { uid: u.uid, username: u.username!, avatar: u.avatar, joinedAt: now, startedAt: null, finishedAt: null, score: null, flagged: null, rank: null, payout: 0, ratingDelta: 0, runToken: null };
    tx.create(P.entry(c.id, u.uid), e as unknown as Data);
    c.count += 1;
    c.players = [...c.players, u.uid];
    c.devices = [...new Set([...c.devices, ...u.devices])];
    if (c.count >= c.size) {
      c.status = 'full';
      if (c.kind !== 'cup') c.openKey = null;
    }
    if (writeContest) {
      if (isNew) tx.create(P.contest(c.id), c as unknown as Data);
      else tx.set(P.contest(c.id), c as unknown as Data);
    }
    const m: MatchDoc = {
      id: c.id, contestId: c.id, kind: c.kind, gameId: c.gameId, currency: c.currency, entry: c.entry, title: c.title, status: 'joined', at: now, closesAt: c.closesAt,
      score: null, flagged: null, rank: null, size: c.size, payout: 0, ratingDelta: 0, coins: 0, xp: 0, crowns: 0, prizeItem: c.prizeItem, opponents: [],
    };
    tx.set(P.match(u.uid, c.id), m as unknown as Data);
  }

  async joinCup(uid: string, contestId: string, opts: { region?: string | null; country?: string | null; cashEnabled?: boolean } = {}) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const [u0, c0, e0] = await tx.getAll([P.user(uid), P.contest(contestId), P.entry(contestId, uid)]);
      const u = player(u0 as UserDoc | null);
      const c = c0 as ContestDoc | null;
      if (!c || c.kind !== 'cup') fail('unknown_contest', 404);
      if (c!.status !== 'open' || c!.closesAt <= now + 60_000) fail('contest_closed', 409);
      if (c!.startsAt > now) fail('not_started');
      if (e0) fail('already_joined', 409);
      if (c!.currency === 'coins' && c!.entry > 0) fail('bad_entry'); // older staked cups: closed to new players
      if (c!.currency === 'usd') this.checkCash(u, opts, now);
      if (c!.entry > 0 && u.selfExcludedUntil && u.selfExcludedUntil > now) fail('self_excluded', 403);
      this.addEntry(tx, u, c!, now, false);
      putUser(tx, u, now);
    });
  }

  /** One attempt per entry: reveals the secret seed and opens a server-timed run. */
  async startContestRun(uid: string, contestId: string) {
    const now = this.now;
    const token = uuid();
    return this.store.run(async (tx) => {
      const [u0, c0, e0, s0] = await tx.getAll([P.user(uid), P.contest(contestId), P.entry(contestId, uid), P.seed(contestId)]);
      player(u0 as UserDoc | null);
      const c = c0 as ContestDoc | null;
      const e = e0 as EntryDoc | null;
      if (!c || !e) fail('not_entered', 404);
      if (e!.startedAt) fail('already_played', 409);
      if (c!.status === 'settled' || c!.status === 'cancelled' || c!.closesAt <= now) fail('contest_closed', 409);
      if (c!.live && c!.startsAt > now + 1500) fail('not_started', 409);
      const seed = Number(s0?.seed);
      tx.merge(P.entry(contestId, uid), { startedAt: now, runToken: token });
      tx.create(P.run(token), { token, uid, gameId: c!.gameId, mode: c!.kind, contestId, seed, startedAt: now, finishedAt: null, score: null, flagged: null } satisfies RunDoc as unknown as Data);
      tx.merge(P.match(uid, contestId), { status: 'playing' });
      return { runToken: token, seed, gameId: c!.gameId };
    });
  }

  async submitContestScore(uid: string, token: string, score: number, rawStats: unknown) {
    const stats = cleanStats(rawStats);
    const now = this.now;
    const out = await this.store.run(async (tx) => {
      const [r0, u0] = await tx.getAll([P.run(token), P.user(uid)]);
      const run = r0 as RunDoc | null;
      const u = player(u0 as UserDoc | null);
      if (!run || run.uid !== uid || !run.contestId) fail('unknown_run', 404);
      if (run!.finishedAt) fail('already_submitted', 409);
      const cid = run!.contestId!;
      const c = (await tx.get<ContestDoc>(P.contest(cid)))!;
      const entries = await tx.query<EntryDoc>(`contests/${cid}/entries`, { limit: 500 });
      const verdict = judgeRun(run!.gameId, score, run!.startedAt, now, u.highScores[run!.gameId] ?? 0);
      // Rejected runs score 0 in the contest; review-flagged runs keep their score but are held.
      const stored = verdict !== null && !verdict.startsWith('review:') ? 0 : score;
      const xp = finishRun(u, run!, stored, stats, verdict, now);
      tx.merge(P.run(token), { finishedAt: now, score: stored, flagged: verdict });
      tx.merge(P.entry(cid, uid), { finishedAt: now, score: stored, flagged: verdict });
      tx.merge(P.match(uid, cid), { status: 'waiting', score: stored, flagged: verdict, xp });
      putUser(tx, u, now);
      const othersDone = entries.every((r) => r.id === uid || r.data.finishedAt != null);
      return { score: stored, flagged: verdict, contestId: cid, xp, ready: c.status === 'full' && othersDone && c.kind !== 'cup' };
    });
    if (out.ready) await this.settle(out.contestId);
    return { score: out.score, flagged: out.flagged, contestId: out.contestId, xp: out.xp };
  }

  /**
   * Pay out a contest. Pot = entries × entry minus the service fee (free contests pay a fixed coin
   * pool); places share it by payoutBps, tied places split their combined share. Unplayed entries
   * score 0. If fewer than 2 players joined, everyone is refunded. Idempotent.
   */
  async settle(contestId: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const c = await tx.get<ContestDoc>(P.contest(contestId));
      if (!c || c.status === 'settled' || c.status === 'cancelled') return false;
      const entries = (await tx.query<EntryDoc>(`contests/${contestId}/entries`, { limit: 500 })).map((r) => r.data);
      const users = (await tx.getAll<UserDoc>(entries.map((e) => P.user(e.uid)))).filter(Boolean) as UserDoc[];
      const byId = new Map(users.map((u) => [u.uid, u]));
      const n = entries.length;
      const done = { status: 'settled' as ContestDoc['status'], openKey: null, activeCloses: null, settledAt: now };

      if (n < 2) {
        for (const e of entries) {
          const u = byId.get(e.uid);
          if (!u) continue;
          if (c.entry > 0) post(tx, u, c.currency, c.entry, 'refund', c.id, now);
          tx.merge(P.match(u.uid, c.id), { status: 'cancelled', payout: c.entry, at: now });
          putUser(tx, u, now);
        }
        tx.merge(P.contest(c.id), { ...done, status: 'cancelled' });
        return true;
      }

      for (const e of entries) e.score = e.score ?? 0;
      entries.sort((a, b) => b.score! - a.score!);
      entries.forEach((e) => (e.rank = 1 + entries.filter((o) => o.score! > e.score!).length));

      const pot = c.entry * n;
      const pool = c.entry === 0 ? (c.currency === 'coins' ? c.freePool : 0) : pot - Math.floor((pot * c.rakeBps) / 10000);
      // Places paid: h2h → 1; arenas/cups → up to the table, never everyone.
      const paid = c.kind === 'h2h' ? 1 : Math.min(c.payoutBps.length, Math.max(1, n - 1));
      const bps = c.payoutBps.slice(0, paid);
      const bpsSum = bps.reduce((a, b) => a + b, 0);
      const tie = c.kind === 'h2h' && entries[0].score === entries[1].score;
      // Rival Coin contests are free and pay from the house (never from other players' coins).
      const house = c.currency === 'coins' && c.entry === 0;
      const housePool = c.kind === 'arena' ? ECONOMY.arenaPool : c.kind === 'cup' ? Math.min(c.freePool || ECONOMY.cupPool, ECONOMY.cupPool) : 0;
      const placed = new Set<string>();
      for (const e of entries) {
        if (tie) {
          e.payout = house ? ECONOMY.h2h.tie : c.entry; // h2h tie: stakes back, no fee
          continue;
        }
        const tied = entries.filter((o) => o.rank === e.rank).length;
        let share = 0;
        for (let i = e.rank!; i < e.rank! + tied; i++) share += bps[i - 1] ?? 0;
        if (share) placed.add(e.uid);
        if (house && c.kind === 'h2h') e.payout = e.rank === 1 ? ECONOMY.h2h.win : e.score! > 0 ? ECONOMY.h2h.played : 0;
        else e.payout = share ? Math.floor(((house ? housePool : pool) * share) / bpsSum / tied) : 0;
      }

      // Elo for head-to-head.
      if (c.kind === 'h2h') {
        const [a, b] = entries;
        const ua = byId.get(a.uid);
        const ub = byId.get(b.uid);
        if (ua && ub) {
          rankSeasonCheck(ua, now);
          rankSeasonCheck(ub, now);
          const sa = a.score! > b.score! ? 1 : a.score === b.score ? 0.5 : 0;
          const delta = elo(ua.rating, ub.rating, sa, 24) - ua.rating;
          a.ratingDelta = delta;
          b.ratingDelta = -delta;
          setRating(ua, ua.rating + delta, now);
          setRating(ub, ub.rating - delta, now);
          // Game-specific rating
          const g = c.gameId;
          const ga = ua.gameRatings?.[g] ?? START_RATING;
          const gb = ub.gameRatings?.[g] ?? START_RATING;
          const gd = elo(ga, gb, sa, 24) - ga;
          ua.gameRatings = { ...(ua.gameRatings ?? {}), [g]: Math.max(500, ga + gd) };
          ub.gameRatings = { ...(ub.gameRatings ?? {}), [g]: Math.max(500, gb - gd) };
        }
      }

      for (const e of entries) {
        const u = byId.get(e.uid);
        if (!u) continue;
        const won = !tie && e.rank === 1;
        const lost = !tie && !won && !placed.has(e.uid);
        const crowns = c.kind === 'h2h' ? (won ? 1 : 0) : c.kind === 'arena' ? (e.rank === 1 ? 2 : e.rank === 2 ? 1 : 0) : e.rank === 1 ? 3 : e.rank === 2 ? 2 : e.rank === 3 ? 1 : 0;
        if (house) {
          // Same pair can't farm each other: rewards stop after a few matches a day.
          const d = daily(u, now);
          const vsKey = c.kind === 'h2h' ? entries.find((o) => o.uid !== e.uid)?.uid ?? '' : '';
          const capped = vsKey && (d.vs?.[vsKey] ?? 0) >= ECONOMY.sameOpponentDaily;
          if (vsKey) d.vs = { ...(d.vs ?? {}), [vsKey]: (d.vs?.[vsKey] ?? 0) + 1 };
          if (vsKey && (d.vs?.[vsKey] ?? 0) > INTEGRITY.pairMatchesPerDay) flag(u, 'pair_farming');
          e.payout = capped ? 0 : earn(tx, u, e.payout, 'prize', c.id, now);
        } else if (e.payout > 0) post(tx, u, c.currency, e.payout, 'prize', c.id, now);
        let prizeItem: string | null = null;
        if (won && c.prizeItem) {
          if (this.owns(u, c.prizeItem)) earn(tx, u, ECONOMY.cupDuplicateItem, 'reward', `cup_item:${c.id}`, now);
          else {
            u.inventory.push(c.prizeItem);
            prizeItem = c.prizeItem;
          }
        }
        const levelBefore = levelFor(u.xp).level;
        const tierBefore = rankFor(u.rating - e.ratingDelta, (u.ratedMatches ?? u.matches) - (c.kind === 'h2h' ? 1 : 0)).tier;
        u.matches += 1;
        if (won) {
          const wk = isoWeek(now);
          const mo = new Date(now).toISOString().slice(0, 7);
          const p = u.period ?? { wk, wkWins: 0, mo, moWins: 0 };
          u.period = { wk, wkWins: (p.wk === wk ? p.wkWins : 0) + 1, mo, moWins: (p.mo === mo ? p.moWins : 0) + 1 };
        }
        if (won) u.wins += 1;
        else if (lost) u.losses += 1;
        u.crowns += crowns;
        // A Streak Shield (from the spinner) absorbs one loss.
        const shielded = lost && u.streak > 0 && (u.shields ?? 0) > 0;
        if (shielded) u.shields = (u.shields ?? 0) - 1;
        u.streak = won ? u.streak + 1 : lost && !shielded ? 0 : u.streak;
        u.bestStreak = Math.max(u.bestStreak, u.streak);
        if (won) {
          gainXp(u, 60, now);
          if (c.kind === 'cup') u.cupsWon += 1;
          if (c.kind === 'h2h') {
            daily(u, now).h2hWins += 1;
            weekly(u, now).h2hWins += 1;
          }
        }
        const levelAfter = levelFor(u.xp).level;
        const result = tie ? 'Tie' : won ? 'Victory' : c.kind === 'h2h' ? 'Defeat' : `#${e.rank} of ${n}`;
        notify(tx, u.uid, { type: 'match', title: `${result} · ${(GAME_NAMES as Record<string, string>)[c.gameId] ?? 'Match'}`, body: e.payout > 0 ? `+${e.payout.toLocaleString()} ${c.currency === 'usd' ? 'cents' : 'RC'}${e.ratingDelta ? ` · rating ${e.ratingDelta > 0 ? '+' : ''}${e.ratingDelta}` : ''}` : e.ratingDelta ? `Rating ${e.ratingDelta > 0 ? '+' : ''}${e.ratingDelta}` : 'Match settled', ref: c.id, push: c.kind !== 'cup' && !c.live }, now, `m_${c.id}`);
        if (levelAfter > levelBefore) notify(tx, u.uid, { type: 'level', title: `Level ${levelAfter}!`, body: 'You levelled up. Keep climbing.' }, now, `lvl_${levelAfter}`);
        const tierAfter = rankFor(u.rating, u.ratedMatches ?? u.matches).tier;
        if (c.kind === 'h2h' && tierAfter.id !== tierBefore.id) notify(tx, u.uid, { type: 'rank', title: `RivalRank: ${tierAfter.name}`, body: tierAfter.min > tierBefore.min ? 'Promoted. Nice work.' : 'Demoted — win it back.' }, now, `rank_${now}`);
        // Friends' feed: wins, promotions, cup podiums, streaks and level milestones.
        const gname = (GAME_NAMES as Record<string, string>)[c.gameId] ?? 'a match';
        if (c.kind === 'h2h' && tierAfter.min > tierBefore.min) activity(tx, u, 'rank', `reached ${tierAfter.name}`, now, `rank_${c.id}`);
        else if (won && c.kind === 'cup') activity(tx, u, 'cup', `won ${c.title ?? 'a cup'} in ${gname}`, now, `cup_${c.id}`, { game: c.gameId });
        else if (c.kind === 'cup' && e.rank && e.rank <= 3 && n >= 4) activity(tx, u, 'cup', `finished #${e.rank} in ${c.title ?? 'a cup'}`, now, `cup_${c.id}`, { game: c.gameId });
        else if (won && u.streak >= 3 && u.streak % 3 === 0) activity(tx, u, 'streak', `is on a ${u.streak}-win streak 🔥`, now, `streak_${c.id}`, { game: c.gameId });
        else if (won && c.kind !== 'cup') activity(tx, u, 'win', `won a ${c.kind === 'h2h' ? '1v1' : 'live arena'} in ${gname}`, now, `win_${c.id}`, { game: c.gameId });
        if (levelAfter > levelBefore && levelAfter % 5 === 0) activity(tx, u, 'level', `hit level ${levelAfter}`, now, `lvl_${levelAfter}`);
        const opponents = entries
          .filter((o) => o.uid !== e.uid)
          .slice(0, 9)
          .map((o) => ({ uid: o.uid, username: o.username, avatar: o.avatar, score: o.score, rank: o.rank }));
        tx.merge(P.entry(c.id, e.uid), { rank: e.rank, payout: e.payout, ratingDelta: e.ratingDelta, score: e.score });
        tx.merge(P.match(e.uid, c.id), { status: 'settled', rank: e.rank, payout: e.payout, ratingDelta: e.ratingDelta, crowns, score: e.score, size: n, opponents, prizeItem, at: now });
        putUser(tx, u, now);
      }
      // Winners ticker: the outright winner, if they scored and haven't hidden their profile (prize as actually paid).
      const top = !tie ? entries.find((e) => e.rank === 1 && entries.filter((o) => o.rank === 1).length === 1) : undefined;
      const wu = top ? byId.get(top.uid) : undefined;
      if (top && wu && (top.score ?? 0) > 0 && !top.flagged && !wu.hold && !wu.flagged && wu.settings?.publicProfile !== false) {
        const ann: Announcement = {
          id: c.id,
          at: now,
          username: top.username,
          gameId: c.gameId,
          type: c.live ? 'Live room' : c.invite ? 'Challenge' : c.kind === 'h2h' ? '1v1' : c.kind === 'arena' ? 'Arena' : 'Cup',
          players: n,
          score: top.score ?? 0,
          prize: top.payout,
          currency: c.currency,
          item: c.prizeItem && wu.inventory.includes(c.prizeItem) ? c.prizeItem : null,
        };
        tx.create(`announcements/${c.id}`, ann);
      }
      tx.merge(P.contest(c.id), done);
      // Append-only result record: written once at settlement, never updated by any code path.
      tx.create(`results/${c.id}`, {
        contestId: c.id, kind: c.kind, gameId: c.gameId, currency: c.currency, entry: c.entry, createdAt: c.createdAt, settledAt: now,
        standings: entries.map((e) => ({ uid: e.uid, username: e.username, score: e.score, rank: e.rank, payout: e.payout, ratingDelta: e.ratingDelta, flagged: e.flagged, finishedAt: e.finishedAt })),
      });
      return true;
    });
  }

  /** Settle when everyone in a full contest has finished or abandoned their run. */
  async maybeSettle(contestId: string) {
    const now = this.now;
    const c = await this.store.get<ContestDoc>(P.contest(contestId));
    if (!c || c.status === 'settled' || c.status === 'cancelled') return false;
    if (c.closesAt <= now) return this.settle(contestId);
    if (c.status !== 'full' || c.kind === 'cup') return false;
    const maxMs = GAME_RULES[c.gameId].maxDurationS * 1000;
    const entries = await this.store.query<EntryDoc>(`contests/${contestId}/entries`, { limit: 500 });
    const over = entries.every((r) => r.data.finishedAt != null || (r.data.startedAt != null && r.data.startedAt < now - maxMs));
    return over ? this.settle(contestId) : false;
  }

  /** Cron: settle every contest whose window has closed; keep cups scheduled. */
  async tick() {
    await this.ensureCups();
    const due = await this.store.query<ContestDoc>('contests', { where: [['activeCloses', '<=', this.now]], limit: 100 });
    let n = 0;
    for (const r of due) if (await this.settle(r.id)) n++;
    return n;
  }

  /** Keep one cup per template open for its current time window (deterministic ids: no duplicates). */
  async ensureCups() {
    const now = this.now;
    const slots = CUPS.map((t) => {
      const span = t.hours * 3_600_000;
      const period = Math.floor(now / span);
      return { t, id: `cup-${t.id}-${period}`, startsAt: period * span, closesAt: (period + 1) * span };
    });
    await this.store.run(async (tx) => {
      const have = await tx.getAll<ContestDoc>(slots.map((s) => P.contest(s.id)));
      slots.forEach((s, i) => {
        if (have[i]) return;
        const c: ContestDoc = {
          id: s.id, kind: 'cup', gameId: s.t.gameId, currency: 'coins', entry: s.t.entry, size: s.t.size, rakeBps: s.t.entry ? CONFIG.rakeBps : 0, payoutBps: CUP_BPS,
          status: 'open', openKey: 'cup', activeCloses: s.closesAt, title: s.t.title, badge: s.t.badge, description: s.t.description, templateId: s.t.id, prizeItem: s.t.prizeItem ?? null,
          freePool: s.t.freePool, startsAt: s.startsAt, closesAt: s.closesAt, createdAt: now, settledAt: null, count: 0, players: [], devices: [],
        };
        tx.create(P.contest(s.id), c as unknown as Data);
        tx.create(P.seed(s.id), { seed: newSeed() });
      });
    });
  }

  // ---------------------------------------------------------------- rewards

  async claimQuest(uid: string, questId: string) {
    const now = this.now;
    const q = questsForDay(utcDay(now)).find((x) => x.id === questId) ?? fail('unknown_quest');
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      const d = daily(u, now);
      if (d.claimed.includes(questId)) fail('already_claimed', 409);
      if (questProgress(u, questId, now) < q.target) fail('quest_not_complete');
      const coinsGot = earn(tx, u, q.rewardCoins, 'reward', `quest:${questId}:${d.day}`, now, true);
      d.claimed.push(questId);
      weekly(u, now).quests += 1;
      const xpGot = gainXp(u, q.rewardXp, now);
      putUser(tx, u, now);
      return { coins: coinsGot, xp: xpGot };
    });
  }

  async claimSeason(uid: string, tier: number, vip: boolean) {
    const t = SEASON_TIERS.find((s) => s.tier === tier) ?? fail('unknown_tier');
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      if (u.xp < t.xpRequired) fail('tier_locked');
      if (vip && !u.isVip) fail('not_vip', 403);
      const key = vip ? 'vip' : 'free';
      if (u.seasonClaims[key].includes(tier)) fail('already_claimed', 409);
      const reward = vip ? t.vipReward : t.freeReward;
      if (reward.type === 'coins') earn(tx, u, Number(reward.value), 'reward', `season:${key}:${tier}`, now, true);
      else if (!u.inventory.includes(String(reward.value))) u.inventory.push(String(reward.value));
      u.seasonClaims[key] = [...u.seasonClaims[key], tier];
      putUser(tx, u, now);
      return { reward };
    });
  }

  /**
   * Lucky Spin (free every 5 hours). The result is chosen here with a secure random number —
   * the wheel on screen only animates to it. See lib/spin.ts for the segments and odds.
   */
  async spin(uid: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      const st = u.spin ?? { nextAt: 0, total: 0 };
      const free = st.free === true;
      if (!free && now < st.nextAt) fail('spin_not_ready', 429);
      rate(u, 'spin', 6, 60_000, now);
      // Unbiased pick in [0, total): reject the top sliver of the 32-bit range.
      const lim = Math.floor(0x1_0000_0000 / SPIN_TOTAL_WEIGHT) * SPIN_TOTAL_WEIGHT;
      let r = 0;
      do r = globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
      while (r >= lim);
      const index = pickSegment(r % SPIN_TOTAL_WEIGHT);
      const seg = SPIN_SEGMENTS[index];
      const ref = `${now.toString(36)}${(st.total ?? 0).toString(36)}`;
      const out: { index: number; segment: string; coins: number; xp: number; item: string | null; boosts: BoostKind[]; boostMs: number; shields: number; respin: boolean } = {
        index, segment: seg.id, coins: 0, xp: 0, item: null, boosts: [], boostMs: 0, shields: 0, respin: false,
      };
      const rw = seg.reward;
      if (rw.kind === 'coins') {
        post(tx, u, 'coins', rw.amount, 'spin', ref, now);
        out.coins = rw.amount;
      } else if (rw.kind === 'xp') {
        u.xp += rw.amount;
        out.xp = rw.amount;
      } else if (rw.kind === 'boost') {
        u.boosts = { ...(u.boosts ?? {}) };
        for (const b of rw.boosts) {
          // Stacks: a running boost is extended (up to BOOST_MAX_MS from now).
          const from = Math.max(now, u.boosts[b] ?? 0);
          u.boosts[b] = Math.min(now + BOOST_MAX_MS, from + rw.ms);
        }
        out.boosts = rw.boosts;
        out.boostMs = rw.ms;
      } else if (rw.kind === 'shield') {
        u.shields = Math.min(3, (u.shields ?? 0) + rw.charges);
        out.shields = rw.charges;
      } else if (rw.kind === 'item') {
        // A random cosmetic of those rarities the player doesn't own, still on sale; coins if none.
        const pool = COSMETICS_CATALOG.filter(
          (i) => rw.rarities.includes(i.rarity as never) && !i.isUnlockedDefault && !i.exclusive && i.id !== 'none' && i.cost > 0 && !i.disabled && !i.availableUntil && !this.owns(u, i.id),
        );
        for (let tries = 0; tries < 6 && pool.length && !out.item; tries++) {
          const k = globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % pool.length;
          const ov = await tx.get<CatalogDoc>(`catalog/${pool[k].id}`);
          if (ov?.disabled) {
            pool.splice(k, 1);
            continue;
          }
          out.item = pool[k].id;
        }
        if (out.item) u.inventory.push(out.item);
        else {
          post(tx, u, 'coins', rw.fallbackCoins, 'spin', ref, now);
          out.coins = rw.fallbackCoins;
        }
      } else if (rw.kind === 'respin') {
        out.respin = true;
      }
      u.spin = { nextAt: free ? st.nextAt : now + SPIN_COOLDOWN_MS, free: out.respin, total: (st.total ?? 0) + 1 };
      tx.create(`users/${uid}/spins/${ref}`, { at: now, ...out });
      putUser(tx, u, now);
      return { ...out, nextAt: u.spin.nextAt, free: out.respin, balance: u.coins, boostsUntil: u.boosts ?? {}, shieldsTotal: u.shields ?? 0 };
    });
  }

  /** Daily login reward; consecutive days raise it (see ECONOMY.login). */
  async claimLogin(uid: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      const day = utcDay(now);
      if (u.login?.last === day) fail('already_claimed', 409);
      const streak = u.login?.last === utcDay(now - 86_400_000) ? u.login.streak + 1 : 1;
      const amount = loginReward(streak);
      earn(tx, u, amount, 'reward', `login:${day}`, now, true);
      u.login = { last: day, streak };
      putUser(tx, u, now);
      return { coins: amount, streak };
    });
  }

  async claimWeekly(uid: string, challengeId: string) {
    const now = this.now;
    const week = isoWeek(now);
    const def = weeklyFor(week).find((w) => w.id === challengeId) ?? fail('unknown_challenge');
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      const w = weekly(u, now);
      if (w.claimed.includes(def.id)) fail('already_claimed', 409);
      if (weeklyProgress(w, def) < def.target) fail('challenge_not_complete');
      earn(tx, u, def.reward, 'reward', `weekly:${def.id}:${week}`, now, true);
      w.claimed = [...w.claimed, def.id];
      putUser(tx, u, now);
      return { coins: def.reward };
    });
  }

  async claimAchievement(uid: string, achievementId: string) {
    const def = ACHIEVEMENTS.find((a) => a.id === achievementId) ?? fail('unknown_achievement');
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      const got = u.achievements ?? [];
      if (got.includes(def.id)) fail('already_claimed', 409);
      if (achievementValue(u, def.metric) < def.target) fail('achievement_locked');
      earn(tx, u, def.reward, 'reward', `achievement:${def.id}`, now, true);
      u.achievements = [...got, def.id];
      u.achievementsAt = { ...(u.achievementsAt ?? {}), [def.id]: now };
      putUser(tx, u, now);
      return { coins: def.reward };
    });
  }

  /**
   * One-time: work out lifetime RC earned/spent from the ledger for accounts created before the
   * wallet tracked them. Balances themselves are never touched.
   */
  private async migrateLifetime(uid: string) {
    const rows = await this.store.query<{ currency: string; amount: number; kind: string }>(`users/${uid}/ledger`, { orderBy: ['at', 'desc'], limit: 5000 });
    let earned = 0;
    let spent = 0;
    for (const { data: r } of rows) {
      if (r.currency !== 'coins') continue;
      if (r.amount < 0) spent += -r.amount;
      else if (r.kind === 'refund') spent -= r.amount;
      else earned += r.amount;
    }
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(uid));
      if (!u || u.rcEarned !== undefined) return;
      tx.merge(P.user(uid), { rcEarned: earned, rcSpent: Math.max(0, spent) });
    });
  }

  /**
   * A private free 1v1 between two given players (both entered, same secret seed) — used by
   * knockout brackets. Call inside a transaction after all reads; `a` and `b` are written.
   */
  pairDuel(tx: Tx, a: UserDoc, b: UserDoc, gameId: string, hours: number, title: string, bracket: string, now: number) {
    if (!GAME_RULES[gameId]) fail('unknown_game');
    const c: ContestDoc = {
      id: uuid(), kind: 'h2h', gameId, currency: 'coins', entry: 0, size: 2, rakeBps: 0, payoutBps: payoutBps('h2h'),
      status: 'open', openKey: null, activeCloses: now + hours * 3_600_000, title, badge: null, description: null, templateId: null, prizeItem: null,
      freePool: 0, startsAt: now, closesAt: now + hours * 3_600_000, createdAt: now, settledAt: null, count: 0, players: [], devices: [], bracket,
    };
    tx.create(P.seed(c.id), { seed: newSeed() });
    this.addEntry(tx, a, c, now, true, false); // contest written once, by the second entry
    this.addEntry(tx, b, c, now, true);
    putUser(tx, a, now);
    putUser(tx, b, now);
    return c.id;
  }

  // ----------------------------------------------------------- coin packs (real money → RC)

  /** May this player start a checkout for `packId`? Returns the pack (price comes from the server table). */
  async coinPackAllowed(uid: string, packId: string) {
    const pack = packById(packId) ?? fail('bad_pack');
    const now = this.now;
    const u = player(await this.store.get<UserDoc>(P.user(uid)));
    if (u.banned) fail('account_suspended', 403);
    if (!u.username) fail('no_profile', 403);
    const buys = (u.coinBuys ?? []).filter((b) => b.at > now - 30 * 86_400_000);
    const day = buys.filter((b) => b.at > now - 86_400_000).reduce((a, b) => a + b.cents, 0);
    if (day + pack.cents > LIMITS.dailyCents) fail('purchase_limit', 403);
    const minor = !u.dob || ageOn(u.dob, now) < 18;
    if (minor && buys.reduce((a, b) => a + b.cents, 0) + pack.cents > LIMITS.minorMonthlyCents) fail('purchase_limit_minor', 403);
    return { pack, user: u, firstBonus: !u.packBonusUsed };
  }

  /**
   * Stripe says a coin pack was paid → credit it. Idempotent per checkout session (ledger id
   * coinpack:<session>), so webhook retries never credit twice. Coins bypass the daily earning cap.
   */
  async creditCoinPack(uid: string, packId: string, sessionId: string, paidCents: number) {
    const pack = packById(packId) ?? fail('bad_pack');
    if (paidCents < pack.cents) fail('bad_amount'); // never credit more than was paid for
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, prior] = await tx.getAll([P.user(uid), P.ledger(uid, `coinpack:${sessionId}`)]);
      const u = u0 as UserDoc | null;
      if (!u) fail('no_profile', 404);
      if (prior) return { credited: false, coins: 0, balance: u!.coins };
      const bonus = u!.packBonusUsed ? 0 : Math.round((pack.coins * FIRST_BONUS_PCT) / 100);
      u!.packBonusUsed = true;
      post(tx, u!, 'coins', pack.coins, 'coinpack', sessionId, now);
      if (bonus) post(tx, u!, 'coins', bonus, 'coinpack_bonus', sessionId, now);
      if (pack.boosts?.length) {
        u!.boosts = { ...(u!.boosts ?? {}) };
        for (const b of pack.boosts) u!.boosts[b.kind] = Math.min(now + BOOST_MAX_MS, Math.max(now, u!.boosts[b.kind] ?? 0) + b.hours * 3_600_000);
      }
      if (pack.shields) u!.shields = (u!.shields ?? 0) + pack.shields;
      const gotItem = pack.item && !u!.inventory.includes(pack.item) ? pack.item : null;
      if (gotItem) u!.inventory.push(gotItem);
      u!.coinBuys = [...(u!.coinBuys ?? []).filter((b) => b.at > now - 30 * 86_400_000), { at: now, cents: pack.cents }];
      putUser(tx, u!, now);
      tx.set(`purchases/${sessionId}`, { id: sessionId, uid, pack: pack.id, cents: paidCents, coins: pack.coins + bonus, item: gotItem, at: now, status: 'paid' });
      notify(tx, uid, { type: 'purchase', title: `+${(pack.coins + bonus).toLocaleString('en-US')} Rival Coins`, body: `${pack.name}${bonus ? ` · includes your +${FIRST_BONUS_PCT}% first-purchase bonus` : ''}. Thanks for supporting RivalArcade!` }, now, `coinpack_${sessionId}`);
      return { credited: true, coins: pack.coins + bonus, balance: u!.coins };
    });
  }

  /** Refund or chargeback: take the pack's coins back (as many as are left) and flag the account if short. */
  async reverseCoinPack(sessionId: string, reason: 'refund' | 'dispute') {
    const now = this.now;
    const p = await this.store.get<{ uid: string; coins: number; item: string | null; status: string }>(`purchases/${sessionId}`);
    if (!p || p.status !== 'paid') return { reversed: false };
    return this.store.run(async (tx) => {
      const [u0, cur] = await tx.getAll([P.user(p.uid), `purchases/${sessionId}`]);
      const u = u0 as UserDoc | null;
      if (!u || (cur as { status: string } | null)?.status !== 'paid') return { reversed: false };
      const take = Math.min(u.coins, p.coins);
      if (take > 0) post(tx, u, 'coins', -take, `coinpack_${reason}`, sessionId, now);
      if (take < p.coins) flag(u, 'chargeback_short');
      if (p.item) u.inventory = u.inventory.filter((i) => i !== p.item);
      putUser(tx, u, now);
      tx.merge(`purchases/${sessionId}`, { status: reason === 'refund' ? 'refunded' : 'disputed', reversedAt: now, clawedBack: take });
      return { reversed: true, clawedBack: take };
    });
  }

  async coinPurchases(uid: string) {
    const rows = await this.store.query<{ pack: string; cents: number; coins: number; at: number; status: string }>('purchases', { where: [['uid', '==', uid]], limit: 50 });
    return rows.map((r) => r.data).sort((a, b) => b.at - a.at);
  }

  /** Welcome tour reward: once per account, after finishing a first game. */
  async claimStarter(uid: string) {
    const now = this.now;
    return this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      if (u.starterClaimed) fail('already_claimed', 409);
      if (!Object.keys(u.highScores ?? {}).length && !u.matches) fail('play_first', 409);
      u.starterClaimed = true;
      post(tx, u, 'coins', STARTER_RC, 'starter', 'welcome', now);
      putUser(tx, u, now);
      return { coins: STARTER_RC, balance: u.coins };
    });
  }

  async setSettings(uid: string, settings: { publicProfile: boolean; showActivity: boolean; reminders?: boolean }) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      u.settings = { publicProfile: settings.publicProfile !== false, showActivity: settings.showActivity !== false, reminders: settings.reminders !== false };
      putUser(tx, u, now);
    });
  }

  async activateVip(uid: string) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      if (u.isVip) return;
      post(tx, u, 'coins', -CONFIG.vipCost, 'purchase', 'vip_pass', now);
      u.isVip = true;
      putUser(tx, u, now);
    });
  }

  // ---------------------------------------------------------------- money (server/webhook only)

  /** Remaining deposit allowance for the next 24h, after the player's own limit. */
  async depositAllowance(uid: string) {
    const u = player(await this.store.get<UserDoc>(P.user(uid)));
    const now = this.now;
    const used = u.deposits.filter((d) => d.at > now - 86_400_000).reduce((a, d) => a + d.cents, 0);
    const cap = Math.min(CONFIG.maxDailyDepositCents, u.depositLimitCents ?? Infinity);
    return { remaining: Math.max(0, cap - used), user: u };
  }

  /** Idempotent per Stripe reference (the webhook may deliver twice). */
  async creditDeposit(uid: string, cents: number, ref: string) {
    if (!Number.isInteger(cents) || cents <= 0) fail('bad_amount');
    const now = this.now;
    return this.store.run(async (tx) => {
      const [u0, prior] = await tx.getAll([P.user(uid), P.ledger(uid, `deposit:${ref}`)]);
      const u = u0 as UserDoc | null;
      if (!u) fail('no_profile', 404);
      if (prior) return { credited: false, cashCents: u!.cashCents };
      post(tx, u!, 'usd', cents, 'deposit', ref, now);
      u!.deposits = [...u!.deposits.filter((d) => d.at > now - 86_400_000), { at: now, cents }];
      putUser(tx, u!, now);
      return { credited: true, cashCents: u!.cashCents };
    });
  }

  async requestWithdrawal(uid: string, cents: number) {
    if (!Number.isInteger(cents) || cents < CONFIG.minWithdrawalCents) fail('min_withdrawal');
    const now = this.now;
    const id = uuid();
    await this.store.run(async (tx) => {
      const u = player(await tx.get<UserDoc>(P.user(uid)));
      if (u.kycStatus !== 'verified') fail('id_not_verified', 403);
      if (!u.payoutsEnabled || !u.stripeAccountId) fail('payouts_not_set_up', 403);
      if (ageOn(u.kycDob ?? u.dob!, now) < CONFIG.minCashAge) fail('underage', 403);
      if (u.riskFlags.some((f) => f.startsWith('run:') || f === 'shared_device')) fail('account_review', 403);
      rate(u, 'withdraw', 5, 86_400_000, now);
      post(tx, u, 'usd', -cents, 'withdrawal', id, now);
      tx.create(`withdrawals/${id}`, { id, uid, cents, status: 'pending', account: u.stripeAccountId, transferId: null, failure: null, createdAt: now, updatedAt: now });
      putUser(tx, u, now);
    });
    return id;
  }

  /** A failed payout returns the money to the player's balance. */
  async finishWithdrawal(id: string, ok: boolean, transferId: string | null, failure: string | null) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const w = await tx.get<Data>(`withdrawals/${id}`);
      if (!w || w.status !== 'pending') return;
      const u = await tx.get<UserDoc>(P.user(String(w.uid)));
      tx.merge(`withdrawals/${id}`, { status: ok ? 'paid' : 'failed', transferId, failure, updatedAt: now });
      if (!ok && u) {
        post(tx, u, 'usd', Number(w.cents), 'withdrawal_reversal', id, now);
        putUser(tx, u, now);
      }
    });
  }

  async setKyc(uid: string, status: UserDoc['kycStatus'], dob: string | null) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(uid));
      if (!u) return;
      if (u.kycStatus === 'verified' && status !== 'verified') return;
      u.kycStatus = status;
      if (dob) u.kycDob = dob;
      if (status === 'verified' && dob && u.dob && dob !== u.dob) flag(u, 'dob_mismatch');
      putUser(tx, u, now);
    });
  }

  async setStripe(uid: string, patch: { customerId?: string; accountId?: string; payoutsEnabled?: boolean }) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(uid));
      if (!u) return;
      if (patch.customerId) u.stripeCustomerId = patch.customerId;
      if (patch.accountId) u.stripeAccountId = patch.accountId;
      if (patch.payoutsEnabled != null) u.payoutsEnabled = patch.payoutsEnabled;
      putUser(tx, u, now);
    });
  }

  async setBan(uid: string, banned: boolean, reason: string | null) {
    const now = this.now;
    await this.store.run(async (tx) => {
      const u = await tx.get<UserDoc>(P.user(uid));
      if (!u) return;
      u.banned = banned;
      u.banReason = reason;
      if (!banned) u.banUntil = null;
      putUser(tx, u, now);
    });
  }

  /** Contact-form message (support/{id}); reviewed in the Firebase console. */
  async supportTicket(t: { name: string; email: string; username: string; topic: string; message: string; ip: string }) {
    const id = uuid();
    const now = this.now;
    await this.store.run(async (tx) => {
      tx.create(`support/${id}`, { id, ...t, status: 'open', createdAt: now });
    });
    return id;
  }

  // ---------------------------------------------------------------- reads (what the app shows)

  /** Everything the app needs about the signed-in player (no internal flags). */
  async me(uid: string) {
    let u = await this.store.get<UserDoc>(P.user(uid));
    if (!u) return null;
    // A timed suspension that ran out lifts itself the next time the player opens the app.
    if (u.banned && u.banUntil && u.banUntil <= this.now) {
      await this.setBan(uid, false, null);
      u = (await this.store.get<UserDoc>(P.user(uid)))!;
    }
    if (u.rcEarned === undefined && u.username) {
      await this.migrateLifetime(uid);
      u = (await this.store.get<UserDoc>(P.user(uid)))!;
    }
    const now = this.now;
    const day = utcDay(now);
    const d = u.daily?.day === day ? u.daily : freshDaily(day);
    const quests = questsForDay(day).map((q) => {
      const progress = Math.min(q.target, questProgress(u, q.id, now));
      return { ...q, progress, completed: progress >= q.target, claimed: d.claimed.includes(q.id) };
    });
    return {
      uid: u.uid, phone: u.phone, username: u.username, avatar: u.avatar, dobSet: !!u.dob, adult: !!u.dob && ageOn(u.dob, now) >= CONFIG.minCashAge,
      coins: u.coins, cashCents: u.cashCents, inventory: u.inventory, rating: u.rating, crowns: u.crowns, xp: u.xp, wins: u.wins, losses: u.losses,
      matches: u.matches, streak: u.streak, bestStreak: u.bestStreak, cupsWon: u.cupsWon, highScores: u.highScores, isVip: u.isVip, seasonClaims: u.seasonClaims,
      kycStatus: u.kycStatus, payoutsEnabled: u.payoutsEnabled, depositLimitCents: u.depositLimitCents, selfExcludedUntil: u.selfExcludedUntil,
      banned: u.banned, banReason: u.banned ? u.banReason : null, banUntil: u.banned ? (u.banUntil ?? null) : null, underReview: u.riskFlags.some((f) => f.startsWith('run:') || f === 'shared_device'), quests, questDay: day, serverTime: now,
      wallet: {
        dailyCap: ECONOMY.dailyCap,
        earnedToday: d.earned ?? 0,
        remainingToday: Math.max(0, ECONOMY.dailyCap - (d.earned ?? 0)),
        lifetimeEarned: u.rcEarned ?? 0,
        lifetimeSpent: u.rcSpent ?? 0,
      },
      spin: { nextAt: u.spin?.nextAt ?? 0, ready: (u.spin?.free ?? false) || now >= (u.spin?.nextAt ?? 0), free: u.spin?.free === true, total: u.spin?.total ?? 0, cooldownMs: SPIN_COOLDOWN_MS },
      boosts: { coins2x: boostLeft(u.boosts, 'coins2x', now) > 0 ? u.boosts!.coins2x! : 0, xp2x: boostLeft(u.boosts, 'xp2x', now) > 0 ? u.boosts!.xp2x! : 0 },
      shields: u.shields ?? 0,
      firstPackBonus: !u.packBonusUsed,
      login: {
        claimedToday: u.login?.last === day,
        streak: u.login?.last === day || u.login?.last === utcDay(now - 86_400_000) ? u.login.streak : 0,
        nextReward: loginReward(u.login?.last === day ? u.login.streak + 1 : u.login?.last === utcDay(now - 86_400_000) ? u.login.streak + 1 : 1),
      },
      weekly: (() => {
        const wk = isoWeek(now);
        const w = u.weekly?.week === wk ? u.weekly : freshWeekly(wk);
        return {
          week: wk,
          challenges: weeklyFor(wk).map((c) => {
            const progress = Math.min(c.target, weeklyProgress(w, c));
            return { ...c, progress, completed: progress >= c.target, claimed: w.claimed.includes(c.id) };
          }),
        };
      })(),
      achievements: ACHIEVEMENTS.map((a) => {
        const progress = Math.min(a.target, achievementValue(u!, a.metric));
        return { ...a, progress, completed: progress >= a.target, claimed: (u!.achievements ?? []).includes(a.id), claimedAt: u!.achievementsAt?.[a.id] ?? null };
      }),
      rank: (() => {
        const season = rankSeasonOf(now);
        // Before their first match of a new season, show what the reset will make their rating.
        const rating = u!.rankSeason && u!.rankSeason !== season ? seasonReset(u!.rating) : u!.rating;
        const r = rankFor(rating, u!.ratedMatches ?? u!.matches);
        return {
          rating, tier: r.tier.id, tierName: r.tier.name, placed: r.placed, placementLeft: r.placementLeft, next: r.next?.name ?? null, nextAt: r.next?.min ?? null, progress: r.progress,
          peak: u!.peakRating ?? u!.rating, season, history: (u!.rankHistory ?? []).slice(-20), seasons: u!.rankSeasons ?? [], gameRatings: u!.gameRatings ?? {},
        };
      })(),
      level: levelFor(u.xp),
      friendsCount: u.friendsCount ?? 0,
      settings: { publicProfile: true, showActivity: true, reminders: true, ...u.settings },
      memberSince: u.createdAt,
    };
  }

  /** Your recent matches; open contests past their window are settled on the way. */
  async history(uid: string) {
    const rows = await this.store.query<MatchDoc>(`users/${uid}/matches`, { orderBy: ['at', 'desc'], limit: 40 });
    let changed = false;
    for (const r of rows) {
      const m = r.data;
      if (m.contestId && (m.status === 'waiting' || m.status === 'joined' || m.status === 'playing') && m.kind !== 'cup') {
        if (await this.maybeSettle(m.contestId)) changed = true;
      }
    }
    return changed ? (await this.store.query<MatchDoc>(`users/${uid}/matches`, { orderBy: ['at', 'desc'], limit: 40 })).map((r) => r.data) : rows.map((r) => r.data);
  }

  async match(uid: string, id: string) {
    const m = await this.store.get<MatchDoc>(P.match(uid, id));
    if (m?.contestId && m.status !== 'settled' && m.status !== 'cancelled' && m.kind !== 'cup') {
      if (await this.maybeSettle(m.contestId)) return this.store.get<MatchDoc>(P.match(uid, id));
    }
    return m;
  }

  async ledger(uid: string) {
    return (await this.store.query<Data>(`users/${uid}/ledger`, { orderBy: ['at', 'desc'], limit: 50 })).map((r) => r.data);
  }

  async leaderboard() {
    const rows = await this.store.query<ReturnType<typeof publicView>>('public', { orderBy: ['rating', 'desc'], limit: 120 });
    return rows
      .map((r) => r.data)
      .filter((p) => p.matches > 0 && !p.banned)
      .slice(0, 50)
      .map((p, i) => ({ ...p, place: i + 1 }));
  }

  /** Live cups with the standings (cups are public), plus your entry. */
  async cups(uid: string) {
    await this.ensureCups();
    const now = this.now;
    const rows: Row<ContestDoc>[] = await this.store.query<ContestDoc>('contests', { where: [['openKey', '==', 'cup']], limit: 40 });
    const live = rows.map((r) => r.data).filter((c) => c.status !== 'settled' && c.status !== 'cancelled');
    const out = [];
    for (const c of live.sort((a, b) => a.closesAt - b.closesAt)) {
      if (c.closesAt <= now) {
        await this.settle(c.id);
        continue;
      }
      const top = await this.store.query<EntryDoc>(`contests/${c.id}/entries`, { orderBy: ['score', 'desc'], limit: 10 });
      const mine = await this.store.get<EntryDoc>(P.entry(c.id, uid));
      const pool = c.entry === 0 ? Math.min(c.freePool || ECONOMY.cupPool, ECONOMY.cupPool) : Math.floor(c.entry * c.count * (1 - c.rakeBps / 10000));
      out.push({
        id: c.id, title: c.title, badge: c.badge, description: c.description, gameId: c.gameId, entry: c.entry, currency: c.currency, size: c.size, count: c.count,
        startsAt: c.startsAt, closesAt: c.closesAt, prizeItem: c.prizeItem, pool, payoutBps: c.payoutBps, status: c.status,
        top: top.map((r) => ({ uid: r.data.uid, username: r.data.username, avatar: r.data.avatar, score: r.data.score })),
        mine: mine ? { joined: true, played: !!mine.startedAt, score: mine.score } : null,
      });
    }
    return out;
  }
}
