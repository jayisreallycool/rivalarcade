import type { CosmeticCategory, CosmeticItem, ItemFinish, ItemPattern, Rarity } from '../avatar-types';
import { RARITY } from '../cosmetics-catalog';
import { mulberry32, hashSeed } from '../rng';
import { BUILT_IN, CATEGORIES, FINISHES, PATTERNS, RARITIES } from './catalog';

/**
 * Admin → AI item studio. Turns a short brief ("neon samurai hoodie, legendary, cyberpunk drop")
 * into ready-to-publish store items: name, description, slot, base 3D model, colours, print,
 * finish, rarity, price inside the rarity band, collection.
 *
 *   ANTHROPIC_API_KEY  → Claude (model: AI_ITEM_MODEL, default claude-sonnet-5-5)
 *   GEMINI_API_KEY     → Gemini (model: GEMINI_ITEM_MODEL, default gemini-2.5-flash)
 *   neither / failure  → the built-in designer (keywords → slot, colours, print, finish, rarity)
 *
 * Whatever the AI says is validated here: the slot and model must exist, colours are #rrggbb,
 * prints and finishes come from fixed lists, prices are clamped into the rarity band, ids are
 * unique. Nothing is saved until an owner publishes a draft (adminCatalogSave).
 */

export interface ItemDraft {
  id: string;
  name: string;
  description: string;
  category: CosmeticCategory;
  model: string;
  rarity: Rarity;
  cost: number;
  color: string;
  accentColor: string;
  glowColor?: string;
  pattern: ItemPattern;
  finish: ItemFinish;
  palette?: string[];
  collection?: string;
}
export interface DesignOptions {
  category?: CosmeticCategory | null;
  rarity?: Rarity | null;
  count: number;
  collection?: string | null;
}
export interface DesignResult {
  engine: 'claude' | 'gemini' | 'builtin';
  items: ItemDraft[];
  note?: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Slots an item can be designed for (poses re-use animations, so they're left to the built-ins). */
const DESIGNABLE: CosmeticCategory[] = CATEGORIES.filter((c) => c !== 'pose');
const LABEL: Record<CosmeticCategory, string> = { hair: 'hairstyle', shirt: 'top', pants: 'bottoms', shoes: 'shoes', headwear: 'headwear', eyewear: 'eyewear', back: 'back item', trail: 'trail', pose: 'pose', banner: 'profile banner' };

/** Built-in shapes per slot (what a new item can look like). */
export function modelsBySlot() {
  const out = {} as Record<CosmeticCategory, CosmeticItem[]>;
  for (const c of CATEGORIES) out[c] = [];
  for (const it of BUILT_IN.values()) {
    if (it.id === 'none' || it.id.endsWith('_none') || it.disabled) continue;
    // Recolours point at their original: offer the original shape once.
    if (it.model && it.model !== it.id) continue;
    out[it.category]?.push(it);
  }
  return out;
}

// ----------------------------------------------------------------------------------- validation

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 34);

const priceIn = (r: Rarity, pos: number) => {
  const [lo, hi] = RARITY[r].price;
  return Math.max(lo, Math.min(hi, Math.round((lo + (hi - lo) * pos) / 50) * 50));
};

/** Clean one raw item (from an AI or the built-in designer). Returns null if it can't be saved. */
export function cleanDraft(raw: Record<string, unknown>, opts: DesignOptions, taken: Set<string>, rng: () => number): ItemDraft | null {
  const models = modelsBySlot();
  const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) : '');
  const name = txt(raw.name, 40);
  if (name.length < 3) return null;
  let category = (opts.category ?? raw.category) as CosmeticCategory;
  if (!DESIGNABLE.includes(category)) category = DESIGNABLE.includes(raw.category as CosmeticCategory) ? (raw.category as CosmeticCategory) : 'shirt';
  const pool = models[category];
  if (!pool?.length) return null;
  const want = String(raw.model ?? '');
  const model = pool.find((m) => m.id === want) ?? pool.find((m) => want && (m.id.includes(want) || want.includes(m.id))) ?? pool[Math.floor(rng() * pool.length)];
  let rarity = (opts.rarity ?? raw.rarity) as Rarity;
  if (!RARITIES.includes(rarity)) rarity = 'rare';
  const [lo, hi] = RARITY[rarity].price;
  let cost = Math.round(Number(raw.cost));
  cost = Number.isFinite(cost) && cost >= lo && cost <= hi ? Math.round(cost / 50) * 50 : priceIn(rarity, 0.35 + rng() * 0.35);
  const hex = (v: unknown, fb: string) => (typeof v === 'string' && HEX.test(v.trim()) ? v.trim().toLowerCase() : fb);
  const color = hex(raw.color, model.color && HEX.test(model.color) ? model.color : '#3b82f6');
  const accentColor = hex(raw.accentColor, model.accentColor && HEX.test(model.accentColor) ? model.accentColor : '#f8fafc');
  const glow = hex(raw.glowColor, '');
  const pattern = PATTERNS.includes(raw.pattern as ItemPattern) ? (raw.pattern as ItemPattern) : 'solid';
  const finish = FINISHES.includes(raw.finish as ItemFinish) ? (raw.finish as ItemFinish) : RARITY[rarity].finish;
  const palette = Array.isArray(raw.palette) ? (raw.palette as unknown[]).filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, 4).map((c) => c.toLowerCase()) : [];
  let base = `${category === 'shirt' ? 'top' : category}_${slug(name)}`.slice(0, 44);
  if (!/^[a-z0-9_]{3,48}$/.test(base)) base = `${category}_item`;
  let id = base;
  for (let k = 2; taken.has(id); k++) id = `${base.slice(0, 44)}_${k}`;
  taken.add(id);
  const description = txt(raw.description, 240) || `A ${RARITY[rarity].label.toLowerCase()} ${LABEL[category]}.`;
  const collection = txt(opts.collection || raw.collection, 40);
  return { id, name, description, category, model: model.id, rarity, cost, color, accentColor, ...(glow ? { glowColor: glow } : {}), pattern, finish, ...(palette.length ? { palette } : {}), ...(collection ? { collection } : {}) };
}

