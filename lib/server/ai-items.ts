import type { CosmeticCategory, CosmeticItem, ItemFinish, ItemPattern, Rarity } from '../avatar-types';
import { RARITY } from '../cosmetics-catalog';
import { mulberry32, hashSeed } from '../rng';
import { BUILT_IN, CATEGORIES, FINISHES, PATTERNS, RARITIES } from './catalog';
import { COLOR_NAMES, enforceSpec, MODIFIER_WORDS, parseSpec, shadeHex, specLines, specMisses, type ItemSpec } from './item-spec';

/** The theme a set of free words points at (whole-word starts only: "priced" is not "ice"). */
const themeOf = (words: string[]) => {
  const ws = words.filter((w) => !MODIFIER_WORDS.test(w));
  return THEMES.find((t) => ws.some((w) => new RegExp(`^(?:${t.re.source})`).test(w)));
};

/**
 * Admin → AI item studio. Turns a short brief ("neon samurai hoodie, legendary, cyberpunk drop")
 * into ready-to-publish store items: name, description, slot, base 3D model, colours, print,
 * finish, rarity, price inside the rarity band, collection.
 *
 *   ANTHROPIC_API_KEY  → Claude (model: AI_ITEM_MODEL, default claude-opus-5-5)
 *   GEMINI_API_KEY     → Gemini (model: GEMINI_ITEM_MODEL, default gemini-2.5-pro)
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
  engine: 'claude' | 'openai' | 'gemini' | 'builtin';
  /** set when an AI key exists but the request failed (shown as a red banner with the fix) */
  aiError?: string;
  items: ItemDraft[];
  note?: string;
  /** What was read from the request ("Hoodie", "Main: red", "Print: flames"…). */
  understood?: string[];
  /** Words used only for style and naming. */
  leftover?: string[];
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
  cost = Number.isFinite(cost) && cost > 0 ? Math.max(lo, Math.min(hi, Math.round(cost / 50) * 50)) : priceIn(rarity, 0.35 + rng() * 0.35);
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

