'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Wand2, Rocket, Trash2, CheckCircle2, Copy, Undo2, Redo2, Send, Shuffle, PenLine, X, History } from 'lucide-react';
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
/** One version of an item ("v3 · add flames"). */
type Version = Draft & { vid: string; note: string };
type Msg = { who: 'you' | 'ai'; text: string; changes?: string[]; note?: string };
/** An item being worked on: its versions, the conversation, and whether it's in the shop. */
type Work = { key: string; prompt: string; versions: Version[]; cur: number; log: Msg[]; days: number; state: 'draft' | 'publishing' | 'live' | 'error'; liveVid?: string; err?: string };
type Engine = 'claude' | 'openai' | 'gemini' | 'builtin';

const STORE_KEY = 'ra.ai.studio.v2';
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
const IDEAS = ['Black hoodie with gold trim and red flames, legendary', 'White wings with a cyan glow, mythic, holographic', 'Black and red high-tops with neon green laces that glow', 'Gold crown, chrome, call it King of the Arcade', 'Charcoal joggers with orange cracks that glow, epic', 'Navy snapback with white stripes, 2,500 coins', 'Purple galaxy trail with pink stars', 'Olive camo vest with tan details, epic'];
const TWEAKS = ['Darker', 'Brighter', 'More glow', 'Add flames', 'Add stripes', 'Plain colour', 'Chrome finish', 'Holographic', 'Different shape', 'New colours', 'Swap colours', 'Rarer', 'Cheaper', 'Rewrite description'];
const ENGINE: Record<Engine, { label: string; color: string }> = { claude: { label: 'Claude', color: '#d97757' }, openai: { label: 'OpenAI', color: '#10a37f' }, gemini: { label: 'Gemini', color: '#60a5fa' }, builtin: { label: 'Built-in designer', color: '#a1a1aa' } };

