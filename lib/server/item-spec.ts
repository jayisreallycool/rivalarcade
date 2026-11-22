import type { CosmeticCategory, ItemFinish, ItemPattern, Rarity } from '../avatar-types';

/**
 * Reads an item request ("a red hoodie with gold trim and gold flames, chrome, legendary, call it
 * Dragon Fang, 25k coins") into exact requirements. Both designers (the AI and the built-in one)
 * must honour every requirement found here, and `enforceSpec` locks them onto whatever comes back,
 * so what you ask for is what you get. Anything the request doesn't mention is left open.
 */

export interface ItemSpec {
  slot?: CosmeticCategory;
  /** The garment word as written ("hoodie", "high-tops") — names the item. */
  garment?: string;
  /** Built-in shapes that match the garment, best first (e.g. hoodie → the three hoodie models). */
  shapes?: string[];
  name?: string;
  color?: string;
  accentColor?: string;
  glowColor?: string;
  /** Extra colours in order (3rd, 4th…) for gradients, holo foils and trails. */
  extra?: string[];
  pattern?: ItemPattern;
  finish?: ItemFinish;
  /** true = asked for glow, false = asked for none. */
  glow?: boolean;
  rarity?: Rarity;
  cost?: number;
  collection?: string;
  count?: number;
  /** The words used for each colour ("navy blue"), for names and descriptions. */
  words: { color?: string; accentColor?: string; glowColor?: string; /** what the accent colour is on: "laces", "trim", "soles" */ part?: string };
  /** Which settings were said outright (vs. implied, e.g. "glow" implying a neon finish). */
  said: { finish?: boolean; glowColor?: boolean };
  /** Things worth telling the admin about how the request was read. */
  notes: string[];
  /** Short checklist of what was understood, for the studio ("Hoodie", "Main: red"…). */
  understood: string[];
  /** Words the reader didn't turn into a setting (the AI still uses them for style and naming). */
  leftover: string[];
}

// ------------------------------------------------------------------------------------- colours

