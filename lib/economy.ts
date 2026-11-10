/**
 * Rival Coins (RC): RivalArcade's cosmetic-only currency. Earned by playing, spent on cosmetics.
 * No cash value, no withdrawals, no player-to-player transfers, no wagering.
 *
 * Every reward amount the server pays lives here, next to the model used to balance them, so the
 * numbers can be tuned in one place and the tests check the targets still hold.
 */

export const CURRENCY = {
  code: 'RC',
  name: 'Rival Coins',
  singular: 'Rival Coin',
} as const;

/** "1,250 RC" */
export const formatRc = (n: number) => `${Math.round(n).toLocaleString('en-US')} ${CURRENCY.code}`;
/** "1.2K" / "85K" for tight spaces. */
export const compactRc = (n: number) =>
  n >= 100_000 ? `${Math.round(n / 1000)}K` : n >= 10_000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1).replace(/\.0$/, '')}K` : Math.round(n).toLocaleString('en-US');

export const ECONOMY = {
  /** Most RC a player can earn from gameplay rewards in one UTC day. */
  dailyCap: 2000,
  /** One-time welcome grant (does not count toward the daily cap). */
  signupBonus: 1000,
  /** Daily login: base, +perStreakDay for each consecutive day, up to max. */
  login: { base: 50, perStreakDay: 10, max: 100 },
  /** Solo practice: min–max RC by score vs the game's baseline; nothing below minScoreFrac. */
  practice: { min: 4, max: 12, minScoreFrac: 0.1, dailyCap: 300 },
  /** 1v1: winner / each player on a tie / a loser who actually played. */
  h2h: { win: 20, tie: 10, played: 3 },
  /** Live arena (5 players): pool split 50/30/20 across the top three. */
  arenaPool: 70,
  /** Cups: pool split across the top seven; the champion also gets the cup's cosmetic. */
  cupPool: 600,
  /** Champion who already owns the cup's cosmetic gets RC instead. */
  cupDuplicateItem: 300,
  /** Rewarded matches against the same opponent per day (stops win-trading between friends). */
  sameOpponentDaily: 3,
  /** Season pass VIP track. */
  vipCost: 5000,
} as const;

/** Store price bands per rarity (RC). */
export const PRICE_BANDS = {
  common: [500, 1000],
  uncommon: [1500, 3000],
  rare: [5000, 9000],
  epic: [15000, 25000],
  legendary: [40000, 65000],
  mythic: [75000, 90000],
} as const;

/** Practice reward for a valid run. */
export function practiceReward(score: number, baseline: number) {
  if (!(score > 0) || score < baseline * ECONOMY.practice.minScoreFrac) return 0;
  const f = Math.min(1, score / baseline);
  return Math.round(ECONOMY.practice.min + (ECONOMY.practice.max - ECONOMY.practice.min) * f);
}

/** Login reward for a given streak day (1 = first day). */
export const loginReward = (streak: number) => Math.min(ECONOMY.login.max, ECONOMY.login.base + Math.max(0, streak - 1) * ECONOMY.login.perStreakDay);

// ------------------------------------------------------------------ balancing model

export interface PlayStyle {
  /** Finished runs per hour of play (menus and matchmaking included). */
  runsPerHour: number;
  /** Share of runs that are competitive (1v1) rather than practice. */
  competitiveShare: number;
  winRate: number;
  /** Average practice score as a fraction of the game baseline. */
  practiceScoreFrac: number;
}

export const ACTIVE_PLAYER: PlayStyle = { runsPerHour: 12, competitiveShare: 0.5, winRate: 0.5, practiceScoreFrac: 0.65 };

export interface EarningsBreakdown {
  hours: number;
  login: number;
  dailyChallenges: number;
  weeklyChallenges: number;
  practice: number;
  competitive: number;
  uncapped: number;
  total: number;
}

/**
 * Expected RC for a day of `hours` play (daily cap applied). Daily challenges are assumed done
 * progressively (all by ~3h); weekly challenges are spread across the 7 days of the week.
 * Achievements are one-time milestones and not part of the daily rate.
 */
export function modelDailyEarnings(hours: number, dailyChallengeTotal: number, weeklyChallengeTotal: number, style: PlayStyle = ACTIVE_PLAYER): EarningsBreakdown {
  const runs = hours * style.runsPerHour;
  const practiceRuns = runs * (1 - style.competitiveShare);
  const contests = runs * style.competitiveShare;
  const login = hours > 0 ? loginReward(4) : 0; // typical streak
  const dailyChallenges = Math.round(dailyChallengeTotal * Math.min(1, hours / 3));
  const weeklyChallenges = Math.round((weeklyChallengeTotal / 7) * Math.min(1, hours / 8));
  const perPractice = Math.round(ECONOMY.practice.min + (ECONOMY.practice.max - ECONOMY.practice.min) * style.practiceScoreFrac);
  const practice = Math.min(ECONOMY.practice.dailyCap, Math.round(practiceRuns * perPractice));
  const competitive = Math.round(contests * (style.winRate * ECONOMY.h2h.win + (1 - style.winRate) * ECONOMY.h2h.played));
  const uncapped = login + dailyChallenges + weeklyChallenges + practice + competitive;
  return { hours, login, dailyChallenges, weeklyChallenges, practice, competitive, uncapped, total: Math.min(ECONOMY.dailyCap, uncapped) };
}

/** Days of active play to afford `price` at the modelled 8-hour daily rate. */
export const daysToAfford = (price: number, perDay: number) => Math.ceil(price / Math.max(1, perDay));