// ------------------------------------------------------------------------------------ AI engines

function brief(prompt: string, opts: DesignOptions) {
  const models = modelsBySlot();
  const slots = (opts.category ? [opts.category] : DESIGNABLE).map((c) => `  ${c}: ${models[c].slice(0, 30).map((m) => `${m.id} ("${m.name}")`).join(', ')}`);
  const bands = RARITIES.map((r) => `${r} ${RARITY[r].price[0]}-${RARITY[r].price[1]}`).join(', ');
  const system = [
    'You design cosmetic items for RivalArcade, a competitive mobile arcade game where players dress a 3D avatar.',
    'Reply with JSON only: {"items":[{...}]}. Each item has:',
    '  name (2-4 words, max 40 chars, catchy, no brand names, no real people, no copyrighted characters)',
    '  description (one sentence, max 160 chars, vivid)',
    `  category: one of ${DESIGNABLE.join(', ')}`,
    '  model: the id of the built-in shape it is made from, chosen from the list for its category',
    '  color, accentColor, glowColor: "#rrggbb"',
    `  pattern: one of ${PATTERNS.join(', ')}`,
    `  finish: one of ${FINISHES.join(', ')}`,
    '  palette: optional, up to 4 "#rrggbb" colours (used by gradients, holo foils and trails)',
    `  rarity: one of ${RARITIES.join(', ')}`,
    `  cost: whole coins inside the rarity's price band (${bands})`,
    '  collection: optional short collection name',
    'Make every item in one reply clearly different (shape, colours, print), but true to the brief.',
    'Built-in shapes by category:',
    ...slots,
  ].join('\n');
  const user = [`Brief: ${prompt}`, `Make ${opts.count} item${opts.count === 1 ? '' : 's'}.`, opts.category ? `Category: ${opts.category}.` : '', opts.rarity ? `Rarity: ${opts.rarity}.` : '', opts.collection ? `Collection: ${opts.collection}.` : ''].filter(Boolean).join('\n');
  return { system, user };
}

const parseItems = (text: string): Record<string, unknown>[] => {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no_json');
  const j = JSON.parse(text.slice(a, b + 1)) as { items?: unknown };
  if (!Array.isArray(j.items)) throw new Error('no_items');
  return j.items.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
};

async function askClaude(system: string, user: string) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.AI_ITEM_MODEL || 'claude-sonnet-5-5', max_tokens: 3000, temperature: 0.9, system, messages: [{ role: 'user', content: user }] }),
    signal: AbortSignal.timeout(45_000),
  });
  const j = (await r.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; error?: { message?: string } };
  if (!r.ok) throw new Error(j.error?.message ?? `claude_${r.status}`);
  return (j.content ?? []).map((c) => c.text ?? '').join('');
}

async function askGemini(system: string, user: string) {
  const model = process.env.GEMINI_ITEM_MODEL || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.95 } }),
    signal: AbortSignal.timeout(45_000),
  });
  const j = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } };
  if (!r.ok) throw new Error(j.error?.message ?? `gemini_${r.status}`);
  return (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
}
const askAI = (engine: 'claude' | 'gemini', system: string, user: string) => (engine === 'claude' ? askClaude(system, user) : askGemini(system, user));

export const aiEngine = (): DesignResult['engine'] => (process.env.ANTHROPIC_API_KEY ? 'claude' : process.env.GEMINI_API_KEY ? 'gemini' : 'builtin');

