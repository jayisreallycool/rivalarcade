import type { AvatarConfig } from '@/lib/avatar-types';

/** Street Clash move data: normals, specials, chains and the motion-input reader. */

export type Btn = 'lp' | 'hp' | 'lk' | 'hk';
export type Press = Btn | 'throw';
export type Special = 'fireball' | 'upper' | 'spin' | 'bomb' | 'rocket' | 'slide' | 'teleport' | 'super' | 'beam';
/** FINISHERS: performed on a dazed loser after the match-winning K.O. */
export type Finisher = 'fin1' | 'fin2' | 'fin3';
export type Move = 'lp' | 'hp' | 'lk' | 'hk' | 'clp' | 'chp' | 'clk' | 'chk' | 'jlp' | 'jhp' | 'jlk' | 'jhk' | Special | Finisher | 'throw' | 'rev';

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
  // finishers are cinematics (timed in the game); these entries only make them valid moves
  fin1: { start: 0, active: 0, rec: 3.2, dmg: 0, range: 99, height: 'mid', hitstun: 0, blockstun: 0, push: 0 },
  fin2: { start: 0, active: 0, rec: 3.2, dmg: 0, range: 99, height: 'mid', hitstun: 0, blockstun: 0, push: 0 },
  fin3: { start: 0, active: 0, rec: 3.2, dmg: 0, range: 99, height: 'mid', hitstun: 0, blockstun: 0, push: 0 },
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
  // Energy Bomb: a big ball of ki charged overhead and lobbed in an arc; explodes on contact or on the floor
  bomb: { start: 0.3, active: 0, rec: 0.34, dmg: 13, range: 0, height: 'mid', hitstun: 0, blockstun: 0.36, push: 3, kd: true, special: true, chip: 3, heavy: true },
  rocket: { start: 0.12, active: 0.3, rec: 0.32, dmg: 11, range: 1.35, height: 'mid', hitstun: 0, blockstun: 0.3, push: 3, kd: true, special: true, chip: 2, heavy: true },
  slide: { start: 0.08, active: 0.34, rec: 0.3, dmg: 8, range: 1.3, height: 'low', hitstun: 0, blockstun: 0.24, push: 1.5, kd: true, special: true, chip: 1, heavy: true },
  teleport: { start: 0.22, active: 0.1, rec: 0.26, dmg: 8, range: 1.5, height: 'mid', hitstun: 0.48, blockstun: 0.24, push: 2, special: true, chip: 1, heavy: true },
  super: { start: 0.12, active: 0.4, rec: 0.5, dmg: 4, range: 1.35, height: 'mid', hitstun: 0.4, blockstun: 0.4, push: 1, special: true, chip: 6, heavy: true },
  // DRAGON BEAM (super): cup the hands and charge, then a full-screen beam that hits again and again
  beam: { start: 0.65, active: 1.15, rec: 0.45, dmg: 3, range: 12, height: 'mid', hitstun: 0.32, blockstun: 0.3, push: 0.5, special: true, chip: 1.5, heavy: true },
  // others
  throw: { start: 0.05, active: 0.05, rec: 0.45, dmg: 12, range: 1.1, height: 'throw', hitstun: 0, blockstun: 0, push: 0, kd: true },
  rev: { start: 0.02, active: 0.1, rec: 0.34, dmg: 7, range: 1.75, height: 'mid', hitstun: 0, blockstun: 0.3, push: 3, kd: true, heavy: true },
};

export const NORMALS: Move[] = ['lp', 'lk', 'hp', 'hk', 'clp', 'clk', 'chp', 'chk', 'jlp', 'jlk', 'jhp', 'jhk'];
export const SPECIALS: Special[] = ['fireball', 'upper', 'spin', 'bomb', 'rocket', 'slide', 'teleport', 'super', 'beam'];
export const SUPERS = new Set<Move>(['super', 'beam']);
export const FINISHERS = new Set<Move>(['fin1', 'fin2', 'fin3']);

