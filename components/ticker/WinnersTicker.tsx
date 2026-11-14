'use client';

import React, { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { COSMETICS_CATALOG } from '@/lib/cosmetics-catalog';
import { onOnline, startPresence } from '@/lib/client/presence';

interface Win {
  id: string;
  at: number;
  username: string;
  gameId: GameId;
  type: string;
  players: number;
  score: number;
  prize: number;
  currency: string;
  item: string | null;
}

const prizeText = (w: Win) => {
  const parts: string[] = [];
  if (w.prize > 0) parts.push(w.currency === 'usd' ? `$${(w.prize / 100).toFixed(2)}` : `${w.prize.toLocaleString()} Rival Coins`);
  if (w.item) parts.push(COSMETICS_CATALOG.find((c) => c.id === w.item)?.name ?? 'a prize item');
  return parts.length ? parts.join(' + ') : 'no coin prize (daily cap reached)';
};

/** Red strip under the header: players online now (pinned left) + every win scrolling right to left. */
export default function WinnersTicker() {
  const [rows, setRows] = useState<Win[]>([]);
  const [online, setOnline] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; level: string } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch('/api/announcements')
        .then((r) => (r.ok ? r.json() : { rows: [] }))
        .then((d: { rows?: Win[]; online?: number | null; notice?: { text: string; level: string } | null }) => {
          if (!live) return;
          setNotice(d.notice && typeof d.notice.text === 'string' ? d.notice : null);
          setRows(Array.isArray(d.rows) ? d.rows : []);
          // First paint only; the live heartbeat count below takes over.
          setOnline((cur) => cur ?? (typeof d.online === 'number' ? d.online : null));
        })
        .catch(() => {});
    void load();
    const t = setInterval(load, 30_000);
    // This device counts as online while the app is open; each heartbeat returns the live count.
    const stop = startPresence();
    const off = onOnline((n) => live && n !== null && setOnline(n));
    const vis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', vis);
    return () => {
      live = false;
      clearInterval(t);
      stop();
      off();
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  const showOnline = online !== null && online > 0;
  const noticeBar = notice && (
    <div role="status" data-testid="site-notice" className={`w-full px-3 py-1.5 text-center text-[12.5px] font-black ${notice.level === 'warning' ? 'bg-amber-400 text-black' : 'bg-sky-500/90 text-white'}`}>
      {notice.text}
    </div>
  );
  if (!rows.length && !showOnline) return noticeBar || null;
  const counter = showOnline && (
    <div className="shrink-0 flex items-center gap-1.5 pl-3 pr-2.5 border-r border-red-500/25 bg-red-950/60 z-10 font-black whitespace-nowrap" data-testid="players-online" aria-live="polite">
      <span className="relative flex w-2 h-2" aria-hidden>
        <span className="absolute inline-flex w-full h-full rounded-full bg-red-500 opacity-70 animate-ping motion-reduce:animate-none" />
        <span className="relative inline-flex w-2 h-2 rounded-full bg-red-500" />
      </span>
      <span className="tabular-nums">{online!.toLocaleString()}</span>
      <span>{online === 1 ? 'player online' : 'players online'}</span>
    </div>
  );

  const items = rows.map((w) => (
    <span key={w.id} className="inline-flex items-center gap-1.5 px-6 whitespace-nowrap">
      <Trophy className="w-3.5 h-3.5 shrink-0" aria-hidden />
      <b className="font-black">{w.username}</b>
      <span>won the {w.type}</span>
      <span>in</span>
      <b className="font-black">{GAME_NAMES[w.gameId] ?? w.gameId}</b>
      <span>· score {w.score.toLocaleString()}</span>
      <span>· prize {prizeText(w)}</span>
    </span>
  ));
  // ~6 s per win keeps it readable whatever the length
  const secs = Math.max(20, rows.length * 7);
  return (
    <>
    {noticeBar}
    <div className="flex items-stretch w-full border-b border-red-500/25 bg-red-950/40 py-1.5 text-[12.5px] text-red-500" data-testid="red-strip">
      {counter}
      {rows.length > 0 && (
        <div className="ra-ticker relative flex-1 min-w-0 overflow-hidden" role="marquee" aria-label="Latest winners" data-testid="winners-ticker">
          <div className="ra-ticker-track inline-flex" style={{ animationDuration: `${secs}s` }}>
            <div className="inline-flex shrink-0 min-w-[100vw]">{items}</div>
            <div className="inline-flex shrink-0 min-w-[100vw]" aria-hidden>
              {items}
            </div>
          </div>
        </div>
      )}
      <style>{`
        .ra-ticker-track { animation: ra-ticker linear infinite; will-change: transform; }
        .ra-ticker:hover .ra-ticker-track, .ra-ticker:active .ra-ticker-track { animation-play-state: paused; }
        @keyframes ra-ticker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @media (prefers-reduced-motion: reduce) { .ra-ticker-track { animation-duration: 120s !important; } }
      `}</style>
    </div>
    </>
  );
}