export async function designItems(prompt: string, opts: DesignOptions, existing: Set<string>): Promise<DesignResult> {
  const count = Math.max(1, Math.min(6, Math.round(opts.count) || 1));
  const o = { ...opts, count };
  const taken = new Set(existing);
  const rng = mulberry32(hashSeed(`${prompt}:${Date.now()}`));
  const engine = aiEngine();
  let note: string | undefined;
  if (engine !== 'builtin') {
    try {
      const { system, user } = brief(prompt, o);
      const raw = parseItems(await askAI(engine, system, user));
      const items = raw.map((r) => cleanDraft(r, o, taken, rng)).filter((x): x is ItemDraft => !!x).slice(0, count);
      if (items.length) return { engine, items };
      note = 'The AI reply had no usable items, so the built-in designer made these.';
    } catch (e) {
      console.warn('[ai items]', e);
      note = `The AI service didn’t answer (${String((e as Error).message ?? e).slice(0, 80)}), so the built-in designer made these.`;
    }
  }
  const items = builtinDesign(prompt, o, rng)
    .map((r) => cleanDraft(r, o, taken, rng))
    .filter((x): x is ItemDraft => !!x);
  return { engine: 'builtin', items, ...(note ? { note } : {}) };
}

// ------------------------------------------------------------------------------ built-in designer

