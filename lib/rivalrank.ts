/**
 * RivalRank: competitive rank from an Elo rating (K=32, everyone starts at 1200).
 * Rank reflects results against rated opponents only. Playing more doesn't raise it on its own;
 * a win against a stronger player gains more, a loss to a weaker one costs more.
 *
 * - Placement: the first PLACEMENT_MATCHES rated matches show as "Placement x/5".
 * - Seasons: at each new season the rating is softly reset halfway toward 1200, and the old
 *   season's final and peak ratings are kept in the player's season history.
 */

export const START_RATING = 1200;
export const PLACEMENT_MATCHES = 5;
/** Share of the distance from 1200 kept at a season reset. */
export const SEASON_CARRY = 0.5;

export interface RankTier {
  id: string;
  name: string;
  min: number;
  color: string;
  accent: string;
}

export const RANK_TIERS: RankTier[] = [
  { id: 'bronze', name: 'Bronze', min: 0, color: '#c98a52', accent: '#7a4a22' },
  { id: 'silver', name: 'Silver', min: 1150, color: '#cfd6e0', accent: '#7d8796' },
  { id: 'gold', name: 'Gold', min: 1250, color: '#f2c14e', accent: '#a26f0b' },
  { id: 'platinum', name: 'Platinum', min: 1350, color: '#67e8d4', accent: '#0f766e' },
  { id: 'diamond', name: 'Diamond', min: 1450, color: '#7cc4ff', accent: '#1d4ed8' },
  { id: 'master', name: 'Master', min: 1550, color: '#c084fc', accent: '#6b21a8' },
  { id: 'grandmaster', name: 'Grandmaster', min: 1700, color: '#fb7185', accent: '#9f1239' },
  { id: 'rival-elite', name: 'Rival Elite', min: 1850, color: '#fde68a', accent: '#e9b949' },
];

export interface RankInfo {
  tier: RankTier;
  index: number;
  placed: boolean;
  placementLeft: number;
  next: RankTier | null;
  /** 0–1 toward the next tier. */
  progress: number;
}

export function rankFor(rating: number, ratedMatches: number): RankInfo {
  let i = 0;
  RANK_TIERS.forEach((t, k) => {
    if (rating >= t.min) i = k;
  });
  const tier = RANK_TIERS[i];
  const next = RANK_TIERS[i + 1] ?? null;
  const lo = i === 0 ? Math.min(rating, 1000) : tier.min;
  return {
    tier,
    index: i,
    placed: ratedMatches >= PLACEMENT_MATCHES,
    placementLeft: Math.max(0, PLACEMENT_MATCHES - ratedMatches),
    next,
    progress: next ? Math.max(0, Math.min(1, (rating - lo) / (next.min - lo))) : 1,
  };
}

/** Competitive seasons run by calendar quarter (UTC), e.g. "2026-Q4". */
export function rankSeasonOf(now: number) {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}
export const seasonLabel = (key: string) => key.replace('-Q', ' · Season ');

export const tierIndexFor = (rating: number) => rankFor(rating, PLACEMENT_MATCHES).index;

/** Rating after a season reset. */
export const seasonReset = (rating: number) => Math.round(START_RATING + (rating - START_RATING) * SEASON_CARRY);

/** Elo update for player A against B. score: 1 win, 0.5 tie, 0 loss. */
export function elo(a: number, b: number, score: number, k = 32) {
  const expected = 1 / (1 + 10 ** ((b - a) / 400));
  return Math.round(a + k * (score - expected));
}

// ------------------------------------------------------------------ levels (XP)

/** XP to go from level L to L+1: grows gently so early levels come fast. */
export const xpToNext = (level: number) => 200 + 25 * (level - 1);

/** Level from lifetime XP (level 1 at 0 XP). */
export function levelFor(xp: number) {
  let level = 1;
  let spent = 0;
  while (level < 200 && xp >= spent + xpToNext(level)) {
    spent += xpToNext(level);
    level += 1;
  }
  return { level, into: xp - spent, need: xpToNext(level) };
}

/** Lifetime XP needed to reach `level`. */
export function xpForLevel(level: number) {
  let t = 0;
  for (let l = 1; l < level; l++) t += xpToNext(l);
  return t;
}
