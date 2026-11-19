import type { AvatarConfig } from '@/lib/avatar-types';

/** Street Clash move data: normals, specials, chains and the motion-input reader. */

export type Btn = 'lp' | 'hp' | 'lk' | 'hk';
export type Press = Btn | 'throw';
export type Special = 'fireball' | 'upper' | 'spin' | 'hook' | 'rocket' | 'slide' | 'teleport' | 'super';
export type Move = 'lp' | 'hp' | 'lk' | 'hk' | 'clp' | 'chp' | 'clk' | 'chk' | 'jlp' | 'jhp' | 'jlk' | 'jhk' | Special | 'throw' | 'rev';

export interface MoveDef {
  start: number;
  active: number;
  rec: number;
  dmg: number;
  range: number;
  height: 'high' | 'mid' | 'low' | 'throw';
  hitstun: number;
  blockstun: number;
  push: number;
  /** Normals: light → heavy order for chains (LP < LK < HP < HK). */
  rank?: number;
  air?: boolean;
  kd?: boolean;
  launch?: boolean;
  special?: boolean;
  chip?: number;
  heavy?: boolean;
}

export const MV: Record<Move, MoveDef> = {
  // standing
  lp: { start: 0.04, active: 0.06, rec: 0.11, dmg: 4, range: 1.25, height: 'mid', hitstun: 0.32, blockstun: 0.17, push: 1.3, rank: 0 },
  lk: { start: 0.06, active: 0.07, rec: 0.14, dmg: 5, range: 1.45, height: 'mid', hitstun: 0.34, blockstun: 0.18, push: 1.5, rank: 1 },
  hp: { start: 0.09, active: 0.08, rec: 0.22, dmg: 8, range: 1.45, height: 'mid', hitstun: 0.4, blockstun: 0.24, push: 2.3, rank: 2, heavy: true },
  hk: { start: 0.12, active: 0.09, rec: 0.26, dmg: 9, range: 1.7, height: 'mid', hitstun: 0.42, blockstun: 0.26, push: 2.8, rank: 3, heavy: true },
  // crouching (low attacks must be crouch-blocked; crouching HP is the launcher)
  clp: { start: 0.04, active: 0.06, rec: 0.11, dmg: 3, range: 1.15, height: 'low', hitstun: 0.3, blockstun: 0.16, push: 1.1, rank: 0 },
  clk: { start: 0.05, active: 0.07, rec: 0.14, dmg: 4, range: 1.45, height: 'low', hitstun: 0.32, blockstun: 0.17, push: 1.3, rank: 1 },
  chp: { start: 0.08, active: 0.1, rec: 0.3, dmg: 7, range: 1.3, height: 'mid', hitstun: 0, blockstun: 0.24, push: 0.5, rank: 2, launch: true, heavy: true },
  chk: { start: 0.12, active: 0.1, rec: 0.36, dmg: 8, range: 1.8, height: 'low', hitstun: 0, blockstun: 0.24, push: 1.6, rank: 3, kd: true, heavy: true },
  // jumping (overheads: must be stand-blocked)
  jlp: { start: 0.04, active: 0.26, rec: 0.02, dmg: 4, range: 1.25, height: 'high', hitstun: 0.42, blockstun: 0.22, push: 1.4, rank: 0, air: true },
  jlk: { start: 0.05, active: 0.28, rec: 0.02, dmg: 5, range: 1.4, height: 'high', hitstun: 0.44, blockstun: 0.22, push: 1.6, rank: 1, air: true },
  jhp: { start: 0.07, active: 0.26, rec: 0.02, dmg: 7, range: 1.35, height: 'high', hitstun: 0.48, blockstun: 0.24, push: 1.8, rank: 2, air: true, heavy: true },
  jhk: { start: 0.08, active: 0.28, rec: 0.02, dmg: 8, range: 1.55, height: 'high', hitstun: 0.5, blockstun: 0.26, push: 2.2, rank: 3, air: true, heavy: true },
  // specials
  fireball: { start: 0.24, active: 0, rec: 0.36, dmg: 10, range: 0, height: 'mid', hitstun: 0.5, blockstun: 0.32, push: 2.6, special: true, chip: 2, heavy: true },
  upper: { start: 0.04, active: 0.28, rec: 0.4, dmg: 11, range: 1.25, height: 'mid', hitstun: 0, blockstun: 0.3, push: 1, kd: true, special: true, chip: 2, heavy: true },
  spin: { start: 0.1, active: 0.6, rec: 0.22, dmg: 3, range: 1.45, height: 'mid', hitstun: 0.34, blockstun: 0.2, push: 1.0, special: true, chip: 1 },
  hook: { start: 0.16, active: 0.32, rec: 0.36, dmg: 5, range: 4.6, height: 'mid', hitstun: 0.75, blockstun: 0.3, push: 0, special: true, chip: 1 },
  rocket: { start: 0.12, active: 0.3, rec: 0.32, dmg: 11, range: 1.35, height: 'mid', hitstun: 0, blockstun: 0.3, push: 3, kd: true, special: true, chip: 2, heavy: true },
  slide: { start: 0.08, active: 0.34, rec: 0.3, dmg: 8, range: 1.3, height: 'low', hitstun: 0, blockstun: 0.24, push: 1.5, kd: true, special: true, chip: 1, heavy: true },
  teleport: { start: 0.22, active: 0.1, rec: 0.26, dmg: 8, range: 1.5, height: 'mid', hitstun: 0.48, blockstun: 0.24, push: 2, special: true, chip: 1, heavy: true },
  super: { start: 0.12, active: 0.4, rec: 0.5, dmg: 4, range: 1.35, height: 'mid', hitstun: 0.4, blockstun: 0.4, push: 1, special: true, chip: 6, heavy: true },
  // others
  throw: { start: 0.05, active: 0.05, rec: 0.45, dmg: 12, range: 1.1, height: 'throw', hitstun: 0, blockstun: 0, push: 0, kd: true },
  rev: { start: 0.02, active: 0.1, rec: 0.34, dmg: 7, range: 1.75, height: 'mid', hitstun: 0, blockstun: 0.3, push: 3, kd: true, heavy: true },
};