const SLOT_WORDS: [RegExp, CosmeticCategory][] = [
  [/\b(hoodie|jacket|shirt|tee|t-shirt|top|jersey|vest|coat|bomber|kimono|sweater|armou?r|robe|blazer)\b/, 'shirt'],
  [/\b(pants|trousers|shorts|jeans|joggers|cargos?|leggings|sweats|bottoms)\b/, 'pants'],
  [/\b(shoes?|sneakers?|boots?|kicks|cleats|trainers|slides|high-?tops?)\b/, 'shoes'],
  [/\b(hat|cap|snapback|helmet|crown|beanie|headband|ears|halo|hood|tiara|headwear)\b/, 'headwear'],
  [/\b(glasses|shades|sunglasses|visor|goggles|specs|aviators|eyewear)\b/, 'eyewear'],
  [/\b(wings|cape|backpack|jetpack|shield|sword|katana|board|hoverboard|back)\b/, 'back'],
  [/\b(trail|aura|sparks|particles|wake|streak)\b/, 'trail'],
  [/\b(hair|hairstyle|mohawk|braids|buns|afro|fade|ponytail)\b/, 'hair'],
  [/\b(banner|flag|card|backdrop|frame)\b/, 'banner'],
];
const COLORS: Record<string, string> = {
  red: '#ef4444', crimson: '#be123c', scarlet: '#dc2626', ruby: '#e11d48', orange: '#f97316', amber: '#f59e0b', gold: '#fbbf24', golden: '#fbbf24', yellow: '#facc15', lime: '#84cc16', green: '#22c55e', emerald: '#10b981', jade: '#059669', mint: '#6ee7b7',
  teal: '#14b8a6', cyan: '#06b6d4', aqua: '#22d3ee', sky: '#38bdf8', blue: '#3b82f6', cobalt: '#1d4ed8', navy: '#1e3a8a', indigo: '#6366f1', purple: '#a855f7', violet: '#8b5cf6', lilac: '#c4b5fd', magenta: '#d946ef', pink: '#ec4899',
  rose: '#fb7185', peach: '#fdba74', white: '#f8fafc', ivory: '#fef9c3', silver: '#cbd5e1', grey: '#6b7280', gray: '#6b7280', black: '#0f0f14', obsidian: '#111827', charcoal: '#1f2937', brown: '#78350f', bronze: '#b45309',
  copper: '#c2410c', chocolate: '#4a2511', sand: '#d6a35c', olive: '#4d5e2d', khaki: '#a3a36b', blood: '#7f1d1d',
};
const THEMES: { re: RegExp; words: string[]; nouns: string[]; colors: [string, string, string?]; pattern?: ItemPattern; finish?: ItemFinish }[] = [
  { re: /cyber|neon|synth|hacker|matrix|grid|glitch|digital|future/, words: ['Neon', 'Glitch', 'Circuit', 'Synth', 'Vector'], nouns: ['Runner', 'Protocol', 'Pulse', 'Override'], colors: ['#0b1026', '#00f0ff', '#ff2bd6'], pattern: 'circuit', finish: 'neon' },
  { re: /fire|flame|inferno|lava|magma|ember|blaze|phoenix|dragon/, words: ['Inferno', 'Ember', 'Magma', 'Blaze', 'Phoenix'], nouns: ['Fury', 'Rush', 'Forge', 'Heat'], colors: ['#1a0a05', '#ff4d00', '#ffd000'], pattern: 'flames', finish: 'gloss' },
  { re: /ice|frost|snow|winter|glacier|arctic|frozen|crystal/, words: ['Glacier', 'Frostbite', 'Polar', 'Crystal', 'Arctic'], nouns: ['Drift', 'Shard', 'Storm', 'Edge'], colors: ['#e0f2fe', '#38bdf8', '#ffffff'], pattern: 'cracks', finish: 'chrome' },
  { re: /space|galaxy|cosmic|star|nebula|astro|moon|planet|void/, words: ['Nebula', 'Cosmic', 'Starlight', 'Orbit', 'Eclipse'], nouns: ['Voyager', 'Drift', 'Comet', 'Horizon'], colors: ['#1e1b4b', '#c084fc', '#38bdf8'], pattern: 'stars', finish: 'holo' },
  { re: /samurai|ninja|ronin|katana|oni|shogun|dojo/, words: ['Ronin', 'Shadow', 'Oni', 'Shogun', 'Blade'], nouns: ['Code', 'Strike', 'Path', 'Honor'], colors: ['#111827', '#dc2626', '#f5f5f4'], pattern: 'colorblock', finish: 'matte' },
  { re: /jungle|forest|nature|leaf|wild|safari|camo|military|army|soldier|tactical/, words: ['Jungle', 'Ranger', 'Tactical', 'Wild', 'Recon'], nouns: ['Ops', 'Patrol', 'Scout', 'Strike'], colors: ['#4b5d2a', '#a3a36b', '#1f2a14'], pattern: 'camo', finish: 'matte' },
  { re: /ocean|sea|wave|surf|beach|tropical|aqua/, words: ['Tidal', 'Riptide', 'Coral', 'Wave', 'Lagoon'], nouns: ['Rider', 'Drift', 'Break', 'Swell'], colors: ['#0ea5e9', '#1e3a8a', '#fde68a'], pattern: 'gradient', finish: 'gloss' },
  { re: /royal|king|queen|gold|luxury|crown|regal|champion/, words: ['Royal', 'Gilded', 'Sovereign', 'Imperial', 'Champion'], nouns: ['Crown', 'Reign', 'Throne', 'Legacy'], colors: ['#1a1005', '#fbbf24', '#7c2d12'], pattern: 'hex', finish: 'chrome' },
  { re: /shadow|dark|night|gothic|reaper|ghost|phantom|vampire|halloween/, words: ['Phantom', 'Midnight', 'Reaper', 'Shade', 'Hollow'], nouns: ['Veil', 'Wraith', 'Howl', 'Eclipse'], colors: ['#0f0f14', '#7c3aed', '#22d3ee'], pattern: 'carbon', finish: 'metal' },
  { re: /candy|sweet|sakura|cute|kawaii|pastel|cherry|bubble/, words: ['Sakura', 'Candy', 'Bubble', 'Pastel', 'Cherry'], nouns: ['Pop', 'Bloom', 'Dream', 'Fizz'], colors: ['#f9a8d4', '#fde68a', '#c4b5fd'], pattern: 'gradient', finish: 'gloss' },
  { re: /toxic|acid|radioactive|zombie|slime|biohazard/, words: ['Toxic', 'Acid', 'Mutant', 'Hazard', 'Venom'], nouns: ['Spill', 'Surge', 'Strain', 'Leak'], colors: ['#1a2e05', '#84cc16', '#facc15'], pattern: 'hex', finish: 'neon' },
  { re: /retro|80s|90s|vintage|arcade|pixel|8-?bit/, words: ['Retro', 'Arcade', 'Pixel', 'Throwback', 'Cassette'], nouns: ['Classic', 'Combo', 'Highscore', 'Replay'], colors: ['#7c3aed', '#f472b6', '#22d3ee'], pattern: 'checker', finish: 'gloss' },
  { re: /street|urban|graffiti|skate|hip.?hop|drip/, words: ['Street', 'Concrete', 'Block', 'Kickflip', 'Drip'], nouns: ['Kings', 'Crew', 'Style', 'Classic'], colors: ['#111827', '#f97316', '#f8fafc'], pattern: 'colorblock', finish: 'matte' },
  { re: /desert|sand|dune|sahara|canyon/, words: ['Dune', 'Mirage', 'Canyon', 'Sandstorm', 'Oasis'], nouns: ['Walker', 'Trail', 'Drift', 'Nomad'], colors: ['#d6a35c', '#7c4a1e', '#fef3c7'], pattern: 'gradient', finish: 'matte' },
  { re: /mech|robot|cyborg|steel|metal|chrome|armou?r|tank/, words: ['Titan', 'Chrome', 'Ironclad', 'Mech', 'Alloy'], nouns: ['Core', 'Frame', 'Unit', 'Plate'], colors: ['#334155', '#cbd5e1', '#f97316'], pattern: 'carbon', finish: 'chrome' },
];
const PATTERN_WORDS: [RegExp, ItemPattern][] = [
  [/stripe/, 'stripes'], [/camo/, 'camo'], [/circuit|tech/, 'circuit'], [/flame|fire/, 'flames'], [/check|plaid/, 'checker'], [/stars?\b|starry/, 'stars'], [/gradient|fade|ombre/, 'gradient'], [/denim/, 'denim'], [/carbon/, 'carbon'],
  [/hex|honeycomb/, 'hex'], [/colou?r.?block|block/, 'colorblock'], [/knit|wool/, 'knit'], [/crack|shatter/, 'cracks'], [/plain|solid|clean/, 'solid'],
];
const FINISH_WORDS: [RegExp, ItemFinish][] = [[/holo|prism|iridescent|rainbow/, 'holo'], [/chrome|mirror/, 'chrome'], [/neon|glow/, 'neon'], [/metal|steel|iron/, 'metal'], [/gloss|shiny|wet|leather/, 'gloss'], [/matte|soft|fleece|cotton/, 'matte']];
const NOUNS: Record<CosmeticCategory, string[]> = {
  shirt: ['Hoodie', 'Jacket', 'Jersey', 'Bomber', 'Tee', 'Vest'], pants: ['Joggers', 'Cargos', 'Shorts', 'Pants'], shoes: ['Kicks', 'High-Tops', 'Runners', 'Boots'], headwear: ['Cap', 'Helmet', 'Crown', 'Snapback'],
  eyewear: ['Shades', 'Visor', 'Goggles'], back: ['Wings', 'Shield', 'Pack', 'Blade'], trail: ['Trail', 'Wake', 'Streak'], hair: ['Cut', 'Braids', 'Mohawk'], banner: ['Banner', 'Backdrop'], pose: ['Pose'],
};

