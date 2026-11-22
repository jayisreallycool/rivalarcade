'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Wand2, Rocket, Trash2, RefreshCw, CheckCircle2, Copy } from 'lucide-react';
import { COSMETICS_CATALOG, RARITY, RARITY_ORDER, SHOP_ITEMS } from '@/lib/cosmetics-catalog';
import { userStore } from '@/lib/user-store';
import type { CosmeticCategory, CosmeticItem, ItemFinish, ItemPattern, Rarity } from '@/lib/avatar-types';
import type { ItemRenderer } from '@/lib/item-render';
import { api, Btn, Card, Empty, Field, inputCls, n, Pill, selectCls, Spinner, useConsole } from './ui';

type Draft = {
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
};
type Card_ = Draft & { key: string; prompt: string; preview: string | null; v: number; days: number; state: 'draft' | 'publishing' | 'live' | 'error'; err?: string };
type Reply = { engine: 'claude' | 'gemini' | 'builtin'; items: Draft[]; note?: string };

const SLOTS: { id: CosmeticCategory | ''; label: string }[] = [
  { id: '', label: 'Any slot' },
  { id: 'shirt', label: 'Tops' },
  { id: 'pants', label: 'Bottoms' },
  { id: 'shoes', label: 'Shoes' },
  { id: 'headwear', label: 'Headwear' },
  { id: 'eyewear', label: 'Eyewear' },
  { id: 'back', label: 'Back' },
  { id: 'trail', label: 'Trails' },
  { id: 'hair', label: 'Hair' },
  { id: 'banner', label: 'Banners' },
];
const PATTERNS: ItemPattern[] = ['solid', 'stripes', 'camo', 'circuit', 'flames', 'checker', 'stars', 'gradient', 'denim', 'carbon', 'hex', 'colorblock', 'knit', 'cracks'];
const FINISHES: ItemFinish[] = ['matte', 'gloss', 'metal', 'chrome', 'neon', 'holo'];
const IDEAS = ['Neon cyber samurai hoodie, legendary', 'Frostbite crystal wings, mythic, holographic', 'Toxic hazard high-top sneakers', 'Royal gold crown for champions', 'Lava cracked joggers with glowing seams', 'Retro arcade checker snapback', 'Galaxy comet trail', 'Jungle camo tactical vest, epic'];
const ENGINE: Record<Reply['engine'], { label: string; color: string }> = { claude: { label: 'Claude', color: '#d97757' }, gemini: { label: 'Gemini', color: '#60a5fa' }, builtin: { label: 'Built-in designer', color: '#a1a1aa' } };

/** The draft as a store item (for previews and the product image). */
const asItem = (d: Draft, id = d.id): CosmeticItem => ({
  id,
  name: d.name,
  description: d.description,
  category: d.category,
  rarity: d.rarity,
  cost: d.cost,
  isUnlockedDefault: false,
  model: d.model,
  color: d.color,
  accentColor: d.accentColor,
  ...(d.glowColor ? { glowColor: d.glowColor } : {}),
  pattern: d.pattern,
  finish: d.finish,
  ...(d.palette?.length ? { palette: d.palette } : {}),
  ...(d.collection ? { collection: d.collection } : {}),
});

/**
 * Admin → AI item studio. Describe an item → the server designs drafts (Claude / Gemini, or the
 * built-in designer) → each draft is previewed with the game's real 3D renderer and can be edited
 * → Publish saves it to the catalog database, uploads its product image and syncs the store
 * (every open app picks it up within ~30 s via the presence heartbeat).
 */