function brief(prompt: string, opts: DesignOptions, spec?: ItemSpec) {
  const models = modelsBySlot();
  const slot = spec?.slot ?? opts.category ?? null;
  const slots = (slot ? [slot] : DESIGNABLE).map((c) => `  ${c}: ${models[c].map((m) => `${m.id} ("${m.name}")`).join(', ')}`);
  const bands = RARITIES.map((r) => `${r} ${RARITY[r].price[0]}-${RARITY[r].price[1]}`).join(', ');
  const system = [
    'You are the item designer for RivalArcade, a competitive mobile arcade game where players dress a 3D avatar.',
    'Your job is to build EXACTLY what the admin asks for. Precision matters more than creativity:',
    '- Every detail in the request is a requirement: the garment, each colour and where it goes (main / accent / glow), the print, the finish, glow or no glow, rarity, price, name, collection.',
    '- Never swap, drop or "improve" a requested detail. Never add a theme, print, colour or glow the request did not ask for.',
    '- Only fill in what the request leaves open, and fill it in the way that best fits the request\'s own words.',
    '- Pick the built-in shape that matches the garment asked for (a hoodie request must use a hoodie model).',
    '- If the request gives a name, use it exactly. Otherwise build the name from the request\'s own words plus the garment (e.g. "cyber samurai hoodie" → "Cyber Samurai Hoodie").',
    '- The description states what the item is, plainly, using the requested details (one sentence).',
    '- When asked for several items, keep every requested detail identical on all of them and vary only what was left open.',
    'Reply with JSON only: {"items":[{...}]}. Fields:',
    '  name (max 40 chars, no brand names, no real people, no copyrighted characters)',
    '  description (one sentence, max 160 chars)',
    `  category: one of ${DESIGNABLE.join(', ')}`,
    '  model: the id of the built-in shape, from the list for its category',
    '  color (main / base colour), accentColor (trim, details, the print\'s colour), glowColor (emissive glow): "#rrggbb"',
    `  pattern: one of ${PATTERNS.join(', ')} ("solid" = no print)`,
    `  finish: one of ${FINISHES.join(', ')} (neon = glows in glowColor)`,
    '  palette: optional, up to 4 "#rrggbb" (gradients, holo foils, trails; first two should be color and accentColor)',
    `  rarity: one of ${RARITIES.join(', ')}`,
    `  cost: whole coins inside the rarity's price band (${bands})`,
    '  collection: optional',
    'Built-in shapes by category:',
    ...slots,
  ].join('\n');
  const req = spec ? specLines(spec) : [];
  const user = [
    `Request: ${prompt}`,
    req.length ? `Requirements read from the request (must match exactly):\n${req.map((l) => `- ${l}`).join('\n')}` : '',
    spec?.leftover.length ? `Style words to reflect in the open choices and the name: ${spec.leftover.join(', ')}` : '',
    `Make ${opts.count} item${opts.count === 1 ? '' : 's'}.`,
    opts.rarity && !spec?.rarity ? `Rarity: ${opts.rarity}.` : '',
    opts.collection && !spec?.collection ? `Collection: ${opts.collection}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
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

// ------------------------------------------------------------------------------ AI providers
//
// Keys are read from ANTHROPIC_API_KEY (or CLAUDE_API_KEY), OPENAI_API_KEY and GEMINI_API_KEY
// (or GOOGLE_AI_API_KEY). Pasted keys are cleaned (spaces, quotes, "Bearer ") and recognised by
// their prefix, so a key filed under the wrong name still reaches the right provider:
//   sk-ant-…  Anthropic Claude   ·   AIza…  Google Gemini   ·   other sk-…  OpenAI

export type AiProvider = 'claude' | 'openai' | 'gemini';
const clean = (k?: string) => (k ?? '').trim().replace(/^Bearer\s+/i, '').replace(/^["'`]+|["'`]+$/g, '').trim();
const kindOf = (k: string): AiProvider | null => (k.startsWith('sk-ant-') ? 'claude' : k.startsWith('AIza') ? 'gemini' : /^sk-[A-Za-z0-9_-]{20,}/.test(k) ? 'openai' : null);
interface FoundKey {
  provider: AiProvider;
  key: string;
  env: string;
  misfiled?: boolean;
}
export function aiKeys(): FoundKey[] {
  const out: FoundKey[] = [];
  for (const env of ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_API_KEY']) {
    const key = clean(process.env[env]);
    if (!key) continue;
    const named: AiProvider = /ANTHROPIC|CLAUDE/.test(env) ? 'claude' : /OPENAI/.test(env) ? 'openai' : 'gemini';
    const real = kindOf(key) ?? named;
    if (!out.some((o) => o.provider === real)) out.push({ provider: real, key, env, misfiled: real !== named });
  }
  const order: AiProvider[] = ['claude', 'openai', 'gemini'];
  return out.sort((x, y) => order.indexOf(x.provider) - order.indexOf(y.provider));
}

export class AiError extends Error {
  constructor(
    public provider: AiProvider,
    public status: number,
    public raw: string,
    public fix: string,
  ) {
    super(raw);
  }
}
const providerName: Record<AiProvider, string> = { claude: 'Claude (Anthropic)', openai: 'OpenAI', gemini: 'Gemini (Google)' };
function explain(provider: AiProvider, status: number, raw: string, env: string): string {
  const m = raw.toLowerCase();
  if (status === 401 || /invalid.*(api[- ]?key|x-api-key|authentication)|incorrect api key|api key not valid|unauthorized/.test(m))
    return `${providerName[provider]} rejected the API key in ${env}. Paste the full key again (no spaces or quotes) — ${provider === 'claude' ? 'Anthropic keys start with sk-ant- (console.anthropic.com → API Keys)' : provider === 'openai' ? 'OpenAI keys start with sk- (platform.openai.com → API keys)' : 'Gemini keys start with AIza (aistudio.google.com → Get API key)'} — then redeploy.`;
  if (/credit balance|insufficient_quota|billing|exceeded your current quota|payment/.test(m)) return `${providerName[provider]} says the account has no credit. Add billing/credits to that account, then try again.`;
  if (status === 403 || /permission|not allowed|forbidden/.test(m)) return `${providerName[provider]} key doesn’t have permission for this model. Check the key’s workspace/project access.`;
  if (status === 429 || /rate limit|overloaded/.test(m)) return `${providerName[provider]} is rate-limiting or overloaded right now — wait a few seconds and try again.`;
  if (status === 404 || /model/.test(m)) return `${providerName[provider]} doesn’t offer the model that was asked for on this account. Remove or fix the *_ITEM_MODEL variable (the studio also tries fallbacks).`;
  return `${providerName[provider]} returned an error (${status || 'network'}).`;
}

const CLAUDE_MODELS = () => [...new Set([process.env.AI_ITEM_MODEL, 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-sonnet-4-5', 'claude-3-7-sonnet-latest'].filter((x): x is string => !!x))];
const OPENAI_MODELS = () => [...new Set([process.env.OPENAI_ITEM_MODEL, 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini'].filter((x): x is string => !!x))];
const GEMINI_MODELS = () => [...new Set([process.env.GEMINI_ITEM_MODEL, 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'].filter((x): x is string => !!x))];
/** Which model last worked, per provider (so we don't retry dead ones on every call). */
const working: Partial<Record<AiProvider, string>> = {};
const modelMissing = (status: number, raw: string) => status === 404 || (status === 400 && /model/i.test(raw) && /not.?found|does not exist|invalid model|unknown model|not supported/i.test(raw));

async function post(url: string, headers: Record<string, string>, body: object): Promise<{ status: number; json: Record<string, unknown> }> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(50_000) });
  const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, json };
}
const errText = (j: Record<string, unknown>) => {
  const e = j.error as { message?: string } | string | undefined;
  return typeof e === 'string' ? e : (e?.message ?? JSON.stringify(j).slice(0, 200));
};

async function withModels(provider: AiProvider, env: string, models: string[], run: (model: string, temp: boolean) => Promise<{ status: number; json: Record<string, unknown> }>, pick: (j: Record<string, unknown>) => string): Promise<{ text: string; model: string }> {
  const list = working[provider] ? [working[provider]!, ...models.filter((m) => m !== working[provider])] : models;
  let last: { status: number; raw: string } = { status: 0, raw: 'no model tried' };
  for (const model of list) {
    let res = await run(model, true);
    // Some models reject a temperature setting — retry without it.
    if (res.status === 400 && /temperature/i.test(errText(res.json))) res = await run(model, false);
    if (res.status >= 200 && res.status < 300) {
      working[provider] = model;
      return { text: pick(res.json), model };
    }
    last = { status: res.status, raw: errText(res.json) };
    if (!modelMissing(res.status, last.raw)) break; // key/billing/rate problems won't be fixed by another model
  }
  throw new AiError(provider, last.status, last.raw, explain(provider, last.status, last.raw, env));
}

async function askProvider(k: FoundKey, system: string, user: string): Promise<{ text: string; model: string }> {
  if (k.provider === 'claude')
    return withModels(
      'claude',
      k.env,
      CLAUDE_MODELS(),
      (model, temp) => post('https://api.anthropic.com/v1/messages', { 'x-api-key': k.key, 'anthropic-version': '2023-06-01' }, { model, max_tokens: 4000, ...(temp ? { temperature: 0.3 } : {}), system, messages: [{ role: 'user', content: user }] }),
      (j) => ((j.content as { text?: string }[]) ?? []).map((c) => c.text ?? '').join(''),
    );
  if (k.provider === 'openai')
    return withModels(
      'openai',
      k.env,
      OPENAI_MODELS(),
      (model, temp) => post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${k.key}` }, { model, ...(temp ? { temperature: 0.3 } : {}), response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      (j) => ((j.choices as { message?: { content?: string } }[]) ?? [])[0]?.message?.content ?? '',
    );
  return withModels(
    'gemini',
    k.env,
    GEMINI_MODELS(),
    (model, temp) => post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': k.key }, { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', ...(temp ? { temperature: 0.3 } : {}) } }),
    (j) => (((j.candidates as { content?: { parts?: { text?: string }[] } }[]) ?? [])[0]?.content?.parts ?? []).map((p) => p.text ?? '').join(''),
  );
}

/** Ask the first configured provider; if it fails (bad key, no credit…), try the next one. */
async function askAI(system: string, user: string): Promise<{ text: string; provider: AiProvider; model: string }> {
  const keys = aiKeys();
  let firstErr: AiError | null = null;
  for (const k of keys) {
    try {
      const r = await askProvider(k, system, user);
      return { ...r, provider: k.provider };
    } catch (e) {
      firstErr ??= e instanceof AiError ? e : new AiError(k.provider, 0, String((e as Error).message ?? e), `${providerName[k.provider]} couldn’t be reached (${String((e as Error).message ?? e).slice(0, 80)}).`);
    }
  }
  throw firstErr ?? new AiError('claude', 0, 'no key', 'No AI key is set.');
}

export const aiEngine = (): DesignResult['engine'] => aiKeys()[0]?.provider ?? 'builtin';

export interface AiStatus {
  keys: { provider: AiProvider; env: string; misfiled: boolean; preview: string }[];
  ok: boolean;
  provider?: AiProvider;
  model?: string;
  ms?: number;
  error?: string;
  fix?: string;
}
/** Owner tool: is the AI set up, and does a real request work? */
export async function aiStatus(): Promise<AiStatus> {
  const keys = aiKeys();
  const out: AiStatus = { keys: keys.map((k) => ({ provider: k.provider, env: k.env, misfiled: !!k.misfiled, preview: `${k.key.slice(0, 7)}…${k.key.slice(-4)}` })), ok: false };
  if (!keys.length) {
    out.fix = 'No AI key found. Add ANTHROPIC_API_KEY (Claude, key starts sk-ant-), OPENAI_API_KEY or GEMINI_API_KEY in Vercel → Settings → Environment Variables, then redeploy.';
    return out;
  }
  const t0 = Date.now();
  try {
    const r = await askAI('Reply with JSON only.', 'Reply with exactly {"ok":true}');
    out.ok = /ok/i.test(r.text);
    out.provider = r.provider;
    out.model = r.model;
    out.ms = Date.now() - t0;
    if (!out.ok) out.error = 'The AI answered but not with the expected JSON.';
  } catch (e) {
    const ae = e as AiError;
    out.provider = ae.provider;
    out.error = String(ae.raw ?? ae.message).slice(0, 300);
    out.fix = ae.fix;
  }
  return out;
}

export async function designItems(prompt: string, opts: DesignOptions, existing: Set<string>): Promise<DesignResult> {
  const spec = parseSpec(prompt, opts.category ?? null);
  // A number in the request ("make 2 …") wins over the picker.
  const count = Math.max(1, Math.min(6, Math.round(spec.count ?? opts.count) || 1));
  const o: DesignOptions = { ...opts, count, category: spec.slot ?? opts.category ?? null, rarity: spec.rarity ?? opts.rarity ?? null, collection: spec.collection ?? opts.collection ?? null };
  if (!spec.collection && opts.collection) spec.collection = opts.collection;
  if (!spec.rarity && opts.rarity) spec.rarity = opts.rarity;
  // A price with no rarity: the rarity whose price band holds it.
  if (spec.cost && !spec.rarity) {
    const r = RARITIES.find((x) => spec.cost! >= RARITY[x].price[0] && spec.cost! <= RARITY[x].price[1]);
    if (r) {
      spec.rarity = r;
      spec.understood.push(`${RARITY[r].label} (fits the price)`);
    }
  }
  if (spec.rarity) o.rarity = spec.rarity;
  const taken = new Set(existing);
  const rng = mulberry32(hashSeed(`${prompt}:${Date.now()}`));
  const engine = aiEngine();
  const notes: string[] = [...spec.notes];
  let aiFailed: string | undefined;
  const finish = (raw: Record<string, unknown>[], eng: DesignResult['engine']): DesignResult => {
    const items = raw
      .map((r, i) => cleanDraft(enforceSpec(r, spec, i), o, taken, rng))
      .filter((x): x is ItemDraft => !!x)
      .slice(0, count);
    const r = spec.rarity ?? items[0]?.rarity;
    if (spec.cost && r && items[0] && items[0].cost !== spec.cost) {
      const [lo, hi] = RARITY[r].price;
      notes.push(`${RARITY[r].label} items sell for ${lo.toLocaleString('en-US')}–${hi.toLocaleString('en-US')} RC, so the price is ${items[0].cost.toLocaleString('en-US')}. Pick a ${spec.cost < lo ? 'lower' : 'higher'} rarity for ${spec.cost.toLocaleString('en-US')}.`);
    }
    const misses = items.flatMap((it, i) => specMisses(it, spec, i)).filter((m) => m !== 'price');
    if (misses.length) notes.push(`Couldn’t match: ${[...new Set(misses)].join(', ')}.`);
    return { engine: eng, items, understood: spec.understood, leftover: spec.leftover, ...(notes.length ? { note: notes.join(' ') } : {}), ...(aiFailed ? { aiError: aiFailed } : {}) };
  };
  if (engine !== 'builtin') {
    try {
      const { system, user } = brief(prompt, o, spec);
      const ans = await askAI(system, user);
      const raw = parseItems(ans.text);
      if (raw.length) return finish(raw, ans.provider);
      notes.push('The AI reply had no usable items, so the built-in designer made these.');
    } catch (e) {
      console.warn('[ai items]', e);
      const fix = e instanceof AiError ? e.fix : `The AI service couldn’t be reached (${String((e as Error).message ?? e).slice(0, 80)}).`;
      notes.push(`${fix} The built-in designer made these instead — your stated details are still applied exactly.`);
      aiFailed = fix;
    }
  }
  return finish(builtinDesign(prompt, o, rng, spec), 'builtin');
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
const COLORS: Record<string, string> = COLOR_NAMES;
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

/** Which words in a hex's neighbourhood name it ("navy blue"), for descriptions of open colours. */
const nearestName = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let best = '';
  let d = Infinity;
  for (const [w, c] of Object.entries(COLORS)) {
    const [r2, g2, b2] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const dd = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (dd < d) [d, best] = [dd, w];
  }
  return best;
};
const PRINT_WORDS: Record<ItemPattern, string> = { solid: '', stripes: 'stripes', camo: 'camo print', circuit: 'circuit lines', flames: 'flames', checker: 'checker print', stars: 'star print', gradient: 'gradient fade', denim: 'denim weave', carbon: 'carbon-fibre weave', hex: 'hex print', colorblock: 'colour-block panels', knit: 'knit texture', cracks: 'cracked-lava lines' };
const PRINT_NAME: Record<ItemPattern, string> = { solid: '', stripes: 'Stripe', camo: 'Camo', circuit: 'Circuit', flames: 'Flame', checker: 'Checker', stars: 'Star', gradient: 'Fade', denim: 'Denim', carbon: 'Carbon', hex: 'Hex', colorblock: 'Block', knit: 'Knit', cracks: 'Cracked' };
const FINISH_TEXT: Record<ItemFinish, string> = { matte: 'a matte finish', gloss: 'a glossy finish', metal: 'a metallic finish', chrome: 'a mirror-chrome finish', neon: 'a neon glow', holo: 'a holographic finish' };
const singular = (w: string) => (/(ss|sh|ch|x)es$/.test(w) ? w.slice(0, -2) : w.replace(/([^s])s$/, '$1'));
const PLURAL_ONLY = /^(shorts|pants|jeans|joggers|leggings|sweats|slacks|trousers|cargos|high-tops|sneakers|boots|kicks|shoes|cleats|slides|runners|lows|trainers|sunglasses|shades|glasses|goggles|aviators|specs|wings|headphones|cans|ears|braids|buns|dreads|locs|puffs|spikes|waves)$/;

/** Builds exactly what the spec says; only what it leaves open is chosen (from the request's theme words). */
function builtinDesign(prompt: string, opts: DesignOptions, rng: () => number, spec: ItemSpec): Record<string, unknown>[] {
  const p = prompt.toLowerCase();
  const models = modelsBySlot();
  void p;
  const theme = themeOf(spec.leftover);
  const out: Record<string, unknown>[] = [];
  // One rarity for the whole set unless asked.
  const setRarity = (spec.rarity ?? opts.rarity ?? (['uncommon', 'rare', 'epic', 'legendary'] as Rarity[])[Math.floor(rng() * 4)]) as Rarity;
  for (let i = 0; i < opts.count; i++) {
    const cat = spec.slot ?? DESIGNABLE[Math.floor(rng() * DESIGNABLE.length)];
    const pool = models[cat];
    // Shape: the garment's shapes; else ones whose names share a word with the request; else any, all different.
    const named = pool.filter((m) => spec.leftover.some((w) => w.length > 3 && m.name.toLowerCase().includes(w.replace(/s$/, ''))));
    const shapes = spec.shapes?.length ? spec.shapes : named.length ? named.map((m) => m.id) : pool.map((m) => m.id);
    const model = shapes[(spec.shapes?.length || named.length ? i : Math.floor(rng() * shapes.length) + i) % shapes.length];
    // Colours: what was asked for is fixed; open ones come from the theme (or a match for the main colour).
    const themeCols = (theme?.colors ?? []).filter((c): c is string => !!c);
    const varied = (c: string) => (i === 0 ? c : shadeHex(c, 0, 0.05, (i * 0.17) % 1));
    const color: string = spec.color ?? (themeCols.length ? themeCols[i % themeCols.length]! : varied('#1f2937'));
    const light = (() => {
      const n = parseInt(color.slice(1), 16);
      return (((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255 > 0.55;
    })();
    const themeAccent = themeCols.length > 1 ? themeCols[spec.color ? 1 : (i + 1) % themeCols.length]! : undefined;
    const accent: string = spec.accentColor ?? (themeAccent && themeAccent !== color ? themeAccent : spec.color ? shadeHex(color, light ? -0.38 : 0.4, 0) : varied('#f8fafc'));
    const rarity = setRarity;
    const fabric = cat === 'shirt' || cat === 'pants';
    const opens: ItemPattern[] = ['solid', 'stripes', 'gradient', 'colorblock', 'hex', 'carbon'];
    const pattern = spec.pattern ?? (fabric ? (i === 0 ? (theme?.pattern ?? 'solid') : opens[i % opens.length]) : 'solid');
    // Open finish: the theme's, else a plain one that suits the item (no surprise chrome).
    const plainFinish: ItemFinish = cat === 'shirt' || cat === 'pants' || cat === 'hair' || cat === 'banner' ? 'matte' : 'gloss';
    const finish: ItemFinish = spec.finish ?? (spec.glow ? 'neon' : theme?.finish && !(spec.glow === false && theme.finish === 'neon') ? theme.finish : plainFinish);
    const glow = spec.glow === false ? undefined : (spec.glowColor ?? (finish === 'neon' || finish === 'holo' ? (themeCols[2] ?? accent) : undefined));
    // Name: the request's name, else its own words + the garment.
    const garment = spec.garment ? (PLURAL_ONLY.test(spec.garment) ? spec.garment : singular(spec.garment)) : NOUNS[cat][Math.floor(rng() * NOUNS[cat].length)].toLowerCase();
    const own = spec.leftover.filter((w) => w !== garment && !MODIFIER_WORDS.test(w) && !/^(for|with|from|into|cool|nice|awesome|sick|dope|that|glow|lots|wear|wearing|looking)$/.test(w)).slice(-2);
    const colourWord = spec.words.color ?? '';
    const printWord = spec.pattern && spec.pattern !== 'solid' ? PRINT_NAME[spec.pattern] : '';
    const lead = own.length ? own : [colourWord, printWord].filter(Boolean).length ? [colourWord, printWord].filter(Boolean) : [theme?.words[0] ?? 'Rival'];
    const swap = theme?.words ?? ['Prime', 'Apex', 'Nova', 'Vanguard', 'Elite'];
    const words = i === 0 ? lead : [swap[(i - 1) % swap.length], ...lead.slice(-1)].filter((w, k, a) => a.indexOf(w) === k);
    let name = spec.name ?? title(`${words.join(' ')} ${garment}`).slice(0, 40);
    if (!spec.name) for (let k = 2; out.some((x) => x.name === name); k++) name = `${title(`${words.join(' ')} ${garment}`)} ${['II', 'III', 'IV', 'V', 'VI'][(k - 2) % 5]}`.slice(0, 40);
    // Description: exactly what it is.
    const cw = spec.words.color ?? nearestName(color);
    const aw = spec.words.accentColor ?? nearestName(accent);
    const bits: string[] = [];
    if (pattern !== 'solid') bits.push(`${aw} ${PRINT_WORDS[pattern]}`);
    if (spec.words.part && (pattern === 'solid' || spec.words.part !== 'trim')) bits.push(`${aw} ${spec.words.part}`);
    else if (pattern === 'solid' && accent !== color) bits.push(`${aw} ${fabric || cat === 'shoes' ? 'trim' : 'details'}`);
    if (glow && finish !== 'neon') bits.push(`a ${spec.words.glowColor ?? nearestName(glow)} glow`);
    const what = spec.garment ? garment : LABEL[cat];
    const head = PLURAL_ONLY.test(what) ? `${cw} ${what}` : `${/^[aeiou#]/.test(cw) ? 'an' : 'a'} ${cw} ${what}`;
    const tail = finish === 'neon' && glow ? `glowing ${spec.words.glowColor ?? nearestName(glow)}` : `with ${FINISH_TEXT[finish]}`;
    const desc = `${head[0].toUpperCase()}${head.slice(1)}${bits.length ? ` with ${bits.join(' and ')}` : ''}, ${tail}.`;
    out.push({ name, description: desc.slice(0, 200), category: cat, model, color, accentColor: accent, glowColor: glow, pattern, finish, palette: [color, accent, ...(spec.extra ?? []), ...(glow ? [glow] : [])].slice(0, 4), rarity, cost: spec.cost ?? priceIn(rarity, 0.3 + rng() * 0.4) });
  }
  return out;
}
const title = (w: string) => w.replace(/(^|[-\s])\w/g, (c) => c.toUpperCase());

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

/** The parts of a change request that are exact ("gold trim", "legendary", "call it X"); applied as-is. */
function refineLock(instruction: string, cur: ItemDraft): ItemSpec {
  const s = parseSpec(instruction, null);
  const lock: ItemSpec = { understood: s.understood, leftover: s.leftover, words: s.words, said: s.said, notes: s.notes };
  // Changing the garment only when asked to ("turn it into sneakers", "make it a jacket").
  if (s.slot && s.slot !== 'pose' && (s.slot !== cur.category || (s.shapes?.length && !s.shapes.includes(cur.model))) && /\b(make it|turn it|change it|into|as an?|instead|switch to)\b/.test(instruction.toLowerCase())) {
    lock.slot = s.slot;
    lock.garment = s.garment;
    lock.shapes = s.shapes;
  }
  for (const k of ['name', 'color', 'accentColor', 'extra', 'pattern', 'rarity', 'cost', 'collection'] as const) if (s[k] !== undefined) (lock as unknown as Record<string, unknown>)[k] = s[k];
  if (s.said.glowColor) lock.glowColor = s.glowColor;
  if (s.said.finish) lock.finish = s.finish;
  if (s.glow === false) lock.glow = false;
  return lock;
}

/** Revise one draft from a change request ("darker, add flames, make it legendary"). */
export async function refineItem(cur: ItemDraft, instruction: string): Promise<RefineResult> {
  const rng = mulberry32(hashSeed(`${cur.id}:${instruction}:${Date.now()}`));
  const engine = aiEngine();
  let note: string | undefined;
  const lock = refineLock(instruction, cur);
  const req = specLines(lock);
  const locked = (it: ItemDraft) => {
    if (!req.length) return it;
    const r = lock.cost && lock.rarity === undefined ? { ...lock, rarity: undefined } : lock;
    return cleanRevision(enforceSpec(it as unknown as Record<string, unknown>, r), cur, rng) ?? it;
  };
  if (engine !== 'builtin') {
    try {
      const { system } = brief('', { count: 1, category: null });
      const user = [
        'Revise this item. Apply the change request EXACTLY and keep everything it does not mention exactly the same (same name, colours, shape, print, finish, rarity, price) unless the request says otherwise.',
        'Make the change clearly visible: "darker" means noticeably darker, "add flames" means pattern flames, and so on. Do not change anything else.',
        req.length ? `Exact values from the request (must match):\n${req.map((l) => `- ${l}`).join('\n')}` : '',
        'Reply with JSON only: {"item":{...}} using the same fields.',
        `Current item: ${JSON.stringify({ name: cur.name, description: cur.description, category: cur.category, model: cur.model, color: cur.color, accentColor: cur.accentColor, glowColor: cur.glowColor ?? null, pattern: cur.pattern, finish: cur.finish, palette: cur.palette ?? [], rarity: cur.rarity, cost: cur.cost, collection: cur.collection ?? null })}`,
        `Change request: ${instruction}`,
      ]
        .filter(Boolean)
        .join('\n');
      const ans = await askAI(system, user);
      const text = ans.text;
      const a = text.indexOf('{');
      const b = text.lastIndexOf('}');
      const j = JSON.parse(text.slice(a, b + 1)) as { item?: Record<string, unknown>; items?: Record<string, unknown>[] };
      const raw = j.item ?? j.items?.[0];
      const rev = raw && cleanRevision(raw, cur, rng);
      const item = rev && locked(rev);
      if (item) return { engine: ans.provider, item, changes: describeChanges(cur, item) };
      note = 'The AI reply wasn’t usable, so the built-in designer made this change.';
    } catch (e) {
      console.warn('[ai refine]', e);
      note = `${e instanceof AiError ? e.fix : `The AI service couldn’t be reached (${String((e as Error).message ?? e).slice(0, 80)}).`} The built-in designer made this change.`;
    }
  }
  const { raw, understood: heard, note: bnote } = builtinRefine(cur, instruction, rng);
  const understood = heard || req.length > 0;
  if (bnote) note = (note ? `${note} ` : '') + bnote;
  const item = locked(cleanRevision(raw, cur, rng) ?? cur);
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
  let p = instruction.toLowerCase();
  const x: Record<string, unknown> = { ...cur };
  let hit = false;
  const has = (re: RegExp) => re.test(p);

  // name
  const nm = /(?:call it|name it|rename(?: it)?(?: to)?|named?)\s+["“']?([^"”'.,!]{3,40})/i.exec(instruction);
  if (nm) {
    x.name = nm[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
    hit = true;
    // The new name's words ("Night Shift") are not instructions.
    p = p.replace(nm[0].toLowerCase(), ' ');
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
  // Theme words ("make it cyberpunk") swap the whole colour story — but only when they aren't
  // already a print or colour ("add flames", "gold trim") and no exact colour was given.
  const heard = parseSpec(instruction, null);
  const theme = heard.color || heard.accentColor || heard.glowColor ? undefined : themeOf(heard.leftover);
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