function builtinDesign(prompt: string, opts: DesignOptions, rng: () => number): Record<string, unknown>[] {
  const p = prompt.toLowerCase();
  const models = modelsBySlot();
  const hitSlot = SLOT_WORDS.map(([re, c]) => ({ m: re.exec(p), c })).find((x) => x.m);
  const slot = opts.category ?? hitSlot?.c ?? null;
  // The garment word from the brief ("hoodie", "sneakers"…) names the item and picks matching shapes.
  const garment = hitSlot && (!opts.category || opts.category === hitSlot.c) ? hitSlot.m![1] : null;
  const title = (w: string) => w.replace(/(^|[-\s])\w/g, (c) => c.toUpperCase());
  const theme = THEMES.find((t) => t.re.test(p));
  const named = Object.entries(COLORS)
    .filter(([w]) => new RegExp(`\\b${w}\\b`).test(p))
    .map(([, c]) => c);
  const pat = PATTERN_WORDS.find(([re]) => re.test(p))?.[1];
  const fin = FINISH_WORDS.find(([re]) => re.test(p))?.[1];
  const rar = opts.rarity ?? RARITIES.find((r) => p.includes(r)) ?? (fin === 'holo' ? 'mythic' : fin === 'chrome' ? 'legendary' : null);
  const words = theme?.words ?? ['Rival', 'Prime', 'Apex', 'Nova', 'Vanguard'];
  const nouns = theme?.nouns ?? ['Edition', 'Classic', 'Pro', 'Elite'];
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < opts.count; i++) {
    const cat = slot ?? DESIGNABLE[Math.floor(rng() * DESIGNABLE.length)];
    const pool = models[cat];
    // Prefer shapes whose name matches a word in the brief (e.g. "hoodie" → the hoodie models).
    const words_ = p.split(/\W+/).filter((w) => w.length > 3).map((w) => w.replace(/s$/, ''));
    const hits = pool.filter((m) => words_.some((w) => m.name.toLowerCase().includes(w)));
    const model = hits.length ? hits[i % hits.length] : pool[Math.floor(rng() * pool.length)];
    // Colours: named colours first, else the theme palette, rotated so each variation differs.
    const base = (theme?.colors ?? ['#1f2937', '#3b82f6', '#f8fafc']).filter((c): c is string => !!c);
    const pal = named.length ? [...named, ...base] : base;
    const color = pal[i % pal.length];
    const accent = pal[(i + 1) % pal.length] === color ? pal[(i + 2) % pal.length] ?? '#f8fafc' : pal[(i + 1) % pal.length];
    const rarity = (rar ?? (['uncommon', 'rare', 'epic', 'legendary'] as Rarity[])[Math.floor(rng() * 4)]) as Rarity;
    const noun = garment && cat === slot ? title(garment) : NOUNS[cat][Math.floor(rng() * NOUNS[cat].length)];
    const word = words[(i + Math.floor(rng() * words.length)) % words.length];
    let name = rng() < 0.5 ? `${word} ${noun}` : `${word} ${nouns[Math.floor(rng() * nouns.length)]} ${noun}`;
    for (let k = 0; out.some((o) => o.name === name) && k < 12; k++) name = `${words[(i + k + 1) % words.length]} ${nouns[(i + k) % nouns.length]} ${noun}`;
    if (out.some((o) => o.name === name)) name = `${name} ${['II', 'III', 'IV', 'V', 'VI'][i % 5]}`;
    const patterns: ItemPattern[] = cat === 'shirt' || cat === 'pants' ? ['solid', 'stripes', 'gradient', 'colorblock', 'hex', 'carbon'] : ['solid'];
    const pattern = cat === 'shirt' || cat === 'pants' ? (pat ?? (i === 0 ? theme?.pattern : undefined) ?? patterns[Math.floor(rng() * patterns.length)]) : 'solid';
    const finish = fin ?? theme?.finish ?? RARITY[rarity].finish;
    const vibe = theme ? `${word.toLowerCase()} energy` : 'a clean competitive look';
    out.push({
      name,
      description: `${name} brings ${vibe} to your ${LABEL[cat]} — ${['made for the final round', 'built to stand out in every lobby', 'for players who never back down', 'turning heads from the first match'][Math.floor(rng() * 4)]}.`,
      category: cat,
      model: model?.id,
      color,
      accentColor: accent,
      glowColor: finish === 'neon' || finish === 'holo' ? accent : undefined,
      pattern,
      finish,
      palette: [color, accent, pal[(i + 2) % pal.length] ?? '#ffffff'],
      rarity,
      cost: priceIn(rarity, 0.3 + rng() * 0.4),
    });
  }
  return out;
}


