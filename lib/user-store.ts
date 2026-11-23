'use client';
/**
 * The signed-in player's state, loaded from the game server. Nothing here is trusted: balances,
 * inventory, ratings and results all come from the server, and every action is a server call.
 * Components read it with useUserStore(); actions are on userStore.
 */
import { useSyncExternalStore } from 'react';
import type { AvatarConfig, CosmeticCategory, MatchHistoryItem, PlayerStats } from './avatar-types';
import { COSMETICS_CATALOG, getStarterAvatar } from './cosmetics-catalog';
import { GAME_NAMES, type GameId, type MatchMode } from './game-types';
import { itemsOn, withItem } from './avatar-slots';
import type { DailyQuest } from './quests';
import { ECONOMY } from './economy';
import { applyCatalogChanges } from './cosmetics-catalog';
import { levelFor as levelOf, rankFor, PLACEMENT_MATCHES, START_RATING } from './rivalrank';
import type { AchievementDef, WeeklyDef } from './progression';
import { SEASON_TIERS, type SeasonTierReward } from './season';
import { clearRef, pendingRef } from './client/referral';
import { GUEST, LIVE_SYNC, TEST_AUTH, authConfigured, deviceHash, onSession, signOut, stopGuest, type Session } from './client/auth';

export { SEASON_TIERS };
export type { SeasonTierReward, DailyQuest };

export type Phase = 'loading' | 'unconfigured' | 'signed_out' | 'needs_phone' | 'needs_profile' | 'ready' | 'error';

export interface CashInfo {
  mode: 'off' | 'test' | 'live';
  allowed: boolean;
  region: string | null;
  entries: number[];
  minWithdrawalCents: number;
}

export interface Account {
  phone: string | null;
  kycStatus: 'none' | 'pending' | 'verified' | 'rejected';
  payoutsEnabled: boolean;
  depositLimitCents: number | null;
  selfExcludedUntil: number | null;
  adult: boolean;
  underReview: boolean;
  /** Suspended by an admin (until = timed suspension end). */
  suspended?: { reason: string | null; until: number | null } | null;
}

export interface Cup {
  id: string;
  title: string;
  badge: string;
  description: string;
  gameId: GameId;
  entry: number;
  currency: 'coins' | 'usd';
  size: number;
  count: number;
  startsAt: number;
  closesAt: number;
  prizeItem: string | null;
  pool: number;
  payoutBps: number[];
  status: string;
  top: { uid: string; username: string; avatar: AvatarConfig | null; score: number | null }[];
  mine: { joined: boolean; played: boolean; score: number | null } | null;
}

export interface LeaderRow {
  uid: string;
  username: string;
  avatar: AvatarConfig | null;
  rating: number;
  crowns: number;
  wins: number;
  losses: number;
  matches: number;
  place: number;
  highScores: Record<string, number>;
}