export const NORMALS: Move[] = ['lp', 'lk', 'hp', 'hk', 'clp', 'clk', 'chp', 'chk', 'jlp', 'jlk', 'jhp', 'jhk'];
export const SPECIALS: Special[] = ['fireball', 'upper', 'spin', 'hook', 'rocket', 'slide', 'teleport', 'super'];
export const isNormal = (m: Move) => MV[m].rank !== undefined;

/**
 * Can a move that just connected (hit or block) cancel into `to`?
 * Chains go light → heavy (LP → LK → HP → HK, the "magic series"), jabs chain into themselves up to
 * three times, every ground normal cancels into crouching HP (launcher) and into specials, and
 * specials cancel into the super.
 */
export function canChain(from: Move, to: Move, jabs: number) {
  const a = MV[from];
  const b = MV[to];
  if (from === 'rev' || from === 'throw' || from === 'super') return false;
  if (a.special) return to === 'super';
  if (b.special) return !a.air;
  if (!isNormal(to) || !!a.air !== !!b.air) return false;
  if (to === 'chp') return from !== 'chp';
  if ((from === 'lp' || from === 'clp') && (to === 'lp' || to === 'clp')) return jabs < 3;
  return (b.rank ?? 0) > (a.rank ?? 0);
}

/** Pick the normal for a button from stance. */
export function normalFor(btn: Btn, crouch: boolean, air: boolean): Move {
  if (air) return `j${btn}` as Move;
  if (crouch) return `c${btn}` as Move;
  return btn;
}

