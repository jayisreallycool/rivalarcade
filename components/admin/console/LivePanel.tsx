'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Pause, Play, MessageSquare, LogOut, Ban, UserRound, Wifi, Globe2, Gamepad2, Clock } from 'lucide-react';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { api, Btn, Card, Empty, inputCls, n, Pill, selectCls, Spinner, Stat, useConsole } from './ui';
import { downloadCsv } from '@/components/admin/CatalogAdmin';

export type LiveRow = {
  sid: string;
  uid: string | null;
  name: string | null;
  level: number | null;
  rating: number | null;
  tier: string | null;
  banned: boolean;
  admin: boolean;
  at: number;
  t0: number;
  country: string | null;
  region: string | null;
  city: string | null;
  ip: string | null;
  dev: string | null;
  where: string | null;
  game: string | null;
  mode: string | null;
  opp: string | null;
  rtt: number | null;
  kickPending: boolean;
};

/** 🇺🇸 from "US". */
export const flag = (cc: string | null) => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '🌐');
const regionName = (() => {
  try {
    const d = new Intl.DisplayNames(['en'], { type: 'region' });
    // Never throws: unknown or odd codes ("??", "XX", "T1") fall back to the code itself.
    return (cc: string | null) => {
      if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return cc && cc !== '??' ? cc : 'Unknown';
      try {
        return d.of(cc.toUpperCase()) ?? cc;
      } catch {
        return cc;
      }
    };
  } catch {
    return (cc: string | null) => cc ?? 'Unknown';
  }
})();
export const countryName = regionName;
export const gameName = (g: string | null) => (g ? (GAME_NAMES[g as GameId] ?? g) : null);
const SCREEN: Record<string, string> = {
  play: 'Home · game library', results: 'Results', cups: 'Leagues · cups', knockout: 'Leagues · knockout', crews: 'Leagues · crews', rankings: 'Leagues · rankings', shop: 'Shop', challenges: 'Challenges', season: 'Season pass',
  profile: 'Profile', friends: 'Friends', wallet: 'Wallet', wardrobe: 'Wardrobe', admin: 'Admin', 'live-room': 'Live room',
};
const MODE: Record<string, string> = { practice: 'Practice / arcade', duel: '1v1', 'live-1v1': 'Live 1v1', tournament: 'Cup', blitz: 'Blitz', streak: 'Streak', arena: 'Arena' };
/** "In Street Clash · Live 1v1 vs Kai" / "Shop". */
export function doing(r: { game: string | null; mode?: string | null; opp?: string | null; where: string | null }) {
  if (r.game) return `${gameName(r.game)}${r.mode ? ` · ${MODE[r.mode] ?? r.mode}` : ''}${r.opp ? ` vs ${r.opp}` : ''}`;
  return r.where ? (SCREEN[r.where] ?? r.where) : '—';
}
export const rttTone = (ms: number | null) => (ms == null ? '#71717a' : ms < 120 ? '#4ade80' : ms < 300 ? '#facc15' : ms < 800 ? '#fb923c' : '#f87171');
const dur = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

/**
 * Admin → Live players: everyone with the app open right now (signed-in and guests), refreshed
 * every 5 s — name, what they're doing (screen / game / mode / live opponent), country and city,
 * connection latency, device, session length — with Message, Kick, Suspend and View actions.
 */
