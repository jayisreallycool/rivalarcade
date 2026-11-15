/**
 * Rival Coin packs sold for real money (Stripe Checkout). Prices are set HERE on the server —
 * the browser only sends a pack id. Coins are a virtual currency for cosmetics and in-game
 * items: they can't be withdrawn, sold back or exchanged for cash.
 *
 * Bigger packs give more coins per dollar plus extras. A player's first purchase of any pack
 * adds FIRST_BONUS_PCT more coins (once per account).
 */
import type { BoostKind } from './spin';

export interface CoinPack {
  id: string;
  name: string;
  cents: number;
  coins: number;
  /** Extra coins over the 1,000 RC per $1 base rate, as a % (display only). */
  bonusPct: number;
  boosts?: { kind: BoostKind; hours: number }[];
  shields?: number;
  /** Purchase-exclusive cosmetic included (never sold for coins). */
  item?: string;
  tag?: string;
}

export const FIRST_BONUS_PCT = 50;
export const PATRON_ITEM = 'banner_patron_crown';

export const COIN_PACKS: CoinPack[] = [
  { id: 'pack_099', name: 'Pocket Change', cents: 99, coins: 1_000, bonusPct: 0 },
  { id: 'pack_599', name: 'Coin Stack', cents: 599, coins: 6_500, bonusPct: 9, tag: 'Popular' },
  { id: 'pack_1999', name: 'Coin Vault', cents: 1999, coins: 24_000, bonusPct: 20, boosts: [{ kind: 'xp2x', hours: 3 }] },
  { id: 'pack_4999', name: 'Treasury', cents: 4999, coins: 65_000, bonusPct: 30, boosts: [{ kind: 'xp2x', hours: 6 }], shields: 2, tag: 'Best value' },
  { id: 'pack_9999', name: 'Kingpin Hoard', cents: 9999, coins: 140_000, bonusPct: 40, boosts: [{ kind: 'xp2x', hours: 6 }, { kind: 'coins2x', hours: 6 }], shields: 3, item: PATRON_ITEM },
];

export const packById = (id: unknown) => COIN_PACKS.find((p) => p.id === id) ?? null;

/** Spending limits (real money): per day for everyone, per 30 days for players under 18. */
export const LIMITS = { dailyCents: 50_000, minorMonthlyCents: 5_000 };

export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