/** Numpad notation relative to facing: 6 = toward, 4 = away, 2 = down, 8 = up. */
export const numpad = (x: number, y: number, face: number) => 5 + x * face + y * 3;

/**
 * Was this stick motion done just now? Its last direction within 0.6 s of `now`, the whole
 * motion within `span` s.
 */
export function motionSeen(hist: { n: number; t: number }[], now: number, seq: number[], span = 0.6) {
  let k = seq.length - 1;
  let lastT = -1;
  for (let i = hist.length - 1; i >= 0 && k >= 0; i--) {
    const h = hist[i];
    if (lastT < 0) {
      if (now - h.t > 0.6) return false;
    } else if (lastT - h.t > span) return false;
    if (h.n === seq[k]) {
      if (lastT < 0) lastT = h.t;
      k -= 1;
    }
  }
  return k < 0;
}

/** The special a button press makes after the recent stick motion (most specific first). */
export function readSpecial(hist: { n: number; t: number }[], now: number, btn: Btn, current: number, meter: number): Special | null {
  const punch = btn === 'lp' || btn === 'hp';
  if (punch) {
    if (meter >= 100 && motionSeen(hist, now, [2, 3, 6, 2, 3, 6], 1.0)) return 'super';
    if (motionSeen(hist, now, [4, 2, 6], 0.6)) return 'hook'; // ← ↓ → + P
    if (current !== 6 && motionSeen(hist, now, [6, 2, 3], 0.6)) return 'upper'; // → ↓ ↘ + P
    if (motionSeen(hist, now, [2, 3, 6], 0.6)) return 'fireball'; // ↓ ↘ → + P
    if (btn === 'hp' && motionSeen(hist, now, [4, 6], 0.4)) return 'rocket'; // ← → + HP
    if (motionSeen(hist, now, [2, 4], 0.4) && current !== 6) return 'teleport'; // ↓ ← + P
  } else {
    if (motionSeen(hist, now, [2, 1, 4], 0.6)) return 'spin'; // ↓ ↙ ← + K
    if (motionSeen(hist, now, [2, 6], 0.45)) return 'slide'; // ↓ → + K
  }
  return null;
}

/** For the move list. */
export const COMMANDS: { name: string; input: string; note: string }[] = [
  { name: 'Ki Fireball', input: '↓ ↘ → + P', note: 'LP slow · HP fast' },
  { name: 'Rising Dragon', input: '→ ↓ ↘ + P', note: 'Invincible start · anti-air' },
  { name: 'Whirlwind Kick', input: '↓ ↙ ← + K', note: 'LK 3 hits · HK 5 · over fireballs' },
  { name: 'Chain Hook', input: '← ↓ → + P', note: 'Pulls him in · combo starter' },
  { name: 'Rocket Fist', input: '← → + HP', note: 'Dashing knockdown' },
  { name: 'Shadow Step', input: '↓ ← + P', note: 'Teleport behind him + strike' },
  { name: 'Slide Kick', input: '↓ → + K', note: 'Low, travels, knockdown' },
  { name: 'RUSH STORM (super)', input: '↓↘→ ↓↘→ + P', note: 'Full meter · or SUPER button' },
  { name: 'Throw', input: 'LP + LK (close)', note: 'Beats blocking' },
  { name: 'Launcher → air combo', input: '↓ + HP, then ↑', note: 'Juggle him in the air' },
  { name: 'Chains', input: 'LP → LK → HP → HK', note: 'Light to heavy, then cancel into a special' },
  { name: 'PARRY', input: 'Tap → as a hit arrives', note: 'No damage · free counter' },
  { name: 'BREAKER', input: 'BLOCK while being comboed', note: 'Half meter · stops his combo' },
  { name: 'REVERSAL', input: '→ + any attack while blocking', note: 'Quarter meter · counter-strike' },
];

