'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Download, Percent, Tag, Archive, ArchiveRestore, CheckSquare, Square, ImageUp } from 'lucide-react';
import { RARITY, RARITY_ORDER, SHOP_ITEMS, collectionOf } from '@/lib/cosmetics-catalog';
import { userStore } from '@/lib/user-store';
import ItemImage from '@/components/items/ItemImage';
import { downloadCsv } from '@/components/admin/CatalogAdmin';
import type { CosmeticCategory, CosmeticItem, Rarity } from '@/lib/avatar-types';
import { api, Btn, Card, Drawer, Empty, Field, inputCls, n, Pill, selectCls, Spinner, useConsole } from './ui';

type Row = CosmeticItem & { custom: boolean; edited: boolean; image: number | null; sold: number; disabled?: boolean };
const CATS: CosmeticCategory[] = ['hair', 'shirt', 'pants', 'shoes', 'headwear', 'eyewear', 'back', 'trail', 'pose', 'banner'];
const CAT_LABEL: Record<CosmeticCategory, string> = { hair: 'Hair', shirt: 'Tops', pants: 'Bottoms', shoes: 'Shoes', headwear: 'Headwear', eyewear: 'Eyewear', back: 'Back', trail: 'Trails', pose: 'Poses', banner: 'Banners' };
const toLocal = (iso?: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : '');

async function toWebp(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 512 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.86);
}

/** Where a price sits in its rarity band, 0–100. */
const bandPos = (r: Row) => {
  const [lo, hi] = RARITY[r.rarity].price;
  return Math.round(((r.cost - lo) / Math.max(1, hi - lo)) * 100);
};