export default function AiStudioPanel() {
  const { run, toast } = useConsole();
  const [prompt, setPrompt] = useState('');
  const [slot, setSlot] = useState<CosmeticCategory | ''>('');
  const [rarity, setRarity] = useState<Rarity | ''>('');
  const [count, setCount] = useState(3);
  const [collection, setCollection] = useState('');
  const [busy, setBusy] = useState(false);
  const [cards, setCards] = useState<Card_[]>([]);
  const [meta, setMeta] = useState<{ engine: Reply['engine']; note?: string } | null>(null);
  const renderer = useRef<ItemRenderer | null>(null);
  const seq = useRef(0);

  useEffect(
    () => () => {
      renderer.current?.dispose();
      renderer.current = null;
    },
    [],
  );

  /** Render a draft with the real 3D model (temporarily registered so the avatar code can find it). */
  const render = useCallback(async (d: Draft, id: string, size = 256) => {
    const { ItemRenderer } = await import('@/lib/item-render');
    const r = size === 256 ? (renderer.current ??= new ItemRenderer(256)) : new ItemRenderer(size);
    const item = asItem(d, id);
    const at = COSMETICS_CATALOG.findIndex((c) => c.id === id);
    const prev = at >= 0 ? COSMETICS_CATALOG[at] : null;
    if (at >= 0) COSMETICS_CATALOG[at] = item;
    else COSMETICS_CATALOG.push(item);
    try {
      return r.render(item).toDataURL('image/webp', size === 256 ? 0.8 : 0.88);
    } finally {
      const j = COSMETICS_CATALOG.indexOf(item);
      if (prev) COSMETICS_CATALOG[j] = prev;
      else if (j >= 0) COSMETICS_CATALOG.splice(j, 1);
      if (size !== 256) r.dispose();
    }
  }, []);

  const refresh = useCallback(
    async (key: string, d: Draft, v: number) => {
      try {
        // Versioned id: prints are cached per item id, so each edit gets a fresh one.
        const url = await render(d, `zz_preview_${key}_${v}`);
        setCards((cs) => cs.map((c) => (c.key === key && c.v === v ? { ...c, preview: url } : c)));
      } catch {
        setCards((cs) => cs.map((c) => (c.key === key ? { ...c, preview: null } : c)));
      }
    },
    [render],
  );

  const design = async (p = prompt, opts: { count?: number } = {}) => {
    if (p.trim().length < 3) return;
    setBusy(true);
    const r = await run(() => api<Reply>('adminAiItems', { prompt: p.trim(), category: slot, rarity, count: opts.count ?? count, collection }));
    setBusy(false);
    if (!r) return;
    setMeta({ engine: r.engine, note: r.note });
    const fresh: Card_[] = r.items.map((d) => ({ ...d, key: `k${++seq.current}`, prompt: p.trim(), preview: null, v: 1, days: 0, state: 'draft' }));
    setCards((cs) => [...fresh, ...cs]);
    for (const c of fresh) await refresh(c.key, c, 1);
  };

  const edit = (key: string, patch: Partial<Card_>) => {
    let next: Card_ | null = null;
    setCards((cs) =>
      cs.map((c) => {
        if (c.key !== key) return c;
        next = { ...c, ...patch, v: c.v + 1, state: c.state === 'live' ? 'live' : 'draft' };
        return next;
      }),
    );
    // Re-render after the state settles (colour pickers fire a lot: debounce per card).
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => next && void refresh(key, next, next.v), 220);
  };
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const publish = async (c: Card_) => {
    setCards((cs) => cs.map((x) => (x.key === c.key ? { ...x, state: 'publishing', err: undefined } : x)));
    const now = new Date();
    const item = {
      id: c.id,
      name: c.name,
      description: c.description,
      cost: c.cost,
      rarity: c.rarity,
      model: c.model,
      color: c.color,
      accentColor: c.accentColor,
      glowColor: c.glowColor ?? '',
      pattern: c.pattern,
      finish: c.finish,
      palette: c.palette ?? [],
      collection: c.collection ?? '',
      added: now.toISOString().slice(0, 10),
      availableFrom: '',
      availableUntil: c.days > 0 ? new Date(now.getTime() + c.days * 86_400_000).toISOString() : '',
      disabled: false,
      aiPrompt: c.prompt.slice(0, 300),
    };
    try {
      await api('adminCatalogSave', { item });
      // Product image: the real 3D render at full size.
      const art = await render(c, c.id, 512);
      await api('adminCatalogImage', { id: c.id, dataUrl: art });
      await userStore.syncCatalog(true);
      setCards((cs) => cs.map((x) => (x.key === c.key ? { ...x, state: 'live' } : x)));
      toast(`${c.name} is live in the shop`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'failed';
      setCards((cs) => cs.map((x) => (x.key === c.key ? { ...x, state: 'error', err: msg } : x)));
      toast(`Couldn’t publish ${c.name}`, 'err');
    }
  };

  const drafts = cards.filter((c) => c.state === 'draft' || c.state === 'error');
  return (
    <div className="space-y-4" data-testid="ai-studio">
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--ra-gold)]" /> Describe an item
          </span>
        }
        actions={meta && <Pill color={ENGINE[meta.engine].color}>{ENGINE[meta.engine].label}</Pill>}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void design();
          }}
          className="space-y-3"
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            maxLength={400}
            placeholder="e.g. a neon cyber samurai hoodie with glowing circuit lines, legendary, for a Neon Circuit drop"
            className={`${inputCls} h-auto py-2.5 text-[15px]`}
            data-testid="ai-prompt"
          />
          <div className="flex flex-wrap gap-1.5">
            {IDEAS.map((x) => (
              <button key={x} type="button" onClick={() => setPrompt(x)} className="h-7 px-2.5 rounded-full bg-white/[0.05] text-[11px] font-bold text-white/65 hover:bg-white/[0.1] hover:text-white">
                {x}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Slot">
              <select value={slot} onChange={(e) => setSlot(e.target.value as CosmeticCategory | '')} className={selectCls}>
                {SLOTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rarity">
              <select value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | '')} className={selectCls}>
                <option value="">Let AI choose</option>
                {RARITY_ORDER.map((r) => (
                  <option key={r} value={r}>
                    {RARITY[r].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="How many">
              <select value={count} onChange={(e) => setCount(Number(e.target.value))} className={selectCls}>
                {[1, 2, 3, 4, 6].map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Collection (optional)">
              <input value={collection} onChange={(e) => setCollection(e.target.value)} maxLength={40} placeholder="e.g. Winter Drop 2026" className={inputCls} />
            </Field>
            <Btn tone="primary" type="submit" busy={busy} disabled={prompt.trim().length < 3} className="h-10" data-testid="ai-design">
              <Wand2 className="w-4 h-4" /> Design items
            </Btn>
          </div>
          {meta?.note && <p className="text-[11px] text-amber-300/80">{meta.note}</p>}
          {meta?.engine === 'builtin' && !meta.note && <p className="text-[11px] text-white/40">Using the built-in designer. Add ANTHROPIC_API_KEY (Claude) or GEMINI_API_KEY in Vercel for AI-written names, descriptions and colour stories.</p>}
        </form>
      </Card>

      {drafts.length > 1 && (
        <div className="flex justify-end">
          <Btn tone="primary" onClick={() => drafts.forEach((c) => void publish(c))} data-testid="ai-publish-all">
            <Rocket className="w-4 h-4" /> Publish all {drafts.length}
          </Btn>
        </div>
      )}

      {busy && cards.length === 0 && <Spinner />}
      {!busy && cards.length === 0 && (
        <Card>
          <Empty>Describe an item (or tap an idea) and the studio designs ready-to-sell drafts: name, description, colours, print, finish, rarity and a price inside the rarity band, rendered with the game’s real 3D models. Nothing goes live until you publish.</Empty>
        </Card>
      )}

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {cards.map((c) => (
          <DraftCard key={c.key} c={c} edit={edit} publish={publish} remove={() => setCards((cs) => cs.filter((x) => x.key !== c.key))} more={() => void design(`${c.prompt}. Variations on "${c.name}"`, { count: 3 })} />
        ))}
      </div>
    </div>
  );
}

function DraftCard({ c, edit, publish, remove, more }: { c: Card_; edit: (k: string, p: Partial<Card_>) => void; publish: (c: Card_) => Promise<void>; remove: () => void; more: () => void }) {
  const r = RARITY[c.rarity];
  const [lo, hi] = r.price;
  const models = SHOP_ITEMS().filter((i) => i.category === c.category && !i.disabled && (!i.model || i.model === i.id));
  const live = c.state === 'live';
  const set = (p: Partial<Card_>) => edit(c.key, p);
  return (
    <Card pad={false} className="overflow-hidden">
      <div className="relative aspect-square" style={{ background: `radial-gradient(circle at 50% 38%, ${r.from}, ${r.to})` }} data-testid="ai-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {c.preview ? <img src={c.preview} alt={c.name} className="absolute inset-0 w-full h-full object-cover" /> : <div className="absolute inset-0 flex items-center justify-center"><Spinner /></div>}
        <span className="absolute left-2 top-2 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase text-black" style={{ background: r.color }}>
          {r.label}
        </span>
        {live && (
          <span className="absolute right-2 top-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500 text-black text-[10px] font-black" data-testid="ai-live">
            <CheckCircle2 className="w-3 h-3" /> LIVE IN SHOP
          </span>
        )}
      </div>
      <div className="p-3 space-y-2.5">
        <input value={c.name} onChange={(e) => set({ name: e.target.value.slice(0, 40) })} disabled={live} className={`${inputCls} font-black text-[15px]`} aria-label="Name" data-testid="ai-name" />
        <textarea value={c.description} onChange={(e) => set({ description: e.target.value.slice(0, 240) })} disabled={live} rows={2} className={`${inputCls} h-auto py-2 text-xs`} aria-label="Description" />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Rarity">
            <select value={c.rarity} disabled={live} onChange={(e) => {
              const nr = e.target.value as Rarity;
              const [a, b] = RARITY[nr].price;
              set({ rarity: nr, cost: Math.round((a + (b - a) * 0.5) / 50) * 50 });
            }} className={`${selectCls} w-full`}>
              {RARITY_ORDER.map((x) => (
                <option key={x} value={x}>
                  {RARITY[x].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Price (${n(lo)}–${n(hi)})`}>
            <input type="number" step={50} min={lo} max={hi} value={c.cost} disabled={live} onChange={(e) => set({ cost: Math.max(lo, Math.min(hi, Number(e.target.value) || lo)) })} className={inputCls} />
          </Field>
          <Field label="Shape">
            <select value={c.model} disabled={live} onChange={(e) => set({ model: e.target.value })} className={`${selectCls} w-full`}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Print">
            <select value={c.pattern} disabled={live} onChange={(e) => set({ pattern: e.target.value as ItemPattern })} className={`${selectCls} w-full`}>
              {PATTERNS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Finish">
            <select value={c.finish} disabled={live} onChange={(e) => set({ finish: e.target.value as ItemFinish })} className={`${selectCls} w-full`}>
              {FINISHES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
          <Field label="On sale for">
            <select value={c.days} disabled={live} onChange={(e) => setDays(c, Number(e.target.value), edit)} className={`${selectCls} w-full`}>
              <option value={0}>Always</option>
              <option value={1}>1 day (limited)</option>
              <option value={3}>3 days (limited)</option>
              <option value={7}>7 days (limited)</option>
              <option value={30}>30 days (limited)</option>
            </select>
          </Field>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-white/55">
          {(['color', 'accentColor', 'glowColor'] as const).map((k) => (
            <label key={k} className="flex items-center gap-1.5">
              <input type="color" value={c[k] ?? '#ffffff'} disabled={live} onChange={(e) => set({ [k]: e.target.value, palette: k === 'color' ? [e.target.value, c.accentColor, ...(c.palette?.slice(2) ?? [])] : k === 'accentColor' ? [c.color, e.target.value, ...(c.palette?.slice(2) ?? [])] : c.palette } as Partial<Card_>)} className="w-7 h-7 rounded-lg bg-transparent border border-white/15 cursor-pointer" />
              {k === 'color' ? 'Main' : k === 'accentColor' ? 'Accent' : 'Glow'}
            </label>
          ))}
        </div>
        <input value={c.collection ?? ''} onChange={(e) => set({ collection: e.target.value.slice(0, 40) })} disabled={live} placeholder="Collection (optional)" className={`${inputCls} text-xs`} />
        <div className="text-[10px] font-mono text-white/30 truncate">id: {c.id}</div>
        {c.err && <p className="text-[11px] text-rose-300">{c.err}</p>}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {!live ? (
            <Btn tone="primary" busy={c.state === 'publishing'} onClick={() => void publish(c)} data-testid="ai-publish">
              <Rocket className="w-3.5 h-3.5" /> Publish to shop
            </Btn>
          ) : (
            <Btn tone="good" disabled>
              <CheckCircle2 className="w-3.5 h-3.5" /> Published
            </Btn>
          )}
          <Btn onClick={more} title="Design 3 variations of this item">
            <Copy className="w-3.5 h-3.5" /> More like this
          </Btn>
          {!live && (
            <>
              <Btn tone="subtle" title="Re-render" onClick={() => edit(c.key, {})}>
                <RefreshCw className="w-3.5 h-3.5" />
              </Btn>
              <Btn tone="subtle" title="Discard" onClick={remove} className="ml-auto">
                <Trash2 className="w-3.5 h-3.5" />
              </Btn>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

const setDays = (c: Card_, days: number, edit: (k: string, p: Partial<Card_>) => void) => edit(c.key, { days });
