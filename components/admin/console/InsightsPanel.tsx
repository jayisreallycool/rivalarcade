'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ExternalLink } from 'lucide-react';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { api, ago, Btn, Card, Empty, n, Pill, Spinner, Stat, useConsole } from './ui';

type Series = { day: string; dau: number; guests: number; c: Record<string, number> };
type ErrorRow = { id: string; msg: string; stack: string; kind: string; where: string; count: number; users: number; first: number; last: number; ua: string; url: string; game: string; release: string };
type Data = { series: Series[]; totals: Record<string, number>; errors: ErrorRow[] };

const gameName = (k: string) => GAME_NAMES[k.replace(/_/g, '-') as GameId] ?? k;
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');

function device(ua: string) {
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other';
  const br = /CriOS|Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /Instagram|FBAN|TikTok/.test(ua) ? 'In-app' : '';
  return `${os}${br ? ' · ' + br : ''}`;
}

/** Bars for one number per day (pure CSS, no chart library). */
function DayBars({ series, value, label, color = 'var(--ra-gold)' }: { series: Series[]; value: (s: Series) => number; label: string; color?: string }) {
  const max = Math.max(1, ...series.map(value));
  return (
    <div>
      <div className="flex items-end gap-[3px] h-32" role="img" aria-label={label}>
        {series.map((s) => {
          const v = value(s);
          return (
            <div key={s.day} className="group relative flex-1 h-full flex items-end">
              <div className="w-full rounded-t-[3px] min-h-[2px]" style={{ height: `${(v / max) * 100}%`, background: color, opacity: v ? 0.9 : 0.2 }} />
              <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/90 px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 group-hover:opacity-100">
                {s.day.slice(5)} · {n(v)}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-white/35 tabular-nums">
        <span>{series[0]?.day.slice(5)}</span>
        <span>{series[series.length - 1]?.day.slice(5)}</span>
      </div>
    </div>
  );
}

export default function InsightsPanel({ owner }: { owner: boolean }) {
  const { run, ask } = useConsole();
  const [days, setDays] = useState(14);
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await run(() => api<Data>('adminInsights', { days }));
    setData(r ?? { series: [], totals: {}, errors: [] });
  }, [days, run]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
  }, [load]);

  if (!data) return <Spinner />;
  const t = data.totals;
  const today = data.series[data.series.length - 1];
  const avgRaw = data.series.length ? data.series.reduce((a, s) => a + s.dau, 0) / data.series.length : 0;
  const avgDau = avgRaw < 10 ? Number(avgRaw.toFixed(1)) : Math.round(avgRaw);
  const games = Object.entries(t)
    .filter(([k]) => k.startsWith('game_start:'))
    .map(([k, v]) => {
      const g = k.slice('game_start:'.length);
      return { g, starts: v, finishes: t[`game_finish:${g}`] ?? 0, quits: t[`game_quit:${g}`] ?? 0 };
    })
    .sort((a, b) => b.starts - a.starts);
  const funnel = [
    ['Opened the app', t.app_open ?? 0],
    ['Started a game', t.game_start ?? 0],
    ['Finished a game', t.game_finish ?? 0],
    ['Created an account', t.signup ?? 0],
    ['Bought an item', t.purchase_item ?? 0],
  ] as const;

  const resolve = async (e: ErrorRow) => {
    const ok = await ask({ title: 'Mark as fixed', body: 'It moves out of the list. If it happens again it comes back with a fresh count.', confirmText: 'Mark fixed' });
    if (ok && (await run(() => api('adminResolveError', { id: e.id }), 'Marked as fixed')) !== undefined) await load();
  };

  return (
    <div className="space-y-4" data-testid="admin-insights">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04]">
          {[7, 14, 30].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 rounded-lg text-xs font-black ${days === d ? 'bg-white text-black' : 'text-white/60'}`}>
              {d} days
            </button>
          ))}
        </div>
        <a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-white/50 hover:text-white">
          Page views &amp; load speed in Vercel <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active today" value={n(today?.dau)} hint={`${n(today?.guests)} guests`} />
        <Stat label={`Avg daily (${days}d)`} value={n(avgDau)} />
        <Stat label="Games finished" value={n(t.game_finish)} hint={`${pct(t.game_finish ?? 0, t.game_start ?? 0)} of starts`} />
        <Stat label="Open errors" value={n(data.errors.length)} tone={data.errors.length ? 'warn' : 'good'} hint={data.errors.length ? (() => { const c = data.errors.reduce((a, e) => a + e.count, 0); return `${n(c)} occurrence${c === 1 ? '' : 's'}`; })() : 'All clear'} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Daily active players">
          <DayBars series={data.series} value={(s) => s.dau} label="Daily active players" />
        </Card>
        <Card title="Games played per day">
          <DayBars series={data.series} value={(s) => s.c.game_start ?? 0} label="Games started per day" color="#22d3ee" />
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Funnel">
          <div className="space-y-2">
            {funnel.map(([label, v], i) => (
              <div key={label}>
                <div className="flex justify-between text-xs">
                  <span className="text-white/70">{label}</span>
                  <span className="font-black tabular-nums text-white">
                    {n(v)} {i > 0 && <span className="text-white/40 font-bold">({pct(v, funnel[0][1])})</span>}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-[var(--ra-gold)]" style={{ width: `${funnel[0][1] ? Math.max(1, (v / funnel[0][1]) * 100) : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Engagement">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {(
              [
                ['Guest sessions', t.guest_start],
                ['Guests who saved', t.guest_saved],
                ['Lucky Spins', t.spin],
                ['Cup entries', t.cup_join],
                ['Quick Matches', t.quick_match_paired],
                ['Friend invites shared', t.invite_share],
                ['Referrals completed', t.referral],
                ['Push turned on', t.push_enabled],
                ['Tutorial finished', t.onboard_done],
                ['Tutorial skipped', t.onboard_skip],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-white/[0.05] pb-1">
                <dt className="text-white/55">{k}</dt>
                <dd className="font-black tabular-nums">{n(v)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card title="Games" pad={false}>
        {games.length === 0 ? (
          <Empty>No games played in this period yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-white/40 text-[10.5px] uppercase tracking-wider">
                <tr>
                  <th className="text-left font-bold px-4 py-2">Game</th>
                  <th className="text-right font-bold px-4 py-2">Started</th>
                  <th className="text-right font-bold px-4 py-2">Finished</th>
                  <th className="text-right font-bold px-4 py-2">Quit early</th>
                  <th className="text-right font-bold px-4 py-2">Crashes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {games.map((g) => (
                  <tr key={g.g}>
                    <td className="px-4 py-2 font-black text-white">{gameName(g.g)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(g.starts)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {n(g.finishes)} <span className="text-white/40">({pct(g.finishes, g.starts)})</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(g.quits)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(data.errors.filter((e) => e.game === g.g).reduce((a, e) => a + e.count, 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Errors & crashes" pad={false}>
        {data.errors.length === 0 ? (
          <Empty>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300" /> No open errors. Crashes from players’ phones and server errors show up here.
            </span>
          </Empty>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {data.errors.map((e) => (
              <div key={e.id} className="p-4" data-testid="admin-error">
                <div className="flex flex-wrap items-start gap-3">
                  <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${e.where === 'server' ? 'text-rose-300' : 'text-amber-300'}`} />
                  <button onClick={() => setOpen(open === e.id ? null : e.id)} className="flex-1 min-w-[220px] text-left">
                    <div className="font-mono text-[12px] text-white break-all">{e.msg}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-white/45">
                      <Pill color={e.where === 'server' ? '#fb7185' : '#fbbf24'}>{e.where === 'server' ? 'SERVER' : e.kind.toUpperCase()}</Pill>
                      <span>
                        {n(e.count)}× · {n(e.users)} reports · last {ago(e.last)} · first {ago(e.first)}
                      </span>
                      {e.game && <span>· {gameName(e.game)}</span>}
                      {e.ua && <span>· {device(e.ua)}</span>}
                      <span>· build {e.release}</span>
                    </div>
                  </button>
                  <ChevronDown className={`w-4 h-4 text-white/40 transition ${open === e.id ? 'rotate-180' : ''}`} />
                  {owner && (
                    <Btn className="h-8" tone="good" onClick={() => resolve(e)}>
                      Mark fixed
                    </Btn>
                  )}
                </div>
                {open === e.id && (
                  <pre className="mt-3 max-h-64 overflow-auto rounded-xl bg-black/40 p-3 text-[10.5px] leading-relaxed text-white/60 whitespace-pre-wrap break-all">
                    {e.url ? `Page: ${e.url}\n` : ''}
                    {e.ua ? `Device: ${e.ua}\n\n` : ''}
                    {e.stack || 'No stack trace'}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
