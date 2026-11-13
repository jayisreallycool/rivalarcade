'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Gift, Coins, Ban, RotateCcw, Flag, EyeOff, Eye, Trash2 } from 'lucide-react';
import { RARITY, SHOP_ITEMS, findItem } from '@/lib/cosmetics-catalog';
import ItemImage from '@/components/items/ItemImage';
import { api, ago, Btn, Card, Drawer, Empty, Field, inputCls, n, Pill, Rec, Spinner, Stat, useConsole, when } from './ui';

type Row = { uid: string; username: string; rating: number; wins: number; losses: number; online: boolean; banned?: boolean; level?: number };

export default function PlayersPanel({ owner, openUid }: { owner: boolean; openUid?: string | null }) {
  const { run } = useConsole();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(openUid ?? null);
  const search = async (term = q) => {
    if (!term.trim()) return;
    const r = await run(() => api<{ rows: Row[] }>('adminSearch', { q: term.trim() }));
    if (r) setRows(r.rows);
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the page's selected player
  useEffect(() => setOpen(openUid ?? null), [openUid]);
  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by username (prefix) or exact player ID" className={`${inputCls} pl-9`} data-testid="admin-q" />
        </div>
        <Btn tone="primary" type="submit">
          Search
        </Btn>
      </form>
      {rows === null ? (
        <Card>
          <Empty>Search for a player to view their account, balance, items and history.</Empty>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <Empty>No players match “{q}”.</Empty>
        </Card>
      ) : (
        <Card pad={false}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-white/35">
                <th className="px-4 py-2 font-bold">Player</th>
                <th className="px-4 py-2 font-bold hidden sm:table-cell">Rating</th>
                <th className="px-4 py-2 font-bold hidden sm:table-cell">Record</th>
                <th className="px-4 py-2 font-bold text-right">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.uid} onClick={() => setOpen(r.uid)} className="border-t border-white/[0.05] hover:bg-white/[0.03] cursor-pointer" data-testid="admin-player-row">
                  <td className="px-4 py-2.5">
                    <div className="font-black text-white">{r.username}</div>
                    <div className="text-[10.5px] text-white/35 font-mono truncate max-w-[180px]">{r.uid}</div>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-white/75 hidden sm:table-cell">{r.rating}</td>
                  <td className="px-4 py-2.5 tabular-nums text-white/60 hidden sm:table-cell">
                    {r.wins}W · {r.losses}L
                  </td>
                  <td className="px-4 py-2.5 text-right">{r.banned ? <Pill color="#fb7185">SUSPENDED</Pill> : r.online ? <Pill color="#4ade80">ONLINE</Pill> : <Pill>OFFLINE</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <PlayerDrawer uid={open} owner={owner} onClose={() => setOpen(null)} onChanged={() => void search()} />
    </div>
  );
}

function PlayerDrawer({ uid, owner, onClose, onChanged }: { uid: string | null; owner: boolean; onClose: () => void; onChanged: () => void }) {
  const { run, ask } = useConsole();
  const [u, setU] = useState<Rec | null>(null);
  const [tab, setTab] = useState<'overview' | 'items' | 'ledger' | 'reports'>('overview');
  const [grant, setGrant] = useState(false);
  const [amt, setAmt] = useState('');
  const load = useCallback(async () => {
    if (!uid) return;
    setU(null);
    const r = await run(() => api<Rec>('adminUser', { uid }));
    if (r) setU(r);
  }, [uid, run]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset and load when another player opens
    setTab('overview');
    void load();
  }, [load]);

  const act = async (fn: string, args: Rec, title: string, ok: string, tone: 'danger' | 'primary' = 'primary', extra: Partial<Parameters<typeof ask>[0]> = {}) => {
    const a = await ask({ title, reason: true, tone, ...extra });
    if (!a) return;
    const r = await run(() => api(fn, { uid, ...args, reason: a.reason, ...(extra.typeToConfirm ? { confirm: extra.typeToConfirm } : {}) }), ok);
    if (r !== undefined) {
      await load();
      onChanged();
    }
  };
  const adjust = async () => {
    const amount = Number(amt);
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000) return;
    setAmt('');
    await act('adminAdjustCoins', { amount }, `${amount > 0 ? 'Add' : 'Remove'} ${n(Math.abs(amount))} RC`, 'Balance adjusted', amount < 0 ? 'danger' : 'primary', Math.abs(amount) > 10_000 ? { typeToConfirm: String(amount), body: 'Large adjustment — type the amount to confirm.' } : {});
  };

  const items = (u?.items as string[] | undefined) ?? [];
  return (
    <Drawer open={!!uid} onClose={onClose} title={u ? String(u.username) : 'Player'} wide>
      {!u ? (
        <Spinner />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {u.banned ? <Pill color="#fb7185">SUSPENDED</Pill> : <Pill color="#4ade80">ACTIVE</Pill>}
            {u.hold ? <Pill color="#fbbf24">LEADERBOARD HOLD</Pill> : null}
            {(u.riskFlags as string[]).map((f) => (
              <Pill key={f} color="#f59e0b">
                {f}
              </Pill>
            ))}
            <span className="ml-auto text-[10.5px] font-mono text-white/35">{String(u.uid)}</span>
          </div>
          {u.banned ? <p className="text-xs text-rose-300">Reason: {String(u.banReason ?? '—')}</p> : null}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label="Balance" value={`${n(u.coins)} RC`} />
            <Stat label="Rank" value={String(u.rank)} hint={`${u.rating} rating`} />
            <Stat label="Record" value={`${u.wins}–${u.losses}`} hint={`${n(u.matches)} matches`} />
            <Stat label="Items" value={n(items.length)} hint={`${u.devices} device(s)`} />
          </div>
          <div className="flex flex-wrap gap-2" data-testid="admin-player-actions">
            {owner && (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void adjust();
                  }}
                  className="flex"
                >
                  <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d-]/g, ''))} inputMode="numeric" placeholder="±RC" aria-label="Rival Coins to add or remove" className="w-24 h-9 rounded-l-xl bg-black/30 border border-white/10 border-r-0 px-2.5 text-sm text-white outline-none focus:border-[var(--ra-gold)]/70" data-testid="admin-amount" />
                  <Btn tone="primary" type="submit" className="rounded-l-none" disabled={!amt || !Number.isInteger(Number(amt)) || Number(amt) === 0}>
                    <Coins className="w-3.5 h-3.5" /> Adjust
                  </Btn>
                </form>
                <Btn onClick={() => setGrant(true)} data-testid="admin-grant">
                  <Gift className="w-3.5 h-3.5" /> Give item
                </Btn>
              </>
            )}
            {u.banned ? (
              <Btn tone="good" onClick={() => act('adminSetBan', { banned: false }, 'Restore this account?', 'Account restored')}>
                <RotateCcw className="w-3.5 h-3.5" /> Restore
              </Btn>
            ) : (
              <Btn tone="danger" onClick={() => act('adminSetBan', { banned: true }, `Suspend ${u.username}?`, 'Account suspended', 'danger')} data-testid="admin-suspend">
                <Ban className="w-3.5 h-3.5" /> Suspend
              </Btn>
            )}
            <Btn onClick={() => act('adminModerate', { action: u.hold ? 'release' : 'hold' }, u.hold ? 'Release to leaderboards?' : 'Hold from leaderboards?', 'Updated')}>
              {u.hold ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />} {u.hold ? 'Release' : 'Hold'}
            </Btn>
            <Btn onClick={() => act('adminModerate', { action: 'flag' }, 'Flag for review?', 'Flagged')}>
              <Flag className="w-3.5 h-3.5" /> Flag
            </Btn>
          </div>

          <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04] w-fit">
            {(['overview', 'items', 'ledger', 'reports'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`h-8 px-3 rounded-lg text-xs font-black capitalize ${tab === t ? 'bg-white text-black' : 'text-white/60'}`}>
                {t}
                {t === 'reports' ? ` (${(u.reports as Rec[]).length})` : ''}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {[
                ['Joined', when(u.createdAt)],
                ['Last seen', u.lastSeen ? `${ago(u.lastSeen)} · ${when(u.lastSeen)}` : '—'],
                ['RC earned (lifetime)', n(u.rcEarned)],
                ['RC spent (lifetime)', n(u.rcSpent)],
                ['Matches', n(u.matches)],
                ['Devices', String(u.devices)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-white/40">{k}</dt>
                  <dd className="text-white/85 font-bold">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {tab === 'items' &&
            (items.length === 0 ? (
              <Empty>Only starter items.</Empty>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {items.map((id) => {
                  const it = findItem(id);
                  return (
                    <div key={id} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-1.5">
                      {it ? <ItemImage item={it} size="sm" badge={false} /> : <div className="aspect-square rounded-lg bg-white/5" />}
                      <div className="mt-1 text-[10.5px] font-bold text-white/80 truncate">{it?.name ?? id}</div>
                      {owner && (
                        <button onClick={() => act('adminRevokeItem', { itemId: id }, `Take back ${it?.name ?? id}?`, 'Item removed', 'danger')} className="mt-1 w-full h-6 rounded-md text-[10px] font-black text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1">
                          <Trash2 className="w-3 h-3" /> Revoke
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          {tab === 'ledger' && (
            <div className="divide-y divide-white/[0.05] text-xs">
              {(u.ledger as Rec[]).map((r, i) => (
                <div key={i} className="flex justify-between gap-3 py-1.5">
                  <span className="text-white/60 truncate">
                    {when(r.at)} · <b className="text-white/80">{String(r.kind)}</b> · {String(r.ref).slice(0, 28)}
                    {r.reason ? ` — ${String(r.reason)}` : ''}
                  </span>
                  <span className={`tabular-nums shrink-0 ${Number(r.amount) > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {Number(r.amount) > 0 ? '+' : ''}
                    {n(r.amount)} → {n(r.balanceAfter)}
                  </span>
                </div>
              ))}
            </div>
          )}
          {tab === 'reports' &&
            ((u.reports as Rec[]).length === 0 ? (
              <Empty>No reports against this player.</Empty>
            ) : (
              <div className="space-y-2 text-xs">
                {(u.reports as Rec[]).map((r) => (
                  <div key={String(r.id)} className="rounded-xl bg-white/[0.03] p-3">
                    <div className="flex justify-between">
                      <b className="text-white">{String(r.reason).replace('_', ' ')}</b>
                      <Pill color={r.status === 'open' ? '#fbbf24' : '#4ade80'}>{String(r.status)}</Pill>
                    </div>
                    <div className="text-white/50 mt-1">
                      {when(r.at)} · by {String(r.reporterName ?? r.reporter)}
                      {r.detail ? ` — “${String(r.detail)}”` : ''}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          <GrantPicker
            open={grant}
            owned={items}
            onClose={() => setGrant(false)}
            onPick={async (id) => {
              setGrant(false);
              await act('adminGrantItem', { itemId: id }, `Give ${findItem(id)?.name ?? id}?`, 'Item sent — the player was notified');
            }}
          />
        </>
      )}
    </Drawer>
  );
}

function GrantPicker({ open, owned, onClose, onPick }: { open: boolean; owned: string[]; onClose: () => void; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const list = useMemo(
    () =>
      SHOP_ITEMS()
        .filter((i) => !i.isUnlockedDefault && !owned.includes(i.id) && (!q || `${i.name} ${i.id} ${i.rarity} ${i.category}`.toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => RARITY[b.rarity].rank - RARITY[a.rarity].rank || a.name.localeCompare(b.name))
        .slice(0, 60),
    [q, owned],
  );
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center p-4">
      <button aria-label="Close" className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative w-full max-w-xl max-h-[80vh] flex flex-col rounded-2xl border border-white/10 bg-[#11131b] p-4 gap-3">
        <Field label="Give an item">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items, rarity or slot" className={inputCls} />
        </Field>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 overflow-y-auto">
          {list.map((i) => (
            <button key={i.id} onClick={() => onPick(i.id)} className="text-left rounded-xl bg-white/[0.03] border border-white/[0.06] p-1.5 hover:border-[var(--ra-gold)]/60" data-testid={`grant-${i.id}`}>
              <ItemImage item={i} size="sm" badge={false} />
              <div className="mt-1 text-[10.5px] font-bold text-white/85 truncate">{i.name}</div>
              <div className="text-[10px] font-black" style={{ color: RARITY[i.rarity].color }}>
                {RARITY[i.rarity].label}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
