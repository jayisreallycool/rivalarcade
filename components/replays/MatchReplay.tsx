'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Lock, Loader2, BarChart3, X, Hourglass } from 'lucide-react';
import { userStore } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import type { AvatarConfig } from '@/lib/avatar-types';
import { GAME_NAMES, type GameId } from '@/lib/game-types';

type Player = { uid: string; you: boolean; username: string; avatar: AvatarConfig | null; score: number | null; rank: number | null; timeline: number[]; durMs: number; video: { url: string; mime: string } | null };
type Data = { contestId: string; gameId: GameId; kind: 'h2h' | 'arena' | 'cup'; entry: number; recordable: boolean; settled: boolean; players: Player[]; waiting: number };
const COLORS = ['#22d3ee', '#f43f5e', '#fbbf24', '#a78bfa', '#34d399', '#fb923c', '#e879f9', '#60a5fa'];

/** Is this match one that gets recorded? (Player-vs-player: 1v1s and live arenas.) */
export const isRecorded = (m: { mode?: string; kind?: string }) => m.mode === 'duel' || m.mode === 'arena' || m.kind === 'h2h' || m.kind === 'arena';

function stats(tl: number[]) {
  const final = tl[tl.length - 1] ?? 0;
  const secs = Math.max(1, tl.length - 1);
  let burst = 0;
  for (let i = 0; i < tl.length; i++) burst = Math.max(burst, (tl[Math.min(tl.length - 1, i + 10)] ?? 0) - (tl[i] ?? 0));
  // When were half the points on the board?
  const half = tl.findIndex((v) => v >= final / 2);
  return { final, perMin: Math.round((final / secs) * 60), burst, halfAt: half < 0 ? null : half, secs };
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Score-over-time chart for every player in the match (SVG, no chart library). */
function Chart({ players, cursor }: { players: Player[]; cursor: number | null }) {
  const len = Math.max(2, ...players.map((p) => p.timeline.length));
  const max = Math.max(1, ...players.flatMap((p) => p.timeline));
  const W = 320;
  const H = 120;
  const x = (i: number) => (i / (len - 1)) * W;
  const y = (v: number) => H - (v / max) * (H - 8) - 2;
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} className="w-full h-auto" role="img" aria-label="Score over time">
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="rgba(255,255,255,0.06)" />
      ))}
      {players.map((p, k) => {
        if (p.timeline.length < 2) return null;
        const d = p.timeline.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
        const c = p.you ? COLORS[0] : COLORS[(k % (COLORS.length - 1)) + 1];
        return (
          <g key={p.uid}>
            <path d={`${d} L${x(p.timeline.length - 1).toFixed(1)},${H} L0,${H} Z`} fill={c} opacity={0.08} />
            <path d={d} fill="none" stroke={c} strokeWidth={p.you ? 2.5 : 2} strokeLinejoin="round" />
          </g>
        );
      })}
      {cursor !== null && <line x1={x(Math.min(len - 1, cursor))} x2={x(Math.min(len - 1, cursor))} y1={0} y2={H} stroke="#fff" strokeOpacity={0.6} strokeDasharray="3 3" />}
      <text x={0} y={H + 13} fill="rgba(255,255,255,0.4)" fontSize={9}>
        0:00
      </text>
      <text x={W} y={H + 13} fill="rgba(255,255,255,0.4)" fontSize={9} textAnchor="end">
        {mmss(len - 1)}
      </text>
    </svg>
  );
}

/**
 * Triumph-style replay + analytics for a coin match: watch your run (and your rival's once the
 * match has settled), with the score-over-time chart and head-to-head numbers.
 */
