'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Swords, Trophy, Loader2, Users, Clock, Crown } from 'lucide-react';
import { userStore, useUserStore, errorText, timeLeft } from '@/lib/user-store';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import GameModal from '@/components/games/GameModal';

type Side = { uid: string; username?: string; seed?: number; rating?: number };
type Match = { a: Side; b: Side; contestId: string; winner: string | null; closesAt: number | null; mine: boolean; canPlay: boolean; played: boolean };
type View = {
  queue: number;
  bracket: { id: string; gameId: GameId; status: 'filling' | 'running' | 'done'; size: number; joined: number; round: number; rounds: Match[][]; champion: string | null; players: string[] } | null;
};
const ROUND = ['Quarter-finals', 'Semi-finals', 'Final'];
const PRIZES = [
  ['Champion', '3,000 RC + 3 crowns'],
  ['Runner-up', '1,000 RC'],
  ['Semi-finalists', '300 RC'],
];

/** Knockout: free 8-player brackets (Leagues → Knockout). */
export default function KnockoutView() {
  const s = useUserStore();
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [playing, setPlaying] = useState<{ contestId: string; gameId: GameId } | null>(null);
  const load = useCallback(async () => {
    try {
      setV(await userStore.social<View>('knockout'));
    } catch (e) {
      setMsg(errorText(e));
    }
  }, []);
  useEffect(() => {
    if (s.guest) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the server
    void load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [s.guest, load]);

  const act = async (fn: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await userStore.social(fn);
      await load();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (s.guest)
    return (
      <div className="px-4">
        <p className="ra-panel rounded-2xl p-4 text-sm text-white/60">Create a free account to enter knockout brackets against real players.</p>
      </div>
    );
  if (!v)
    return (
      <div className="py-10 flex justify-center">
        <Loader2 className="w-6 h-6 text-white/40 animate-spin" />
      </div>
    );

  const b = v.bracket;
  const me = s.session?.uid;
  const alive = b && b.status === 'running' && (b.rounds[b.round] ?? []).some((m) => m.mine);
  const canJoin = !b || b.status === 'done' || (b.status === 'running' && !alive);
  const myMatch = b?.rounds[b.round]?.find((m) => m.mine && m.canPlay);

  return (
    <div className="w-full max-w-3xl mx-auto px-4 pb-8 space-y-4" data-testid="knockout">
      {msg && (
        <p className="text-sm text-amber-200 bg-amber-400/10 rounded-xl px-3 py-2" role="status">
          {msg}
        </p>
      )}
      <section className="rounded-3xl p-4 ring-1 ring-cyan-300/30 bg-gradient-to-br from-cyan-500/10 via-transparent to-fuchsia-500/10">
        <div className="flex items-center gap-2">
          <Swords className="w-5 h-5 text-cyan-300" />
          <h2 className="text-[15px] font-black text-white">Knockout</h2>
          <span className="ml-auto text-[11px] font-black text-white/50">FREE · 8 PLAYERS</span>
        </div>
        <p className="mt-1 text-[12.5px] text-white/60">Single elimination: win three 1v1s in a row to take the title. You get 8 hours for each round, and everyone in a match plays the same level.</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {PRIZES.map(([k, p]) => (
            <div key={k} className="rounded-xl bg-black/25 px-2 py-2 text-center">
              <div className="text-[10px] font-black uppercase tracking-wider text-white/45">{k}</div>
              <div className="text-[12px] font-black text-white">{p}</div>
            </div>
          ))}
        </div>

        {b?.status === 'filling' ? (
          <div className="mt-3 rounded-2xl bg-black/25 p-3" data-testid="knockout-queue">
            <div className="flex items-center justify-between text-sm">
              <span className="font-black text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-cyan-300" /> Waiting for players
              </span>
              <span className="font-black tabular-nums">
                {b.joined}/{b.size}
              </span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-white/10">
              <div className="h-full rounded-full bg-cyan-300 transition-all" style={{ width: `${(b.joined / b.size) * 100}%` }} />
            </div>
            <p className="mt-2 text-[11.5px] text-white/50">
              {GAME_NAMES[b.gameId]} · starts the moment the bracket fills. We’ll notify you.
            </p>
            <button onClick={() => act('knockoutLeave')} disabled={busy} className="mt-2 text-xs font-bold text-white/50 hover:text-white">
              Leave queue
            </button>
          </div>
        ) : (
          canJoin && (
            <button onClick={() => act('knockoutJoin')} disabled={busy} className="mt-3 w-full h-12 rounded-2xl bg-cyan-300 text-black font-black flex items-center justify-center gap-2 disabled:opacity-60" data-testid="knockout-join">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Enter the next knockout{v.queue ? ` · ${v.queue}/8 waiting` : ''}
            </button>
          )
        )}
        {myMatch && (
          <button onClick={() => setPlaying({ contestId: myMatch.contestId, gameId: b!.gameId })} className="mt-3 w-full h-12 rounded-2xl bg-amber-400 text-black font-black flex items-center justify-center gap-2" data-testid="knockout-play">
            <Swords className="w-4 h-4" /> Play your {ROUND[b!.round].replace(/s$/, '').toLowerCase()}
            {myMatch.closesAt && <span className="text-[11px] font-bold opacity-70">· {timeLeft(myMatch.closesAt)} left</span>}
          </button>
        )}
      </section>

      {b && b.status !== 'filling' && (
        <section data-testid="knockout-bracket">
          <h3 className="text-[11px] font-black uppercase tracking-[0.18em] text-white/45 mb-2 flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5" /> {GAME_NAMES[b.gameId]} bracket {b.status === 'done' && b.champion ? `· won by ${b.champion}` : ''}
          </h3>
          <div className="grid grid-cols-3 gap-2 mb-1.5">
            {ROUND.map((r) => (
              <div key={r} className="text-[10px] font-black uppercase tracking-wider text-white/40 text-center">
                {r}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 items-stretch">
            {[0, 1, 2].map((r) => (
              <div key={r} className="flex flex-col justify-around gap-2">
                {(b.rounds[r] ?? Array.from({ length: 4 >> r }, () => null)).map((m, i) =>
                  m ? (
                    <div key={i} className={`rounded-xl overflow-hidden ring-1 ${m.mine ? 'ring-amber-300/60' : 'ring-white/10'} bg-white/[0.04]`}>
                      {[m.a, m.b].map((p) => (
                        <div key={p.uid} className={`flex items-center gap-1 px-2 py-1.5 text-[11.5px] ${m.winner === p.uid ? 'text-white font-black bg-emerald-400/10' : m.winner ? 'text-white/35 line-through' : 'text-white/80 font-bold'}`}>
                          <span className="w-3 text-[9px] text-white/35 tabular-nums">{p.seed}</span>
                          <span className="truncate flex-1">{p.uid === me ? 'You' : p.username}</span>
                          {m.winner === p.uid && r === 2 && <Crown className="w-3 h-3 text-[var(--ra-gold)] shrink-0" />}
                        </div>
                      ))}
                      {!m.winner && m.closesAt && (
                        <div className="px-2 py-1 text-[9.5px] text-white/40 flex items-center gap-1 border-t border-white/[0.06]">
                          <Clock className="w-2.5 h-2.5" /> {m.mine && m.played ? 'Waiting for rival' : timeLeft(m.closesAt)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div key={i} className="rounded-xl border border-dashed border-white/10 h-[52px]" />
                  ),
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {playing && (
        <GameModal
          gameId={playing.gameId}
          mode="duel"
          contestId={playing.contestId}
          intro={`Knockout · ${ROUND[b?.round ?? 0].replace(/s$/, '')}`}
          onClose={() => {
            setPlaying(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
