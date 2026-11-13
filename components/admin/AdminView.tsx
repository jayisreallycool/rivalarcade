'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { userStore, errorText } from '@/lib/user-store';
import { Loader2, RefreshCw, Search, ShieldAlert, ScrollText, Users, Flag, ShoppingBag, BarChart3, Download, ExternalLink } from 'lucide-react';
import CatalogAdmin, { SalesAdmin, downloadCsv } from '@/components/admin/CatalogAdmin';

type Overview = {
  players: number;
  newLast7d: number;
  dau: number;
  wau: number;
  mau: number;
  competitiveMatches: number;
  rcEarned: number;
  rcSpent: number;
  rcCirculating: number;
  cosmeticsSold: number;
  openReports: number;
  bannedPlayers: number;
  avgRcPerPlayer: number;
  retentionPct: { d1: number | null; d7: number | null; d30: number | null };
  generatedAt: number;
};
type Rec = Record<string, unknown>;

/**
 * Admin back office. The server checks the admin role (ADMIN_UIDS) on every call; this screen is
 * only a view. Every suspension, restore, report resolution and coin adjustment is audit-logged.
 */
export default function AdminView() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [tab, setTab] = useState<'players' | 'flags' | 'reports' | 'items' | 'sales' | 'audit'>('players');
  const [err, setErr] = useState<string | null>(null);
  const loadOv = useCallback(async () => {
    try {
      setOv(await userStore.social<Overview>('adminOverview'));
    } catch (e) {
      setErr(errorText(e));
    }
  }, []);
  useEffect(() => {
    void loadOv();
  }, [loadOv]);

  const n = (v: number) => v.toLocaleString();
  return (
    <div className="w-full max-w-4xl mx-auto px-4 pb-10 space-y-5" data-testid="admin">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-black text-white flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-[var(--ra-gold)]" /> Admin
        </h2>
        <span className="flex gap-2">
          {ov && (
            <button onClick={() => downloadCsv(`rivalarcade-overview-${new Date(ov.generatedAt).toISOString().slice(0, 10)}.csv`, [{ ...ov, retentionPct: undefined, retentionD1: ov.retentionPct.d1, retentionD7: ov.retentionPct.d7, retentionD30: ov.retentionPct.d30, generatedAt: new Date(ov.generatedAt).toISOString() }])} className="h-9 px-3 rounded-full bg-white/[0.06] text-white/80 text-xs font-black flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          )}
          <button onClick={loadOv} className="h-9 px-3 rounded-full bg-white/[0.06] text-white/80 text-xs font-black flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </span>
      </div>
      <Link href="/admin" className="flex items-center justify-between gap-3 rounded-2xl p-4 bg-gradient-to-r from-[#2a2110] to-[#16161c] border border-[var(--ra-gold)]/30 hover:border-[var(--ra-gold)]/60" data-testid="open-admin-console">
        <span>
          <span className="block text-sm font-black text-white">Open the Admin Console</span>
          <span className="block text-xs text-white/55">Full-screen dashboard: players, items & pricing, bulk sales, broadcasts, audit and security.</span>
        </span>
        <ExternalLink className="w-5 h-5 text-[var(--ra-gold)] shrink-0" />
      </Link>
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!ov ? (
        !err && <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" data-testid="admin-metrics">
          {[
            ['Players', n(ov.players)],
            ['New (7 days)', n(ov.newLast7d)],
            ['Active today', n(ov.dau)],
            ['Active 7d / 30d', `${n(ov.wau)} / ${n(ov.mau)}`],
            ['Competitive matches', n(ov.competitiveMatches)],
            ['Cosmetics sold', n(ov.cosmeticsSold)],
            ['RC earned / spent', `${n(ov.rcEarned)} / ${n(ov.rcSpent)}`],
            ['RC in circulation', n(ov.rcCirculating)],
            ['Avg RC earned / player', n(ov.avgRcPerPlayer)],
            ['Returned D1 / D7 / D30', [ov.retentionPct.d1, ov.retentionPct.d7, ov.retentionPct.d30].map((x) => (x == null ? '—' : `${x}%`)).join(' / ')],
            ['Open reports', n(ov.openReports)],
            ['Suspended', n(ov.bannedPlayers)],
          ].map(([k, v]) => (
            <div key={k} className="ra-panel rounded-xl p-3">
              <div className="text-[10px] font-black tracking-wider text-white/45 uppercase">{k}</div>
              <div className="mt-1 text-lg font-black text-white tabular-nums">{v}</div>
            </div>
          ))}
          <p className="col-span-full text-[10px] text-white/35">
            From stored records at {new Date(ov.generatedAt).toLocaleString()}. Active = seen in the app in that window. Returned Dn = share of players who signed up at least n days ago and were seen again n+ days later.
          </p>
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
        {(
          [
            ['players', 'Players', <Users key="u" className="w-3.5 h-3.5" />],
            ['flags', 'Flagged', <Flag key="f" className="w-3.5 h-3.5" />],
            ['items', 'Items', <ShoppingBag key="i" className="w-3.5 h-3.5" />],
            ['sales', 'Sales', <BarChart3 key="s" className="w-3.5 h-3.5" />],
            ['reports', 'Reports', <ShieldAlert key="r" className="w-3.5 h-3.5" />],
            ['audit', 'Audit log', <ScrollText key="a" className="w-3.5 h-3.5" />],
          ] as const
        ).map(([id, label, icon]) => (
          <button key={id} onClick={() => setTab(id)} className={`h-9 px-3 rounded-full text-xs font-black flex items-center gap-1.5 ${tab === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70'}`} data-testid={`admin-${id}`}>
            {icon} {label}
          </button>
        ))}
      </div>
      {tab === 'players' && <Players onChange={loadOv} />}
      {tab === 'flags' && <Flagged />}
      {tab === 'items' && <CatalogAdmin />}
      {tab === 'sales' && <SalesAdmin />}
      {tab === 'reports' && <Reports onChange={loadOv} />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function Players({ onChange }: { onChange: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Rec[]>([]);
  const [user, setUser] = useState<Rec | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const search = async () => {
    try {
      setRows((await userStore.social<{ rows: Rec[] }>('adminSearch', { q })).rows);
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const open = async (uid: string) => setUser(await userStore.social<Rec>('adminUser', { uid }));
  const act = async (fn: string, args: Rec, done: string) => {
    const reason = window.prompt('Reason (saved to the audit log):');
    if (!reason) return;
    try {
      await userStore.social(fn, { ...args, reason });
      setMsg(done);
      await open(String(args.uid));
      onChange();
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        className="ra-panel rounded-xl flex items-center gap-2 px-3"
      >
        <Search className="w-4 h-4 text-white/40" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Username or player ID" className="flex-1 bg-transparent h-10 text-sm text-white outline-none" data-testid="admin-q" />
      </form>
      {msg && <p className="text-xs text-amber-300">{msg}</p>}
      {rows.map((r) => (
        <button key={String(r.uid)} onClick={() => open(String(r.uid))} className="w-full ra-panel rounded-xl p-3 text-left flex justify-between text-sm">
          <span className="font-black text-white">{String(r.username)}</span>
          <span className="text-white/45">{r.banned ? 'SUSPENDED' : `${r.rating} · ${r.wins}W`}</span>
        </button>
      ))}
      {user && (
        <div className="ra-panel rounded-xl p-4 space-y-2 text-sm" data-testid="admin-user">
          <div className="flex justify-between">
            <span className="font-black text-white">{String(user.username)}</span>
            <span className="text-white/45 text-xs">{String(user.uid)}</span>
          </div>
          <div className="grid grid-cols-2 gap-1 text-xs text-white/70">
            <span>Joined {new Date(Number(user.createdAt)).toLocaleDateString()}</span>
            <span>Last seen {user.lastSeen ? new Date(Number(user.lastSeen)).toLocaleString() : '—'}</span>
            <span>
              {String(user.rank)} · {String(user.rating)}
            </span>
            <span>
              {String(user.wins)}W / {String(user.losses)}L / {String(user.matches)} matches
            </span>
            <span>{Number(user.coins).toLocaleString()} RC</span>
            <span>
              Earned {Number(user.rcEarned ?? 0).toLocaleString()} · spent {Number(user.rcSpent ?? 0).toLocaleString()}
            </span>
            <span>Devices {String(user.devices)}</span>
            <span>Flags: {(user.riskFlags as string[]).join(', ') || 'none'}</span>
          </div>
          {user.banned ? <p className="text-rose-300 text-xs">Suspended: {String(user.banReason ?? '')}</p> : null}
          <div className="flex flex-wrap gap-2 pt-1">
            {user.banned ? (
              <button onClick={() => act('adminSetBan', { uid: user.uid, banned: false }, 'Account restored')} className="h-9 px-3 rounded-full bg-emerald-500/20 text-emerald-200 text-xs font-black">
                Restore
              </button>
            ) : (
              <button onClick={() => act('adminSetBan', { uid: user.uid, banned: true }, 'Account suspended')} className="h-9 px-3 rounded-full bg-rose-500/20 text-rose-200 text-xs font-black" data-testid="admin-suspend">
                Suspend
              </button>
            )}
            <button
              onClick={() => {
                const amount = Number(window.prompt('RC adjustment (negative to remove, max ±100,000):') ?? '');
                if (Number.isInteger(amount) && amount !== 0) void act('adminAdjustCoins', { uid: user.uid, amount }, 'Balance adjusted');
              }}
              className="h-9 px-3 rounded-full bg-white/[0.06] text-white/80 text-xs font-black"
            >
              Adjust RC
            </button>
          </div>
          <div className="text-[11px] font-black text-white/45 pt-2">REPORTS AGAINST ({(user.reports as Rec[]).length})</div>
          {(user.reports as Rec[]).map((r) => (
            <div key={String(r.id)} className="text-xs text-white/70">
              {new Date(Number(r.at)).toLocaleDateString()} · {String(r.reason)} by {String(r.reporterName)} · {String(r.status)}
            </div>
          ))}
          <div className="text-[11px] font-black text-white/45 pt-2">RECENT TRANSACTIONS</div>
          {(user.ledger as Rec[]).map((r, i) => (
            <div key={i} className="flex justify-between text-xs text-white/70">
              <span>
                {new Date(Number(r.at)).toLocaleString()} · {String(r.kind)} · {String(r.ref).slice(0, 28)}
              </span>
              <span className="tabular-nums">
                {Number(r.amount) > 0 ? '+' : ''}
                {String(r.amount)} → {String(r.balanceAfter)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Reports({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [rows, setRows] = useState<Rec[] | null>(null);
  const load = useCallback(async () => setRows((await userStore.social<{ rows: Rec[] }>('adminReports', { status })).rows), [status]);
  useEffect(() => {
    void load();
  }, [load]);
  const resolve = async (id: string) => {
    const resolution = window.prompt('Resolution note (saved to the audit log):');
    if (!resolution) return;
    await userStore.social('adminResolveReport', { id, resolution });
    await load();
    onChange();
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-2 text-xs font-black">
        {(['open', 'resolved'] as const).map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`h-8 px-3 rounded-full ${status === s ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70'}`}>
            {s === 'open' ? 'Open' : 'Resolved'}
          </button>
        ))}
      </div>
      {rows === null ? <Loader2 className="w-5 h-5 text-white/40 animate-spin" /> : rows.length === 0 ? <p className="text-sm text-white/45">No {status} reports.</p> : null}
      {rows?.map((r) => (
        <div key={String(r.id)} className="ra-panel rounded-xl p-3 text-sm" data-testid="admin-report">
          <div className="flex justify-between">
            <span className="font-black text-white">
              {String(r.targetName)} · {String(r.reason).replace('_', ' ')}
            </span>
            <span className="text-xs text-white/40">{new Date(Number(r.at)).toLocaleString()}</span>
          </div>
          <div className="text-xs text-white/55">
            Reported by {String(r.reporterName)}
            {r.detail ? ` — “${String(r.detail)}”` : ''}
          </div>
          {status === 'open' ? (
            <button onClick={() => resolve(String(r.id))} className="mt-2 h-8 px-3 rounded-full bg-white/[0.08] text-white text-xs font-black">
              Resolve
            </button>
          ) : (
            <div className="mt-1 text-xs text-emerald-300">Resolved: {String(r.resolution)}</div>
          )}
        </div>
      ))}
    </div>
  );
}

const FLAG_TEXT: Record<string, string> = {
  pair_farming: 'Many matches vs the same opponent in a day',
  repeat_rejects: 'Several rejected runs in a day',
  rapid_rating: 'Unusually fast rating climb',
  shared_device: 'Shares a device with another account',
  manual: 'Flagged by a moderator',
};

/** Accounts flagged by the automated integrity checks or by a moderator. */
function Flagged() {
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => setRows((await userStore.social<{ rows: Rec[] }>('adminSuspicious')).rows), []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (uid: string, action: string) => {
    const reason = window.prompt('Note (saved to the audit log):');
    if (!reason) return;
    try {
      await userStore.social('adminModerate', { uid, action, reason });
      await load();
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  if (!rows) return <Loader2 className="w-5 h-5 text-white/40 animate-spin" />;
  return (
    <div className="space-y-2" data-testid="admin-flagged">
      {msg && <p className="text-xs text-amber-300">{msg}</p>}
      {rows.length === 0 && <p className="text-sm text-white/45">No flagged accounts.</p>}
      {rows.map((r) => (
        <div key={String(r.uid)} className="ra-panel rounded-xl p-3 text-sm">
          <div className="flex justify-between">
            <span className="font-black text-white">
              {String(r.username)} {r.hold ? <span className="text-[10px] text-amber-300">· ON HOLD</span> : null} {r.banned ? <span className="text-[10px] text-rose-300">· SUSPENDED</span> : null}
            </span>
            <span className="text-xs text-white/45 tabular-nums">
              {String(r.rating)} · {String(r.wins)}W/{String(r.losses)}L
            </span>
          </div>
          <ul className="mt-1 text-xs text-white/60 list-disc pl-4">
            {(r.riskFlags as string[]).map((f) => (
              <li key={f}>{FLAG_TEXT[f] ?? (f.startsWith('run:') ? `Run rejected by anti-cheat (${f.slice(4)})` : f)}</li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={() => act(String(r.uid), r.hold ? 'release' : 'hold')} className="h-8 px-3 rounded-full bg-white/[0.08] text-white text-xs font-black">
              {r.hold ? 'Release to leaderboards' : 'Hold from leaderboards'}
            </button>
            <button onClick={() => act(String(r.uid), 'clear')} className="h-8 px-3 rounded-full bg-emerald-500/15 text-emerald-200 text-xs font-black">
              Clear flags
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<Rec[] | null>(null);
  useEffect(() => {
    void userStore.social<{ rows: Rec[] }>('adminAudit').then((r) => setRows(r.rows));
  }, []);
  if (!rows) return <Loader2 className="w-5 h-5 text-white/40 animate-spin" />;
  if (!rows.length) return <p className="text-sm text-white/45">No admin actions yet.</p>;
  return (
    <div className="ra-panel rounded-xl divide-y divide-white/5">
      {rows.map((r) => (
        <div key={String(r.id)} className="px-3 py-2 text-xs text-white/70 flex justify-between gap-2">
          <span>
            <b className="text-white">{String(r.action)}</b> on {String(r.target).slice(0, 10)} — {JSON.stringify(r.detail).slice(0, 80)}
          </span>
          <span className="text-white/40 shrink-0">{new Date(Number(r.at)).toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}