export default function MatchReplay({ contestId, saving = false }: { contestId: string; saving?: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [t, setT] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let live = true;
    let tries = 0;
    const load = async () => {
      try {
        const r = await userStore.social<Data>('replays', { contestId });
        if (!live) return;
        setD(r);
        const mine = r.players.find((p) => p.you);
        tries++;
        // Keep checking while my upload finishes, then (slower) until the rival has played.
        if (saving && !mine?.video && tries < 40) setTimeout(load, 3000);
        else if (!r.settled && tries < 150) setTimeout(load, 10_000);
      } catch {
        if (live) setErr(true);
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [contestId, saving]);

  const players = useMemo(() => d?.players ?? [], [d]);
  const current = players.find((p) => p.uid === sel) ?? players.find((p) => p.you) ?? players[0];
  const you = players.find((p) => p.you);
  const rival = players.find((p) => !p.you && (p.rank ?? 99) <= 1) ?? players.find((p) => !p.you);

  // Time in the lead & lead changes (1v1).
  const lead = useMemo(() => {
    if (!you || !rival || you.timeline.length < 2 || rival.timeline.length < 2) return null;
    const n = Math.max(you.timeline.length, rival.timeline.length);
    let ahead = 0;
    let changes = 0;
    let last = 0;
    for (let i = 1; i < n; i++) {
      const a = you.timeline[Math.min(i, you.timeline.length - 1)];
      const b = rival.timeline[Math.min(i, rival.timeline.length - 1)];
      const s = Math.sign(a - b);
      if (s > 0) ahead++;
      if (s && last && s !== last) changes++;
      if (s) last = s;
    }
    return { pct: Math.round((ahead / (n - 1)) * 100), changes };
  }, [you, rival]);

  if (err) return null;
  if (!d)
    return (
      <div className="w-full mt-4 h-24 rounded-2xl bg-white/[0.03] flex items-center justify-center">
        <Loader2 className="w-5 h-5 text-white/30 animate-spin" />
      </div>
    );
  if (!d.recordable) return null;

  const rows: [string, (p: Player) => string][] = [
    ['Final score', (p) => (p.score ?? stats(p.timeline).final).toLocaleString()],
    ['Points / min', (p) => (p.timeline.length > 1 ? stats(p.timeline).perMin.toLocaleString() : '—')],
    ['Best 10 s', (p) => (p.timeline.length > 1 ? `+${stats(p.timeline).burst.toLocaleString()}` : '—')],
    ['Half the points by', (p) => (p.timeline.length > 1 && stats(p.timeline).halfAt !== null ? mmss(stats(p.timeline).halfAt!) : '—')],
    ['Run length', (p) => (p.timeline.length > 1 ? mmss(stats(p.timeline).secs) : '—')],
  ];
  const cols = d.kind === 'h2h' ? [you, rival].filter((p): p is Player => !!p) : players.slice(0, 4);

  return (
    <div className="w-full mt-4 space-y-3 text-left" data-testid="match-replay">
      {/* Replay player */}
      <section className="rounded-2xl overflow-hidden bg-black ring-1 ring-white/10">
        <div className="flex items-center gap-1.5 px-3 py-2 bg-white/[0.04]">
          <Film className="w-4 h-4 text-cyan-300" />
          <span className="text-[11px] font-black tracking-[0.16em] text-white/70">MATCH REPLAY</span>
          <span className="ml-auto text-[10px] text-white/35">{GAME_NAMES[d.gameId]}</span>
        </div>
        <div className="flex gap-1 p-1.5 overflow-x-auto no-scrollbar" role="tablist">
          {players.map((p, k) => (
            <button
              key={p.uid}
              role="tab"
              aria-selected={current?.uid === p.uid}
              onClick={() => {
                setSel(p.uid);
                setT(null);
              }}
              className={`shrink-0 h-9 pl-1 pr-3 rounded-full flex items-center gap-1.5 text-xs font-black ${current?.uid === p.uid ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70'}`}
              data-testid={`replay-tab-${p.you ? 'you' : k}`}
            >
              <span className="w-7 h-7 rounded-full overflow-hidden bg-white/10">{p.avatar && <AvatarView avatar={p.avatar} size={28} />}</span>
              {p.you ? 'You' : p.username}
              {p.score !== null && <span className="opacity-60 tabular-nums">{p.score.toLocaleString()}</span>}
            </button>
          ))}
          {!d.settled && (
            <span className="shrink-0 h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-bold bg-white/[0.04] text-white/45" data-testid="replay-rival-locked">
              <Lock className="w-3.5 h-3.5" /> Rival’s replay unlocks after the match
            </span>
          )}
        </div>
        <div className="relative aspect-[9/16] max-h-[60vh] mx-auto bg-[#07080d] flex items-center justify-center">
          {current?.video ? (
            <video
              key={current.video.url}
              ref={video}
              src={current.video.url}
              controls
              playsInline
              preload="metadata"
              className="absolute inset-0 w-full h-full object-contain"
              onTimeUpdate={(e) => setT(Math.floor((e.target as HTMLVideoElement).currentTime))}
              data-testid="replay-video"
            />
          ) : (
            <div className="text-center px-6" data-testid="replay-pending">
              {current?.you && saving ? (
                <>
                  <Loader2 className="w-7 h-7 mx-auto text-cyan-300 animate-spin" />
                  <p className="mt-2 text-sm font-bold text-white/70">Saving your replay…</p>
                </>
              ) : current?.timeline.length ? (
                <>
                  <Film className="w-7 h-7 mx-auto text-white/25" />
                  <p className="mt-2 text-sm text-white/55">No video for this run{current.you ? ' — this device couldn’t record it' : ''}. The score chart below shows how it went.</p>
                </>
              ) : (
                <>
                  <Hourglass className="w-7 h-7 mx-auto text-white/25" />
                  <p className="mt-2 text-sm text-white/55">{current?.you ? 'Your replay will appear here.' : 'This player’s replay isn’t available.'}</p>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Analytics */}
      <section className="rounded-2xl bg-[#0f1119] ring-1 ring-white/[0.07] p-3" data-testid="match-analytics">
        <div className="flex items-center gap-1.5 mb-2">
          <BarChart3 className="w-4 h-4 text-amber-300" />
          <span className="text-[11px] font-black tracking-[0.16em] text-white/70">MATCH ANALYTICS</span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 mb-1 text-[11px]">
          {players.map((p, k) => (
            <span key={p.uid} className="flex items-center gap-1 text-white/70">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.you ? COLORS[0] : COLORS[(k % (COLORS.length - 1)) + 1] }} />
              {p.you ? 'You' : p.username}
            </span>
          ))}
        </div>
        <Chart players={players} cursor={current?.video ? t : null} />
        {lead && (
          <div className="mt-2 grid grid-cols-2 gap-2 text-center" data-testid="lead-stats">
            <div className="rounded-xl bg-white/[0.04] py-2">
              <div className="text-lg font-black text-white tabular-nums">{lead.pct}%</div>
              <div className="text-[10px] text-white/45 font-bold">of the match in the lead</div>
            </div>
            <div className="rounded-xl bg-white/[0.04] py-2">
              <div className="text-lg font-black text-white tabular-nums">{lead.changes}</div>
              <div className="text-[10px] text-white/45 font-bold">lead changes</div>
            </div>
          </div>
        )}
        <table className="w-full mt-3 text-[12px]">
          <thead>
            <tr className="text-white/40 text-[10px] uppercase tracking-wider">
              <th className="text-left font-bold pb-1" />
              {cols.map((p) => (
                <th key={p.uid} className={`text-right font-black pb-1 ${p.you ? 'text-cyan-300' : 'text-rose-300'}`}>
                  {p.you ? 'You' : p.username.slice(0, 10)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, f]) => (
              <tr key={label} className="border-t border-white/[0.05]">
                <td className="py-1.5 text-white/55">{label}</td>
                {cols.map((p) => (
                  <td key={p.uid} className="py-1.5 text-right font-black tabular-nums text-white">
                    {f(p)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!d.settled && <p className="mt-2 text-[11px] text-white/40">Your rival’s numbers appear when they’ve played.</p>}
      </section>
    </div>
  );
}

/** Full-screen sheet with a match's replay + analytics (from the Results tab). */
export function ReplaySheet({ contestId, title, onClose }: { contestId: string; title: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] bg-[#06070c]/95 backdrop-blur overflow-y-auto" role="dialog" aria-modal="true" aria-label="Match replay" data-testid="replay-sheet">
      <div className="max-w-md mx-auto px-4 pt-[max(env(safe-area-inset-top),14px)] pb-10">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-lg font-black text-white truncate">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white" data-testid="replay-close">
            <X className="w-5 h-5" />
          </button>
        </div>
        <MatchReplay contestId={contestId} />
      </div>
    </div>
  );
}