export const FOES: { name: string; cfg: Partial<AvatarConfig> }[] = [
  { name: 'ROCCO', cfg: { gender: 'male', skinToneId: 'bronze', hairStyleId: 'hair_buzz_cut', hairColorId: 'jet_black', shirtId: 'shirt_basic_tee', pantsId: 'pants_raw_denim', headwearId: 'none' } },
  { name: 'VIPER', cfg: { gender: 'female', skinToneId: 'golden', hairStyleId: 'hair_high_pony', hairColorId: 'matrix_green', shirtId: 'shirt_camo_shell', pantsId: 'pants_urban_camo', headwearId: 'none' } },
  { name: 'KANJI', cfg: { gender: 'male', skinToneId: 'fair', hairStyleId: 'hair_spiky_punk', hairColorId: 'platinum', shirtId: 'shirt_ronin_kimono', pantsId: 'pants_lounge_sweats', headwearId: 'headwear_neon_band' } },
  { name: 'BLAZE', cfg: { gender: 'female', skinToneId: 'espresso', hairStyleId: 'hair_afro_puff', hairColorId: 'crimson_surge', shirtId: 'shirt_inferno_jersey', pantsId: 'pants_afterburner', headwearId: 'none' } },
  { name: 'TITAN', cfg: { gender: 'male', skinToneId: 'olive', hairStyleId: 'hair_dreadlocks', hairColorId: 'jet_black', shirtId: 'shirt_champion_jacket', pantsId: 'pants_gold_trim', headwearId: 'none' } },
  { name: 'NOVA', cfg: { gender: 'female', skinToneId: 'cyber_synth', hairStyleId: 'hair_cyber_undercut', hairColorId: 'nova_sky', shirtId: 'shirt_neon_mech', pantsId: 'pants_cyber_greaves', headwearId: 'headwear_cyber_visor' } },
  { name: 'RAZOR', cfg: { gender: 'male', skinToneId: 'golden', hairStyleId: 'hair_neon_mohawk', hairColorId: 'riot_magenta', shirtId: 'shirt_synthwave_bomber', pantsId: 'pants_racing_cargo', headwearId: 'none' } },
  { name: 'SAKURA-X', cfg: { gender: 'female', skinToneId: 'fair', hairStyleId: 'hair_high_pony', hairColorId: 'riot_magenta', shirtId: 'shirt_ronin_kimono', pantsId: 'pants_lounge_sweats', headwearId: 'headwear_neon_band' } },
  { name: 'DOZER', cfg: { gender: 'male', skinToneId: 'bronze', hairStyleId: 'hair_buzz_cut', hairColorId: 'platinum', shirtId: 'shirt_camo_shell', pantsId: 'pants_urban_camo', headwearId: 'none' } },
  { name: 'JINX', cfg: { gender: 'female', skinToneId: 'olive', hairStyleId: 'hair_cyber_undercut', hairColorId: 'matrix_green', shirtId: 'shirt_synthwave_bomber', pantsId: 'pants_racing_cargo', headwearId: 'none' } },
  { name: 'GHOST', cfg: { gender: 'male', skinToneId: 'cyber_synth', hairStyleId: 'hair_spiky_punk', hairColorId: 'nova_sky', shirtId: 'shirt_neon_mech', pantsId: 'pants_cyber_greaves', headwearId: 'headwear_cyber_visor' } },
  { name: 'KING', cfg: { gender: 'male', skinToneId: 'espresso', hairStyleId: 'hair_short_fade', hairColorId: 'solar_gold', shirtId: 'shirt_diamond_royale', pantsId: 'pants_gold_trim', headwearId: 'headwear_crown' } },
];
const ROMAN = ['', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];
/** Endless arcade: the roster repeats with a rank numeral, tougher each lap. */
export const foeName = (level: number) => `${FOES[level % FOES.length].name}${ROMAN[Math.floor(level / FOES.length)] ?? ` ${Math.floor(level / FOES.length) + 1}`}`;