/**
 * The finisher a button press makes after its stick combination (only read while the loser is
 * dazed after the match-winning K.O.). Directions are relative to facing.
 */
export const FINISHER_LIST: { id: Finisher; name: string; input: string; seq: number[]; btn: Btn }[] = [
  { id: 'fin1', name: 'DRAGON INFERNO', input: '← → ← + HP', seq: [4, 6, 4], btn: 'hp' },
  { id: 'fin2', name: 'SKY SHATTER', input: '↓ ↑ + HK', seq: [2, 8], btn: 'hk' },
  { id: 'fin3', name: 'THUNDER CRUSH', input: '→ → ↓ + LP', seq: [6, 6, 2], btn: 'lp' },
];
export function readFinisher(hist: { n: number; t: number }[], now: number, btn: Btn): Finisher | null {
  for (const f of FINISHER_LIST) if (btn === f.btn && motionSeen(hist, now, f.seq, 1.2)) return f.id;
  return null;
}
export const isNormal = (m: Move) => MV[m].rank !== undefined;

/** Per-string limits the chain rules read (reset when a new string starts from neutral). */
export interface ChainState {
  jabs: number;
  /** times a heavy has looped back into a light this combo (max 2) */
  loops: number;
  /** special → special cancels used this string (max 1) */
  sc: number;
  /** COMBO MODE seconds left (> 0: everything chains into everything) */
  cm?: number;
}

/**
 * Can a move that just connected (hit or block) cancel into `to`?
 *  · light → heavy (LP → LK → HP → HK, the "magic series"); jabs chain into themselves up to 3 times
 *  · LOOPS: a heavy that connects can roll back into a light twice per combo (LP LK HP HK → LP LK HP HK …)
 *  · every ground normal cancels into crouching HP (launcher) and into specials
 *  · one special per string cancels into a different special (SPECIAL CANCEL)
 *  · specials cancel into either super
 */
export function canChain(from: Move, to: Move, cs: ChainState) {
  const a = MV[from];
  const b = MV[to];
  if (from === 'rev' || from === 'throw' || SUPERS.has(from) || FINISHERS.has(from) || FINISHERS.has(to)) return false;
  // COMBO MODE: any button into any button (repeats too), any special into any special or super
  if ((cs.cm ?? 0) > 0) return to !== 'throw' && to !== 'rev' && !!a.air === !!b.air;
  if (a.special) return SUPERS.has(to) || (!!b.special && to !== from && cs.sc < 1 && from !== 'bomb');
  if (b.special) return !a.air;
  if (!isNormal(to) || !!a.air !== !!b.air) return false;
  if (to === 'chp') return from !== 'chp';
  if ((from === 'lp' || from === 'clp') && (to === 'lp' || to === 'clp')) return cs.jabs < 3;
  if ((b.rank ?? 0) > (a.rank ?? 0)) return true;
  // loop: a heavy that hit rolls back into a light
  return !a.air && (a.rank ?? 0) >= 2 && (b.rank ?? 0) <= 1 && cs.loops < 2;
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
    if (meter >= 100 && motionSeen(hist, now, [2, 3, 6, 2, 3, 6], 1.0)) return 'beam'; // ↓↘→ ↓↘→ + P
    if (motionSeen(hist, now, [4, 2, 6], 0.6)) return 'bomb'; // ← ↓ → + P
    if (current !== 6 && motionSeen(hist, now, [6, 2, 3], 0.6)) return 'upper'; // → ↓ ↘ + P
    if (motionSeen(hist, now, [2, 3, 6], 0.6)) return 'fireball'; // ↓ ↘ → + P
    if (btn === 'hp' && motionSeen(hist, now, [4, 6], 0.4)) return 'rocket'; // ← → + HP
    if (motionSeen(hist, now, [2, 4], 0.4) && current !== 6) return 'teleport'; // ↓ ← + P
  } else {
    if (meter >= 100 && motionSeen(hist, now, [2, 3, 6, 2, 3, 6], 1.0)) return 'super'; // ↓↘→ ↓↘→ + K
    if (motionSeen(hist, now, [2, 1, 4], 0.6)) return 'spin'; // ↓ ↙ ← + K
    if (motionSeen(hist, now, [2, 6], 0.45)) return 'slide'; // ↓ → + K
  }
  return null;
}