export default function LivePanel({ onOpenPlayer }: { onOpenPlayer: (uid: string) => void }) {
  const { run, ask, toast } = useConsole();
  const [data, setData] = useState<{ rows: LiveRow[]; now: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [q, setQ] = useState('');
  const [game, setGame] = useState('all');
  const [country, setCountry] = useState('all');
  const [who, setWho] = useState<'all' | 'players' | 'guests' | 'playing'>('all');
  const [sort, setSort] = useState<'recent' | 'name' | 'rtt' | 'session' | 'country'>('recent');

  const load = useCallback(async () => {
    try {
      setData(await api<{ rows: LiveRow[]; now: number }>('adminLive'));
    } catch {
      /* keep the last list; the toast would repeat every 5 s */
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
    if (paused) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load, paused]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (t && !`${r.name ?? 'guest'} ${r.uid ?? ''} ${r.sid} ${r.city ?? ''} ${countryName(r.country)} ${doing(r)} ${r.dev ?? ''}`.toLowerCase().includes(t)) return false;
      if (game !== 'all' && (game === 'none' ? !!r.game : r.game !== game)) return false;
      if (country !== 'all' && r.country !== country) return false;
      if (who === 'players' && !r.uid) return false;
      if (who === 'guests' && r.uid) return false;
      if (who === 'playing' && !r.game) return false;
      return true;
    });
    const by: Record<typeof sort, (a: LiveRow, b: LiveRow) => number> = {
      recent: (a, b) => b.at - a.at,
      name: (a, b) => (a.name ?? '~').localeCompare(b.name ?? '~'),
      rtt: (a, b) => (b.rtt ?? -1) - (a.rtt ?? -1),
      session: (a, b) => a.t0 - b.t0,
      country: (a, b) => countryName(a.country).localeCompare(countryName(b.country)),
    };
    return list.sort(by[sort]);
  }, [rows, q, game, country, who, sort]);

  const stats = useMemo(() => {
    const signed = rows.filter((r) => r.uid).length;
    const playing = rows.filter((r) => r.game).length;
    const rtts = rows.map((r) => r.rtt).filter((x): x is number => x != null);
    const avg = rtts.length ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : null;
    const tally = (key: (r: LiveRow) => string | null) => {
      const m = new Map<string, number>();
      for (const r of rows) {
        const k = key(r);
        if (k) m.set(k, (m.get(k) ?? 0) + 1);
      }
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    return { signed, guests: rows.length - signed, playing, avg, byGame: tally((r) => r.game), byCountry: tally((r) => r.country ?? '??') };
  }, [rows]);

  const who_ = (r: LiveRow) => (r.uid ? { uid: r.uid } : { sid: r.sid });
  const label = (r: LiveRow) => r.name ?? `Guest ${r.sid.slice(0, 5)}`;
  const message = async (r: LiveRow) => {
    const a = await ask({ title: `Message ${label(r)}`, body: 'Pops up on their screen within about 30 seconds.', reason: true, reasonLabel: 'Message (they see this)', reasonMax: 200, confirmText: 'Send' });
    if (!a) return;
    const x = await run(() => api<{ sessions: number }>('adminMessage', { ...who_(r), text: a.reason }));
    if (x) toast(`Message sent to ${label(r)}`);
  };
  const kick = async (r: LiveRow) => {
    const a = await ask({ title: `Kick ${label(r)}?`, body: 'Disconnects them within about 30 seconds (any game in progress ends). They can come back — suspend to keep them out.', reason: true, tone: 'danger', confirmText: 'Kick' });
    if (!a) return;
    const x = await run(() => api<{ sessions: number }>('adminKick', { ...who_(r), reason: a.reason }));
    if (x) {
      toast(`Kicking ${label(r)} (${x.sessions} session${x.sessions === 1 ? '' : 's'})`);
      void load();
    }
  };
  const ban = async (r: LiveRow) => {
    if (!r.uid) return;
    const a = await ask({
      title: `Suspend ${label(r)}?`,
      body: 'They are kicked from every device now and can’t play until the suspension ends or you restore them.',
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
    const x = await run(() => api<{ kicked: number }>('adminSetBan', { uid: r.uid, banned: true, reason: a.reason, hours: Number(a.choice) || 0 }));
    if (x) {
      toast(`${label(r)} suspended${x.kicked ? ` and kicked from ${x.kicked} session${x.kicked === 1 ? '' : 's'}` : ''}`);
      void load();
    }
  };

  if (!data) return <Spinner />;
  const now = data.now;
  return (
    <div className="space-y-4" data-testid="live-panel">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <Stat label="Online now" value={n(rows.length)} tone="good" hint={<span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> {paused ? 'paused' : 'live · every 5 s'}</span>} />
        <Stat label="Signed in" value={n(stats.signed)} hint={`${n(stats.guests)} guest${stats.guests === 1 ? '' : 's'}`} />
        <Stat label="In a game" value={n(stats.playing)} hint={rows.length ? `${Math.round((stats.playing / rows.length) * 100)}% of online` : undefined} />
        <Stat label="Avg latency" value={stats.avg == null ? '—' : `${stats.avg} ms`} tone={stats.avg == null ? undefined : stats.avg < 150 ? 'good' : stats.avg < 400 ? 'warn' : 'bad'} hint="heartbeat round trip" />
        <Stat label="Countries" value={n(stats.byCountry.length)} hint={stats.byCountry[0] ? `${flag(stats.byCountry[0][0])} ${countryName(stats.byCountry[0][0])} most` : undefined} />
      </div>

      {(stats.byGame.length > 0 || stats.byCountry.length > 0) && (
        <div className="grid lg:grid-cols-2 gap-3">
          <Card title={<span className="inline-flex items-center gap-1.5"><Gamepad2 className="w-3.5 h-3.5" /> Playing now</span>}>
            <div className="flex flex-wrap gap-1.5">
              {stats.byGame.length === 0 && <span className="text-xs text-white/40">Nobody is in a game.</span>}
              {stats.byGame.map(([g, c]) => (
                <button key={g} onClick={() => setGame(game === g ? 'all' : g)} className={`h-7 px-2.5 rounded-full text-[11px] font-black ${game === g ? 'bg-white text-black' : 'bg-white/[0.06] text-white/75 hover:bg-white/[0.1]'}`}>
                  {gameName(g)} · {c}
                </button>
              ))}
            </div>
          </Card>
          <Card title={<span className="inline-flex items-center gap-1.5"><Globe2 className="w-3.5 h-3.5" /> Where they are</span>}>
            <div className="flex flex-wrap gap-1.5">
              {stats.byCountry.map(([c, k]) => (
                <button key={c} onClick={() => setCountry(country === c ? 'all' : c)} className={`h-7 px-2.5 rounded-full text-[11px] font-black ${country === c ? 'bg-white text-black' : 'bg-white/[0.06] text-white/75 hover:bg-white/[0.1]'}`}>
                  {flag(c)} {countryName(c === '??' ? null : c)} · {k}
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}

      <Card pad={false}>
        <div className="p-3 flex flex-wrap gap-2 items-center border-b border-white/[0.06]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID, city, country, game, device" className={`${inputCls} pl-9`} data-testid="live-q" />
          </div>
          <select value={who} onChange={(e) => setWho(e.target.value as typeof who)} className={selectCls} aria-label="Who">
            <option value="all">Everyone</option>
            <option value="players">Signed-in players</option>
            <option value="guests">Guests</option>
            <option value="playing">In a game</option>
          </select>
          <select value={game} onChange={(e) => setGame(e.target.value)} className={selectCls} aria-label="Game">
            <option value="all">Any game</option>
            <option value="none">Not in a game</option>
            {Object.entries(GAME_NAMES).map(([id, nm]) => (
              <option key={id} value={id}>
                {nm}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={selectCls} aria-label="Sort">
            <option value="recent">Sort: latest heartbeat</option>
            <option value="name">Sort: name</option>
            <option value="rtt">Sort: worst latency</option>
            <option value="session">Sort: longest session</option>
            <option value="country">Sort: country</option>
          </select>
          <Btn onClick={() => setPaused((p) => !p)} data-testid="live-pause">
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />} {paused ? 'Resume' : 'Pause'}
          </Btn>
          <Btn onClick={() => downloadCsv(`rivalarcade-online-${new Date(now).toISOString().slice(0, 16)}.csv`, shown.map((r) => ({ name: r.name ?? 'guest', uid: r.uid ?? '', session: r.sid.slice(0, 10), doing: doing(r), country: r.country ?? '', region: r.region ?? '', city: r.city ?? '', latencyMs: r.rtt ?? '', device: r.dev ?? '', sessionMin: Math.round((now - r.t0) / 60_000), ip: r.ip ?? '' })))}>
            CSV
          </Btn>
        </div>
        {shown.length === 0 ? (
          <Empty>{rows.length ? 'Nobody online matches these filters.' : 'Nobody has the app open right now.'}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[880px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wider text-white/35">
                  <th className="px-3 py-2 font-bold">Player</th>
                  <th className="px-3 py-2 font-bold">Doing</th>
                  <th className="px-3 py-2 font-bold">Location</th>
                  <th className="px-3 py-2 font-bold text-right">Latency</th>
                  <th className="px-3 py-2 font-bold">Device</th>
                  <th className="px-3 py-2 font-bold text-right">Session</th>
                  <th className="px-3 py-2 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.sid} className="border-t border-white/[0.05] hover:bg-white/[0.03] align-middle" data-testid="live-row">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: now - r.at < 40_000 ? '#4ade80' : '#facc15' }} title={`Last heartbeat ${Math.round((now - r.at) / 1000)}s ago`} />
                        <div className="min-w-0">
                          <div className="font-black text-white truncate max-w-[170px]">
                            {label(r)} {r.admin && <Pill color="#e9b949">ADMIN</Pill>} {r.banned && <Pill color="#fb7185">SUSPENDED</Pill>} {r.kickPending && <Pill color="#fb923c">KICKING…</Pill>}
                          </div>
                          <div className="text-[10.5px] text-white/40 truncate max-w-[200px]">{r.uid ? `Lv ${r.level ?? '—'} · ${r.rating ?? '—'} rating${r.tier ? ` · ${r.tier}` : ''}` : 'Not signed in'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={r.game ? 'text-white font-bold' : 'text-white/60'}>{doing(r)}</span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="mr-1">{flag(r.country)}</span>
                      <span className="text-white/80">{r.city ? `${r.city}, ` : ''}{countryName(r.country)}</span>
                      {r.region && <span className="text-white/35"> · {r.region}</span>}
                      {r.ip && <div className="text-[10px] font-mono text-white/30">{r.ip}</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-black" style={{ color: rttTone(r.rtt) }}>
                        <Wifi className="w-3.5 h-3.5" /> {r.rtt == null ? '—' : `${r.rtt} ms`}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-white/60 whitespace-nowrap">{r.dev ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-white/60 whitespace-nowrap">
                      <Clock className="inline w-3 h-3 mr-1 opacity-60" />
                      {dur(now - r.t0)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                      {r.uid && (
                        <Btn tone="subtle" className="h-8 px-2" title="View player" onClick={() => onOpenPlayer(r.uid!)} data-testid="live-view">
                          <UserRound className="w-3.5 h-3.5" />
                        </Btn>
                      )}
                      <Btn tone="subtle" className="h-8 px-2" title="Send a message" onClick={() => message(r)} data-testid="live-msg">
                        <MessageSquare className="w-3.5 h-3.5" />
                      </Btn>
                      {!r.admin && (
                        <Btn tone="danger" className="h-8 px-2" title="Kick" onClick={() => kick(r)} data-testid="live-kick">
                          <LogOut className="w-3.5 h-3.5" />
                        </Btn>
                      )}
                      {r.uid && !r.admin && !r.banned && (
                        <Btn tone="danger" className="h-8 px-2" title="Suspend" onClick={() => ban(r)} data-testid="live-ban">
                          <Ban className="w-3.5 h-3.5" />
                        </Btn>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[11px] text-white/35">
        Location comes from the network (Vercel edge), latency is each app’s heartbeat round trip, IPs are shown with the last part hidden. Kicks and messages land with the player’s next heartbeat (within ~30 s). Every action is saved to the audit log.
      </p>
    </div>
  );
}