// ------------------------------------------------------------------------------------ refining

export interface RefineResult {
  engine: DesignResult['engine'];
  item: ItemDraft;
  /** What changed, in plain words ("Main colour → #ef4444", "Print → flames"). */
  changes: string[];
  note?: string;
}

const FIELD_LABEL: Partial<Record<keyof ItemDraft, string>> = { name: 'Name', description: 'Description', category: 'Slot', model: 'Shape', rarity: 'Rarity', cost: 'Price', color: 'Main colour', accentColor: 'Accent colour', glowColor: 'Glow colour', pattern: 'Print', finish: 'Finish', collection: 'Collection' };
export function describeChanges(a: ItemDraft, b: ItemDraft) {
  const out: string[] = [];
  for (const k of Object.keys(FIELD_LABEL) as (keyof ItemDraft)[]) {
    if (JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null)) continue;
    const v = k === 'model' ? (BUILT_IN.get(String(b[k]))?.name ?? b[k]) : k === 'description' ? 'rewritten' : k === 'cost' ? `${Number(b[k]).toLocaleString('en-US')} RC` : b[k] ?? '—';
    out.push(`${FIELD_LABEL[k]} → ${v}`);
  }
  return out;
}

/** Clean a revised item, keeping the draft's id (refining never renames the record). */
function cleanRevision(raw: Record<string, unknown>, cur: ItemDraft, rng: () => number) {
  const merged = { ...cur, ...raw } as Record<string, unknown>;
  const c = cleanDraft(merged, { count: 1 }, new Set(), rng);
  return c ? { ...c, id: cur.id } : null;
}

/** Revise one draft from a change request ("darker, add flames, make it legendary"). */
export async function refineItem(cur: ItemDraft, instruction: string): Promise<RefineResult> {
  const rng = mulberry32(hashSeed(`${cur.id}:${instruction}:${Date.now()}`));
  const engine = aiEngine();
  let note: string | undefined;
  if (engine !== 'builtin') {
    try {
      const { system } = brief('', { count: 1, category: null });
      const user = [
        'Revise this item. Apply the change request and keep everything it does not mention the same.',
        'Reply with JSON only: {"item":{...}} using the same fields.',
        `Current item: ${JSON.stringify({ name: cur.name, description: cur.description, category: cur.category, model: cur.model, color: cur.color, accentColor: cur.accentColor, glowColor: cur.glowColor ?? null, pattern: cur.pattern, finish: cur.finish, palette: cur.palette ?? [], rarity: cur.rarity, cost: cur.cost, collection: cur.collection ?? null })}`,
        `Change request: ${instruction}`,
      ].join('\n');
      const text = await askAI(engine, system, user);
      const a = text.indexOf('{');
      const b = text.lastIndexOf('}');
      const j = JSON.parse(text.slice(a, b + 1)) as { item?: Record<string, unknown>; items?: Record<string, unknown>[] };
      const raw = j.item ?? j.items?.[0];
      const item = raw && cleanRevision(raw, cur, rng);
      if (item) return { engine, item, changes: describeChanges(cur, item) };
      note = 'The AI reply wasn’t usable, so the built-in designer made this change.';
    } catch (e) {
      console.warn('[ai refine]', e);
      note = `The AI service didn’t answer (${String((e as Error).message ?? e).slice(0, 80)}), so the built-in designer made this change.`;
    }
  }
  const { raw, understood, note: bnote } = builtinRefine(cur, instruction, rng);
  if (bnote) note = (note ? `${note} ` : '') + bnote;
  const item = cleanRevision(raw, cur, rng) ?? cur;
  const changes = describeChanges(cur, item);
  if (!understood) note = (note ? `${note} ` : '') + 'I didn’t catch a specific change there, so I made a fresh variation. Try words like “red”, “darker”, “add flames”, “chrome”, “more glow”, “legendary”, “cheaper”, “different shape” or “call it …”.';
  return { engine: 'builtin', item, changes, ...(note ? { note } : {}) };
}