let vseq = 0;
const vid = () => `${Date.now().toString(36)}${(++vseq).toString(36)}`;
const strip = (v: Version): Draft => {
  const { vid: _v, note: _n, ...d } = v;
  void _v;
  void _n;
  return d;
};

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
 * Admin → AI item studio.
 *   1. Describe items → the server designs drafts (Claude / Gemini, or the built-in designer).
 *   2. Open one in the workbench and keep iterating: tell the AI what to change ("darker, add
 *      flames, call it Dragon Fang"), tap quick tweaks, or edit any field by hand. Every change
 *      is a new version (undo / redo / jump back to any version).
 *   3. Publish when you like it → saved to the catalog database with its rendered product image;
 *      every open app shows it in the shop within ~30 s. Keep refining a live item and press
 *      "Update in shop" to push the new version.
 * Drafts are kept in this browser (localStorage) so you can come back to them.
 */
export default function AiStudioPanel() {
  const { run, toast } = useConsole();
  const [prompt, setPrompt] = useState('');
  const [slot, setSlot] = useState<CosmeticCategory | ''>('');
  const [rarity, setRarity] = useState<Rarity | ''>('');
  const [count, setCount] = useState(3);
  const [collection, setCollection] = useState('');
  const [busy, setBusy] = useState(false);
  const [works, setWorks] = useState<Work[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [meta, setMeta] = useState<{ engine: Engine; note?: string; understood?: string[]; leftover?: string[]; aiError?: string } | null>(null);
  const [aiCheck, setAiCheck] = useState<AiStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const testAi = async () => {
    setChecking(true);
    const r = await run(() => api<AiStatus>('adminAiStatus'));
    setChecking(false);
    if (r) setAiCheck(r);
  };
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const renderer = useRef<ItemRenderer | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const asked = useRef(new Set<string>());
  const seq = useRef(0);

  // Saved drafts (this browser).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as Work[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore saved drafts once
      if (Array.isArray(saved)) setWorks(saved.map((w) => ({ ...w, state: w.state === 'publishing' ? 'draft' : w.state })));
    } catch {
      /* nothing saved */
    }
    setLoaded(true);
    return () => {
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(works.slice(0, 40)));
    } catch {
      /* storage full: drafts still work this session */
    }
  }, [works, loaded]);

  /** Render with the real 3D model (registered for a moment so the avatar code can find it). One at a time. */
  const render = useCallback((d: Draft, id: string, size = 256) => {
    const job = queue.current.then(async () => {
      const { ItemRenderer } = await import('@/lib/item-render');
      const r = size === 256 ? (renderer.current ??= new ItemRenderer(256)) : new ItemRenderer(size);
      const item = asItem(d, id);
      const at = COSMETICS_CATALOG.findIndex((c) => c.id === id);
      const prev = at >= 0 ? COSMETICS_CATALOG[at] : null;
      if (at >= 0) COSMETICS_CATALOG[at] = item;
      else COSMETICS_CATALOG.push(item);
      try {
        return r.render(item).toDataURL('image/webp', size === 256 ? 0.82 : 0.88);
      } finally {
        const j = COSMETICS_CATALOG.indexOf(item);
        if (prev) COSMETICS_CATALOG[j] = prev;
        else if (j >= 0) COSMETICS_CATALOG.splice(j, 1);
        if (size !== 256) r.dispose();
      }
    });
    queue.current = job.catch(() => null);
    return job;
  }, []);
  /** Preview for a version (rendered once, cached by version id; prints are cached per id, so each version gets its own). */
  const want = useCallback(
    (v: Version) => {
      if (previews[v.vid] || asked.current.has(v.vid)) return;
      asked.current.add(v.vid);
      void render(v, `zz_prev_${v.vid}`)
        .then((url) => setPreviews((p) => ({ ...p, [v.vid]: url })))
        .catch(() => asked.current.delete(v.vid));
    },
    [previews, render],
  );

  const update = (key: string, f: (w: Work) => Work) => setWorks((ws) => ws.map((w) => (w.key === key ? f(w) : w)));
  /** Add a version after the current one (drops any "redo" versions, like an editor). */
  const pushVersion = (key: string, d: Draft, note: string, msg?: Msg) =>
    update(key, (w) => {
      const versions = [...w.versions.slice(0, w.cur + 1), { ...d, vid: vid(), note }];
      return { ...w, versions, cur: versions.length - 1, log: msg ? [...w.log, msg] : w.log, state: w.state === 'error' ? 'draft' : w.state };
    });
  /** Hand edits replace the current version (re-rendered after a short pause). */
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const editField = (key: string, patch: Partial<Draft>) => {
    update(key, (w) => {
      const v = w.versions[w.cur];
      // Editing a version that's already in the shop starts a new version instead.
      if (w.liveVid === v.vid) {
        const versions = [...w.versions.slice(0, w.cur + 1), { ...v, ...patch, vid: vid(), note: 'edited by hand' }];
        return { ...w, versions, cur: versions.length - 1 };
      }
      const versions = [...w.versions];
      versions[w.cur] = { ...v, ...patch, note: v.note.includes('edited') ? v.note : `${v.note} · edited` };
      return { ...w, versions };
    });
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => update(key, (w) => {
      const versions = [...w.versions];
      versions[w.cur] = { ...versions[w.cur], vid: w.liveVid === versions[w.cur].vid ? versions[w.cur].vid : vid() };
      return { ...w, versions };
    }), 350);
  };

  const design = async (p = prompt, opts: { count?: number; openFirst?: boolean } = {}) => {
    if (p.trim().length < 3) return;
    setBusy(true);
    const r = await run(() => api<{ engine: Engine; items: Draft[]; note?: string; understood?: string[]; leftover?: string[]; aiError?: string }>('adminAiItems', { prompt: p.trim(), category: slot, rarity, count: opts.count ?? count, collection }));
    setBusy(false);
    if (!r) return;
    setMeta({ engine: r.engine, note: r.aiError ? r.note?.replace(r.aiError, '').trim() : r.note, understood: r.understood, leftover: r.leftover, aiError: r.aiError });
    const fresh: Work[] = r.items.map((d) => ({ key: `w${Date.now().toString(36)}${++seq.current}`, prompt: p.trim(), versions: [{ ...d, vid: vid(), note: 'first design' }], cur: 0, log: [{ who: 'you', text: p.trim() }, { who: 'ai', text: `Designed “${d.name}”.`, note: r.note }], days: 0, state: 'draft' }));
    setWorks((ws) => [...fresh, ...ws]);
    if (opts.openFirst && fresh[0]) setOpen(fresh[0].key);
  };

  /** Tell the AI what to change. */
  const refine = async (w: Work, instruction: string) => {
    const ins = instruction.trim();
    if (ins.length < 2) return false;
    const cur = strip(w.versions[w.cur]);
    update(w.key, (x) => ({ ...x, log: [...x.log, { who: 'you', text: ins }] }));
    const r = await run(() => api<{ engine: Engine; item: Draft; changes: string[]; note?: string }>('adminAiRefine', { draft: cur, instruction: ins }));
    if (!r) {
      update(w.key, (x) => ({ ...x, log: [...x.log, { who: 'ai', text: 'That didn’t go through — try again.' }] }));
      return false;
    }
    setMeta({ engine: r.engine, note: undefined });
    pushVersion(w.key, r.item, ins, { who: 'ai', text: r.changes.length ? 'Done:' : 'No changes.', changes: r.changes, note: r.note });
    return true;
  };

  /** Start over from the same brief (keeps the history). */
  const reroll = async (w: Work) => {
    const cur = w.versions[w.cur];
    update(w.key, (x) => ({ ...x, log: [...x.log, { who: 'you', text: 'Try a completely new design' }] }));
    const r = await run(() => api<{ engine: Engine; items: Draft[]; note?: string }>('adminAiItems', { prompt: w.prompt, category: cur.category, rarity: cur.rarity, count: 1, collection: cur.collection ?? '' }));
    if (!r?.items[0]) return;
    pushVersion(w.key, { ...r.items[0], id: cur.id }, 'new design', { who: 'ai', text: `New design: “${r.items[0].name}”.`, note: r.note });
  };

  const publish = async (w: Work) => {
    const v = w.versions[w.cur];
    update(w.key, (x) => ({ ...x, state: 'publishing', err: undefined }));
    const now = new Date();
    const item = {
      id: v.id,
      name: v.name,
      description: v.description,
      cost: v.cost,
      rarity: v.rarity,
      model: v.model,
      color: v.color,
      accentColor: v.accentColor,
      glowColor: v.glowColor ?? '',
      pattern: v.pattern,
      finish: v.finish,
      palette: v.palette ?? [],
      collection: v.collection ?? '',
      added: now.toISOString().slice(0, 10),
      availableFrom: '',
      availableUntil: w.days > 0 ? new Date(now.getTime() + w.days * 86_400_000).toISOString() : '',
      disabled: false,
      aiPrompt: [w.prompt, ...w.versions.slice(1, w.cur + 1).map((x) => x.note)].join(' → ').slice(0, 300),
    };
    try {
      await api('adminCatalogSave', { item });
      const art = await render(v, v.id, 512);
      await api('adminCatalogImage', { id: v.id, dataUrl: art });
      await userStore.syncCatalog(true);
      const again = !!w.liveVid;
      update(w.key, (x) => ({ ...x, state: 'live', liveVid: v.vid, log: [...x.log, { who: 'ai', text: again ? `Updated in the shop (v${x.cur + 1}).` : `Published v${x.cur + 1} — live in the shop.` }] }));
      toast(`${v.name} ${again ? 'updated in' : 'is live in'} the shop`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'failed';
      update(w.key, (x) => ({ ...x, state: 'error', err: msg }));
      toast(`Couldn’t publish ${v.name}`, 'err');
    }
  };

  const work = works.find((w) => w.key === open) ?? null;
  const unpublished = works.filter((w) => w.state !== 'live' && w.state !== 'publishing');
  return (
    <div className="space-y-4" data-testid="ai-studio">
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--ra-gold)]" /> Describe an item
          </span>
        }
        actions={
          <div className="flex items-center gap-1.5">
            {meta && <Pill color={ENGINE[meta.engine].color}>{ENGINE[meta.engine].label}</Pill>}
            <Btn tone="subtle" busy={checking} onClick={() => void testAi()} data-testid="ai-test">
              Test AI connection
            </Btn>
          </div>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void design();
          }}
          className="space-y-3"
        >
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2} maxLength={400} placeholder="Say exactly what you want, e.g. a black hoodie with gold trim and red flames, chrome, legendary, call it Dragon Fang, 50k coins" className={`${inputCls} h-auto py-2.5 text-[15px]`} data-testid="ai-prompt" />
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
          {(aiCheck || meta?.aiError) && <AiBanner check={aiCheck} error={meta?.aiError} />}
          {meta?.understood && meta.understood.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" data-testid="ai-understood">
              <span className="text-[10px] font-black uppercase tracking-wider text-white/40 mr-1">Built exactly as asked</span>
              {meta.understood.map((u) => (
                <span key={u} className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px] font-bold">
                  <CheckCircle2 className="w-3 h-3" /> {u}
                </span>
              ))}
            </div>
          )}
          {meta?.leftover && meta.leftover.length > 0 && (
            <p className="text-[11px] text-white/45">
              {meta.engine === 'builtin' ? 'Used for the name and the open choices (theme colours, print): ' : 'Style words the AI designed around: '}
              <span className="text-white/70 font-bold">{meta.leftover.join(', ')}</span>
            </p>
          )}
          {meta?.note && <p className="text-[11px] text-amber-300/80">{meta.note}</p>}
          {meta?.engine === 'builtin' && !meta.note && !meta.aiError && <p className="text-[11px] text-white/40">Built-in designer: every colour, print, finish, shape, rarity, price and name you write is built exactly; anything you leave out is filled in from your theme words. Add ANTHROPIC_API_KEY (Claude) in Vercel to also have open choices and descriptions designed by AI.</p>}
        </form>
      </Card>

      {works.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-white/45 mr-auto">Open an item to keep refining it — tell the AI what to change, undo, compare versions — then publish.</p>
          {unpublished.length > 1 && (
            <Btn tone="primary" onClick={() => unpublished.forEach((w) => void publish(w))} data-testid="ai-publish-all">
              <Rocket className="w-4 h-4" /> Publish all {unpublished.length}
            </Btn>
          )}
          <Btn tone="subtle" onClick={() => setWorks((ws) => ws.filter((w) => w.state === 'live'))} title="Remove drafts that aren't in the shop">
            Clear drafts
          </Btn>
        </div>
      )}

      {busy && works.length === 0 && <Spinner />}
      {!busy && loaded && works.length === 0 && (
        <Card>
          <Empty>Describe an item (or tap an idea). You’ll get ready-to-sell drafts rendered with the game’s real 3D models. Open one to keep refining it with the AI until you love it — then publish it to the shop.</Empty>
        </Card>
      )}

      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {works.map((w) => (
          <ItemCard key={w.key} w={w} preview={previews[w.versions[w.cur].vid]} want={want} onOpen={() => setOpen(w.key)} publish={() => void publish(w)} remove={() => setWorks((ws) => ws.filter((x) => x.key !== w.key))} more={() => void design(`${w.prompt}. Variations on "${w.versions[w.cur].name}"`, { count: 3 })} />
        ))}
      </div>

      {work && (
        <Workbench
          w={work}
          previews={previews}
          want={want}
          onClose={() => setOpen(null)}
          refine={refine}
          reroll={reroll}
          publish={publish}
          edit={(patch) => editField(work.key, patch)}
          go={(i) => update(work.key, (x) => ({ ...x, cur: Math.max(0, Math.min(x.versions.length - 1, i)) }))}
          setDays={(d) => update(work.key, (x) => ({ ...x, days: d }))}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------ grid card

function ItemCard({ w, preview, want, onOpen, publish, remove, more }: { w: Work; preview?: string; want: (v: Version) => void; onOpen: () => void; publish: () => void; remove: () => void; more: () => void }) {
  const v = w.versions[w.cur];
  const r = RARITY[v.rarity];
  useEffect(() => want(v), [v, want]);
  const live = w.state === 'live' && w.liveVid === v.vid;
  const changedSinceLive = !!w.liveVid && w.liveVid !== v.vid;
  return (
    <Card pad={false} className="overflow-hidden" >
      <button onClick={onOpen} className="relative block w-full aspect-square text-left" style={{ background: `radial-gradient(circle at 50% 38%, ${r.from}, ${r.to})` }} data-testid="ai-preview" aria-label={`Refine ${v.name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {preview ? <img src={preview} alt={v.name} className="absolute inset-0 w-full h-full object-cover" /> : <span className="absolute inset-0 flex items-center justify-center"><Spinner /></span>}
        <span className="absolute left-2 top-2 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase text-black" style={{ background: r.color }}>
          {r.label}
        </span>
        <span className="absolute right-2 top-2 flex flex-col items-end gap-1">
          {w.liveVid && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500 text-black text-[10px] font-black" data-testid="ai-live">
              <CheckCircle2 className="w-3 h-3" /> {changedSinceLive ? 'LIVE · EDITED' : 'LIVE IN SHOP'}
            </span>
          )}
          {w.versions.length > 1 && <span className="px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-black">v{w.cur + 1} of {w.versions.length}</span>}
        </span>
        <span className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 to-transparent">
          <span className="block font-black text-white text-[15px] truncate" data-testid="ai-name-label">{v.name}</span>
          <span className="block text-[11px] text-white/60">
            {n(v.cost)} RC · {v.pattern} · {v.finish}
          </span>
        </span>
      </button>
      <div className="p-3 flex flex-wrap gap-1.5">
        <Btn tone="primary" onClick={onOpen} data-testid="ai-refine-open">
          <PenLine className="w-3.5 h-3.5" /> Refine
        </Btn>
        {!live && (
          <Btn tone={changedSinceLive ? 'good' : 'ghost'} busy={w.state === 'publishing'} onClick={publish} data-testid="ai-publish">
            <Rocket className="w-3.5 h-3.5" /> {changedSinceLive ? 'Update in shop' : 'Publish'}
          </Btn>
        )}
        <Btn tone="subtle" onClick={more} title="Design 3 variations">
          <Copy className="w-3.5 h-3.5" />
        </Btn>
        {!w.liveVid && (
          <Btn tone="subtle" className="ml-auto" title="Discard" onClick={remove}>
            <Trash2 className="w-3.5 h-3.5" />
          </Btn>
        )}
        {w.err && <p className="w-full text-[11px] text-rose-300">{w.err}</p>}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------------------------ workbench

function Workbench({ w, previews, want, onClose, refine, reroll, publish, edit, go, setDays }: {
  w: Work;
  previews: Record<string, string>;
  want: (v: Version) => void;
  onClose: () => void;
  refine: (w: Work, ins: string) => Promise<boolean>;
  reroll: (w: Work) => Promise<void>;
  publish: (w: Work) => Promise<void>;
  edit: (p: Partial<Draft>) => void;
  go: (i: number) => void;
  setDays: (d: number) => void;
}) {
  const v = w.versions[w.cur];
  const r = RARITY[v.rarity];
  const [lo, hi] = r.price;
  const [text, setText] = useState('');
  const [thinking, setThinking] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const x of w.versions) want(x);
  }, [w.versions, want]);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [w.log.length]);
  const models = SHOP_ITEMS().filter((i) => i.category === v.category && !i.disabled && (!i.model || i.model === i.id));
  const live = w.liveVid === v.vid;
  const send = async (ins: string) => {
    if (thinking) return;
    setThinking(true);
    const ok = await refine(w, ins);
    setThinking(false);
    if (ok) setText('');
  };
  const reroll_ = async () => {
    setThinking(true);
    await reroll(w);
    setThinking(false);
  };

  return (
    <div className="fixed inset-0 z-[55] flex" role="dialog" aria-modal="true" aria-label={`Refine ${v.name}`} data-testid="ai-workbench">
      <button aria-label="Close" className="absolute inset-0 bg-black/75" onClick={onClose} />
      <div className="relative ml-auto w-full max-w-[1100px] h-full bg-[#0c0d13] border-l border-white/10 shadow-2xl flex flex-col">
        <header className="h-14 px-4 flex items-center gap-3 border-b border-white/[0.07]">
          <Sparkles className="w-4 h-4 text-[var(--ra-gold)]" />
          <h2 className="font-black text-white truncate">{v.name}</h2>
          <Pill color={r.color}>{r.label.toUpperCase()}</Pill>
          {w.liveVid && <Pill color="#4ade80">{live ? 'LIVE IN SHOP' : 'LIVE · NOT YET UPDATED'}</Pill>}
          <button onClick={onClose} className="ml-auto w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center text-white/70 hover:bg-white/[0.12]" aria-label="Close workbench">
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto lg:overflow-hidden grid lg:grid-cols-[minmax(0,1fr)_400px]">
          {/* Left: big preview + versions + fields */}
          <div className="lg:overflow-y-auto p-4 space-y-4">
            <div className="relative mx-auto w-full max-w-[460px] aspect-square rounded-2xl overflow-hidden ring-2" style={{ background: `radial-gradient(circle at 50% 38%, ${r.from}, ${r.to})`, ['--tw-ring-color' as string]: r.color } as React.CSSProperties} data-testid="ai-big-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {previews[v.vid] ? <img src={previews[v.vid]} alt={v.name} className="absolute inset-0 w-full h-full object-cover" /> : <span className="absolute inset-0 flex items-center justify-center"><Spinner /></span>}
              {thinking && (
                <span className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center">
                  <span className="px-3 py-1.5 rounded-full bg-black/70 text-xs font-black text-white inline-flex items-center gap-2">
                    <Wand2 className="w-3.5 h-3.5 animate-pulse text-[var(--ra-gold)]" /> Redesigning…
                  </span>
                </span>
              )}
              <span className="absolute left-3 bottom-3 px-2 py-1 rounded-lg bg-black/65 text-[11px] font-black text-white">
                v{w.cur + 1} · {v.note}
              </span>
            </div>

            {/* Versions */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-white/40">
                <History className="w-3.5 h-3.5" /> Versions
                <span className="ml-auto flex gap-1">
                  <Btn className="h-7 px-2" disabled={w.cur === 0} onClick={() => go(w.cur - 1)} title="Undo (previous version)" data-testid="ai-undo">
                    <Undo2 className="w-3.5 h-3.5" />
                  </Btn>
                  <Btn className="h-7 px-2" disabled={w.cur >= w.versions.length - 1} onClick={() => go(w.cur + 1)} title="Redo (next version)" data-testid="ai-redo">
                    <Redo2 className="w-3.5 h-3.5" />
                  </Btn>
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1" data-testid="ai-versions">
                {w.versions.map((x, i) => (
                  <button key={x.vid} onClick={() => go(i)} title={`v${i + 1}: ${x.note}`} className={`relative shrink-0 w-20 rounded-xl overflow-hidden ring-2 transition ${i === w.cur ? 'ring-[var(--ra-gold)]' : 'ring-transparent opacity-70 hover:opacity-100'}`} style={{ background: RARITY[x.rarity].to }} data-testid="ai-version">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {previews[x.vid] ? <img src={previews[x.vid]} alt="" className="w-20 h-20 object-cover" /> : <span className="block w-20 h-20" />}
                    <span className="absolute left-1 top-1 px-1 rounded bg-black/70 text-[9px] font-black text-white">v{i + 1}</span>
                    {w.liveVid === x.vid && <span className="absolute right-1 top-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-black" title="This version is in the shop" />}
                    <span className="block px-1 py-0.5 text-[9px] text-white/70 truncate bg-black/50">{x.note}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Fields */}
            <div className="space-y-2.5">
              <input value={v.name} onChange={(e) => edit({ name: e.target.value.slice(0, 40) })} className={`${inputCls} font-black text-[15px]`} aria-label="Name" data-testid="ai-name" />
              <textarea value={v.description} onChange={(e) => edit({ description: e.target.value.slice(0, 240) })} rows={2} className={`${inputCls} h-auto py-2 text-xs`} aria-label="Description" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <Field label="Rarity">
                  <select value={v.rarity} onChange={(e) => {
                    const nr = e.target.value as Rarity;
                    const [a, b] = RARITY[nr].price;
                    edit({ rarity: nr, cost: Math.round((a + (b - a) * 0.5) / 50) * 50 });
                  }} className={`${selectCls} w-full`}>
                    {RARITY_ORDER.map((x) => (
                      <option key={x} value={x}>
                        {RARITY[x].label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={`Price (${n(lo)}–${n(hi)})`}>
                  <input type="number" step={50} min={lo} max={hi} value={v.cost} onChange={(e) => edit({ cost: Math.max(lo, Math.min(hi, Number(e.target.value) || lo)) })} className={inputCls} />
                </Field>
                <Field label="Shape">
                  <select value={v.model} onChange={(e) => edit({ model: e.target.value })} className={`${selectCls} w-full`}>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Print">
                  <select value={v.pattern} onChange={(e) => edit({ pattern: e.target.value as ItemPattern })} className={`${selectCls} w-full`}>
                    {PATTERNS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Finish">
                  <select value={v.finish} onChange={(e) => edit({ finish: e.target.value as ItemFinish })} className={`${selectCls} w-full`}>
                    {FINISHES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="On sale for">
                  <select value={w.days} onChange={(e) => setDays(Number(e.target.value))} className={`${selectCls} w-full`}>
                    <option value={0}>Always</option>
                    <option value={1}>1 day (limited)</option>
                    <option value={3}>3 days (limited)</option>
                    <option value={7}>7 days (limited)</option>
                    <option value={30}>30 days (limited)</option>
                  </select>
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-white/55">
                {(['color', 'accentColor', 'glowColor'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1.5">
                    <input type="color" value={v[k] ?? '#ffffff'} onChange={(e) => edit({ [k]: e.target.value, ...(k !== 'glowColor' ? { palette: k === 'color' ? [e.target.value, v.accentColor, ...(v.palette?.slice(2) ?? [])] : [v.color, e.target.value, ...(v.palette?.slice(2) ?? [])] } : {}) } as Partial<Draft>)} className="w-8 h-8 rounded-lg bg-transparent border border-white/15 cursor-pointer" />
                    {k === 'color' ? 'Main' : k === 'accentColor' ? 'Accent' : 'Glow'}
                  </label>
                ))}
                <input value={v.collection ?? ''} onChange={(e) => edit({ collection: e.target.value.slice(0, 40) })} placeholder="Collection (optional)" className={`${inputCls} text-xs flex-1 min-w-[140px]`} />
              </div>
              <div className="text-[10px] font-mono text-white/30 truncate">id: {v.id}</div>
            </div>
          </div>

          {/* Right: refine chat */}
          <div className="flex flex-col border-t lg:border-t-0 lg:border-l border-white/[0.07] min-h-[420px] lg:min-h-0">
            <div ref={logRef} className="flex-1 overflow-y-auto p-4 space-y-2.5" data-testid="ai-log">
              {w.log.map((m, i) => (
                <div key={i} className={`flex ${m.who === 'you' ? 'justify-end' : ''}`}>
                  <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-[13px] ${m.who === 'you' ? 'bg-[var(--ra-gold)] text-black font-bold rounded-br-md' : 'bg-white/[0.06] text-white/85 rounded-bl-md'}`}>
                    {m.text}
                    {m.changes && m.changes.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[11.5px] text-white/65">
                        {m.changes.map((c) => (
                          <li key={c}>• {c}</li>
                        ))}
                      </ul>
                    )}
                    {m.note && <p className="mt-1 text-[11px] text-amber-300/80">{m.note}</p>}
                  </div>
                </div>
              ))}
              {thinking && <div className="text-xs text-white/45 inline-flex items-center gap-1.5"><Wand2 className="w-3.5 h-3.5 animate-pulse" /> Working on it…</div>}
            </div>
            <div className="p-3 border-t border-white/[0.07] space-y-2.5">
              <div className="flex flex-wrap gap-1.5" data-testid="ai-tweaks">
                {TWEAKS.map((t) => (
                  <button key={t} disabled={thinking} onClick={() => void send(t)} className="h-7 px-2.5 rounded-full bg-white/[0.05] text-[11px] font-bold text-white/70 hover:bg-white/[0.1] hover:text-white disabled:opacity-40">
                    {t}
                  </button>
                ))}
                <button disabled={thinking} onClick={() => void reroll_()} className="h-7 px-2.5 rounded-full bg-white/[0.05] text-[11px] font-bold text-white/70 hover:bg-white/[0.1] hover:text-white inline-flex items-center gap-1 disabled:opacity-40">
                  <Shuffle className="w-3 h-3" /> Start over
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(text);
                }}
                className="flex gap-2"
              >
                <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Tell the AI what to change… e.g. “darker red with gold trim, add flames, call it Dragon Fang”" className={`${inputCls} flex-1`} data-testid="ai-refine-input" />
                <Btn tone="primary" type="submit" busy={thinking} disabled={text.trim().length < 2} data-testid="ai-refine-send">
                  <Send className="w-3.5 h-3.5" />
                </Btn>
              </form>
              <div className="flex gap-2">
                {live ? (
                  <Btn tone="good" disabled className="flex-1">
                    <CheckCircle2 className="w-4 h-4" /> This version is in the shop
                  </Btn>
                ) : (
                  <Btn tone="primary" className="flex-1 h-11" busy={w.state === 'publishing'} onClick={() => void publish(w)} data-testid="ai-wb-publish">
                    <Rocket className="w-4 h-4" /> {w.liveVid ? `Update shop to v${w.cur + 1}` : `Publish v${w.cur + 1} to the shop`}
                  </Btn>
                )}
              </div>
              {w.err && <p className="text-[11px] text-rose-300">{w.err}</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type AiStatus = { keys: { provider: string; env: string; misfiled: boolean; preview: string }[]; ok: boolean; provider?: string; model?: string; ms?: number; error?: string; fix?: string };
const PROVIDER: Record<string, string> = { claude: 'Claude (Anthropic)', openai: 'OpenAI', gemini: 'Gemini (Google)' };
function AiBanner({ check, error }: { check: AiStatus | null; error?: string }) {
  const ok = check?.ok && !error;
  return (
    <div className={`rounded-xl border p-3 text-xs space-y-1 ${ok ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100' : 'bg-rose-500/10 border-rose-400/30 text-rose-100'}`} data-testid="ai-banner">
      {check && (
        <>
          <p className="font-black">{check.ok ? `✓ AI connected — ${PROVIDER[check.provider ?? ''] ?? check.provider} · ${check.model} · ${check.ms} ms` : `✗ AI not working${check.provider ? ` — ${PROVIDER[check.provider] ?? check.provider}` : ''}`}</p>
          {check.keys.length > 0 && (
            <p className="text-white/60">
              Keys found:{' '}
              {check.keys.map((k) => (
                <span key={k.env} className="mr-2 font-mono">
                  {k.env} ({PROVIDER[k.provider]}){k.misfiled ? ' ⚠ named for a different provider — used for the right one automatically' : ''} {k.preview}
                </span>
              ))}
            </p>
          )}
          {check.fix && <p className="font-bold">{check.fix}</p>}
          {check.error && <p className="font-mono text-[10.5px] opacity-70 break-all">{check.error}</p>}
        </>
      )}
      {!check && error && (
        <p className="font-bold">
          {error} <span className="opacity-70">Tap “Test AI connection” for details.</span>
        </p>
      )}
    </div>
  );
}
