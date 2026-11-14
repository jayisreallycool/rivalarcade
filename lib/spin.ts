/**
 * Lucky Spin: a free wheel every 5 hours with coins, XP and timed power-ups.
 *
 * The server picks the result with a secure random number (the wheel animation just lands on
 * it), and the odds below are exactly what the server uses — shown to players under "Odds".
 * Spins are free and can't be bought, and coins from the wheel don't count toward the daily
 * earning cap.
 */

export const SPIN_COOLDOWN_MS = 5 * 3_600_000;
const MIN = 60_000;

export type BoostKind = 'coins2x' | 'xp2x';
/** Longest a boost can be stacked to. */
export const BOOST_MAX_MS = 6 * 3_600_000;

export type SpinReward =
  | { kind: 'coins'; amount: number }
  | { kind: 'xp'; amount: number }
  | { kind: 'boost'; boosts: BoostKind[]; ms: number }
  | { kind: 'shield'; charges: number }
  | { kind: 'item'; rarities: ('common' | 'uncommon' | 'rare')[]; fallbackCoins: number }
  | { kind: 'respin' };

export interface SpinSegment {
  id: string;
  label: string;
  /** Short line for the result card. */
  detail: string;
  color: string;
  icon: 'coin' | 'coins' | 'bag' | 'gem' | 'x2coin' | 'x2xp' | 'star' | 'shield' | 'gift' | 'respin' | 'bolt' | 'crown';
  /** Out of 1000. */
  weight: number;
  reward: SpinReward;
}

/** Wheel order (clockwise from the top). Weights add up to 1000. */
export const SPIN_SEGMENTS: SpinSegment[] = [
  { id: 'coins50', label: '50', detail: '50 Rival Coins', color: '#f59e0b', icon: 'coin', weight: 200, reward: { kind: 'coins', amount: 50 } },
  { id: 'coins2x', label: '2× RC', detail: 'Double coins from every game for 1 h 30 min', color: '#16a34a', icon: 'x2coin', weight: 110, reward: { kind: 'boost', boosts: ['coins2x'], ms: 90 * MIN } },
  { id: 'coins100', label: '100', detail: '100 Rival Coins', color: '#ea580c', icon: 'coins', weight: 160, reward: { kind: 'coins', amount: 100 } },
  { id: 'xp2x', label: '2× XP', detail: 'Double XP from every game and quest for 1 h 30 min', color: '#7c3aed', icon: 'x2xp', weight: 120, reward: { kind: 'boost', boosts: ['xp2x'], ms: 90 * MIN } },
  { id: 'coins250', label: '250', detail: '250 Rival Coins', color: '#dc2626', icon: 'bag', weight: 80, reward: { kind: 'coins', amount: 250 } },
  { id: 'xp300', label: '+300 XP', detail: '300 XP toward your next level and season tier', color: '#2563eb', icon: 'star', weight: 110, reward: { kind: 'xp', amount: 300 } },
  { id: 'shield', label: 'SHIELD', detail: 'Streak Shield: your next 1v1 loss won’t break your win streak', color: '#0891b2', icon: 'shield', weight: 60, reward: { kind: 'shield', charges: 1 } },
  { id: 'coins500', label: '500', detail: '500 Rival Coins', color: '#db2777', icon: 'gem', weight: 40, reward: { kind: 'coins', amount: 500 } },
  { id: 'item', label: 'MYSTERY', detail: 'A random Common, Uncommon or Rare item you don’t own yet', color: '#9333ea', icon: 'gift', weight: 50, reward: { kind: 'item', rarities: ['common', 'uncommon', 'rare'], fallbackCoins: 400 } },
  { id: 'respin', label: 'RESPIN', detail: 'Free respin — spin again right now', color: '#0d9488', icon: 'respin', weight: 50, reward: { kind: 'respin' } },
  { id: 'frenzy', label: 'FRENZY', detail: 'Frenzy: 2× coins AND 2× XP for 45 min', color: '#e11d48', icon: 'bolt', weight: 15, reward: { kind: 'boost', boosts: ['coins2x', 'xp2x'], ms: 45 * MIN } },
  { id: 'jackpot', label: 'JACKPOT', detail: 'Jackpot! 2,500 Rival Coins', color: '#facc15', icon: 'crown', weight: 5, reward: { kind: 'coins', amount: 2500 } },
];

export const SPIN_TOTAL_WEIGHT = SPIN_SEGMENTS.reduce((a, s) => a + s.weight, 0);
/** "12%" / "0.5%" */
export const oddsText = (s: SpinSegment) => {
  const p = (s.weight / SPIN_TOTAL_WEIGHT) * 100;
  return `${p >= 1 ? Math.round(p * 10) / 10 : p}%`;
};

/** Pick a segment from a uniform random integer in [0, SPIN_TOTAL_WEIGHT). */
export function pickSegment(r: number) {
  let acc = 0;
  for (let i = 0; i < SPIN_SEGMENTS.length; i++) {
    acc += SPIN_SEGMENTS[i].weight;
    if (r < acc) return i;
  }
  return SPIN_SEGMENTS.length - 1;
}

/** Remaining ms on a boost (0 = off). */
export const boostLeft = (boosts: Partial<Record<BoostKind, number>> | undefined, kind: BoostKind, now: number) => Math.max(0, (boosts?.[kind] ?? 0) - now);