// colour helpers for the built-in refiner
const toHsl = (hex: string) => {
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
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l] as const;
};
const fromHsl = (h: number, s: number, l: number) => {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('')}`;
};
const shade = (hex: string, dl: number, ds = 0, dh = 0) => {
  const [h, s, l] = toHsl(hex);
  return fromHsl((h + dh + 1) % 1, Math.max(0, Math.min(1, s + ds)), Math.max(0.03, Math.min(0.97, l + dl)));
};
const RARITY_UP: Record<Rarity, Rarity> = { common: 'uncommon', uncommon: 'rare', rare: 'epic', epic: 'legendary', legendary: 'mythic', mythic: 'mythic' };
const RARITY_DOWN: Record<Rarity, Rarity> = { common: 'common', uncommon: 'common', rare: 'uncommon', epic: 'rare', legendary: 'epic', mythic: 'legendary' };

function builtinRefine(cur: ItemDraft, instruction: string, rng: () => number): { raw: Record<string, unknown>; understood: boolean; note?: string } {
  let priceNote: string | undefined;
  const p = instruction.toLowerCase();
  const x: Record<string, unknown> = { ...cur };
  let hit = false;
  const has = (re: RegExp) => re.test(p);

  // name
  const nm = /(?:call it|name it|rename(?: it)?(?: to)?|named?)\s+["“']?([^"”'.,!]{3,40})/i.exec(instruction);
  if (nm) {
    x.name = nm[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
    hit = true;
  }
  // slot / garment / shape
  const models = modelsBySlot();
  const slot = SLOT_WORDS.map(([re, c]) => ({ m: re.exec(p), c })).find((s) => s.m && /make it|turn it|change|into|as a|instead/.test(p));
  if (slot && slot.c !== cur.category && slot.c !== 'pose') {
    x.category = slot.c;
    const pool = models[slot.c];
    const word = slot.m![1].replace(/s$/, '');
    x.model = (pool.find((m) => m.name.toLowerCase().includes(word)) ?? pool[Math.floor(rng() * pool.length)])?.id;
    if (!nm) x.name = String(cur.name).replace(/\s+\S+$/, '') + ' ' + slot.m![1].replace(/\b\w/g, (c) => c.toUpperCase());
    hit = true;
  } else if (has(/different shape|another shape|new shape|other (model|style|cut)|change (the )?shape/)) {
    const pool = models[cur.category];
    const i = pool.findIndex((m) => m.id === cur.model);
    x.model = pool[(i + 1 + Math.floor(rng() * Math.max(1, pool.length - 1))) % pool.length]?.id ?? cur.model;
    hit = true;
  }
  // theme words swap the whole colour story
  const theme = THEMES.find((t) => t.re.test(p));
  if (theme) {
    x.color = theme.colors[0];
    x.accentColor = theme.colors[1];
    if (theme.colors[2]) x.glowColor = theme.colors[2];
    x.palette = theme.colors.filter(Boolean);
    hit = true;
  }
  // named colours: "accent gold", "glow cyan", else main then accent
  const named = Object.entries(COLORS).filter(([w]) => new RegExp(`\\b${w}\\b`).test(p));
  if (named.length) {
    const slotOf = (w: string) => {
      const i = p.indexOf(w);
      const near = p.slice(Math.max(0, i - 18), i + w.length + 18);
      return /accent|trim|detail|secondary/.test(near) ? 'accentColor' : /glow|light|shine/.test(near) ? 'glowColor' : null;
    };
    let main = 0;
    for (const [w, c] of named) {
      const k = slotOf(w) ?? (main++ === 0 ? 'color' : 'accentColor');
      x[k] = c;
    }
    x.palette = [x.color, x.accentColor, x.glowColor ?? x.accentColor].filter(Boolean);
    hit = true;
  }
  // lightness / saturation
  const both = (f: (c: string) => string) => {
    x.color = f(String(x.color));
    x.accentColor = f(String(x.accentColor));
    hit = true;
  };
  if (has(/darker|dark(en)?\b|black.?out|murdered|night/)) both((c) => shade(c, -0.18));
  if (has(/lighter|light(en)?\b|pale|pastel|soft(er)? colou?r/)) both((c) => shade(c, 0.18, -0.1));
  if (has(/brighter|bright|vibrant|saturated|pop|louder/)) both((c) => shade(c, 0.06, 0.25));
  if (has(/muted|desaturat|subtle|tone it down|calmer/)) both((c) => shade(c, 0, -0.3));
  if (has(/swap (the )?colou?rs|invert|switch colou?rs/)) {
    [x.color, x.accentColor] = [x.accentColor, x.color];
    hit = true;
  }
  if (has(/shift (the )?hue|other colou?rs?|different colou?rs?|new colou?rs?|recolou?r/) && !named.length && !theme) both((c) => shade(c, 0, 0, 0.18 + rng() * 0.5));
  // print
  if (has(/no (print|pattern)|plain|remove (the )?(print|pattern)|solid colou?r/)) {
    x.pattern = 'solid';
    hit = true;
  } else {
    const pat = PATTERN_WORDS.find(([re]) => re.test(p));
    if (pat) {
      x.pattern = pat[1];
      hit = true;
    }
  }
  // finish + glow
  const fin = FINISH_WORDS.find(([re]) => re.test(p));
  if (fin) {
    x.finish = fin[1];
    hit = true;
  }
  if (has(/more glow|glowing|light up|lit up|emissive|shine/)) {
    const already = !!x.glowColor && (x.finish === 'neon' || x.finish === 'holo');
    x.finish = x.finish === 'holo' ? 'holo' : 'neon';
    // Already glowing: push the glow brighter and more saturated each time.
    x.glowColor = already ? shade(String(x.glowColor), 0.12, 0.15) : (x.glowColor ?? shade(String(x.accentColor), 0.1, 0.2));
    if (already && x.pattern === 'solid') x.pattern = 'circuit';
    hit = true;
  }
  if (has(/no glow|less glow|remove (the )?glow/)) {
    delete x.glowColor;
    if (x.finish === 'neon') x.finish = 'gloss';
    hit = true;
  }
  // rarity + price
  const rr = RARITIES.find((r) => new RegExp(`\\b${r}\\b`).test(p));
  if (rr) x.rarity = rr;
  else if (has(/rarer|more rare|upgrade|premium|more exclusive|higher tier/)) x.rarity = RARITY_UP[cur.rarity];
  else if (has(/less rare|downgrade|more common|lower tier/)) x.rarity = RARITY_DOWN[cur.rarity];
  if (x.rarity !== cur.rarity) {
    x.cost = priceIn(x.rarity as Rarity, 0.5);
    hit = true;
  }
  const [lo, hi] = RARITY[x.rarity as Rarity].price;
  const price = /(\d[\d,]{1,7})\s*(rc|coins?)?/.exec(p);
  if (price && /price|cost|coins|rc|\bfor\b/.test(p)) {
    const want = Number(price[1].replace(/,/g, ''));
    x.cost = Math.max(lo, Math.min(hi, Math.round(want / 50) * 50));
    if (want < lo || want > hi) priceNote = `${RARITY[x.rarity as Rarity].label} items sell for ${lo.toLocaleString('en-US')}–${hi.toLocaleString('en-US')} RC, so I set ${Number(x.cost).toLocaleString('en-US')}. Change the rarity to go ${want < lo ? 'lower' : 'higher'}.`;
    hit = true;
  } else if (has(/cheaper|lower (the )?price|less expensive|discount/)) {
    x.cost = Math.max(lo, Math.round((Number(x.cost) - (hi - lo) * 0.2) / 50) * 50);
    hit = true;
  } else if (has(/pricier|more expensive|raise (the )?price|charge more/)) {
    x.cost = Math.min(hi, Math.round((Number(x.cost) + (hi - lo) * 0.2) / 50) * 50);
    hit = true;
  }
  // collection
  const col = /(?:collection|drop|set)\s*[:=]?\s*["“']([^"”']{2,40})["”']/i.exec(instruction);
  if (col) {
    x.collection = col[1].trim();
    hit = true;
  }
  // description
  if (has(/description|describe|rewrite|blurb/)) {
    x.description = `${x.name} — ${['built for the final round', 'made to stand out in every lobby', 'for players who never back down', 'turning heads from the first match'][Math.floor(rng() * 4)]}.`;
    hit = true;
  }
  // nothing recognised: a fresh variation of the same item
  if (!hit) {
    x.color = shade(String(cur.color), (rng() - 0.5) * 0.2, 0.1, 0.12 + rng() * 0.3);
    x.accentColor = shade(String(cur.accentColor), (rng() - 0.5) * 0.2, 0.1, 0.12 + rng() * 0.3);
    const pats: ItemPattern[] = ['stripes', 'gradient', 'hex', 'carbon', 'colorblock', 'circuit'];
    if (cur.category === 'shirt' || cur.category === 'pants') x.pattern = pats[Math.floor(rng() * pats.length)];
  }
  if (x.name !== cur.name && !has(/description|describe/) && typeof x.description === 'string') x.description = String(x.description).split(String(cur.name)).join(String(x.name));
  return { raw: x, understood: hit, note: priceNote };
}
