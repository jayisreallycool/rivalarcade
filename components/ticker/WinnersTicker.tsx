'use client';

import React, { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { COSMETICS_CATALOG } from '@/lib/cosmetics-catalog';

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

/** Red winners ticker scrolling right to left: every win with player, game type, game, score and prize. */
export default function WinnersTicker() {
  const [rows, setRows] = useState<Win[]>([]);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch('/api/announcements')
        .then((r) => (r.ok ? r.json() : { rows: [] }))
        .then((d: { rows?: Win[] }) => live && setRows(Array.isArray(d.rows) ? d.rows : []))
        .catch(() => {});
    void load();
    const t = setInterval(load, 30_000);
    const vis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', vis);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  if (!rows.length) return null;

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
    <div className="ra-ticker relative w-full overflow-hidden border-b border-red-500/25 bg-red-950/40 py-1.5 text-[12.5px] text-red-500" role="marquee" aria-label="Latest winners" data-testid="winners-ticker">
      <div className="ra-ticker-track inline-flex" style={{ animationDuration: `${secs}s` }}>
        <div className="inline-flex shrink-0 min-w-[100vw]">{items}</div>
        <div className="inline-flex shrink-0 min-w-[100vw]" aria-hidden>
          {items}
        </div>
      </div>
      <style>{`
        .ra-ticker-track { animation: ra-ticker linear infinite; will-change: transform; }
        .ra-ticker:hover .ra-ticker-track, .ra-ticker:active .ra-ticker-track { animation-play-state: paused; }
        @keyframes ra-ticker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @media (prefers-reduced-motion: reduce) { .ra-ticker-track { animation-duration: 120s !important; } }
      `}</style>
    </div>
  );
}