/** Colour names → hex. Longer names first so "navy blue" wins over "blue". */
export const COLOR_NAMES: Record<string, string> = {
  'rose gold': '#e8a598', 'off white': '#f3efe6', 'royal blue': '#2747d4', 'navy blue': '#1e3a8a', 'sky blue': '#38bdf8', 'baby blue': '#93c5fd', 'electric blue': '#1e6bff', 'midnight blue': '#191970', 'ice blue': '#bae6fd',
  'forest green': '#166534', 'army green': '#4b5320', 'olive green': '#556b2f', 'sea green': '#2e8b57', 'lime green': '#84cc16', 'mint green': '#6ee7b7', 'hot pink': '#ff1f8e', 'baby pink': '#f9c5d5', 'blood red': '#8a0303', 'cherry red': '#d2042d',
  'blue': '#2563eb', 'red': '#e11d2a', 'green': '#16a34a', 'yellow': '#facc15', 'orange': '#f97316', 'purple': '#9333ea', 'violet': '#8b5cf6', 'pink': '#ec4899', 'magenta': '#d946ef', 'cyan': '#06b6d4', 'aqua': '#22d3ee', 'teal': '#14b8a6',
  'turquoise': '#2dd4bf', 'indigo': '#4f46e5', 'navy': '#1e3a8a', 'cobalt': '#1d4ed8', 'sapphire': '#1e40af', 'azure': '#0ea5e9', 'lime': '#84cc16', 'emerald': '#10b981', 'jade': '#059669', 'mint': '#6ee7b7', 'olive': '#556b2f', 'khaki': '#b5a46b',
  'crimson': '#be123c', 'scarlet': '#dc2626', 'ruby': '#e11d48', 'maroon': '#7f1d1d', 'burgundy': '#800020', 'wine': '#722f37', 'cherry': '#d2042d', 'coral': '#ff6f61', 'salmon': '#fa8072', 'peach': '#fdba74', 'rose': '#fb7185', 'blush': '#f4a6b7',
  'lavender': '#c4b5fd', 'lilac': '#c8a2c8', 'plum': '#6b2d5c', 'mauve': '#b784a7', 'amber': '#f59e0b', 'mustard': '#d4a017', 'lemon': '#fde047', 'gold': '#f2c14e', 'golden': '#f2c14e', 'champagne': '#f1ddb4', 'cream': '#fff5dc', 'ivory': '#fffbeb',
  'beige': '#e8d8b8', 'tan': '#c8a27a', 'sand': '#d6b37c', 'brown': '#7b4a26', 'chocolate': '#4a2511', 'bronze': '#b0702a', 'copper': '#c2683c', 'white': '#f8fafc', 'silver': '#c9cfd8', 'platinum': '#e5e4e2', 'grey': '#6b7280', 'gray': '#6b7280',
  'slate': '#475569', 'gunmetal': '#2a3439', 'charcoal': '#262b33', 'black': '#0d0d12', 'obsidian': '#14121b', 'onyx': '#18181b',
};
const METALLIC = new Set(['gold', 'golden', 'silver', 'bronze', 'copper', 'platinum', 'rose gold', 'gunmetal', 'champagne']);
const MODS: Record<string, [number, number]> = { light: [0.16, -0.05], pale: [0.24, -0.25], dark: [-0.2, 0], deep: [-0.14, 0.1], bright: [0.06, 0.25], vivid: [0.04, 0.3], neon: [0.08, 0.4], electric: [0.04, 0.35], pastel: [0.22, -0.3], muted: [-0.02, -0.35], dusty: [0.02, -0.4], soft: [0.12, -0.2] };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
function toHsl(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  let h = 0;
  let s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  }
  return [h, s, l] as const;
}
function fromHsl(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('')}`;
}
export function shadeHex(hex: string, dl: number, ds = 0, dh = 0) {
  const [h, s, l] = toHsl(hex);
  return fromHsl((h + dh + 1) % 1, clamp01(s + ds), Math.max(0.03, Math.min(0.97, l + dl)));
}

// ------------------------------------------------------------------------------------ garments

/** Garment words → slot + the built-in shapes (model ids) that look like it. Specific first. */
const GARMENTS: { re: RegExp; slot: CosmeticCategory; shapes: string[] }[] = [
  // tops
  { re: /\bhood(ie|y)s?\b|\bhooded (top|sweat\w*)\b/, slot: 'shirt', shapes: ['shirt_street_hoodie', 'shirt_deep_space', 'shirt_glacier_hoodie'] },
  { re: /\btrack ?(jacket|top|suit)s?\b|\btracksuits?\b/, slot: 'shirt', shapes: ['shirt_pit_lane', 'shirt_retro_tracksuit'] },
  { re: /\bbombers?( jackets?)?\b/, slot: 'shirt', shapes: ['shirt_champion_jacket', 'shirt_synthwave_bomber'] },
  { re: /\bwind ?breakers?\b|\bshells?\b|\banoraks?\b/, slot: 'shirt', shapes: ['shirt_retro_tracksuit', 'shirt_camo_shell'] },
  { re: /\bkimonos?\b|\brobes?\b/, slot: 'shirt', shapes: ['shirt_ronin_kimono'] },
  { re: /\b(trench ?)?coats?\b|\bparkas?\b|\bdusters?\b/, slot: 'shirt', shapes: ['shirt_phoenix_coat', 'shirt_aurora_holo'] },
  { re: /\bjackets?\b|\bblazers?\b/, slot: 'shirt', shapes: ['shirt_diamond_royale', 'shirt_champion_jacket', 'shirt_pit_lane', 'shirt_ronin_kimono'] },
  { re: /\bvests?\b|\barmou?r\b|\bchest ?plates?\b|\bbody ?armou?r\b/, slot: 'shirt', shapes: ['shirt_neon_mech', 'shirt_nebula_vest'] },
  { re: /\bjerseys?\b|\bkits?\b/, slot: 'shirt', shapes: ['shirt_inferno_jersey', 'shirt_court_kings', 'shirt_starter_jersey'] },
  { re: /\blong ?sleeves?\b|\bsweaters?\b|\bjumpers?\b|\bpullovers?\b|\bcrew ?necks?\b/, slot: 'shirt', shapes: ['shirt_breton_longsleeve', 'shirt_glacier_hoodie'] },
  { re: /\bjumpsuits?\b|\bbodysuits?\b|\btech ?tops?\b/, slot: 'shirt', shapes: ['shirt_cyber_jumpsuit'] },
  { re: /\bt-?shirts?\b|\btees?\b|\bshirts?\b|\btops?\b/, slot: 'shirt', shapes: ['shirt_basic_tee', 'shirt_circuit_tee', 'shirt_checker_retro', 'shirt_tie_dye'] },
  // bottoms
  { re: /\bjoggers?\b|\bsweat ?pants\b|\bsweats\b/, slot: 'pants', shapes: ['pants_cargo_joggers', 'pants_circuit_joggers', 'pants_lounge_sweats'] },
  { re: /\bcargos?( pants)?\b/, slot: 'pants', shapes: ['pants_urban_camo', 'pants_racing_cargo', 'pants_cargo_joggers'] },
  { re: /\bboard ?shorts\b|\bswim ?(shorts|trunks)\b/, slot: 'pants', shapes: ['pants_board_shorts'] },
  { re: /\b(cargo |gym |basketball |athletic )?shorts\b/, slot: 'pants', shapes: ['pants_athletic_shorts', 'pants_board_shorts'] },
  { re: /\bjeans\b|\bdenims?\b/, slot: 'pants', shapes: ['pants_raw_denim'] },
  { re: /\bleggings\b|\btights\b/, slot: 'pants', shapes: ['pants_prism_leggings', 'pants_gilded_leggings'] },
  { re: /\btrack ?pants\b/, slot: 'pants', shapes: ['pants_afterburner', 'pants_gold_trim'] },
  { re: /\bslacks\b|\btrousers\b|\bchinos\b/, slot: 'pants', shapes: ['pants_gold_trim'] },
  { re: /\bgreaves\b|\btech ?pants\b|\barmou?red pants\b/, slot: 'pants', shapes: ['pants_cyber_greaves'] },
  { re: /\bpants\b|\bbottoms\b/, slot: 'pants', shapes: ['pants_cargo_joggers', 'pants_afterburner', 'pants_cyber_greaves', 'pants_raw_denim'] },
  // shoes
  { re: /\bhigh-?tops?\b/, slot: 'shoes', shapes: ['shoes_high_tops', 'shoes_pulse_hightops'] },
  { re: /\bcleats\b|\bstuds\b|\bfootball boots\b/, slot: 'shoes', shapes: ['shoes_gold_cleats', 'shoes_diamond_cleats'] },
  { re: /\bslides\b|\bsandals\b|\bflip-?flops\b/, slot: 'shoes', shapes: ['shoes_poolside_slides'] },
  { re: /\bhover ?boots\b|\brocket boots\b|\bgrav(ity)? boots\b/, slot: 'shoes', shapes: ['shoes_starfall_boots', 'shoes_cyber_boots'] },
  { re: /\bboots?\b/, slot: 'shoes', shapes: ['shoes_summit_boots', 'shoes_cyber_boots', 'shoes_starfall_boots'] },
  { re: /\bskate ?shoes\b|\blow-?tops?\b|\blows\b|\bcanvas\b/, slot: 'shoes', shapes: ['shoes_kickflip_lows', 'shoes_retro_canvas', 'shoes_neon_runners'] },
  { re: /\brunners\b|\brunning shoes\b|\btrainers\b/, slot: 'shoes', shapes: ['shoes_magma_step', 'shoes_neon_runners', 'shoes_void_walkers'] },
  { re: /\bsneakers?\b|\bkicks\b|\bshoes?\b|\bfootwear\b/, slot: 'shoes', shapes: ['shoes_high_tops', 'shoes_neon_runners', 'shoes_glacier_kicks', 'shoes_void_walkers'] },
  // headwear
  { re: /\bbucket hats?\b/, slot: 'headwear', shapes: ['headwear_bucket_hat'] },
  { re: /\bbeanies?\b|\btoques?\b|\bwinter hats?\b/, slot: 'headwear', shapes: ['headwear_beanie'] },
  { re: /\bcrowns?\b|\btiaras?\b/, slot: 'headwear', shapes: ['headwear_crown', 'headwear_obsidian_crown'] },
  { re: /\bhalos?\b/, slot: 'headwear', shapes: ['headwear_seraph_halo'] },
  { re: /\b(cat |kitty |animal )?ears\b/, slot: 'headwear', shapes: ['headwear_kitty_ears'] },
  { re: /\bheadphones\b|\bcans\b|\bheadsets?\b/, slot: 'headwear', shapes: ['headwear_bassline_cans'] },
  { re: /\bsweat ?bands?\b|\bhead ?bands?\b|\bbandanas?\b/, slot: 'headwear', shapes: ['headwear_neon_band'] },
  { re: /\bhelmets?\b|\bhud\b/, slot: 'headwear', shapes: ['headwear_cyber_visor'] },
  { re: /\bsnapbacks?\b|\bcaps?\b|\bbaseball hats?\b|\bhats?\b/, slot: 'headwear', shapes: ['headwear_snapback'] },
  // eyewear
  { re: /\baviators?\b/, slot: 'eyewear', shapes: ['eyewear_speed_shades'] },
  { re: /\bmonocles?\b/, slot: 'eyewear', shapes: ['eyewear_cyber_hud'] },
  { re: /\b(round )?specs\b|\breading glasses\b|\bnerd glasses\b/, slot: 'eyewear', shapes: ['eyewear_round_specs'] },
  { re: /\bvisors?\b|\bgoggles\b|\bwrap ?(arounds?|shades)\b/, slot: 'eyewear', shapes: ['eyewear_prism_visor'] },
  { re: /\bpixel (shades|glasses)\b|\b8-?bit (shades|glasses)\b/, slot: 'eyewear', shapes: ['eyewear_pixel_shades'] },
  { re: /\bsunglasses\b|\bshades\b|\bglasses\b|\beyewear\b/, slot: 'eyewear', shapes: ['eyewear_star_shades', 'eyewear_ruby_shades', 'eyewear_speed_shades'] },
  // back
  { re: /\bwings?\b/, slot: 'back', shapes: ['back_cyber_wings', 'back_ember_wings'] },
  { re: /\bcapes?\b|\bcloaks?\b/, slot: 'back', shapes: ['back_midnight_cape'] },
  { re: /\bjet ?packs?\b|\brocket ?packs?\b/, slot: 'back', shapes: ['back_rocket_pack'] },
  { re: /\bshields?\b/, slot: 'back', shapes: ['back_energy_shield'] },
  { re: /\b(hover|skate) ?boards?\b|\bboards?\b/, slot: 'back', shapes: ['back_skateboard'] },
  { re: /\bkatanas?\b|\bscabbards?\b/, slot: 'back', shapes: ['back_katana', 'back_jade_blade'] },
  { re: /\bswords?\b|\bblades?\b/, slot: 'back', shapes: ['back_jade_blade', 'back_katana'] },
  { re: /\bbackpacks?\b/, slot: 'back', shapes: ['back_rocket_pack'] },
  // hair
  { re: /\bmohawks?\b|\bfauxhawks?\b/, slot: 'hair', shapes: ['hair_neon_mohawk'] },
  { re: /\bbox braids\b|\bbraids?\b|\bcornrows\b/, slot: 'hair', shapes: ['hair_twin_braids'] },
  { re: /\bdread(s|locks?|locs)\b|\blocs\b/, slot: 'hair', shapes: ['hair_dreadlocks'] },
  { re: /\bbuns?\b|\bspace buns\b/, slot: 'hair', shapes: ['hair_space_buns'] },
  { re: /\bponytails?\b/, slot: 'hair', shapes: ['hair_high_pony'] },
  { re: /\bbuzz ?(cut)?s?\b|\bshaved\b/, slot: 'hair', shapes: ['hair_buzz_cut'] },
  { re: /\bundercuts?\b/, slot: 'hair', shapes: ['hair_cyber_undercut'] },
  { re: /\bspik(es|y)\b/, slot: 'hair', shapes: ['hair_spiky_punk'] },
  { re: /\bafros?\b|\bpuffs?\b/, slot: 'hair', shapes: ['hair_afro_puff'] },
  { re: /\bwav(es|y)\b|\blong hair\b|\bflowing\b/, slot: 'hair', shapes: ['hair_waves'] },
  { re: /\b(skin |low |high )?fades?\b|\bhaircuts?\b|\bhair ?styles?\b|\bhair\b/, slot: 'hair', shapes: ['hair_short_fade', 'hair_cyber_undercut', 'hair_spiky_punk'] },
  // trails & banners
  { re: /\btrails?\b|\bauras?\b|\bwakes?\b|\bstreaks?\b|\bparticles\b/, slot: 'trail', shapes: [] },
  { re: /\bbanners?\b|\bbackdrops?\b|\bprofile (cards?|backgrounds?)\b|\bflags?\b/, slot: 'banner', shapes: [] },
];

// -------------------------------------------------------------------------------------- prints

const PATTERNS_RE: [RegExp, ItemPattern][] = [
  [/\bno (print|pattern|design|graphics?)\b|\bplain\b|\bsolid( colou?r)?\b|\bblank\b|\bclean (look|design)\b/, 'solid'],
  [/\bpin ?stripes?\b|\bstripe[sd]?\b|\bracing stripes?\b|\bstripy\b/, 'stripes'],
  [/\bcamo(uflage)?\b/, 'camo'],
  [/\bcircuit(ry| ?board| lines| traces)?\b|\btech lines\b|\bpcb\b/, 'circuit'],
  [/\bflames?\b|\bflaming\b|\bfire print\b|\bon fire\b/, 'flames'],
  [/\bchecker(ed|board)?\b|\bchecks?\b|\bplaid\b|\btartan\b|\bgingham\b/, 'checker'],
  [/\bstars\b|\bstarry\b|\bstar print\b|\bgalaxy print\b/, 'stars'],
  [/\bgradient\b|\bombre\b|\btie-?dye\b|\bfaded colou?rs?\b|\bcolou?r fade\b/, 'gradient'],
  [/\bdenim\b|\bjean (fabric|material)\b/, 'denim'],
  [/\bcarbon( ?fib(er|re))?\b/, 'carbon'],
  [/\bhex(agon(al|s)?)?\b|\bhoneycomb\b/, 'hex'],
  [/\bcolou?r ?block(ed|ing)?\b|\btwo-?tone\b|\bsplit colou?rs?\b|\bpanels?\b/, 'colorblock'],
  [/\bknit(ted)?\b|\bwool(l?en)?\b|\bcable ?knit\b|\bcrochet\b/, 'knit'],
  [/\bcrack(s|ed|le)?\b|\bshatter(ed)?\b|\bfractured?\b|\blava cracks\b/, 'cracks'],
];
const FINISH_RE: [RegExp, ItemFinish][] = [
  [/\bholo(graphic|gram)?\b|\biridescent\b|\bprism(atic)?\b|\bpearlescent\b|\boil ?slick\b/, 'holo'],
  [/\bchrome\b|\bchromed\b|\bmirror(ed)?\b|\breflective\b/, 'chrome'],
  [/\bmetallic\b|\bmetal\b|\bsteel\b|\biron\b|\btitanium\b|\bplated\b/, 'metal'],
  [/\bglossy\b|\bgloss\b|\bshiny\b|\bpatent\b|\bleather\b|\bvinyl\b|\blatex\b|\bwet look\b|\bpolished\b/, 'gloss'],
  [/\bmatte\b|\bflat finish\b|\bsuede\b|\bcotton\b|\bfleece\b|\bsatin\b/, 'matte'],
  [/\bneon (finish|look|style)\b|\bglow[- ]in[- ]the[- ]dark\b|\blight-?up\b|\bluminous\b|\bemissive\b/, 'neon'],
];
const RARITY_RE: [RegExp, Rarity][] = [[/\bmythic(al)?\b/, 'mythic'], [/\blegendary\b|\blegend tier\b/, 'legendary'], [/\bepic\b/, 'epic'], [/\buncommon\b/, 'uncommon'], [/\brare\b/, 'rare'], [/\bcommon\b|\bbasic tier\b/, 'common']];

const ACCENT_AFTER = /^\s*(trim|trims|trimmed|accents?|accented|details?|detailing|stripes?|stripe|laces?|lining|logos?|soles?|piping|stitch(es|ing)?|highlights?|edges?|edging|lenses|cuffs?|zips?|zippers?|hood|panels?|outline|outlines|letters?|lettering|flames?|print|pattern|circuits?|camo|checks?|stars|spots|cracks|hex|lines|seams|buckles?|straps?|bands?|feathers?|tips?)\b/;
const GLOW_AFTER = /^\s*(glow|glowing|light|lights|lighting|neon|aura|shine|led|leds)\b/;
const PRINT_AFTER = /^\s*(flames?|stripes?|camo(uflage)?|checks?|checker(ed)?|stars|circuits?|circuit lines|cracks|hex(agons?)?|honeycomb|plaid|carbon|lines)\b/;
const ACCENT_BEFORE = /\b(trim(med)?|accents?|accented|details?|detailing|stripes?|laces|lining|piping|stitching|highlights?|edges?|edging)\s*(in|of|with|that (are|is)|are|is)?\s*$/;
const GLOW_BEFORE = /\b(glow(s|ing)?|light(s|ing)?|lit|shining|neon lights?)\s*(in|of|with|that (are|is)|are|is)?\s*$/;
const MAIN_BEFORE = /\b(base|body|main(ly)?|mostly|primary)\s*(colou?r)?\s*(in|of|is)?\s*$/;

const STOP = new Set(
  'a an the and or with without of in on for to from by at as it its is are be make makes create design build give me i want need please some new item items one two three four five six that this these those which who very really super more less like look looks style styled kind sort type thing things set lots lot plus also but so just only all any each my our your their colour color colours colors main accent glow glowing trim accents details detail finish print pattern rarity price cost coins rc collection drop called named name'.split(
    ' ',
  ),
);

const title = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Read a request. `category` (from the slot picker) wins over garment words. */
export function parseSpec(prompt: string, category?: CosmeticCategory | null): ItemSpec {
  const raw = prompt.trim();
  const p = ` ${raw.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'")} `;
  const spec: ItemSpec = { understood: [], leftover: [], words: {}, said: {}, notes: [] };
  const used: [number, number][] = [];
  const mark = (i: number, len: number) => used.push([i, i + len]);

  // ---- name: "called X", "named X", "name it X", or a quoted phrase
  const nm = /\b(?:called|named|name it|call it|titled|name:)\s+"?([^",.;!?\n]{2,40}?)"?(?=\s+(?:with|and|in|for|that|which|made|,)\b|[",.;!?\n]|\s*$)/.exec(p) ?? /"([^"\n]{2,40})"/.exec(p);
  if (nm) {
    const at = raw.toLowerCase().indexOf(nm[1].trim());
    const orig = at >= 0 ? raw.slice(at, at + nm[1].trim().length) : nm[1].trim();
    spec.name = /[A-Z]/.test(orig) ? orig : title(orig);
    mark(nm.index, nm[0].length);
    spec.understood.push(`Name: ${spec.name}`);
  }
  const free = (i: number) => !used.some(([a, b]) => i >= a && i < b);

  // ---- slot + garment + shapes
  if (category) {
    spec.slot = category;
    spec.understood.push(`Slot: ${category}`);
  }
  // The longest garment phrase wins ("high-tops" over "tops", "cargo shorts" over "cargo").
  let best: { g: (typeof GARMENTS)[number]; m: RegExpExecArray } | null = null;
  for (const g of GARMENTS) {
    if (category && g.slot !== category) continue;
    const m = g.re.exec(p);
    if (m && free(m.index) && (!best || m[0].length > best.m[0].length)) best = { g, m };
  }
  if (best) {
    spec.slot = best.g.slot;
    spec.garment = best.m[0].trim();
    spec.shapes = best.g.shapes;
    mark(best.m.index, best.m[0].length);
    spec.understood.push(title(spec.garment));
  }

  // ---- collection: "for the Neon Circuit drop", "collection: Winter 2026"
  const col = /\b(?:collection|drop|set|line)\s*[:=]\s*"?([^",.;\n]{2,40})"?/.exec(p) ?? /\b(?:for|in|from|part of)\s+(?:the|a|an|my|our)?\s*"?([a-z0-9][a-z0-9' &-]{1,30}?)"?\s+(drop|collection|line|season|event)\b/.exec(p);
  if (col) {
    const words = col[2] ? `${col[1]} ${col[2]}` : col[1];
    const at = raw.toLowerCase().indexOf(col[1].trim());
    const orig = at >= 0 ? raw.slice(at, at + words.trim().length) : words;
    spec.collection = title(orig).trim().slice(0, 40);
    mark(col.index, col[0].length);
    spec.understood.push(`Collection: ${spec.collection}`);
  }

  // ---- count: "3 hoodies", "make 4", "a set of 2"
  const cnt = /\b(?:make|design|create|give me|build)\s+(\d|one|two|three|four|five|six)\b|\b(\d|two|three|four|five|six)\s+(?:different\s+|unique\s+)?(?:items|versions|variations|options|designs|\w+s)\b/.exec(p);
  if (cnt) {
    const w = cnt[1] ?? cnt[2];
    const n = Number(w) || ['one', 'two', 'three', 'four', 'five', 'six'].indexOf(w) + 1;
    if (n >= 1 && n <= 6) spec.count = n;
  }

  // ---- price: "25k coins", "for 12,000 RC", "price 3000"
  const pr = /\b(?:price[ds]?|cost(s|ing)?|for|at|sell(s|ing)? for)?\s*(\d[\d,.]*)\s*(k)?\s*(rc|coins?|rival ?coins)\b|\b(?:price[ds]?|cost(s|ing)?|priced at|sell(s|ing)? for)\s*(?:of|at|:)?\s*(\d[\d,.]*)\s*(k)?\b/.exec(p);
  if (pr) {
    const num = Number(String(pr[3] ?? pr[8]).replace(/,/g, ''));
    const k = pr[4] ?? pr[9];
    const v = Math.round(num * (k ? 1000 : 1));
    if (v > 0) {
      spec.cost = v;
      mark(pr.index, pr[0].length);
      spec.understood.push(`Price: ${v.toLocaleString('en-US')} RC`);
    }
  }

  // ---- rarity
  for (const [re, r] of RARITY_RE) {
    const m = re.exec(p);
    if (m && free(m.index)) {
      spec.rarity = r;
      mark(m.index, m[0].length);
      spec.understood.push(title(r));
      break;
    }
  }

  // ---- colours, in the order written, with their roles
  const hexRe = /#([0-9a-f]{6}|[0-9a-f]{3})\b/g;
  const names = Object.keys(COLOR_NAMES).sort((a, b) => b.length - a.length);
  const nameRe = new RegExp(`\\b(?:(${Object.keys(MODS).join('|')})[ -])?(${names.map((n) => n.replace(/ /g, '[ -]')).join('|')})(?:ish)?\\b`, 'g');
  const found: { i: number; end: number; hex: string; word: string; mod?: string }[] = [];
  for (const m of p.matchAll(hexRe)) {
    const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    found.push({ i: m.index!, end: m.index! + m[0].length, hex: `#${h}`, word: `#${h}` });
  }
  for (const m of p.matchAll(nameRe)) {
    if (!free(m.index!)) continue;
    const word = m[2].replace(/-/g, ' ');
    let hex = COLOR_NAMES[word];
    if (m[1]) hex = shadeHex(hex, ...MODS[m[1]]);
    found.push({ i: m.index!, end: m.index! + m[0].length, hex, word: m[1] ? `${m[1]} ${word}` : word, mod: m[1] });
  }
  found.sort((a, b) => a.i - b.i);
  const extra: string[] = [];
  let neonColor: string | undefined;
  // Pass 1: colours whose role is spelled out ("gold trim", "cyan glow", "base black").
  const loose: typeof found = [];
  let partWord: string | undefined;
  let printColor: (typeof found)[number] | undefined;
  for (const f of found) {
    const after = p.slice(f.end, f.end + 30);
    const before = p.slice(Math.max(0, f.i - 28), f.i);
    if (f.mod === 'neon') neonColor ??= f.hex;
    mark(f.i, f.end - f.i);
    const am = ACCENT_AFTER.exec(after);
    const accentish = !!am || ACCENT_BEFORE.test(before);
    if (am && !/^(flames?|print|pattern|circuits?|camo|checks?|stars|spots|cracks|hex|stripes?|lines|panels?)$/.test(am[1])) {
      partWord ??= am[1];
      mark(f.end, am[0].length);
    }
    const glowy = GLOW_AFTER.test(after) || GLOW_BEFORE.test(before);
    // A colour right before a print word ("red flames", "olive camo") is the print's colour.
    if (PRINT_AFTER.test(after) && !glowy) {
      printColor ??= f;
      continue;
    }
    const role = glowy && !accentish ? 'glowColor' : accentish ? 'accentColor' : MAIN_BEFORE.test(before) ? 'color' : null;
    // "neon green laces that glow" → the laces are green AND they glow green.
    if (accentish && (f.mod === 'neon' || /^\s*\w+\s+(that\s+|which\s+)?(glow|light up)/.test(after))) spec.glowColor ??= f.hex;
    if (!role) loose.push(f);
    else if (!spec[role]) spec[role] = f.hex;
    else extra.push(f.hex);
  }
  // Pass 2: the rest in the order written: main, then accent, then extra palette colours.
  for (const f of loose) {
    if (!spec.color) spec.color = f.hex;
    else if (!spec.accentColor) spec.accentColor = f.hex;
    else extra.push(f.hex);
  }
  // The print colour: the base if there's no main colour ("olive camo vest with tan details"),
  // otherwise the accent, which is what prints are drawn in.
  if (printColor) {
    if (!spec.color && spec.accentColor) spec.color = printColor.hex;
    else if (!spec.color && !spec.accentColor && !loose.length) spec.accentColor = printColor.hex;
    else if (!spec.accentColor) spec.accentColor = printColor.hex;
    else if (spec.accentColor !== printColor.hex) {
      const trim = found.find((f) => f.hex === spec.accentColor)?.word ?? spec.accentColor;
      extra.unshift(spec.accentColor);
      spec.accentColor = printColor.hex;
      spec.notes.push(`Trim and print share one accent colour on this item, so it uses ${printColor.word} for the print; ${trim} is kept in its palette.`);
    }
  }
  const ex = [...new Set(extra)].filter((c) => c !== spec.color && c !== spec.accentColor && c !== spec.glowColor);
  if (ex.length) spec.extra = ex.slice(0, 2);
  const label = (hex?: string) => found.find((f) => f.hex === hex)?.word ?? hex;
  spec.words = { color: spec.color && label(spec.color), accentColor: spec.accentColor && label(spec.accentColor), glowColor: spec.glowColor && label(spec.glowColor), part: partWord };
  spec.said.glowColor = !!spec.glowColor;
  if (spec.color) spec.understood.push(`Main: ${label(spec.color)}`);
  if (spec.accentColor) spec.understood.push(`Accent: ${label(spec.accentColor)}`);
  if (spec.glowColor) spec.understood.push(`Glow: ${label(spec.glowColor)}`);

  // ---- print
  for (const [re, pat] of PATTERNS_RE) {
    const m = re.exec(p);
    if (!m || !free(m.index)) continue;
    // "fade" is a haircut, "panels" on a shield aren't a print, etc.
    if (pat === 'gradient' && spec.slot === 'hair' && /fade/.test(m[0])) continue;
    if (pat === 'denim' && spec.garment && /jeans|denim/.test(spec.garment) && !/\bdenim (print|pattern)\b/.test(p)) {
      spec.pattern = 'denim';
    } else spec.pattern = pat;
    mark(m.index, m[0].length);
    spec.understood.push(pat === 'solid' ? 'No print' : `Print: ${pat}`);
    break;
  }

  // ---- finish + glow
  for (const [re, fin] of FINISH_RE) {
    const m = re.exec(p);
    if (!m || !free(m.index)) continue;
    spec.finish = fin;
    spec.said.finish = true;
    mark(m.index, m[0].length);
    break;
  }
  if (/\bno glow\b|\bnot glowing\b|\bwithout (any )?glow\b|\bno neon\b/.test(p)) spec.glow = false;
  else if (spec.glowColor || neonColor || /\bglow(s|ing|y)?\b|\blights? up\b|\blit up\b|\bshining\b/.test(p)) spec.glow = true;
  if (spec.glow && !spec.glowColor) spec.glowColor = neonColor ?? spec.accentColor ?? spec.color;
  if (spec.glow && !spec.finish) spec.finish = 'neon';
  if (spec.glow === false && spec.finish === 'neon') delete spec.finish;
  // "gold crown", "silver chain" with no finish named → metallic
  if (!spec.finish && spec.color && METALLIC.has(found.find((f) => f.hex === spec.color)?.word ?? '')) spec.finish = 'metal';
  if (spec.finish) spec.understood.push(`Finish: ${spec.finish}`);
  if (spec.glow === true) spec.understood.push('Glowing');
  if (spec.glow === false) spec.understood.push('No glow');

  // ---- leftover words (style, theme, naming hints)
  const rest = p
    .split('')
    .map((c, i) => (free(i) ? c : ' '))
    .join('')
    .split(/[^a-z0-9'-]+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  spec.leftover = [...new Set(rest)].slice(0, 12);
  return spec;
}

/** Everything the spec pins down, as plain requirements for the AI prompt. */
export function specLines(s: ItemSpec): string[] {
  const out: string[] = [];
  if (s.slot) out.push(`category: ${s.slot}`);
  if (s.garment) out.push(`it is a ${s.garment}${s.shapes?.length ? ` — model must be one of: ${s.shapes.join(', ')}` : ''}`);
  if (s.name) out.push(`name: exactly "${s.name}"`);
  if (s.color) out.push(`color (main): ${s.color}`);
  if (s.accentColor) out.push(`accentColor: ${s.accentColor}`);
  if (s.glowColor) out.push(`glowColor: ${s.glowColor}`);
  if (s.extra?.length) out.push(`also use these colours in palette: ${s.extra.join(', ')}`);
  if (s.pattern) out.push(`pattern: ${s.pattern}`);
  if (s.finish) out.push(`finish: ${s.finish}`);
  if (s.glow === false) out.push('no glow (omit glowColor, finish must not be neon)');
  if (s.rarity) out.push(`rarity: ${s.rarity}`);
  if (s.cost) out.push(`cost: ${s.cost}`);
  if (s.collection) out.push(`collection: "${s.collection}"`);
  return out;
}

/** Lock every requirement onto a drafted item (whatever the designer did). */
export function enforceSpec(raw: Record<string, unknown>, s: ItemSpec, index = 0): Record<string, unknown> {
  const x = { ...raw };
  if (s.slot) x.category = s.slot;
  if (s.shapes?.length && !s.shapes.includes(String(x.model))) x.model = s.shapes[index % s.shapes.length];
  if (s.name) x.name = index === 0 ? s.name : `${s.name} ${['II', 'III', 'IV', 'V', 'VI'][(index - 1) % 5]}`;
  if (s.color) x.color = s.color;
  if (s.accentColor) x.accentColor = s.accentColor;
  if (s.glowColor) x.glowColor = s.glowColor;
  if (s.pattern) x.pattern = s.pattern;
  if (s.finish) x.finish = s.finish;
  if (s.glow === false) {
    delete x.glowColor;
    if (x.finish === 'neon') x.finish = s.finish && s.finish !== 'neon' ? s.finish : 'gloss';
  }
  // No glow unless asked for, or the finish itself glows (neon / holo).
  if (s.glow === undefined && !s.glowColor && x.finish !== 'neon' && x.finish !== 'holo') delete x.glowColor;
  if (s.rarity) x.rarity = s.rarity;
  if (s.cost) x.cost = s.cost;
  if (s.collection) x.collection = s.collection;
  if (s.color || s.accentColor || s.extra?.length) {
    const pal = Array.isArray(x.palette) ? (x.palette as string[]) : [];
    x.palette = [...new Set([x.color, x.accentColor, ...(s.extra ?? []), ...(s.glowColor ? [s.glowColor] : []), ...pal].filter((c): c is string => typeof c === 'string'))].slice(0, 4);
  }
  return x;
}

/** Plain-language check of a finished item against the request: what doesn't match (should be empty). */
export function specMisses(item: { category: string; model: string; name: string; color: string; accentColor: string; glowColor?: string; pattern: string; finish: string; rarity: string; cost: number; collection?: string }, s: ItemSpec, index = 0): string[] {
  const miss: string[] = [];
  if (s.slot && item.category !== s.slot) miss.push(`slot (${item.category} ≠ ${s.slot})`);
  if (s.shapes?.length && !s.shapes.includes(item.model)) miss.push(`shape (${item.model})`);
  if (s.name && index === 0 && item.name !== s.name) miss.push('name');
  if (s.color && item.color !== s.color) miss.push('main colour');
  if (s.accentColor && item.accentColor !== s.accentColor) miss.push('accent colour');
  if (s.glowColor && item.glowColor !== s.glowColor) miss.push('glow colour');
  if (s.pattern && item.pattern !== s.pattern) miss.push('print');
  if (s.finish && item.finish !== s.finish) miss.push('finish');
  if (s.rarity && item.rarity !== s.rarity) miss.push('rarity');
  if (s.cost && item.cost !== s.cost) miss.push('price');
  if (s.collection && item.collection !== s.collection) miss.push('collection');
  return miss;
}

/** Words that change colours ("darker", "brighter") — never a theme on their own. */
export const MODIFIER_WORDS = /^(dark|darker|darken|light|lighter|lighten|bright|brighter|vivid|muted|pale|paler|soft|softer|more|less|glow|glowing|glows|shiny|plain|deep|deeper|neon)$/;
