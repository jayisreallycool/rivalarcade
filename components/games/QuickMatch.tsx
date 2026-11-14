'use client';

import React, { useState } from 'react';
import { Zap, Loader2 } from 'lucide-react';
import { userStore, useUserStore, errorText } from '@/lib/user-store';
import { GAME_NAMES, type GameId } from '@/lib/game-types';
import { sound } from '@/lib/sound';
import { track } from '@/lib/client/insights';

export interface QuickMatchFound {
  contestId: string;
  gameId: GameId;
  found: boolean;
  rival: { username: string; rating: number | null } | null;
}

/**
 * One tap → a free ranked 1v1 against the closest-rated rival waiting in any game. If nobody
 * is waiting, the player opens a duel that the next Quick Match player takes.
 */
export default function QuickMatchCard({ onMatched }: { onMatched: (m: QuickMatchFound) => void }) {
  const s = useUserStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (s.phase !== 'ready') return null;
  const guest = s.guest;

  const go = async () => {
    if (busy) return;
    sound.playTap();
    if (guest) {
      if (s.canRegister) userStore.saveGuestProgress();
      return;
    }
    setBusy(true);
    setErr(null);
    track('quick_match');
    try {
      const m = await userStore.call<QuickMatchFound>('quickMatch', {});
      onMatched(m);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-4 mb-3">
      <button
        onClick={go}
        disabled={busy || (guest && !s.canRegister)}
        className="relative w-full overflow-hidden rounded-2xl p-3 pr-4 flex items-center gap-3 text-left ring-1 ring-cyan-300/40 bg-gradient-to-r from-[#062a3a] via-[#101a3d] to-[#2a0f3a] active:scale-[0.99] transition disabled:opacity-60"
        data-testid="quick-match"
      >
        <span className="w-12 h-12 shrink-0 rounded-xl bg-cyan-400/15 ring-1 ring-cyan-300/50 flex items-center justify-center">
          {busy ? <Loader2 className="w-6 h-6 text-cyan-200 animate-spin" /> : <Zap className="w-6 h-6 text-cyan-200 fill-cyan-300/30" />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-black text-white">{busy ? 'Finding a rival…' : 'Quick Match'}</span>
          <span className="block text-[12px] text-white/60 truncate">
            {guest ? (s.canRegister ? 'Create a free account to play real rivals.' : 'Real-player matches open when sign-in goes live.') : `Free 1v1 · rival near ${s.rank.rating}`}
          </span>
        </span>
        <span className="shrink-0 h-9 px-4 rounded-full flex items-center text-[13px] font-black bg-cyan-300 text-black">{guest ? 'SIGN UP' : 'PLAY'}</span>
      </button>
      {err && (
        <p className="mt-1.5 text-xs text-rose-300" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

export const quickMatchLine = (m: QuickMatchFound) =>
  m.found && m.rival ? `Matched with ${m.rival.username}${m.rival.rating ? ` (${m.rival.rating})` : ''} · ${GAME_NAMES[m.gameId]}` : `${GAME_NAMES[m.gameId]} · you’re first — the next rival plays your seed`;
