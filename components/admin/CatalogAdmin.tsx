'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { userStore, errorText } from '@/lib/user-store';
import { RARITY, RARITY_ORDER, SHOP_ITEMS } from '@/lib/cosmetics-catalog';
import ItemImage from '@/components/items/ItemImage';
import type { CosmeticItem, Rarity } from '@/lib/avatar-types';
import { Loader2, Plus, Search, Download } from 'lucide-react';

type Row = CosmeticItem & { custom: boolean; edited: boolean; image: number | null; sold: number; disabled?: boolean };
const toLocal = (iso?: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : '');

/** Download rows as a CSV file. */
export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Shrink an uploaded image to 512px WebP so it fits the asset store. */
async function toWebp(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 512 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.86);
}

export default function CatalogAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows((await userStore.social<{ rows: Row[] }>('adminCatalog')).rows);
    } catch (e) {
      setMsg(errorText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const builtIns = useMemo(() => SHOP_ITEMS().filter((i) => !i.disabled), []);
  const shown = (rows ?? []).filter((r) => !q || `${r.id} ${r.name}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => RARITY[b.rarity].rank - RARITY[a.rarity].rank || a.name.localeCompare(b.name));

  const open = (r: Row) => {
    setIsNew(false);
    setMsg(null);
    setEdit({ id: r.id, name: r.name, description: r.description, cost: r.cost, rarity: r.rarity, collection: r.collection ?? '', availableFrom: toLocal(r.availableFrom), availableUntil: toLocal(r.availableUntil), added: r.added ?? '', disabled: r.disabled === true, custom: r.custom });
  };
  const create = () => {
    setIsNew(true);
    setMsg(null);
    setEdit({ id: '', name: '', description: '', cost: 1000, rarity: 'common', model: builtIns[0]?.id ?? '', color: '', collection: '', availableFrom: '', availableUntil: '', added: new Date().toISOString().slice(0, 10), disabled: false, custom: true });
  };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const item = { ...edit, availableFrom: edit.availableFrom ? new Date(String(edit.availableFrom)).toISOString() : '', availableUntil: edit.availableUntil ? new Date(String(edit.availableUntil)).toISOString() : '' };
      await userStore.social('adminCatalogSave', { item });
      setMsg('Saved — live in the shop within a few minutes');
      setEdit(null);
      await load();
      await userStore.syncCatalog(true);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (file: File) => {
    if (!edit?.id) return setMsg('Save the item first, then add artwork.');
    setBusy(true);
    try {
      await userStore.social('adminCatalogImage', { id: edit.id, dataUrl: await toWebp(file) });
      setMsg('Artwork uploaded');
      await load();
      await userStore.syncCatalog(true);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const revert = async () => {
    if (!edit?.id || !window.confirm(edit.custom ? 'Retire this item from the shop? Owners keep it.' : 'Restore this item to its built-in defaults?')) return;
    try {
      await userStore.social('adminCatalogRevert', { id: edit.id });
      setEdit(null);
      await load();
      await userStore.syncCatalog(true);
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  const f = (k: string) => ({
    value: String(edit?.[k] ?? ''),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEdit((x) => ({ ...x!, [k]: e.target.value })),
    className: 'w-full bg-white/5 border border-white/10 rounded-lg h-9 px-2 text-sm text-white',
  });
  const band = RARITY[(edit?.rarity as Rarity) ?? 'common'].price;

  return (
    <div className="space-y-3" data-testid="admin-items">
      <div className="flex gap-2">
        <label className="flex-1 ra-panel rounded-xl flex items-center gap-2 px-3">
          <Search className="w-4 h-4 text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" className="flex-1 bg-transparent h-10 text-sm text-white outline-none" />
        </label>
        <button onClick={create} className="h-10 px-3 rounded-xl ra-gold-btn text-xs font-black flex items-center gap-1" data-testid="item-new">
          <Plus className="w-4 h-4" /> New item
        </button>
        <button onClick={() => rows && downloadCsv('rivalarcade-items.csv', rows.map((r) => ({ id: r.id, name: r.name, category: r.category, rarity: r.rarity, price: r.cost, sold: r.sold, disabled: !!r.disabled, custom: r.custom })))} className="h-10 px-3 rounded-xl bg-white/[0.06] text-white/80 text-xs font-black flex items-center gap-1">
          <Download className="w-4 h-4" /> CSV
        </button>
      </div>
      {msg && <p className="text-xs text-amber-300">{msg}</p>}

      {edit && (
        <div className="ra-panel rounded-2xl p-4 space-y-2 text-xs" data-testid="item-form">
          <div className="text-sm font-black text-white">{isNew ? 'New item' : `Edit ${String(edit.id)}`}</div>
          {isNew && (
            <>
              <label className="block text-white/55">
                ID (lowercase, a–z 0–9 _)
                <input {...f('id')} data-testid="item-id" />
              </label>
              <label className="block text-white/55">
                3D model (uses this built-in item’s look)
                <select {...f('model')}>
                  {builtIns.map((b) => (
                    <option key={b.id} value={b.id} className="bg-[#16161c]">
                      {b.category} · {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-white/55">
                Colour override (#rrggbb, optional)
                <input {...f('color')} placeholder="#e9b949" />
              </label>
            </>
          )}
          <label className="block text-white/55">
            Name
            <input {...f('name')} data-testid="item-name" />
          </label>
          <label className="block text-white/55">
            Description
            <textarea {...f('description')} className="w-full bg-white/5 border border-white/10 rounded-lg p-2 text-sm text-white" rows={2} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-white/55">
              Rarity
              <select {...f('rarity')} data-testid="item-rarity">
                {RARITY_ORDER.map((r) => (
                  <option key={r} value={r} className="bg-[#16161c]">
                    {RARITY[r].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-white/55">
              Price (RC) · band {band[0].toLocaleString()}–{band[1].toLocaleString()}
              <input {...f('cost')} type="number" min={0} data-testid="item-cost" />
            </label>
            <label className="block text-white/55">
              On sale from (optional)
              <input {...f('availableFrom')} type="datetime-local" />
            </label>
            <label className="block text-white/55">
              On sale until (limited edition)
              <input {...f('availableUntil')} type="datetime-local" />
            </label>
            <label className="block text-white/55">
              Collection
              <input {...f('collection')} placeholder="e.g. Winter 2026" />
            </label>
            <label className="block text-white/55">
              New-arrival date
              <input {...f('added')} type="date" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-white/70">
            <input type="checkbox" checked={edit.disabled === true} onChange={(e) => setEdit((x) => ({ ...x!, disabled: e.target.checked }))} /> Retired (hidden from the shop; owners keep it)
          </label>
          {!isNew && (
            <label className="block text-white/55">
              Artwork (PNG/JPEG/WebP — resized to 512px)
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} className="block mt-1 text-white/70" />
            </label>
          )}
          <div className="flex gap-2 pt-1">
            <button onClick={save} disabled={busy} className="h-9 px-4 rounded-full ra-gold-btn font-black" data-testid="item-save">
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => setEdit(null)} className="h-9 px-4 rounded-full bg-white/[0.06] text-white/70 font-black">
              Cancel
            </button>
            {!isNew && (
              <button onClick={revert} className="ml-auto h-9 px-4 rounded-full bg-rose-500/15 text-rose-200 font-black">
                {edit.custom ? 'Retire' : 'Reset to default'}
              </button>
            )}
          </div>
        </div>
      )}

      {!rows ? (
        <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {shown.map((r) => (
            <button key={r.id} onClick={() => open(r)} className="ra-panel rounded-xl p-2 flex items-center gap-3 text-left" data-testid={`admin-item-${r.id}`}>
              <ItemImage item={r} size="sm" badge={false} className="w-12 shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-black text-white truncate">{r.name}</span>
                <span className="block text-[11px] text-white/50">
                  <span style={{ color: RARITY[r.rarity].color }}>{RARITY[r.rarity].label}</span> · {r.cost.toLocaleString()} RC · {r.sold} sold
                </span>
                <span className="block text-[10px] text-white/35">
                  {r.category}
                  {r.custom ? ' · admin item' : ''}
                  {r.edited && !r.custom ? ' · edited' : ''}
                  {r.disabled ? ' · RETIRED' : ''}
                  {r.availableUntil ? ` · until ${new Date(r.availableUntil).toLocaleDateString()}` : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Purchases in a date range with totals and CSV export. */
export function SalesAdmin() {
  const day = 86_400_000;
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * day).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<{ rows: Record<string, unknown>[]; totals: { itemId: string; count: number; rc: number }[]; count: number; rc: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await userStore.social('adminSales', { from: Date.parse(`${from}T00:00:00Z`), to: Date.parse(`${to}T00:00:00Z`) + day }));
    } catch (e) {
      setMsg(errorText(e));
    }
  }, [from, to, day]);
  useEffect(() => {
    void load();
  }, [load]);
  const max = Math.max(1, ...(data?.totals ?? []).map((t) => t.rc));
  return (
    <div className="space-y-3" data-testid="admin-sales">
      <div className="flex flex-wrap items-end gap-2 text-xs text-white/55">
        <label>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="block bg-white/5 border border-white/10 rounded-lg h-9 px-2 text-white" />
        </label>
        <label>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="block bg-white/5 border border-white/10 rounded-lg h-9 px-2 text-white" />
        </label>
        <button onClick={() => data && downloadCsv(`rivalarcade-sales-${from}-to-${to}.csv`, data.rows.map((r) => ({ at: new Date(Number(r.at)).toISOString(), itemId: r.itemId, price: r.price, rarity: r.rarity, uid: r.uid })))} className="h-9 px-3 rounded-full bg-white/[0.06] text-white/80 font-black flex items-center gap-1">
          <Download className="w-3.5 h-3.5" /> CSV
        </button>
      </div>
      {msg && <p className="text-xs text-amber-300">{msg}</p>}
      {!data ? (
        <Loader2 className="w-5 h-5 text-white/40 animate-spin" />
      ) : (
        <>
          <p className="text-sm text-white">
            <b>{data.count.toLocaleString()}</b> purchases · <b>{data.rc.toLocaleString()} RC</b> spent
          </p>
          {data.totals.length === 0 && <p className="text-sm text-white/45">No purchases in this range.</p>}
          <div className="space-y-1">
            {data.totals.slice(0, 25).map((t) => (
              <div key={t.itemId} className="text-xs">
                <div className="flex justify-between text-white/75">
                  <span>{SHOP_ITEMS().find((i) => i.id === t.itemId)?.name ?? t.itemId}</span>
                  <span className="tabular-nums">
                    {t.count} · {t.rc.toLocaleString()} RC
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                  <div className="h-full bg-[var(--ra-gold)]" style={{ width: `${(t.rc / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
