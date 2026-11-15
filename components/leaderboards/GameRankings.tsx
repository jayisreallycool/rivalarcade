'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Crown, Loader2, ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { GAME_IDS, GAME_NAMES, type GameId } from '@/lib/game-types';
import AvatarView from '@/components/avatar/AvatarView';
import { RankPill } from '@/components/brand/RankBadge';
import PlayerSheet from '@/components/social/PlayerSheet';
import GameArt from '@/components/games/GameArt';
import type { AvatarConfig } from '@/lib/avatar-types';

type Top = { uid: string; username: string; avatar: AvatarConfig; tier: string; place: number; score: number; online?: boolean; level?: number };
type Ranking = { gameId: GameId; page: number; pageSize: number; total: number; rows: Top[]; hasMore: boolean; me: { place: number; score: number } | null };
const METAL = ['#e9b949', '#cfd6e0', '#c98a52'];

/**
 * Global per-game rankings by best verified score: every game's top 3 at a glance, and the
 * full list for one game (everyone with a score, best first, 50 at a time).
 */
export default function GameRankings() {
  const s = useUserStore();
  const [tops, setTops] = useState<Record<string, Top[]> | null>(null);
  const [game, setGame] = useState<GameId | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (s.guest) return;
    userStore
      .social<{ games: Record<string, Top[]> }>('gameTops')
      .then((r) => setTops(r.games))
      .catch((e) => (setErr(errorText(e)), setTops({})));
  }, [s.guest]);

  if (s.guest) return <p className="ra-panel rounded-2xl p-4 text-sm text-white/60">Sign in to see the global rankings.</p>;
  if (game) return <FullRanking gameId={game} onBack={() => setGame(null)} />;
  if (!tops)
    return (
      <div className="py-10 flex justify-center">
        <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
      </div>
    );
  return (
    <div className="space-y-3" data-testid="game-rankings">
      {err && <p className="text-sm text-rose-300">{err}</p>}
      <p className="text-[12px] text-white/50">Top 3 in every game by best verified score. Tap a game for the full ranking.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        {GAME_IDS.map((g) => {
          const t = tops[g] ?? [];
          return (
            <button key={g} onClick={() => setGame(g)} className="ra-panel rounded-2xl overflow-hidden text-left hover:ring-1 hover:ring-[var(--ra-gold)]/40" data-testid={`game-top-${g}`}>
              <div className="flex items-center gap-3 p-3 pb-2">
                <div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0">
                  <GameArt id={g} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-black text-white truncate">{GAME_NAMES[g]}</div>
                  <div className="text-[11px] text-white/45">{t.length ? 'Global top 3' : 'No scores yet — be first'}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-white/30" />
              </div>
              <ol className="px-3 pb-3 space-y-1">
                {[0, 1, 2].map((i) => {
                  const p = t[i];
                  return (
                    <li key={i} className="flex items-center gap-2 h-8">
                      <span className="w-5 text-center text-xs font-black tabular-nums" style={{ color: METAL[i] }}>
                        {i === 0 ? <Crown className="w-4 h-4 mx-auto" style={{ color: METAL[0], fill: METAL[0] }} /> : i + 1}
                      </span>
                      {p ? (
                        <>
                          <AvatarView avatar={p.avatar} size={26} />
                          <span className={`flex-1 truncate text-[13px] font-bold ${p.uid === s.session?.uid ? 'text-[var(--ra-gold)]' : 'text-white/85'}`}>{p.username}</span>
                          <span className="text-[13px] font-black tabular-nums text-white">{p.score.toLocaleString()}</span>
                        </>
                      ) : (
                        <span className="flex-1 h-px bg-white/[0.06]" />
                      )}
                    </li>
                  );
                })}
              </ol>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FullRanking({ gameId, onBack }: { gameId: GameId; onBack: () => void }) {
  const s = useUserStore();
  const [data, setData] = useState<Ranking | null>(null);
  const [rows, setRows] = useState<Top[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(
    async (page: number) => {
      setBusy(true);
      try {
        const r = await userStore.social<Ranking>('gameRanking', { gameId, page });
        setData(r);
        setRows((x) => (page === 0 ? r.rows : [...x, ...r.rows.filter((n) => !x.some((o) => o.uid === n.uid))]));
      } finally {
        setBusy(false);
      }
    },
    [gameId],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load(0);
  }, [load]);
  const me = s.session?.uid;
  const podium = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div className="space-y-4" data-testid="game-ranking">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="h-9 w-9 rounded-full bg-white/[0.06] flex items-center justify-center" aria-label="All games" data-testid="ranking-back">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="w-9 h-9 rounded-xl overflow-hidden relative">
          <GameArt id={gameId} />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-black text-white leading-tight">{GAME_NAMES[gameId]}</h2>
          <p className="text-[11px] text-white/45">{data ? `${data.total.toLocaleString()} ranked player${data.total === 1 ? '' : 's'} · best score` : 'Loading…'}</p>
        </div>
      </div>

      {data && (
        <div className="rounded-2xl bg-[var(--ra-gold)]/10 ring-1 ring-[var(--ra-gold)]/25 px-3 py-2.5 flex items-center gap-2 text-sm" data-testid="ranking-me">
          <Trophy className="w-4 h-4 text-[var(--ra-gold)]" />
          {data.me ? (
            <span className="text-white/80">
              You’re <b className="ra-gold-text">#{data.me.place.toLocaleString()}</b> of {data.total.toLocaleString()} · best {data.me.score.toLocaleString()}
            </span>
          ) : (
            <span className="text-white/60">Play {GAME_NAMES[gameId]} to get on this ranking.</span>
          )}
        </div>
      )}

      {!data ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <p className="ra-panel rounded-2xl p-4 text-sm text-white/55">No verified scores yet. Finish a run to take #1.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 items-end pt-4" data-testid="ranking-podium">
            {[1, 0, 2].map((i) => {
              const p = podium[i];
              if (!p) return <div key={i} />;
              return (
                <button key={p.uid} onClick={() => setOpen(p.uid)} className={`relative rounded-2xl ${i === 0 ? 'pt-6 pb-4' : 'pt-4 pb-3'} px-2 text-center ra-panel`} style={{ boxShadow: `inset 0 2px 0 ${METAL[i]}` }}>
                  {i === 0 && <Crown className="absolute -top-4 left-1/2 -translate-x-1/2 w-7 h-7 text-[var(--ra-gold)] fill-[var(--ra-gold)]" />}
                  <div className="text-[10px] font-black" style={{ color: METAL[i] }}>
                    #{p.place}
                  </div>
                  <div className="mx-auto w-fit">
                    <AvatarView avatar={p.avatar} size={i === 0 ? 64 : 52} />
                  </div>
                  <div className="mt-1 text-sm font-black text-white truncate">{p.username}</div>
                  <div className="flex justify-center">
                    <RankPill tier={p.tier} />
                  </div>
                  <div className="mt-1 text-lg font-black tabular-nums" style={{ color: METAL[i] }}>
                    {p.score.toLocaleString()}
                  </div>
                </button>
              );
            })}
          </div>

          {rest.length > 0 && (
            <div className="ra-panel rounded-2xl overflow-hidden">
              <div className="grid grid-cols-[2.75rem_1fr_5rem] gap-2 px-3 py-2 text-[10px] font-black tracking-widest text-white/35 border-b border-white/5">
                <span>#</span>
                <span>PLAYER</span>
                <span className="text-right">BEST</span>
              </div>
              {rest.map((p) => (
                <button key={p.uid} onClick={() => setOpen(p.uid)} className={`w-full text-left grid grid-cols-[2.75rem_1fr_5rem] gap-2 items-center px-3 py-2 border-b border-white/[0.04] hover:bg-white/[0.03] ${p.uid === me ? 'bg-[var(--ra-gold)]/10' : ''}`} data-testid="ranking-row">
                  <span className="text-sm font-black text-white/50 tabular-nums">{p.place.toLocaleString()}</span>
                  <span className="flex items-center gap-2 min-w-0">
                    <AvatarView avatar={p.avatar} size={30} />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-white truncate">{p.username}</span>
                      <RankPill tier={p.tier} className="!text-[10px]" />
                    </span>
                  </span>
                  <span className="text-right text-sm font-black text-white tabular-nums">{p.score.toLocaleString()}</span>
                </button>
              ))}
            </div>
          )}
          {data.hasMore && (
            <button onClick={() => load(data.page + 1)} disabled={busy} className="w-full h-11 rounded-xl bg-white/[0.06] text-sm font-black text-white flex items-center justify-center gap-2" data-testid="ranking-more">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Show next {data.pageSize}
            </button>
          )}
        </>
      )}
      {open && <PlayerSheet uid={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