/** For the move list. */
export const COMMANDS: { name: string; input: string; note: string }[] = [
  { name: 'DRAGON BEAM (super)', input: '↓↘→ ↓↘→ + P', note: 'Full meter · or BEAM button' },
  { name: 'RUSH STORM (super)', input: '↓↘→ ↓↘→ + K', note: 'Full meter · or RUSH button' },
  { name: 'Ki Fireball', input: '↓ ↘ → + P', note: 'LP slow · HP fast' },
  { name: 'Energy Bomb', input: '← ↓ → + P', note: 'Lobbed blast · knockdown' },
  { name: 'Rising Dragon', input: '→ ↓ ↘ + P', note: 'Invincible start · anti-air' },
  { name: 'Whirlwind Kick', input: '↓ ↙ ← + K', note: 'LK 3 hits · HK 5 · over fireballs' },
  { name: 'Rocket Fist', input: '← → + HP', note: 'Dashing knockdown' },
  { name: 'Shadow Step', input: '↓ ← + P', note: 'Teleport behind him + strike' },
  { name: 'Slide Kick', input: '↓ → + K', note: 'Low, travels, knockdown' },
  { name: 'Throw', input: 'LP + LK (close) · or THROW', note: 'Beats blocking' },
  { name: 'COMBO MODE', input: 'Launcher / heavy counter-hit · or COMBO (½ meter)', note: 'Every button chains · stack them!' },
  { name: 'FINISHER: Dragon Inferno', input: '← → ← + HP', note: 'When he’s dazed after the last K.O.' },
  { name: 'FINISHER: Sky Shatter', input: '↓ ↑ + HK', note: 'When he’s dazed after the last K.O.' },
  { name: 'FINISHER: Thunder Crush', input: '→ → ↓ + LP', note: 'When he’s dazed after the last K.O.' },
  { name: 'Chains', input: 'LP → LK → HP → HK', note: 'Light to heavy, then a special' },
  { name: 'LOOPS', input: 'HP/HK hit → LP again', note: 'Twice a combo · huge combos' },
  { name: 'SPECIAL CANCEL', input: 'Special → another special', note: 'Once a combo · then super' },
  { name: 'Launcher → air combo', input: '↓ + HP, then ↑', note: 'Juggle him in the air' },
  { name: 'WALL BOUNCE', input: 'Knockdown near the wall', note: 'Bounces back for more' },
  { name: 'DIZZY', input: 'Big damage fast', note: 'He sees stars · free combo' },
  { name: 'PARRY', input: 'Tap → as a hit arrives', note: 'No damage · free counter' },
  { name: 'BREAKER', input: 'BLOCK while being comboed', note: 'Half meter · stops his combo' },
  { name: 'REVERSAL', input: '→ + any attack while blocking', note: 'Quarter meter · counter-strike' },
];

/** Combo rank callouts: hits → word (shown and announced as the combo climbs). */
export const COMBO_RANKS: [number, string, string][] = [
  [4, 'NICE!', 'いいね!'],
  [7, 'GREAT!', 'すごい!'],
  [10, 'AWESOME!', '最高!'],
  [14, 'INCREDIBLE!', '信じられない!'],
  [18, 'UNSTOPPABLE!', '無敵!'],
  [24, 'LEGENDARY!', '伝説!'],
  [30, 'GODLIKE!!', '神!!'],
];
export const comboRank = (n: number) => {
  let r: [number, string, string] | null = null;
  for (const x of COMBO_RANKS) if (n >= x[0]) r = x;
  return r;
};

/** Fighting stances (idle pose, bob, walk) — each fighter gets one. */
export type Style = 'karate' | 'boxer' | 'kungfu';
export const STYLES: Style[] = ['karate', 'boxer', 'kungfu'];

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
