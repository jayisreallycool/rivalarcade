'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { LayoutDashboard, Users, ShieldAlert, ShoppingBag, BarChart3, Coins, Megaphone, ScrollText, Lock, RefreshCw, Activity, ArrowLeft, LogOut, Download, Radio, Sparkles, LineChart } from 'lucide-react';
import { useUserStore, userStore, errorText, ApiError } from '@/lib/user-store';
import { RARITY, RARITY_ORDER, SHOP_ITEMS, findItem } from '@/lib/cosmetics-catalog';
import { RivalArcadeMark } from '@/components/brand/RivalArcadeLogo';
import ItemImage from '@/components/items/ItemImage';
import { SalesAdmin, downloadCsv } from '@/components/admin/CatalogAdmin';
import { api, Btn, Card, ConsoleProvider, Empty, n, Pill, Spinner, Stat } from './ui';
import PlayersPanel from './PlayersPanel';
import ItemsPanel from './ItemsPanel';
import InsightsPanel from './InsightsPanel';
import LivePanel from './LivePanel';
import AiStudioPanel from './AiStudioPanel';
import AnalyticsPanel from './AnalyticsPanel';
import { AuditPanel, BroadcastPanel, EconomyPanel, ModerationPanel, SecurityPanel } from './panels';

type Page = 'dashboard' | 'insights' | 'analytics' | 'live' | 'ai' | 'players' | 'moderation' | 'items' | 'sales' | 'economy' | 'broadcast' | 'audit' | 'security';
type Me = { uid: string; role: 'owner' | 'moderator'; sessionAgeMs: number; sessionLeftMs: number; ip: string | null };

const NAV: { id: Page; label: string; icon: React.ElementType; owner?: boolean; group: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'analytics', label: 'Analytics (Google)', icon: LineChart, group: 'Overview' },
  { id: 'insights', label: 'Insights & errors', icon: Activity, group: 'Overview' },
  { id: 'live', label: 'Live players', icon: Radio, group: 'Community' },
  { id: 'players', label: 'Players', icon: Users, group: 'Community' },
  { id: 'moderation', label: 'Moderation', icon: ShieldAlert, group: 'Community' },
  { id: 'broadcast', label: 'Broadcast', icon: Megaphone, owner: true, group: 'Community' },
  { id: 'ai', label: 'AI item studio', icon: Sparkles, owner: true, group: 'Store' },
  { id: 'items', label: 'Items & pricing', icon: ShoppingBag, group: 'Store' },
  { id: 'sales', label: 'Sales', icon: BarChart3, owner: true, group: 'Store' },
  { id: 'economy', label: 'Economy', icon: Coins, group: 'Store' },
  { id: 'audit', label: 'Audit log', icon: ScrollText, group: 'System' },
  { id: 'security', label: 'Security', icon: Lock, owner: true, group: 'System' },
];

/**
 * Admin console at /admin. A view only: the server decides who can call what (see
 * lib/server/admin-security.ts). Pages are addressed by the URL hash (#items, #players…).
 */
export default function AdminConsole() {
  return (
    <ConsoleProvider>
      <Shell />
    </ConsoleProvider>
  );
}

