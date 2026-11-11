'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import AvatarView from '@/components/avatar/AvatarView';
import GameModal from '@/components/games/GameModal';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { Swords } from 'lucide-react';
import type { AvatarConfig } from '@/lib/avatar-types';

interface Challenge {
  contestId: string;
  gameId: GameId;
  from: string;
  fromName: string;
  fromAvatar: AvatarConfig | null;
  closesAt: number;
}

/** Friend challenges waiting for you: accept (and play straight away) or decline. */
export default function ChallengeInbox() {
  const s = useUserStore();
  const [rows, setRows] = useState<Challenge[]>([]);
  const [play, setPlay] = useState<Challenge | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(async () => {
    try {
      setRows((await userStore.social<{ rows: Challenge[] }>('challenges')).rows);
      setNow(Date.now());
    } catch {
      setRows([]);
    }
  }, []);
  useEffect(() => {
    if (!s.guest && s.phase === 'ready') void load();
  }, [s.guest, s.phase, load]);

  if (s.guest || (!rows.length && !play && !msg)) return null;
  const accept = async (c: Challenge) => {
    try {
      await userStore.social('acceptChallenge', { contestId: c.contestId });
      setPlay(c);
    } catch (e) {
      setMsg(errorText(e));
      await load();
    }
  };
  const decline = async (c: Challenge) => {
    try {
      await userStore.social('declineChallenge', { contestId: c.contestId });
    } catch (e) {
      setMsg(errorText(e));
    }
    await load();
  };

  return (
    <div className="space-y-2 mb-4" data-testid="challenge-inbox">
      {msg && <p className="text-xs text-amber-300">{msg}</p>}
      {rows.map((c) => (
        <div key={c.contestId} className="rounded-2xl p-3 flex items-center gap-3 border border-[var(--ra-gold)]/30" style={{ background: 'linear-gradient(120deg, rgba(233,185,73,0.14), #121217 60%)' }} data-testid="challenge-row">
          {c.fromAvatar ? <AvatarView avatar={c.fromAvatar} size={40} /> : <Swords className="w-8 h-8 text-[var(--ra-gold)]" />}
          <div className="flex-1 min-w-0">
            <div className="text-sm font-black text-white truncate">{c.fromName} challenged you</div>
            <div className="text-[11px] text-white/55">
              {GAME_NAMES[c.gameId]} · free 1v1 · {Math.max(1, Math.round((c.closesAt - now) / 3_600_000))}h left
            </div>
          </div>
          <button onClick={() => decline(c)} className="h-9 px-3 rounded-full bg-white/[0.06] text-white/70 text-xs font-black" data-testid="challenge-decline">
            Decline
          </button>
          <button onClick={() => accept(c)} className="h-9 px-3 rounded-full ra-gold-btn text-xs font-black flex items-center gap-1" data-testid="challenge-accept">
            <Swords className="w-3.5 h-3.5" /> Play
          </button>
        </div>
      ))}
      {play && (
        <GameModal
          gameId={play.gameId}
          mode="duel"
          contestId={play.contestId}
          onClose={() => {
            setPlay(null);
            void load();
            void userStore.refreshHistory();
          }}
        />
      )}
    </div>
  );
}
