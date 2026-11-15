'use client';

import React, { useEffect, useState } from 'react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import PlayerSheet from '@/components/social/PlayerSheet';
import { RankPill } from '@/components/brand/RankBadge';
import { GAME_IDS, GAME_NAMES, type GameId } from '@/lib/game-types';
import { Loader2, Crown, Users } from 'lucide-react';
import GameRankings from './GameRankings';
import type { AvatarConfig } from '@/lib/avatar-types';

interface Row {
  uid: string;
  username: string;
  avatar: AvatarConfig;
  rating: number;
  tier: string;
  level: number;
  wins: number;
  losses: number;
  matches: number;
  online: boolean;
  place: number;
  value: number;
}

const BOARDS: { id: string; label: string; unit: string; signedIn?: boolean }[] = [
  { id: 'rating', label: 'Season', unit: 'rating' },
  { id: 'weekly', label: 'This week', unit: 'wins' },
  { id: 'monthly', label: 'This month', unit: 'wins' },
  { id: 'friends', label: 'Friends', unit: 'rating', signedIn: true },
  { id: 'wins', label: 'Wins', unit: 'wins' },
  { id: 'streak', label: 'Win streak', unit: 'best streak' },
  { id: 'xp', label: 'XP', unit: 'XP' },
  { id: 'peak', label: 'All-time', unit: 'peak rating' },
];