function Shell() {
  const st = useUserStore();
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState<Page>('dashboard');
  const [openUid, setOpenUid] = useState<string | null>(null);

  const check = useCallback(async () => {
    try {
      setMe(await api<Me>('adminMe'));
      setErr(null);
    } catch (e) {
      setErr(e instanceof ApiError ? e.code : 'network');
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void check();
    const t = setInterval(check, 5 * 60_000);
    return () => clearInterval(t);
  }, [check]);
  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1) as Page;
      if (NAV.some((x) => x.id === h)) setPage(h);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const go = (p: Page) => {
    setPage(p);
    history.replaceState(null, '', `#${p}`);
    window.scrollTo({ top: 0 });
  };
  const openPlayer = (uid: string) => {
    setOpenUid(uid);
    go('players');
  };

  if (err) return <Locked code={err} onRetry={check} />;
  if (!me) return <div className="min-h-[100dvh] bg-[#07080d] flex items-center justify-center"><Spinner /></div>;
  const owner = me.role === 'owner';
  const nav = NAV.filter((x) => owner || !x.owner);
  const current = nav.find((x) => x.id === page) ?? nav[0];
  const groups = [...new Set(nav.map((x) => x.group))];

  return (
    <div className="min-h-[100dvh] bg-[#07080d] text-white" data-testid="admin-console">
      {/* Sidebar (desktop) */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col border-r border-white/[0.06] bg-[#0a0b11]">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-white/[0.06]">
          <RivalArcadeMark size={30} />
          <div>
            <div className="text-[13px] font-black leading-none">RivalArcade</div>
            <div className="text-[10px] font-bold tracking-[0.2em] text-[var(--ra-gold)]">ADMIN</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((g) => (
            <div key={g}>
              <div className="px-2 mb-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-white/30">{g}</div>
              {nav
                .filter((x) => x.group === g)
                .map((x) => (
                  <button key={x.id} onClick={() => go(x.id)} className={`w-full flex items-center gap-2.5 h-9 px-2.5 rounded-xl text-[13px] font-bold transition ${current.id === x.id ? 'bg-white/[0.08] text-white' : 'text-white/55 hover:text-white hover:bg-white/[0.04]'}`} data-testid={`nav-${x.id}`}>
                    <x.icon className={`w-4 h-4 ${current.id === x.id ? 'text-[var(--ra-gold)]' : ''}`} />
                    {x.label}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-white/[0.06] space-y-2">
          <div className="px-2 text-[11px] text-white/45">
            <b className="text-white/80">{st.username}</b> · <Pill color={owner ? '#e9b949' : '#38bdf8'}>{me.role.toUpperCase()}</Pill>
          </div>
          <div className="flex gap-1.5">
            <Link href="/" className="flex-1 h-8 rounded-lg bg-white/[0.05] text-[11px] font-black text-white/70 flex items-center justify-center gap-1 hover:bg-white/[0.09]">
              <ArrowLeft className="w-3 h-3" /> App
            </Link>
            <button onClick={() => userStore.signOut()} className="flex-1 h-8 rounded-lg bg-white/[0.05] text-[11px] font-black text-white/70 flex items-center justify-center gap-1 hover:bg-white/[0.09]">
              <LogOut className="w-3 h-3" /> Sign out
            </button>
          </div>
          <button
            onClick={async () => {
              await fetch('/api/maintenance', { method: 'DELETE' }).catch(() => {});
              window.location.replace('/');
            }}
            title="Forget the under-construction password on this browser (the site stays locked for everyone)"
            className="w-full h-8 rounded-lg bg-amber-400/10 text-[11px] font-black text-amber-200 flex items-center justify-center gap-1 hover:bg-amber-400/20"
            data-testid="relock"
          >
            <Lock className="w-3 h-3" /> Lock this browser
          </button>
        </div>
      </aside>

      <div className="lg:pl-60">
        {/* Top bar */}
        <header className="sticky top-0 z-30 backdrop-blur bg-[#07080d]/85 border-b border-white/[0.06]">
          <div className="h-14 px-4 lg:px-8 flex items-center gap-3">
            <div className="lg:hidden">
              <RivalArcadeMark size={26} />
            </div>
            <h1 className="text-lg font-black tracking-tight">{current.label}</h1>
            <span className="ml-auto hidden sm:flex items-center gap-1.5 text-[11px] text-white/40" title="You’ll be asked to sign in again when this runs out">
              <Lock className="w-3 h-3" /> Session {Math.floor(me.sessionLeftMs / 3_600_000)}h {Math.floor((me.sessionLeftMs % 3_600_000) / 60_000)}m left
            </span>
            <Link href="/" className="lg:hidden h-8 px-3 rounded-lg bg-white/[0.06] text-[11px] font-black text-white/70 flex items-center">
              App
            </Link>
          </div>
          <nav className="lg:hidden flex gap-1.5 overflow-x-auto no-scrollbar px-4 pb-2.5">
            {nav.map((x) => (
              <button key={x.id} onClick={() => go(x.id)} className={`shrink-0 h-8 px-3 rounded-full text-xs font-black flex items-center gap-1.5 ${current.id === x.id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/65'}`}>
                <x.icon className="w-3.5 h-3.5" /> {x.label}
              </button>
            ))}
          </nav>
        </header>

        <main className="px-4 lg:px-8 py-6 max-w-[1200px]">
          {current.id === 'dashboard' && <Dashboard owner={owner} go={go} />}
          {current.id === 'insights' && <InsightsPanel owner={owner} />}
          {current.id === 'live' && <LivePanel onOpenPlayer={openPlayer} />}
          {current.id === 'ai' && <AiStudioPanel />}
          {current.id === 'analytics' && <AnalyticsPanel owner={owner} />}
          {current.id === 'players' && <PlayersPanel owner={owner} openUid={openUid} />}
          {current.id === 'moderation' && <ModerationPanel onOpenPlayer={openPlayer} />}
          {current.id === 'items' && <ItemsPanel owner={owner} />}
          {current.id === 'sales' && <SalesAdmin />}
          {current.id === 'economy' && <EconomyPanel />}
          {current.id === 'broadcast' && <BroadcastPanel />}
          {current.id === 'audit' && <AuditPanel />}
          {current.id === 'security' && <SecurityPanel me={me} />}
        </main>
      </div>
    </div>
  );
}

function Locked({ code, onRetry }: { code: string; onRetry: () => void }) {
  const reauth = code === 'reauth_required';
  return (
    <div className="min-h-[100dvh] bg-[#07080d] flex items-center justify-center p-6" data-testid="admin-locked">
      <div className="max-w-sm w-full rounded-2xl border border-white/10 bg-[#11131b] p-6 text-center space-y-3">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-white/[0.06] flex items-center justify-center">
          <Lock className="w-5 h-5 text-[var(--ra-gold)]" />
        </div>
        <h1 className="text-lg font-black text-white">{reauth ? 'Sign in again' : 'Admin access only'}</h1>
        <p className="text-sm text-white/55">{errorText(new ApiError(code, 403))}</p>
        <div className="flex gap-2 justify-center pt-1">
          {reauth ? (
            <Btn tone="primary" onClick={() => userStore.signOut()}>
              Sign in again
            </Btn>
          ) : (
            <Btn onClick={onRetry}>
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </Btn>
          )}
          <Link href="/" className="h-9 px-3.5 rounded-xl bg-white/[0.06] text-[12.5px] font-black text-white/85 flex items-center">
            Back to app
          </Link>
        </div>
      </div>
    </div>
  );
}

type Overview = {
  players: number; newLast7d: number; dau: number; wau: number; mau: number; competitiveMatches: number; rcEarned: number; rcSpent: number; rcCirculating: number;
  cosmeticsSold: number; openReports: number; onlineNow?: number; bannedPlayers: number; avgRcPerPlayer: number; retentionPct: { d1: number | null; d7: number | null; d30: number | null }; generatedAt: number;
};

function Dashboard({ owner, go }: { owner: boolean; go: (p: Page) => void }) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [top, setTop] = useState<{ itemId: string; count: number; rc: number }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try {
      setOv(await api<Overview>('adminOverview'));
      if (owner) {
        const day = 86_400_000;
        const s = await api<{ totals: { itemId: string; count: number; rc: number }[] }>('adminSales', { from: Date.now() - 30 * day, to: Date.now() + 1 });
        setTop(s.totals.slice(0, 6));
      }
    } catch (e) {
      setErr(errorText(e));
    }
  }, [owner]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
  }, [load]);
  const pct = (v: number | null) => (v == null ? '—' : `${v}%`);
  const live = SHOP_ITEMS().filter((i) => !i.disabled && !i.isUnlockedDefault);
  const maxR = Math.max(1, ...RARITY_ORDER.map((r) => live.filter((i) => i.rarity === r).length));
  const sink = ov && ov.rcEarned ? Math.round((ov.rcSpent / ov.rcEarned) * 100) : null;

  if (err) return <Card><Empty>{err}</Empty></Card>;
  if (!ov) return <Spinner />;
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-white/40">From stored records · {new Date(ov.generatedAt).toLocaleString()}</p>
        <div className="flex gap-2">
          <Btn onClick={() => downloadCsv(`rivalarcade-overview-${new Date(ov.generatedAt).toISOString().slice(0, 10)}.csv`, [{ ...ov, retentionPct: undefined, retentionD1: ov.retentionPct.d1, retentionD7: ov.retentionPct.d7, retentionD30: ov.retentionPct.d30, generatedAt: new Date(ov.generatedAt).toISOString() }])}>
            <Download className="w-3.5 h-3.5" /> CSV
          </Btn>
          <Btn onClick={load}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Btn>
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="admin-metrics">
        <Stat label="Players" value={n(ov.players)} hint={`+${n(ov.newLast7d)} this week`} />
        <button onClick={() => go('live')} className="text-left rounded-2xl hover:ring-1 hover:ring-emerald-400/40 transition" title="Open Live players" data-testid="dash-online">
          <Stat label="Online now · view live ›" value={n(ov.onlineNow ?? 0)} hint={`${n(ov.dau)} today · ${n(ov.wau)} 7d · ${n(ov.mau)} 30d`} tone="good" />
        </button>
        <Stat label="Retention D1 / D7 / D30" value={<span className="text-lg">{pct(ov.retentionPct.d1)} · {pct(ov.retentionPct.d7)} · {pct(ov.retentionPct.d30)}</span>} />
        <Stat label="Competitive matches" value={n(ov.competitiveMatches)} />
        <Stat label="RC in circulation" value={n(ov.rcCirculating)} hint={`${n(ov.avgRcPerPlayer)} earned per player`} />
        <Stat label="RC earned / spent" value={<span className="text-lg">{n(ov.rcEarned)} / {n(ov.rcSpent)}</span>} hint={sink == null ? undefined : `${sink}% of earned coins spent in the shop`} tone={sink != null && sink < 25 ? 'warn' : undefined} />
        <Stat label="Cosmetics sold" value={n(ov.cosmeticsSold)} />
        <button onClick={() => go('moderation')} className="text-left">
          <Stat label="Open reports" value={n(ov.openReports)} hint={`${n(ov.bannedPlayers)} suspended · review →`} tone={ov.openReports > 0 ? 'warn' : 'good'} />
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Shop catalog by rarity" className="lg:col-span-2" actions={<Btn className="h-7 text-[11px]" tone="subtle" onClick={() => go('items')}>Manage →</Btn>}>
          <div className="space-y-2.5 pt-1">
            {RARITY_ORDER.map((r) => {
              const c = live.filter((i) => i.rarity === r).length;
              return (
                <div key={r} className="flex items-center gap-3 text-xs">
                  <span className="w-20 font-black" style={{ color: RARITY[r].color }}>
                    {RARITY[r].label}
                  </span>
                  <div className="flex-1 h-2.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(c / maxR) * 100}%`, background: `linear-gradient(90deg, ${RARITY[r].accent}, ${RARITY[r].color})` }} />
                  </div>
                  <span className="w-8 text-right tabular-nums text-white/80 font-black">{c}</span>
                </div>
              );
            })}
            <p className="pt-1 text-[11px] text-white/35">{live.length} items for sale.</p>
          </div>
        </Card>
        <Card title="Best sellers · 30 days" className="lg:col-span-3" actions={owner ? <Btn className="h-7 text-[11px]" tone="subtle" onClick={() => go('sales')}>Sales →</Btn> : null}>
          {!owner ? (
            <Empty>Sales are visible to owners.</Empty>
          ) : !top ? (
            <Spinner />
          ) : top.length === 0 ? (
            <Empty>No purchases in the last 30 days.</Empty>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              {top.map((t) => {
                const it = findItem(t.itemId);
                return (
                  <div key={t.itemId} className="flex items-center gap-2 rounded-xl bg-white/[0.03] p-2">
                    {it ? <ItemImage item={it} size="sm" badge={false} className="w-10 shrink-0" /> : null}
                    <div className="min-w-0">
                      <div className="text-xs font-black text-white truncate">{it?.name ?? t.itemId}</div>
                      <div className="text-[10.5px] text-white/45 tabular-nums">
                        {n(t.count)} sold · {n(t.rc)} RC
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
