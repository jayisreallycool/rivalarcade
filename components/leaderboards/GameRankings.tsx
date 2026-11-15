'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Crown, Loader2, Search, X } from 'lucide-react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { GAME_IDS, GAME_NAMES, type GameId } from '@/lib/game-types';
import AvatarView from '@/components/avatar/AvatarView';
import { RankPill } from '@/components/brand/RankBadge';
import PlayerSheet from '@/components/social/PlayerSheet';
import GameArt from '@/components/games/GameArt';
import type { AvatarConfig } from '@/lib/avatar-types';

type Player = { uid: string; username: string; avatar: AvatarConfig; tier: string; place: number; score: number; online?: boolean; level?: number };
type Ranking = { gameId: GameId; page: number; pageSize: number; total: number; rows: Player[]; hasMore: boolean; me: { place: number; score: number } | null };
const METAL = ['#f5c542', '#d7dee8', '#d08a4c'];

/**
 * Global leaderboard, one game at a time: pick a game from the strip, then scroll every ranked
 * player (place · player · best score), top 3 highlighted. Search finds any player by name and
 * shows their place. Your own row is pinned at the bottom.
 */
export default function GameRankings() {
  const s = useUserStore();
  const [game, setGame] = useState<GameId>(GAME_IDS[0]);
  const [data, setData] = useState<Ranking | null>(null);
  const [rows, setRows] = useState<Player[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Player[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const more = useRef<HTMLDivElement>(null);
  const me = s.session?.uid;

  const load = useCallback(
    async (page: number) => {
      setBusy(true);
      setErr(null);
      try {
        const r = await userStore.social<Ranking>('gameRanking', { gameId: game, page });
        setData(r);
        setRows((x) => (page === 0 ? r.rows : [...x, ...r.rows.filter((n) => !x.some((o) => o.uid === n.uid))]));
      } catch (e) {
        setErr(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [game],
  );
  useEffect(() => {
    if (s.guest) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    setData(null);
    setRows([]);
    void load(0);
  }, [load, s.guest]);

  // Endless scroll: the next 50 load when the end of the list comes into view.
  useEffect(() => {
    const el = more.current;
    if (!el || !data?.hasMore || found) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && !busy && void load(data.page + 1), { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [data, busy, load, found]);

  // Name search on this game's ranking.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears results for a short query
      setFound(null);
      return;
    }
    const t = setTimeout(
      () =>
        void userStore
          .social<{ rows: Player[] }>('gameRankSearch', { gameId: game, q: term })
          .then((r) => setFound(r.rows))
          .catch(() => setFound([])),
      250,
    );
    return () => clearTimeout(t);
  }, [q, game]);

  if (s.guest) return <p className="ra-panel rounded-2xl p-4 text-sm text-white/60">Sign in to see the global rankings.</p>;

  const list = found ?? rows;
  const mineVisible = list.some((r) => r.uid === me);

  return (
    <div data-testid="game-rankings">
      {/* Game picker */}
      <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 pt-1 pb-1" role="tablist" aria-label="Game">
        {GAME_IDS.map((g) => (
          <button
            key={g}
            role="tab"
            aria-selected={game === g}
            onClick={(e) => {
              setGame(g);
              e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
            }}
            className="shrink-0 w-[68px] text-center"
            data-testid={`rank-game-${g}`}
          >
            <span className={`block w-[68px] h-[68px] rounded-2xl overflow-hidden relative transition ${game === g ? 'ring-[3px] ring-[var(--ra-gold)] scale-[1.03]' : 'ring-1 ring-white/10 opacity-60'}`}>
              <GameArt id={g} />
            </span>
            <span className={`mt-1 block text-[10.5px] leading-tight font-black truncate ${game === g ? 'text-white' : 'text-white/45'}`}>{GAME_NAMES[g]}</span>
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-end justify-between">
        <div>
          <h2 className="text-xl font-black text-white leading-tight">{GAME_NAMES[game]}</h2>
          <p className="text-[11px] text-white/45" data-testid="ranking-total">
            {data ? `${data.total.toLocaleString()} ranked player${data.total === 1 ? '' : 's'} · all-time best score` : 'Loading…'}
          </p>
        </div>
      </div>

      <label className="mt-3 h-10 rounded-xl bg-white/[0.05] ring-1 ring-white/10 px-3 flex items-center gap-2">
        <Search className="w-4 h-4 text-white/40" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players by name" className="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-white/35" maxLength={20} data-testid="ranking-search" />
        {q && (
          <button onClick={() => setQ('')} aria-label="Clear search">
            <X className="w-4 h-4 text-white/40" />
          </button>
        )}
      </label>

      {/* Table */}
      <div className="mt-3 rounded-2xl overflow-hidden ring-1 ring-white/[0.07] bg-[#11131b]" data-testid="ranking-table">
        <div className="grid grid-cols-[3rem_1fr_auto] gap-2 px-3 py-2 text-[10px] font-black tracking-[0.16em] text-white/35 border-b border-white/[0.06]">
          <span>RANK</span>
          <span>PLAYER</span>
          <span className="text-right">SCORE</span>
        </div>
        {err && <p className="p-4 text-sm text-rose-300">{err}</p>}
        {!data && !err ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
          </div>
        ) : list.length === 0 ? (
          <p className="p-5 text-sm text-white/50 text-center" data-testid="ranking-empty">
            {found ? `No ranked players named “${q.trim()}” in ${GAME_NAMES[game]}.` : `No scores yet. Finish a ${GAME_NAMES[game]} run to take #1.`}
          </p>
        ) : (
          list.map((p) => <Line key={p.uid} p={p} mine={p.uid === me} onOpen={() => setOpen(p.uid)} />)
        )}
        {!found && data?.hasMore && (
          <div ref={more} className="py-3 flex justify-center">
            <button onClick={() => load(data.page + 1)} disabled={busy} className="text-xs font-black text-white/50 flex items-center gap-2" data-testid="ranking-more">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Load more'}
            </button>
          </div>
        )}
      </div>

      {/* Your rank, pinned */}
      {data && !mineVisible && (
        <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] mt-3 rounded-2xl overflow-hidden ring-1 ring-[var(--ra-gold)]/40 bg-[#1b1708]/95 backdrop-blur" data-testid="ranking-me">
          {data.me ? (
            <Line p={{ uid: me ?? '', username: s.username ?? 'You', avatar: s.avatar, tier: s.rank.tier, place: data.me.place, score: data.me.score }} mine onOpen={() => {}} />
          ) : (
            <p className="px-4 py-3 text-sm text-white/65">You’re not ranked in {GAME_NAMES[game]} yet — finish a run to get on the board.</p>
          )}
        </div>
      )}
      {open && <PlayerSheet uid={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Line({ p, mine, onOpen }: { p: Player; mine: boolean; onOpen: () => void }) {
  const top = p.place <= 3;
  const color = top ? METAL[p.place - 1] : undefined;
  return (
    <button
      onClick={onOpen}
      className={`w-full grid grid-cols-[3rem_1fr_auto] gap-2 items-center px-3 py-2.5 text-left border-b border-white/[0.04] last:border-0 ${mine ? 'bg-[var(--ra-gold)]/[0.12]' : top ? 'bg-white/[0.025]' : 'hover:bg-white/[0.03]'}`}
      data-testid="ranking-row"
    >
      <span className="flex items-center justify-center">
        {top ? (
          <span className="relative w-8 h-8 rounded-full flex items-center justify-center text-sm font-black text-black" style={{ background: `radial-gradient(circle at 35% 30%, #fff8, ${color} 60%)`, boxShadow: `0 0 12px ${color}66` }}>
            {p.place === 1 && <Crown className="absolute -top-3 w-4 h-4" style={{ color, fill: color }} />}
            {p.place}
          </span>
        ) : (
          <span className="text-[15px] font-black text-white/55 tabular-nums">{p.place.toLocaleString()}</span>
        )}
      </span>
      <span className="flex items-center gap-2.5 min-w-0">
        <span className="relative shrink-0">
          <AvatarView avatar={p.avatar} size={top ? 40 : 36} />
          {p.online && <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#11131b]" aria-label="online" />}
        </span>
        <span className="min-w-0">
          <span className={`block truncate font-black ${top ? 'text-[15px]' : 'text-sm'} ${mine ? 'text-[var(--ra-gold)]' : 'text-white'}`}>
            {p.username}
            {mine && <span className="ml-1 text-[10px] font-black text-white/50">(you)</span>}
          </span>
          <RankPill tier={p.tier} className="!text-[10px]" />
        </span>
      </span>
      <span className={`text-right font-black tabular-nums ${top ? 'text-[17px]' : 'text-[15px]'}`} style={{ color: color ?? '#fff' }}>
        {p.score.toLocaleString()}
      </span>
    </button>
  );
}