/** Server match record (users/{uid}/matches/{id}). */
export interface ServerMatch {
  id: string;
  contestId: string | null;
  kind: 'h2h' | 'arena' | 'cup' | 'practice';
  gameId: GameId;
  currency: 'coins' | 'usd';
  entry: number;
  title: string | null;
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

export interface UserState {
  phase: Phase;
  /** Playing without an account (progress on this device; no real-player matches). */
  guest: boolean;
  /** Guests who could create an account (sign-in is live), not a guest-only deployment. */
  canRegister: boolean;
  /** Show the "save your progress" prompt (guests, after some games). */
  guestNudge: boolean;
  /** Open games holding the guest prompt back. */
  nudgeHeld: number;
  /** What moved over from guest play when this account was created (shown once). */
  guestCarry: { coins: number; items: number; xp: number } | null;
  /** Just redeemed a friend's invite: show the welcome bonus once. */
  inviteWelcome: { coins: number; inviter: string } | null;
  error: string | null;
  session: { uid: string; phone: string | null; provider: Session['provider'] } | null;
  username: string;
  tagline: string;
  avatar: AvatarConfig;
  stats: PlayerStats;
  cashCents: number;
  inventory: string[];
  matchHistory: MatchHistoryItem[];
  serverMatches: ServerMatch[];
  quests: DailyQuest[];
  questDay: string;
  seasonXp: number;
  seasonTier: number;
  isVip: boolean;
  vipCost: number;
  claimedFreeTiers: number[];
  claimedVipTiers: number[];
  account: Account;
  cash: CashInfo;
  coinEntries: number[];
  cups: Cup[];
  leaderboard: LeaderRow[];
  wallet: WalletInfo;
  login: { claimedToday: boolean; streak: number; nextReward: number };
  /** Lucky Spin: when the next spin unlocks (server clock), and a pending free respin. */
  spin: { nextAt: number; ready: boolean; free: boolean; total: number; cooldownMs: number };
  /** Power-ups from the spinner: when each ends (ms since epoch, 0 = off). */
  boosts: { coins2x: number; xp2x: number };
  /** Streak Shield charges. */
  shields: number;
  /** No coin pack bought yet → first purchase gets +50%. */
  firstPackBonus: boolean;
  /** Server time minus this device's clock (so countdowns are right even if the phone's clock is off). */
  clockSkew: number;
  weekly: { week: string; challenges: WeeklyChallenge[] };
  achievements: Achievement[];
  rank: RankState;
  friendsCount: number;
  settings: { publicProfile: boolean; showActivity: boolean; reminders: boolean };
  isAdmin: boolean;
  /** owner (everything) or moderator (players & reports); null for players. Display only — the server decides. */
  adminRole: 'owner' | 'moderator' | null;
  memberSince: number | null;
  /** Bumps when admin marketplace changes are applied (re-renders the shop). */
  catalogVersion: number;
}

export interface RankState {
  rating: number;
  tier: string;
  tierName: string;
  placed: boolean;
  placementLeft: number;
  next: string | null;
  nextAt: number | null;
  progress: number;
  peak: number;
  season: string;
  history: { at: number; rating: number }[];
  seasons: { season: string; rating: number; peak: number }[];
  gameRatings: Record<string, number>;
}

export interface WalletInfo {
  dailyCap: number;
  earnedToday: number;
  remainingToday: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
}
export type WeeklyChallenge = WeeklyDef & { progress: number; completed: boolean; claimed: boolean };
export type Achievement = AchievementDef & { progress: number; completed: boolean; claimed: boolean; claimedAt?: number | null };
/** One row of the Rival Coins / cash ledger. */
export interface LedgerRow {
  currency: 'coins' | 'usd';
  amount: number;
  balanceAfter: number;
  kind: string;
  ref: string;
  at: number;
}

export const tierForRating = (rating: number): PlayerStats['tier'] => rankFor(rating, PLACEMENT_MATCHES).tier.name;
const seasonTierFor = (xp: number) => SEASON_TIERS.reduce((t, st) => (xp >= st.xpRequired ? Math.max(t, st.tier) : t), 0);
const levelFor = (xp: number) => levelOf(xp).level;
const DEFAULTS = COSMETICS_CATALOG.filter((c) => c.isUnlockedDefault).map((c) => c.id);

function emptyState(phase: Phase): UserState {
  return {
    phase,
    guest: GUEST,
    canRegister: !GUEST,
    guestNudge: false,
    nudgeHeld: 0,
    guestCarry: null,
    inviteWelcome: null,
    error: null,
    session: null,
    username: '',
    tagline: '',
    avatar: getStarterAvatar('neutral'),
    stats: { rating: 1200, tier: 'Gold', wins: 0, losses: 0, streak: 0, bestStreak: 0, tournamentsWon: 0, totalMatches: 0, coins: 0, trophies: 0, xp: 0, level: 1, highScores: {} as Record<GameId, number>, crowns: 0 },
    cashCents: 0,
    inventory: DEFAULTS,
    matchHistory: [],
    serverMatches: [],
    quests: [],
    questDay: '',
    seasonXp: 0,
    seasonTier: 0,
    isVip: false,
    vipCost: ECONOMY.vipCost,
    claimedFreeTiers: [],
    claimedVipTiers: [],
    account: { phone: null, kycStatus: 'none', payoutsEnabled: false, depositLimitCents: null, selfExcludedUntil: null, adult: false, underReview: false },
    cash: { mode: 'off', allowed: false, region: null, entries: [], minWithdrawalCents: 500 },
    coinEntries: [0],
    cups: [],
    leaderboard: [],
    wallet: { dailyCap: ECONOMY.dailyCap, earnedToday: 0, remainingToday: ECONOMY.dailyCap, lifetimeEarned: 0, lifetimeSpent: 0 },
    login: { claimedToday: true, streak: 0, nextReward: 0 },
    spin: { nextAt: 0, ready: false, free: false, total: 0, cooldownMs: 5 * 3_600_000 },
    boosts: { coins2x: 0, xp2x: 0 },
    shields: 0,
    firstPackBonus: true,
    clockSkew: 0,
    weekly: { week: '', challenges: [] },
    achievements: [],
    rank: { rating: START_RATING, tier: 'silver', tierName: 'Silver', placed: false, placementLeft: PLACEMENT_MATCHES, next: 'Gold', nextAt: 1250, progress: 0.5, peak: START_RATING, season: '', history: [], seasons: [], gameRatings: {} },
    friendsCount: 0,
    settings: { publicProfile: true, showActivity: true, reminders: true },
    isAdmin: false,
    adminRole: null,
    memberSince: null,
    catalogVersion: 0,
  };
}

const SERVER_SNAPSHOT = emptyState('loading');

export interface SpinResult {
  index: number;
  segment: string;
  coins: number;
  xp: number;
  item: string | null;
  boosts: ('coins2x' | 'xp2x')[];
  boostMs: number;
  shields: number;
  respin: boolean;
  nextAt: number;
  free: boolean;
}

export class ApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

/** Plain-language messages for server error codes. */
export function errorText(e: unknown): string {
  const code = e instanceof ApiError ? e.code : e instanceof Error ? e.message : String(e);
  const map: Record<string, string> = {
    insufficient_funds: 'Not enough balance for that.',
    live_only: 'Street Clash 1v1s are live against a real player — use “Find opponent” or a live room.',
    not_versus: 'That room isn’t a live 1v1.',
    vs_guest: 'Sign in to fight real players live. Arcade mode (Practice) is open to everyone.',
    vs_gone: 'That live match isn’t available any more.',
    vs_no_start: 'The match didn’t start. Try again.',
    rate_limited: 'Slow down a little and try again.',
    username_taken: 'That name is taken.',
    invalid_username: 'Use 3–16 letters, numbers or _.',
    too_young: 'You must be at least 13 to play.',
    invalid_dob: 'Enter a real date of birth.',
    region_blocked: 'Cash games aren’t available in your location.',
    underage: 'Cash games are 18+.',
    cash_disabled: 'Cash games are switched off right now.',
    self_excluded: 'You’ve paused paid play on this account.',
    account_review: 'Your account is under review. Paid play and withdrawals are paused.',
    account_suspended: 'This account is suspended.',
    not_online: 'That player isn’t online any more.',
    bad_target: 'You can’t do that to this account (yourself or another admin).',
    bad_message: 'Messages are 2–200 characters.',
    bad_measurement_id: 'That measurement ID should look like G-XXXXXXXXXX.',
  bad_property_id: 'The property ID is the number from GA Admin → Property details.',
  bad_ads_id: 'That Google Ads ID should look like AW-123456789.',
  bad_service_account: 'That isn’t a Google service-account JSON key (it needs client_email and private_key).',
  bad_prompt: 'Describe the item in a few words first.',
    bad_hours: 'Pick a suspension length.',
    bad_pattern: 'That print isn’t available.',
    bad_finish: 'That finish isn’t available.',
    bad_palette: 'Palette colours must be #rrggbb (up to 4).',
    bad_accentColor: 'Accent colour must be #rrggbb.',
    bad_glowColor: 'Glow colour must be #rrggbb.',
    id_not_verified: 'Verify your ID before withdrawing.',
    payouts_not_set_up: 'Set up payouts before withdrawing.',
    min_withdrawal: 'The minimum withdrawal is $5.',
    deposit_limit: 'That’s over your daily deposit limit.',
    purchase_limit: 'That’s over the $500 daily spending limit. Try again tomorrow.',
    purchase_limit_minor: 'Players under 18 can spend up to $50 every 30 days.',
    payments_unavailable: 'Coin purchases aren’t available right now. Please try again later.',
    bad_pack: 'That coin pack isn’t available.',
    already_in_knockout: 'You’re already in a knockout.',
    knockout_started: 'That knockout has already started.',
    already_in_crew: 'You’re already in a crew. Leave it first.',
    crew_name_taken: 'That crew name is taken.',
    crew_full: 'That crew is full.',
    crew_invite_only: 'That crew is invite-only. Ask a member for the code.',
    crew_not_found: 'No crew found with that code.',
    bad_crew_name: 'Crew names are 3–20 letters, numbers or spaces.',
    bad_crew_tag: 'Tags are 2–4 letters or numbers.',
    contest_closed: 'That contest has closed.',
    already_played: 'You already played this one.',
    already_joined: 'You’re already in.',
    quest_not_complete: 'Finish the quest first.',
    already_claimed: 'Already claimed.',
    sign_in_required: 'Sign in to use this.',
    confirm_username: 'That doesn’t match your username — nothing was deleted.',
    forbidden: 'You don’t have access to that.',
    not_found: 'Player not found.',
    already_friends: 'You’re already friends.',
    already_requested: 'Request already sent.',
    unblock_first: 'Unblock this player first.',
    cannot_friend_self: 'That’s you!',
    no_request: 'That request is no longer pending.',
    bad_reason: 'Pick a reason.',
    cannot_report_self: 'You can’t report yourself.',
    reason_required: 'Add a reason.',
    bad_board: 'That leaderboard doesn’t exist.',
    daily_limit: 'You’ve hit today’s Rival Coins limit. Claim it tomorrow — it’ll wait for you.',
    challenge_not_complete: 'Finish the challenge first.',
    achievement_locked: 'Not unlocked yet.',
    not_for_sale: 'That item isn’t sold in the shop.',
    no_longer_available: 'That item is no longer available.',
    not_available_yet: 'That item isn’t on sale yet.',
    already_owned: 'You already own that.',
    tier_locked: 'Earn more XP to unlock this tier.',
    not_vip: 'This reward is for VIP pass holders.',
    phone_in_use: 'This phone number already has an account.',
    voip_not_allowed: 'Internet / VoIP and toll-free numbers can’t be used. Use your mobile number.',
    server_not_configured: 'The game server isn’t set up yet.',
    signin_required: 'Matches against real players need an account — sign-in is coming soon.',
    network: 'Can’t reach the server. Check your connection.',
    payout_failed: 'The payout failed and your balance was returned.',
    spin_not_ready: 'Your next spin isn’t ready yet.',
    forbidden_role: 'Your admin role can’t do that (owners only).',
    reauth_required: 'For security, sign in again to keep using Admin.',
    admin_needs_phone: 'Admin needs an account with a verified phone number.',
    bad_origin: 'Request blocked: it didn’t come from this site.',
    ip_not_allowed: 'Admin is locked to approved networks.',
    confirm_required: 'Type the amount again to confirm a large adjustment.',
    broadcast_too_soon: 'One broadcast every 5 minutes — try again shortly.',
    not_owned: 'The player doesn’t own that item.',
    unknown_item: 'That item doesn’t exist.',
    bad_value: 'That value is out of range.',
    bad_mode: 'Pick an action.',
    bad_ids: 'Select 1–200 items.',
    bad_title: 'Add a title (up to 60 characters).',
    bad_body: 'Add a message (up to 280 characters).',
  };
  if (code.startsWith('item_not_owned')) return 'You don’t own that item yet.';
  return map[code] ?? 'Something went wrong. Try again.';
}

function modeOf(kind: ServerMatch['kind']): MatchMode {
  return kind === 'h2h' ? 'duel' : kind === 'cup' ? 'tournament' : kind === 'arena' ? 'arena' : 'practice';
}
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

export function historyItem(m: ServerMatch): MatchHistoryItem {
  const opp = m.opponents.slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
  const tie = m.kind === 'h2h' && m.status === 'settled' && opp && opp.score === m.score;
  const result: MatchHistoryItem['result'] =
    m.kind === 'practice' ? 'practice' : m.status === 'cancelled' ? 'cancelled' : m.status !== 'settled' ? 'pending' : tie ? 'tie' : m.rank === 1 || (m.kind !== 'h2h' && m.payout > 0) ? 'win' : 'loss';
  return {
    id: m.id,
    contestId: m.contestId,
    gameId: m.gameId,
    gameName: GAME_NAMES[m.gameId] ?? m.gameId,
    mode: modeOf(m.kind),
    date: '',
    at: m.at,
    playerScore: m.score ?? 0,
    opponentScore: opp?.score ?? 0,
    opponentName: m.kind === 'practice' ? 'Practice' : m.kind === 'cup' ? (m.title ?? 'Cup') : (opp?.username ?? (m.status === 'cancelled' ? 'No opponent' : 'Waiting for opponent')),
    opponentAvatar: opp?.avatar ?? getStarterAvatar('neutral'),
    result,
    ratingDelta: m.ratingDelta,
    coinsEarned: m.currency === 'coins' ? m.payout + m.coins : m.coins,
    currency: m.currency,
    payout: m.payout,
    entry: m.entry,
    flagged: m.flagged,
    detail: m.kind === 'practice' ? undefined : m.status === 'cancelled' ? 'Refunded — no opponent' : m.status !== 'settled' ? 'Waiting for results' : m.kind !== 'h2h' && m.rank ? `${ordinal(m.rank)} of ${m.size}` : undefined,
  };
}

/** "$12.50" */
export const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 && cents >= 10000 ? 0 : 2)}`;

type MeResponse = {
  status: 'ready' | 'needs_profile' | 'needs_phone';
  me: null | {
    uid: string; phone: string; username: string | null; avatar: AvatarConfig | null; adult: boolean;
    coins: number; cashCents: number; inventory: string[]; rating: number; crowns: number; xp: number; wins: number; losses: number; matches: number;
    streak: number; bestStreak: number; cupsWon: number; highScores: Record<GameId, number>; isVip: boolean; seasonClaims: { free: number[]; vip: number[] };
    kycStatus: Account['kycStatus']; payoutsEnabled: boolean; depositLimitCents: number | null; selfExcludedUntil: number | null; underReview: boolean; banned?: boolean; banReason?: string | null; banUntil?: number | null;
    quests: DailyQuest[]; questDay: string;
    wallet?: WalletInfo; login?: UserState['login']; spin?: UserState['spin']; boosts?: UserState['boosts']; shields?: number; firstPackBonus?: boolean; serverTime?: number; weekly?: UserState['weekly']; achievements?: Achievement[];
    rank?: RankState; friendsCount?: number; settings?: UserState['settings']; isAdmin?: boolean; adminRole?: 'owner' | 'moderator' | null; memberSince?: number;
  };
  cash: CashInfo;
  coinEntries: number[];
  vipCost: number;
};

class UserStore {
  private state: UserState = emptyState('loading');
  private listeners = new Set<() => void>();
  private session: Session | null = null;
  private started = false;
  private deviceSent = '';
  private unwatch: (() => void) | null = null;

  subscribe(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  getState() {
    return this.state;
  }
  private set(patch: Partial<UserState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Begin following the sign-in session (call once, on the client). */
  start() {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    if (!authConfigured()) return this.set({ phase: 'unconfigured' });
    onSession((s) => {
      const prev = this.session?.uid;
      this.session = s;
      if (!s) {
        this.unwatch?.();
        this.unwatch = null;
        this.state = emptyState('signed_out');
        this.listeners.forEach((l) => l());
        return;
      }
      if (prev !== s.uid) this.set({ ...emptyState('loading'), guest: s.provider === 'guest', session: { uid: s.uid, phone: s.phone, provider: s.provider } });
      void this.refresh();
    });
  }

  private get isGuest() {
    return this.session?.provider === 'guest';
  }

  /** Guests are reminded to save their progress after their 1st and 3rd game, then every 5th. */
  private countGuestGame() {
    if (!this.state.canRegister) return;
    let n = 0;
    try {
      n = Number(localStorage.getItem('ra_guest_games') ?? 0) + 1;
      localStorage.setItem('ra_guest_games', String(n));
    } catch {
      return;
    }
    if (n === 1 || n === 3 || n % 5 === 0) this.set({ guestNudge: true });
  }
  /** While a game is open the prompt waits; returns the release function (for useEffect). */
  holdGuestNudge() {
    this.set({ nudgeHeld: this.state.nudgeHeld + 1 });
    return () => this.set({ nudgeHeld: Math.max(0, this.state.nudgeHeld - 1) });
  }
  dismissGuestNudge() {
    this.set({ guestNudge: false });
  }
  dismissGuestCarry() {
    this.set({ guestCarry: null });
  }

  /** Leave guest play for the sign-in screen; progress waits on this device and moves to the new account. */
  saveGuestProgress() {
    this.set({ guestNudge: false });
    stopGuest();
  }

  /**
   * After sign-in, move what this device earned as a guest onto the account (the server only
   * accepts it for brand-new accounts, once, and caps it). Then forget the local guest data.
   */
  private async claimGuest() {
    if (this.isGuest || this.claiming) return;
    const { guestSnapshot, clearGuest } = await import('./client/guest');
    const snap = guestSnapshot();
    if (!snap) return;
    this.claiming = true;
    try {
      const r = await this.social<{ coins: number; items: number; xp: number }>('claimGuestProgress', snap);
      clearGuest();
      if (r.coins || r.items || r.xp) this.set({ guestCarry: r });
      await this.refresh();
    } catch (e) {
      // Older accounts and second attempts are refused for good; network errors retry next load.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) clearGuest();
    } finally {
      this.claiming = false;
    }
  }
  private claiming = false;

  /** Sign-in token for side requests (presence); null for guests and signed-out visitors. */
  async authToken(): Promise<string | null> {
    if (!this.session || this.isGuest) return null;
    return this.session.token().catch(() => null);
  }

  /** Call the game server. */
  async call<T = Record<string, unknown>>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!this.session) throw new ApiError('signed_out', 401);
    if (this.isGuest) {
      const { guestCall } = await import('./client/guest');
      const r = await guestCall(this.session.uid, fn, args);
      if (!r.ok) throw new ApiError(r.code, r.status);
      if (fn === 'submitPractice') this.countGuestGame();
      return r.data as T;
    }
    const token = await this.session.token();
    let res: Response;
    try {
      res = await fetch('/api/rpc', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(TEST_AUTH && testGeo() ? { 'x-ra-test-geo': testGeo()! } : {}) },
        body: JSON.stringify({ fn, args }),
      });
    } catch {
      throw new ApiError('network', 0);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(body.error ?? 'server_error', res.status);
    return body as T;
  }

  /** Reload the player from the server. */
  private catalogAt = 0;
  /** Pull marketplace changes made in Admin (at most every 5 minutes, or when forced). */
  async syncCatalog(force = false) {
    if (this.isGuest || !this.session || (!force && Date.now() - this.catalogAt < 300_000)) return;
    this.catalogAt = Date.now();
    try {
      const r = await this.call<{ rows: Parameters<typeof applyCatalogChanges>[0] }>('catalog');
      applyCatalogChanges(r.rows);
      this.set({ catalogVersion: this.state.catalogVersion + 1 });
    } catch {
      /* the built-in catalog still works */
    }
  }

  async refresh(opts: { refreshPayouts?: boolean } = {}) {
    if (!this.session) return;
    void this.syncCatalog();
    try {
      const r = await this.call<MeResponse>('me', opts);
      if (r.status === 'needs_phone') return this.set({ phase: 'needs_phone', error: null });
      const me = r.me!;
      const xp = me.xp;
      this.set({
        phase: r.status === 'ready' ? 'ready' : 'needs_profile',
        error: null,
        username: me.username ?? '',
        tagline: `${me.rank?.tierName ?? tierForRating(me.rating)} · RivalRank`,
        avatar: me.avatar ?? this.state.avatar,
        stats: {
          rating: me.rank?.rating ?? me.rating, tier: me.rank?.tierName ?? tierForRating(me.rating), wins: me.wins, losses: me.losses, streak: me.streak, bestStreak: me.bestStreak, tournamentsWon: me.cupsWon,
          totalMatches: me.matches, coins: me.coins, trophies: me.crowns, xp, level: levelFor(xp), highScores: me.highScores, crowns: me.crowns,
        },
        cashCents: me.cashCents,
        inventory: [...new Set([...DEFAULTS, ...me.inventory])],
        quests: me.quests,
        questDay: me.questDay,
        seasonXp: xp,
        seasonTier: seasonTierFor(xp),
        isVip: me.isVip,
        vipCost: r.vipCost,
        claimedFreeTiers: me.seasonClaims.free,
        claimedVipTiers: me.seasonClaims.vip,
        account: { phone: me.phone, kycStatus: me.kycStatus, payoutsEnabled: me.payoutsEnabled, depositLimitCents: me.depositLimitCents, selfExcludedUntil: me.selfExcludedUntil, adult: me.adult, underReview: me.underReview, suspended: me.banned ? { reason: me.banReason ?? null, until: me.banUntil ?? null } : null },
        cash: r.cash,
        coinEntries: r.coinEntries,
        ...(me.wallet ? { wallet: me.wallet } : {}),
        ...(me.login ? { login: me.login } : {}),
        ...(me.spin ? { spin: me.spin } : {}),
        ...(me.boosts ? { boosts: me.boosts } : {}),
        ...(typeof me.shields === 'number' ? { shields: me.shields } : {}),
        ...(typeof me.firstPackBonus === 'boolean' ? { firstPackBonus: me.firstPackBonus } : {}),
        ...(typeof me.serverTime === 'number' ? { clockSkew: me.serverTime - Date.now() } : {}),
        ...(me.weekly ? { weekly: me.weekly } : {}),
        ...(me.achievements ? { achievements: me.achievements } : {}),
        ...(me.rank ? { rank: me.rank } : {}),
        friendsCount: me.friendsCount ?? 0,
        ...(me.settings ? { settings: me.settings } : {}),
        isAdmin: me.isAdmin === true,
        adminRole: me.adminRole === 'owner' || me.adminRole === 'moderator' ? me.adminRole : null,
        memberSince: me.memberSince ?? null,
      });
      if (r.status === 'ready') {
        void this.sendDevice();
        void this.refreshHistory();
        this.watch();
        if (!this.isGuest) void this.claimGuest();
      }
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'network';
      if (code === 'signed_out') return this.set({ phase: 'signed_out' });
      this.set({ phase: 'error', error: code });
    }
  }

  private async sendDevice() {
    if (this.isGuest || !this.session || this.deviceSent === this.session.uid) return;
    this.deviceSent = this.session.uid;
    try {
      await this.call('registerDevice', { hash: await deviceHash() });
    } catch {
      /* best effort */
    }
  }

  /** Live wallet updates from Firestore (prizes landing while you're in the app). */
  private watch() {
    if (this.unwatch || !LIVE_SYNC || !this.session || this.isGuest) return;
    const uid = this.session.uid;
    let off = () => {};
    let dead = false;
    let first = true;
    void (async () => {
      const { getApps } = await import('firebase/app');
      const { getFirestore, doc, onSnapshot } = await import('firebase/firestore');
        const { FIRESTORE_DB_ID } = await import('@/lib/firestore-db-id');
      if (dead || !getApps()[0]) return;
      off = onSnapshot(
        doc(getFirestore(getApps()[0], FIRESTORE_DB_ID), 'users', uid),
        () => {
          if (first) return void (first = false);
          void this.refresh();
        },
        () => {},
      );
    })();
    this.unwatch = () => {
      dead = true;
      off();
    };
  }

  async refreshHistory() {
    try {
      const { matches } = await this.call<{ matches: ServerMatch[] }>('history');
      this.set({ serverMatches: matches, matchHistory: matches.map(historyItem) });
    } catch {
      /* keep what we have */
    }
  }
  async refreshCups() {
    try {
      const { cups } = await this.call<{ cups: Cup[] }>('cups');
      this.set({ cups });
    } catch {
      /* keep */
    }
  }
  async refreshLeaderboard() {
    try {
      const { rows } = await this.call<{ rows: LeaderRow[] }>('leaderboard');
      this.set({ leaderboard: rows });
    } catch {
      /* keep */
    }
  }

  async completeProfile(username: string, dob: string) {
    await this.call('completeProfile', { username, dob, avatar: this.state.avatar });
    await this.redeemInvite();
    await this.refresh();
  }

  /** Signed up through a friend's invite link → claim the welcome bonus (once, new accounts only). */
  private async redeemInvite() {
    const code = pendingRef();
    if (!code) return;
    clearRef();
    try {
      const r = await this.call<{ coins: number; inviter: string }>('redeemReferral', { code });
      this.set({ inviteWelcome: r });
    } catch {
      /* expired, own code or already used: nothing to show */
    }
  }

  dismissInviteWelcome() {
    this.set({ inviteWelcome: null });
  }

  async signOut() {
    if (this.isGuest) return this.saveGuestProgress();
    this.deviceSent = '';
    // Stop this device getting the signed-out player's notifications (best effort, never blocks).
    try {
      const reg = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/') : undefined;
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        await Promise.race([this.call('pushUnsubscribe', { endpoint: sub.endpoint }), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
    } catch {
      /* not supported */
    }
    await signOut();
  }

  // ------------------------------------------------------------- cosmetics

  owns(itemId: string) {
    return itemId === 'none' || this.state.inventory.includes(itemId);
  }
  lockedItemsIn(avatar: AvatarConfig) {
    return itemsOn(avatar)
      .map((s) => s.id)
      .filter((id) => !this.owns(id));
  }

  private saving: Promise<unknown> = Promise.resolve();
  /** Save the look (optimistic; reverts if the server refuses). Unowned items are never saved. */
  setAvatar(avatar: AvatarConfig) {
    const prev = this.state.avatar;
    const clean = { ...avatar };
    for (const s of itemsOn(avatar)) if (!this.owns(s.id)) Object.assign(clean, withItem(clean, { id: (itemsOn(prev).find((p) => p.category === s.category)?.id ?? 'none'), category: s.category }));
    this.set({ avatar: clean });
    if (this.state.phase !== 'ready' && this.state.phase !== 'needs_profile') return;
    if (this.state.phase === 'needs_profile') return; // saved with the profile
    this.saving = this.saving.then(() => this.call('saveAvatar', { avatar: clean }).catch(() => this.set({ avatar: prev })));
  }

  setUsername(username: string): Promise<string | null> {
    return this.call('setUsername', { username })
      .then(() => this.refresh())
      .then(() => null)
      .catch((e) => errorText(e));
  }

  resetAvatarGender(gender: 'male' | 'female' | 'neutral') {
    this.setAvatar(getStarterAvatar(gender));
  }

  /** Put an OWNED item on the avatar. Locked items are refused. */
  equipCosmetic(category: CosmeticCategory, itemId: string) {
    if (!this.owns(itemId)) return false;
    this.setAvatar(withItem(this.state.avatar, { id: itemId, category }));
    return true;
  }

  /** Buy an item with coins. Resolves true when owned. */
  async unlockCosmetic(itemId: string): Promise<boolean> {
    if (this.owns(itemId)) return true;
    const item = COSMETICS_CATALOG.find((c) => c.id === itemId);
    if (!item || this.state.stats.coins < item.cost) return false;
    try {
      const { coins } = await this.call<{ coins: number }>('buyItem', { itemId });
      this.set({ inventory: [...this.state.inventory, itemId], stats: { ...this.state.stats, coins } });
      return true;
    } catch {
      await this.refresh();
      return this.owns(itemId);
    }
  }

  // ------------------------------------------------------------- rewards

  /** Spin the Lucky Spin wheel. The server decides the result; refresh happens after the animation. */
  async spinWheel() {
    return this.call<SpinResult>('spin');
  }
  async claimLogin() {
    const r = await this.call<{ coins: number; streak: number }>('claimLogin');
    await this.refresh();
    return r;
  }
  async claimWeekly(challengeId: string) {
    await this.call('claimWeekly', { challengeId });
    await this.refresh();
  }
  async claimAchievement(achievementId: string) {
    await this.call('claimAchievement', { achievementId });
    await this.refresh();
  }
  async ledger(): Promise<LedgerRow[]> {
    return (await this.call<{ rows: LedgerRow[] }>('ledger')).rows;
  }
  /** Signed-in social / admin call (not available to guests). */
  async social<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    if (this.isGuest) throw new ApiError('sign_in_required', 401);
    return this.call<T>(fn, args);
  }
  async setSettings(settings: UserState['settings']) {
    this.set({ settings });
    await this.call('setSettings', settings);
    await this.refresh();
  }

  async bestSellers(): Promise<{ itemId: string; sold: number }[]> {
    try {
      return (await this.call<{ rows: { itemId: string; sold: number }[] }>('bestSellers')).rows;
    } catch {
      return [];
    }
  }

  async claimQuest(questId: string) {
    await this.call('claimQuest', { questId });
    await this.refresh();
  }
  async claimSeasonReward(tier: number, vip: boolean) {
    await this.call('claimSeason', { tier, vip });
    await this.refresh();
  }
  async activateVip() {
    await this.call('activateVip');
    await this.refresh();
  }

  // ------------------------------------------------------------- cash

  async openUrl(fn: 'deposit' | 'kycStart' | 'payoutsOnboard', args: Record<string, unknown> = {}) {
    const { url } = await this.call<{ url: string }>(fn, args);
    // Only ever leave the app for Stripe's own pages.
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/(^|\.)stripe\.com$/.test(u.hostname)) throw new ApiError('bad_redirect', 400);
    window.location.assign(u.href);
  }
  async withdraw(cents: number) {
    await this.call('withdraw', { cents });
    await this.refresh();
  }
  async setLimits(dailyDepositCents: number | null, selfExcludeDays: number) {
    await this.call('setLimits', { dailyDepositCents, selfExcludeDays });
    await this.refresh();
  }
}

function testGeo() {
  try {
    return localStorage.getItem('ra_test_geo');
  } catch {
    return null;
  }
}

export const userStore = new UserStore();

const subscribe = (l: () => void) => userStore.subscribe(l);
const getSnapshot = () => userStore.getState();
const getServerSnapshot = () => SERVER_SNAPSHOT;

export function useUserStore(): UserState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** "5m ago" style label for history rows. */
export function timeAgo(at: number | undefined, now = Date.now()): string {
  if (!at) return '';
  const m = Math.floor((now - at) / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** "3h 20m" until a timestamp. */
export function timeLeft(at: number, now = Date.now()) {
  const s = Math.max(0, Math.floor((at - now) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`;
}