export default function ItemsPanel({ owner }: { owner: boolean }) {
  const { run, ask, toast } = useConsole();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CosmeticCategory | 'all'>('all');
  const [rar, setRar] = useState<Rarity | 'all'>('all');
  const [status, setStatus] = useState<'all' | 'live' | 'retired' | 'edited' | 'limited' | 'new'>('all');
  const [sort, setSort] = useState<'rarity' | 'price' | 'sold' | 'name' | 'newest'>('rarity');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const [bulkPct, setBulkPct] = useState('-20');
  const [bulkBand, setBulkBand] = useState('50');
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    const r = await run(() => api<{ rows: Row[] }>('adminCatalog'));
    if (r) setRows(r.rows);
  }, [run]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
  }, [load]);
  const after = async () => {
    await load();
    await userStore.syncCatalog(true);
  };

  const shown = useMemo(() => {
    const list = (rows ?? []).filter((r) => {
      if (q && !`${r.id} ${r.name} ${r.description} ${collectionOf(r) ?? ''}`.toLowerCase().includes(q.toLowerCase())) return false;
      if (cat !== 'all' && r.category !== cat) return false;
      if (rar !== 'all' && r.rarity !== rar) return false;
      if (status === 'live' && r.disabled) return false;
      if (status === 'retired' && !r.disabled) return false;
      if (status === 'edited' && !r.edited) return false;
      if (status === 'limited' && !(r.availableUntil && Date.parse(r.availableUntil) > now)) return false;
      if (status === 'new' && !(r.added && now - Date.parse(r.added) < 30 * 86_400_000)) return false;
      return true;
    });
    const by: Record<typeof sort, (a: Row, b: Row) => number> = {
      rarity: (a, b) => RARITY[b.rarity].rank - RARITY[a.rarity].rank || b.cost - a.cost,
      price: (a, b) => b.cost - a.cost,
      sold: (a, b) => b.sold - a.sold,
      name: (a, b) => a.name.localeCompare(b.name),
      newest: (a, b) => (b.added ?? '').localeCompare(a.added ?? ''),
    };
    return list.sort(by[sort]);
  }, [rows, q, cat, rar, status, sort, now]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(RARITY_ORDER.map((r) => [r, 0])) as Record<Rarity, number>;
    for (const r of rows ?? []) if (!r.disabled) c[r.rarity]++;
    return c;
  }, [rows]);

  const toggle = (id: string) =>
    setSel((s) => {
      const x = new Set(s);
      if (x.has(id)) x.delete(id);
      else x.add(id);
      return x;
    });
  const allShown = shown.length > 0 && shown.every((r) => sel.has(r.id));

  const bulk = async (mode: 'percent' | 'band' | 'retire' | 'restore', value: number, title: string) => {
    const ids = [...sel];
    const a = await ask({ title, body: `${ids.length} item${ids.length === 1 ? '' : 's'}. Prices always stay inside each item’s rarity band.`, reason: true, tone: mode === 'retire' ? 'danger' : 'primary' });
    if (!a) return;
    const r = await run(() => api<{ updated: number }>('adminCatalogBulk', { ids, mode, value, reason: a.reason }));
    if (r) {
      setSel(new Set());
      await after();
      toast(`${r.updated} item${r.updated === 1 ? '' : 's'} updated`);
    }
  };

  const open = (r: Row) =>
    setEdit({ id: r.id, name: r.name, description: r.description, cost: r.cost, rarity: r.rarity, collection: r.collection ?? '', availableFrom: toLocal(r.availableFrom), availableUntil: toLocal(r.availableUntil), added: r.added ?? '', disabled: r.disabled === true, custom: r.custom, _new: false, _row: r });
  const create = () =>
    setEdit({ id: '', name: '', description: '', cost: 1000, rarity: 'common', model: SHOP_ITEMS()[0]?.id ?? '', color: '', collection: '', availableFrom: '', availableUntil: '', added: new Date().toISOString().slice(0, 10), disabled: false, custom: true, _new: true });

  if (!rows) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {RARITY_ORDER.map((r) => (
          <button key={r} onClick={() => setRar(rar === r ? 'all' : r)} className={`rounded-2xl border px-3 py-2 text-left transition ${rar === r ? 'border-white/40 bg-white/[0.06]' : 'border-white/[0.07] bg-[#11131b] hover:bg-white/[0.03]'}`}>
            <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: RARITY[r].color }}>
              {RARITY[r].label}
            </div>
            <div className="text-lg font-black text-white tabular-nums">{counts[r]}</div>
            <div className="text-[10px] text-white/35 tabular-nums">
              {n(RARITY[r].price[0])}–{n(RARITY[r].price[1])}
            </div>
          </button>
        ))}
      </div>

      <Card pad={false}>
        <div className="p-3 flex flex-wrap gap-2 items-center border-b border-white/[0.06]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, id, collection" className={`${inputCls} pl-9`} data-testid="items-q" />
          </div>
          <select value={cat} onChange={(e) => setCat(e.target.value as CosmeticCategory | 'all')} className={selectCls} aria-label="Slot">
            <option value="all">All slots</option>
            {CATS.map((c) => (
              <option key={c} value={c}>
                {CAT_LABEL[c]}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={selectCls} aria-label="Status">
            <option value="all">Any status</option>
            <option value="live">In shop</option>
            <option value="retired">Retired</option>
            <option value="edited">Edited by admin</option>
            <option value="limited">Limited time</option>
            <option value="new">New (30 days)</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={selectCls} aria-label="Sort">
            <option value="rarity">Sort: rarity</option>
            <option value="price">Sort: price</option>
            <option value="sold">Sort: best selling</option>
            <option value="newest">Sort: newest</option>
            <option value="name">Sort: name</option>
          </select>
          {owner && (
            <Btn tone="primary" onClick={create} data-testid="item-new">
              <Plus className="w-4 h-4" /> New item
            </Btn>
          )}
          <Btn onClick={() => downloadCsv('rivalarcade-items.csv', shown.map((r) => ({ id: r.id, name: r.name, category: r.category, rarity: r.rarity, price: r.cost, bandPosition: bandPos(r), sold: r.sold, revenueRc: r.sold * r.cost, retired: !!r.disabled, collection: collectionOf(r) ?? '', added: r.added ?? '' })))}>
            <Download className="w-4 h-4" /> CSV
          </Btn>
        </div>

        {owner && sel.size > 0 && (
          <div className="sticky top-0 z-10 px-3 py-2 flex flex-wrap items-center gap-2 bg-[#1a1d29] border-b border-white/[0.08]" data-testid="bulk-bar">
            <span className="text-xs font-black text-white mr-1">{sel.size} selected</span>
            <span className="flex items-center gap-1">
              <input value={bulkPct} onChange={(e) => setBulkPct(e.target.value)} className="w-16 h-8 rounded-lg bg-black/40 border border-white/10 px-2 text-xs text-white" aria-label="Percent change" />
              <Btn className="h-8" onClick={() => bulk('percent', Number(bulkPct), `Change prices by ${bulkPct}%`)}>
                <Percent className="w-3.5 h-3.5" /> Apply %
              </Btn>
            </span>
            <span className="flex items-center gap-1">
              <input type="range" min={0} max={100} step={5} value={bulkBand} onChange={(e) => setBulkBand(e.target.value)} className="w-24 accent-[var(--ra-gold)]" aria-label="Band position" />
              <Btn className="h-8" onClick={() => bulk('band', Number(bulkBand), `Set prices to ${bulkBand}% of each rarity band`)}>
                <Tag className="w-3.5 h-3.5" /> Band {bulkBand}%
              </Btn>
            </span>
            <Btn className="h-8" tone="danger" onClick={() => bulk('retire', 0, 'Retire from the shop')}>
              <Archive className="w-3.5 h-3.5" /> Retire
            </Btn>
            <Btn className="h-8" tone="good" onClick={() => bulk('restore', 0, 'Return to the shop')}>
              <ArchiveRestore className="w-3.5 h-3.5" /> Restore
            </Btn>
            <Btn className="h-8 ml-auto" tone="subtle" onClick={() => setSel(new Set())}>
              Clear
            </Btn>
          </div>
        )}

        {shown.length === 0 ? (
          <Empty>No items match these filters.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wider text-white/35">
                  {owner && (
                    <th className="pl-3 py-2 w-8">
                      <button aria-label="Select all shown" onClick={() => setSel(allShown ? new Set() : new Set(shown.map((r) => r.id)))} className="text-white/50">
                        {allShown ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                      </button>
                    </th>
                  )}
                  <th className="px-3 py-2 font-bold">Item</th>
                  <th className="px-3 py-2 font-bold">Rarity</th>
                  <th className="px-3 py-2 font-bold text-right">Price</th>
                  <th className="px-3 py-2 font-bold w-28">In band</th>
                  <th className="px-3 py-2 font-bold text-right">Sold</th>
                  <th className="px-3 py-2 font-bold text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={`border-t border-white/[0.05] hover:bg-white/[0.03] ${sel.has(r.id) ? 'bg-[var(--ra-gold)]/[0.06]' : ''}`} data-testid={`admin-item-${r.id}`}>
                    {owner && (
                      <td className="pl-3">
                        <button aria-label={`Select ${r.name}`} onClick={() => toggle(r.id)} className="text-white/50">
                          {sel.has(r.id) ? <CheckSquare className="w-4 h-4 text-[var(--ra-gold)]" /> : <Square className="w-4 h-4" />}
                        </button>
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <button onClick={() => open(r)} className="flex items-center gap-3 text-left">
                        <ItemImage item={r} size="sm" badge={false} className="w-11 shrink-0" />
                        <span className="min-w-0">
                          <span className="block font-black text-white truncate max-w-[220px]">{r.name}</span>
                          <span className="block text-[10.5px] text-white/40">
                            {CAT_LABEL[r.category]} · {r.id}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <Pill color={RARITY[r.rarity].color}>{RARITY[r.rarity].label.toUpperCase()}</Pill>
                    </td>
                    <td className="px-3 py-2 text-right font-black tabular-nums text-white">{r.isUnlockedDefault ? <span className="text-white/40">Starter</span> : n(r.cost)}</td>
                    <td className="px-3 py-2">
                      {!r.isUnlockedDefault && (
                        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" title={`${bandPos(r)}% of the ${RARITY[r.rarity].label} band`}>
                          <div className="h-full rounded-full" style={{ width: `${Math.max(4, Math.min(100, bandPos(r)))}%`, background: bandPos(r) < 0 || bandPos(r) > 100 ? '#fb7185' : RARITY[r.rarity].color }} />
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-white/70">{n(r.sold)}</td>
                    <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                      {r.disabled ? <Pill color="#fb7185">RETIRED</Pill> : <Pill color="#4ade80">LIVE</Pill>}
                      {r.custom ? <Pill color="#a78bfa">ADMIN</Pill> : r.edited ? <Pill color="#fbbf24">EDITED</Pill> : null}
                      {r.availableUntil && Date.parse(r.availableUntil) > now ? <Pill color="#38bdf8">LIMITED</Pill> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ItemEditor owner={owner} edit={edit} setEdit={setEdit} onSaved={after} />
    </div>
  );
}

function ItemEditor({ owner, edit, setEdit, onSaved }: { owner: boolean; edit: Record<string, unknown> | null; setEdit: React.Dispatch<React.SetStateAction<Record<string, unknown> | null>>; onSaved: () => Promise<void> }) {
  const { run, ask } = useConsole();
  const [busy, setBusy] = useState(false);
  const isNew = edit?._new === true;
  const row = edit?._row as Row | undefined;
  const f = (k: string) => ({
    value: String(edit?.[k] ?? ''),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEdit((x) => ({ ...x!, [k]: e.target.value })),
    className: inputCls,
    disabled: !owner,
  });
  const rarity = (edit?.rarity as Rarity) ?? 'common';
  const [lo, hi] = RARITY[rarity].price;
  const cost = Number(edit?.cost ?? 0);
  const outOfBand = !row?.isUnlockedDefault && (cost < lo || cost > hi);
  const base = SHOP_ITEMS().find((i) => i.id === (isNew ? edit?.model : row?.id));
  const preview: CosmeticItem | undefined = base ? { ...base, ...(row ?? {}), name: String(edit?.name || base.name), rarity, cost } : undefined;

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    const rest = Object.fromEntries(Object.entries(edit).filter(([k]) => !k.startsWith('_')));
    const item = { ...rest, availableFrom: edit.availableFrom ? new Date(String(edit.availableFrom)).toISOString() : '', availableUntil: edit.availableUntil ? new Date(String(edit.availableUntil)).toISOString() : '' };
    const r = await run(() => api('adminCatalogSave', { item }), 'Saved — live in the shop within a few minutes');
    setBusy(false);
    if (r !== undefined) {
      setEdit(null);
      await onSaved();
    }
  };
  const upload = async (file: File) => {
    if (!edit?.id) return;
    setBusy(true);
    const r = await run(async () => api('adminCatalogImage', { id: edit.id, dataUrl: await toWebp(file) }), 'Artwork uploaded');
    setBusy(false);
    if (r !== undefined) await onSaved();
  };
  const revert = async () => {
    const a = await ask({ title: edit?.custom ? 'Retire this item?' : 'Reset to built-in defaults?', body: edit?.custom ? 'It leaves the shop; players who own it keep it.' : 'Your price and text changes for this item are removed.', confirmText: edit?.custom ? 'Retire' : 'Reset', tone: 'danger' });
    if (!a) return;
    const r = await run(() => api('adminCatalogRevert', { id: edit!.id }), 'Done');
    if (r !== undefined) {
      setEdit(null);
      await onSaved();
    }
  };

  return (
    <Drawer open={!!edit} onClose={() => setEdit(null)} title={isNew ? 'New item' : String(edit?.name ?? '')} wide>
      {edit && (
        <div className="grid sm:grid-cols-[180px_1fr] gap-5" data-testid="item-form">
          <div className="space-y-2">
            {preview ? <ItemImage item={preview} size="lg" /> : <div className="aspect-square rounded-2xl bg-white/5" />}
            {!isNew && row && (
              <div className="text-[11px] text-white/50 space-y-0.5">
                <div>
                  Sold <b className="text-white/80">{n(row.sold)}</b> · revenue <b className="text-white/80">{n(row.sold * row.cost)} RC</b>
                </div>
                <div>Collection: {collectionOf(row) ?? '—'}</div>
              </div>
            )}
            {!isNew && owner && (
              <label className="flex items-center justify-center gap-1.5 h-9 rounded-xl bg-white/[0.06] text-white/80 text-xs font-black cursor-pointer hover:bg-white/[0.1]">
                <ImageUp className="w-3.5 h-3.5" /> Upload artwork
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              </label>
            )}
          </div>
          <div className="space-y-3">
            {isNew && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="ID" hint="lowercase a–z, 0–9, _">
                  <input {...f('id')} data-testid="item-id" />
                </Field>
                <Field label="Colour override" hint="#rrggbb (optional)">
                  <input {...f('color')} placeholder="#e9b949" />
                </Field>
                <div className="col-span-2">
                  <Field label="3D model (looks like this built-in item)">
                    <select {...f('model')}>
                      {SHOP_ITEMS()
                        .filter((b) => !b.disabled)
                        .map((b) => (
                          <option key={b.id} value={b.id} className="bg-[#16161c]">
                            {CAT_LABEL[b.category]} · {b.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                </div>
              </div>
            )}
            <Field label="Name">
              <input {...f('name')} maxLength={40} data-testid="item-name" />
            </Field>
            <Field label="Description">
              <textarea {...f('description')} rows={2} maxLength={240} className={`${inputCls} h-auto py-2`} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rarity">
                <select {...f('rarity')} data-testid="item-rarity">
                  {RARITY_ORDER.map((r) => (
                    <option key={r} value={r} className="bg-[#16161c]">
                      {RARITY[r].label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Price (RC)" hint={<span className={outOfBand ? 'text-rose-300' : ''}>Band {n(lo)}–{n(hi)}{outOfBand ? ' — outside the band' : ''}</span>}>
                <input {...f('cost')} type="number" min={0} step={50} data-testid="item-cost" />
              </Field>
            </div>
            {owner && !row?.isUnlockedDefault && (
              <div className="flex flex-wrap gap-1.5">
                {[0, 25, 50, 75, 100].map((p) => (
                  <button key={p} type="button" onClick={() => setEdit((x) => ({ ...x!, cost: Math.round((lo + ((hi - lo) * p) / 100) / 50) * 50 }))} className="h-7 px-2.5 rounded-lg bg-white/[0.05] text-[11px] font-black text-white/70 hover:bg-white/[0.1]">
                    {p === 0 ? 'Floor' : p === 100 ? 'Ceiling' : `${p}%`} · {n(Math.round((lo + ((hi - lo) * p) / 100) / 50) * 50)}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="On sale from">
                <input {...f('availableFrom')} type="datetime-local" />
              </Field>
              <Field label="On sale until" hint="Makes it limited-time">
                <input {...f('availableUntil')} type="datetime-local" />
              </Field>
              <Field label="Collection">
                <input {...f('collection')} placeholder="e.g. Winter 2026" />
              </Field>
              <Field label="New-arrival date">
                <input {...f('added')} type="date" />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-white/75">
              <input type="checkbox" disabled={!owner} checked={edit.disabled === true} onChange={(e) => setEdit((x) => ({ ...x!, disabled: e.target.checked }))} className="accent-[var(--ra-gold)]" /> Retired (hidden from the shop; owners keep it)
            </label>
            {owner ? (
              <div className="flex gap-2 pt-2">
                <Btn tone="primary" busy={busy} onClick={save} data-testid="item-save">
                  Save
                </Btn>
                <Btn tone="subtle" onClick={() => setEdit(null)}>
                  Cancel
                </Btn>
                {!isNew && (
                  <Btn tone="danger" className="ml-auto" onClick={revert}>
                    {edit.custom ? 'Retire' : 'Reset to default'}
                  </Btn>
                )}
              </div>
            ) : (
              <p className="text-xs text-white/40">Moderators can view items. Only owners can change them.</p>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