/** Leaderboards from verified, server-settled results only. Banned players never appear. */
export default function LeaderboardView() {
  const [mode, setMode] = useState<'games' | 'players'>('games');
  return (
    <div className="w-full max-w-3xl mx-auto p-4 pb-0" data-testid="ranks">
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white/[0.04] mb-1" role="tablist">
        {(
          [
            ['games', 'Game rankings'],
            ['players', 'Player boards'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={`h-9 rounded-xl text-sm font-black ${mode === id ? 'bg-white text-black' : 'text-white/60'}`} data-testid={`ranks-${id}`}>
            {label}
          </button>
        ))}
      </div>
      {mode === 'games' ? (
        <div className="pt-3 pb-4">
          <GameRankings />
        </div>
      ) : (
        <div className="-mx-4">
          <PlayerBoards />
        </div>
      )}
    </div>
  );
}

function PlayerBoards() {
  const s = useUserStore();
  const [board, setBoard] = useState('rating');
  const [game, setGame] = useState<GameId | ''>('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const key = game ? `game:${game}` : board;
  const meta = game ? { unit: `${GAME_NAMES[game]} rating` } : BOARDS.find((b) => b.id === board)!;

  useEffect(() => {
    let live = true;
    setRows(null);
    setErr(null);
    (s.guest ? Promise.reject(new Error('sign_in_required')) : userStore.social<{ rows: Row[] }>('board', { board: key }))
      .then((r) => live && setRows(r.rows))
      .catch((e) => live && (setErr(s.guest ? 'Sign in to see live leaderboards.' : errorText(e)), setRows([])));
    return () => {
      live = false;
    };
  }, [key, s.guest]);

  const me = s.session?.uid;
  const podium = (rows ?? []).slice(0, 3);
  const rest = (rows ?? []).slice(3);
  const fmt = (v: number) => (meta.unit.includes('rating') ? v.toLocaleString() : v.toLocaleString());

  return (
    <div className="w-full max-w-3xl mx-auto p-4 space-y-4" data-testid="rankings">
      {/* Board picker */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
        {BOARDS.filter((b) => !b.signedIn || !s.guest).map((b) => (
          <button
            key={b.id}
            onClick={() => {
              setGame('');
              setBoard(b.id);
            }}
            data-testid={`board-${b.id}`}
            aria-pressed={!game && board === b.id}
            className={`h-8 px-3 rounded-full text-xs font-black whitespace-nowrap border ${!game && board === b.id ? 'bg-[var(--ra-gold)] text-black border-transparent' : 'text-white/70 bg-white/[0.04] border-white/10'}`}
          >
            {b.id === 'friends' && <Users className="w-3 h-3 inline mr-1 -mt-0.5" />}
            {b.label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs font-bold text-white/60">
        Game ranking
        <select value={game} onChange={(e) => setGame(e.target.value as GameId | '')} className="flex-1 bg-white/5 border border-white/10 rounded-lg h-8 px-2 text-white" data-testid="board-game">
          <option value="" className="bg-[#16161c]">
            All games
          </option>
          {GAME_IDS.map((g) => (
            <option key={g} value={g} className="bg-[#16161c]">
              {GAME_NAMES[g]}
            </option>
          ))}
        </select>
      </label>

      {rows && rows.length > 0 && (
        <p className="text-xs text-white/55" data-testid="my-place">
          {rows.find((x) => x.uid === me) ? (
            <>
              You’re <b className="ra-gold-text text-sm">#{rows.find((x) => x.uid === me)!.place}</b> on this board.
            </>
          ) : (
            'You’re not on this board yet.'
          )}
        </p>
      )}
      {rows === null ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <Empty text={err ?? (board === 'friends' && !game ? 'Add friends to see how you stack up.' : 'No verified results here yet. Win a match to be first.')} />
      ) : (
        <>
          {/* Podium */}
          <div className="grid grid-cols-3 gap-2 items-end pt-4" data-testid="podium">
            {[1, 0, 2].map((i) => {
              const p = podium[i];
              if (!p) return <div key={i} />;
              const h = i === 0 ? 'pt-6 pb-4' : 'pt-4 pb-3';
              const metal = i === 0 ? '#e9b949' : i === 1 ? '#cfd6e0' : '#c98a52';
              return (
                <button key={p.uid} onClick={() => !s.guest && setOpen(p.uid)} className={`relative rounded-2xl ${h} px-2 text-center ra-panel`} style={{ boxShadow: `inset 0 2px 0 ${metal}` }} data-testid={`podium-${p.place}`}>
                  {i === 0 && <Crown className="absolute -top-4 left-1/2 -translate-x-1/2 w-7 h-7 text-[var(--ra-gold)] fill-[var(--ra-gold)]" />}
                  <div className="mx-auto w-fit">
                    <AvatarView avatar={p.avatar} size={i === 0 ? 64 : 52} />
                  </div>
                  <div className="mt-1 text-sm font-black text-white truncate">{p.username}</div>
                  <div className="flex justify-center">
                    <RankPill tier={p.tier} />
                  </div>
                  <div className="mt-1 text-lg font-black tabular-nums" style={{ color: metal }}>
                    {fmt(p.value)}
                  </div>
                  <div className="text-[10px] text-white/40">{meta.unit}</div>
                </button>
              );
            })}
          </div>

          {rest.length > 0 && (
            <div className="ra-panel rounded-2xl overflow-hidden">
              <div className="grid grid-cols-[2rem_1fr_4.5rem_3.5rem] gap-2 px-3 py-2 text-[10px] font-black tracking-widest text-white/35 border-b border-white/5">
                <span>#</span>
                <span>PLAYER</span>
                <span className="text-right">{meta.unit.toUpperCase().slice(0, 11)}</span>
                <span className="text-right">WIN %</span>
              </div>
              {rest.map((p) => {
                const t = p.wins + p.losses;
                return (
                  <button key={p.uid} onClick={() => !s.guest && setOpen(p.uid)} className={`w-full text-left grid grid-cols-[2rem_1fr_4.5rem_3.5rem] gap-2 items-center px-3 py-2 border-b border-white/[0.04] hover:bg-white/[0.03] ${p.uid === me ? 'bg-[var(--ra-gold)]/10' : ''}`} data-testid="rank-row">
                    <span className="text-sm font-black text-white/50 tabular-nums">{p.place}</span>
                    <span className="flex items-center gap-2 min-w-0">
                      <AvatarView avatar={p.avatar} size={32} />
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-white truncate">
                          {p.username}
                          {p.online && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle" aria-label="online" />}
                        </span>
                        <RankPill tier={p.tier} className="!text-[10px]" />
                      </span>
                    </span>
                    <span className="text-right text-sm font-black text-white tabular-nums">{fmt(p.value)}</span>
                    <span className="text-right text-xs text-white/55 tabular-nums">{t ? `${Math.round((p.wins / t) * 100)}%` : '—'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      {open && <PlayerSheet uid={open} onClose={() => setOpen(null)} />}
      <p className="text-[11px] text-white/35 text-center">RivalRank uses Elo from rated 1v1 results. Ranks reset halfway toward 1200 each quarter. Boards show verified results only.</p>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="py-10 flex flex-col items-center text-center gap-3" data-testid="empty-state">
      <svg width="96" height="72" viewBox="0 0 96 72" aria-hidden>
        <rect x="8" y="34" width="22" height="30" rx="3" fill="#ffffff10" />
        <rect x="37" y="18" width="22" height="46" rx="3" fill="#e9b94933" />
        <rect x="66" y="42" width="22" height="22" rx="3" fill="#ffffff10" />
        <path d="M48 4 l3 6 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1z" fill="#e9b949" />
      </svg>
      <p className="text-sm text-white/55 max-w-xs">{text}</p>
    </div>
  );
}
