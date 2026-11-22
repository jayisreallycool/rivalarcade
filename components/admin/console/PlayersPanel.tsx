'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Gift, Coins, Ban, RotateCcw, Flag, EyeOff, Eye, Trash2, MessageSquare, LogOut, Wifi, ChevronLeft, ChevronRight } from 'lucide-react';
import { countryName, doing, flag, rttTone } from './LivePanel';
import { downloadCsv } from '@/components/admin/CatalogAdmin';
import { RARITY, SHOP_ITEMS, findItem } from '@/lib/cosmetics-catalog';
import ItemImage from '@/components/items/ItemImage';
import { api, ago, Btn, Card, Drawer, Empty, Field, inputCls, n, Pill, Rec, selectCls, Spinner, Stat, useConsole, when } from './ui';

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
        <Directory onOpen={setOpen} />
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

  const suspend = async () => {
    const a = await ask({
      title: `Suspend ${String(u?.username)}?`,
      body: 'They are kicked from every device now and can’t play until it ends or you restore them.',
      choices: [
        { label: '1 hour', value: '1' },
        { label: '24 hours', value: '24' },
        { label: '7 days', value: '168' },
        { label: '30 days', value: '720' },
        { label: 'Until restored', value: '0' },
      ],
      choiceLabel: 'Length',
      reason: true,
      tone: 'danger',
      confirmText: 'Suspend',
    });
    if (!a) return;
    const r = await run(() => api('adminSetBan', { uid, banned: true, reason: a.reason, hours: Number(a.choice) || 0 }), 'Account suspended');
    if (r !== undefined) {
      await load();
      onChanged();
    }
  };
  const message = async () => {
    const a = await ask({ title: `Message ${String(u?.username)}`, body: 'Pops up on their screen within about 30 seconds.', reason: true, reasonLabel: 'Message (they see this)', reasonMax: 200, confirmText: 'Send' });
    if (!a) return;
    await run(() => api('adminMessage', { uid, text: a.reason }), 'Message sent');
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
          {u.banned ? (
            <p className="text-xs text-rose-300">
              Reason: {String(u.banReason ?? '—')} · {u.banUntil ? `ends ${when(u.banUntil)}` : 'until restored'}
            </p>
          ) : null}
          {(u.sessions as Rec[]).length > 0 ? (
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 space-y-1.5" data-testid="player-online">
              {(u.sessions as Rec[]).map((x) => (
                <div key={String(x.sid)} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <Pill color="#4ade80">ONLINE</Pill>
                  <b className="text-white">{doing(x as Parameters<typeof doing>[0])}</b>
                  <span className="text-white/60">
                    {flag(x.country as string | null)} {x.city ? `${String(x.city)}, ` : ''}
                    {countryName(x.country as string | null)}
                  </span>
                  <span className="font-black inline-flex items-center gap-1" style={{ color: rttTone(x.rtt as number | null) }}>
                    <Wifi className="w-3 h-3" />
                    {x.rtt == null ? '—' : `${String(x.rtt)} ms`}
                  </span>
                  <span className="text-white/45">{String(x.dev ?? '')}</span>
                </div>
              ))}
            </div>
          ) : u.seen ? (
            <p className="text-xs text-white/45">
              Last seen from {flag((u.seen as Rec).country as string | null)} {(u.seen as Rec).city ? `${String((u.seen as Rec).city)}, ` : ''}
              {countryName((u.seen as Rec).country as string | null)} · {String((u.seen as Rec).dev ?? '')}
            </p>
          ) : null}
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
            {(u.sessions as Rec[]).length > 0 && (
              <>
                <Btn onClick={message} data-testid="admin-message">
                  <MessageSquare className="w-3.5 h-3.5" /> Message
                </Btn>
                {!u.isAdmin && (
                  <Btn tone="danger" onClick={() => act('adminKick', {}, `Kick ${u.username}?`, 'Kicking — lands within ~30 s', 'danger', { body: 'Disconnects every open session within about 30 seconds.' })} data-testid="admin-kick">
                    <LogOut className="w-3.5 h-3.5" /> Kick
                  </Btn>
                )}
              </>
            )}
            {u.banned ? (
              <Btn tone="good" onClick={() => act('adminSetBan', { banned: false }, 'Restore this account?', 'Account restored')}>
                <RotateCcw className="w-3.5 h-3.5" /> Restore
              </Btn>
            ) : (
              !u.isAdmin && (
                <Btn tone="danger" onClick={suspend} data-testid="admin-suspend">
                  <Ban className="w-3.5 h-3.5" /> Suspend
                </Btn>
              )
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

type DirRow = { uid: string; username: string; level: number; rating: number; tier: string; wins: number; losses: number; matches: number; lastSeen: number | null; createdAt: number | null; banned: boolean; hold: boolean; country: string | null; region: string | null; city: string | null; dev: string | null; online: boolean; game: string | null; where: string | null; rtt: number | null };

/** Every registered player, 50 a page: name, level, rating, record, country, online status and what they're doing. */
function Directory({ onOpen }: { onOpen: (uid: string) => void }) {
  const { run } = useConsole();
  const [sort, setSort] = useState<'active' | 'newest' | 'rating' | 'matches' | 'level'>('active');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: DirRow[]; total: number; size: number } | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    let dead = false;
    void run(() => api<{ rows: DirRow[]; total: number; size: number }>('adminPlayers', { sort, page })).then((r) => {
      if (!dead && r) setData(r);
    });
    return () => {
      dead = true;
    };
  }, [sort, page, run]);
  const rows = (data?.rows ?? []).filter((r) => !filter || `${r.username} ${r.uid} ${countryName(r.country)} ${r.city ?? ''}`.toLowerCase().includes(filter.toLowerCase()));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  return (
    <Card
      pad={false}
      title={`All players${data ? ` · ${n(data.total)}` : ''}`}
      actions={
        <>
          <select value={sort} onChange={(e) => (setSort(e.target.value as typeof sort), setPage(0))} className={selectCls} aria-label="Sort players">
            <option value="active">Last active</option>
            <option value="newest">Newest</option>
            <option value="rating">Top rated</option>
            <option value="level">Highest level</option>
            <option value="matches">Most matches</option>
          </select>
          <Btn onClick={() => downloadCsv(`rivalarcade-players-p${page + 1}.csv`, rows.map((r) => ({ username: r.username, uid: r.uid, level: r.level, rating: r.rating, wins: r.wins, losses: r.losses, matches: r.matches, country: r.country ?? '', city: r.city ?? '', device: r.dev ?? '', online: r.online, lastSeen: r.lastSeen ? new Date(r.lastSeen).toISOString() : '', joined: r.createdAt ? new Date(r.createdAt).toISOString() : '', suspended: r.banned })))}>
            CSV
          </Btn>
        </>
      }
    >
      <div className="px-4 pb-3">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter this page (name, country, city)" className={inputCls} />
      </div>
      {!data ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Empty>No players here yet.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]" data-testid="player-directory">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-white/35">
                <th className="px-4 py-2 font-bold">Player</th>
                <th className="px-3 py-2 font-bold">Country</th>
                <th className="px-3 py-2 font-bold text-right">Level</th>
                <th className="px-3 py-2 font-bold text-right">Rating</th>
                <th className="px-3 py-2 font-bold text-right">Record</th>
                <th className="px-3 py-2 font-bold">Last active</th>
                <th className="px-4 py-2 font-bold text-right">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.uid} onClick={() => onOpen(r.uid)} className="border-t border-white/[0.05] hover:bg-white/[0.03] cursor-pointer" data-testid="dir-row">
                  <td className="px-4 py-2">
                    <div className="font-black text-white">{r.username}</div>
                    <div className="text-[10.5px] text-white/35 font-mono truncate max-w-[180px]">{r.uid}</div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-white/75">
                    {flag(r.country)} {r.country ? countryName(r.country) : <span className="text-white/35">—</span>}
                    {r.city && <div className="text-[10.5px] text-white/35">{r.city}</div>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-white/75">{r.level}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-white/75">{r.rating}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-white/60">
                    {r.wins}W · {r.losses}L
                  </td>
                  <td className="px-3 py-2 text-white/55 whitespace-nowrap">{r.online ? <span className="text-emerald-300 font-bold">{doing(r)}</span> : ago(r.lastSeen)}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    {r.banned ? <Pill color="#fb7185">SUSPENDED</Pill> : r.online ? <Pill color="#4ade80">ONLINE{r.rtt != null ? ` · ${r.rtt}ms` : ''}</Pill> : <Pill>OFFLINE</Pill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.06] text-xs text-white/50">
        <span>
          Page {page + 1} of {pages}
        </span>
        <span className="flex gap-1.5">
          <Btn className="h-8" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </Btn>
          <Btn className="h-8" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            Next <ChevronRight className="w-3.5 h-3.5" />
          </Btn>
        </span>
      </div>
    </Card>
  );
}
