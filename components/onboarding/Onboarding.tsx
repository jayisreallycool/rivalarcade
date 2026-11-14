'use client';

import React, { useEffect, useState } from 'react';
import { Swords, Trophy, Sparkles, X, Gift, Zap, Flame, ChevronRight } from 'lucide-react';
import { userStore, useUserStore, ApiError } from '@/lib/user-store';
import type { GameId } from '@/lib/game-types';
import { RivalCoin } from '@/components/brand/RivalCoin';
import { track } from '@/lib/client/insights';
import GameArt from '@/components/games/GameArt';
import { TILES } from '@/components/games/GameLibraryView';

/**
 * Welcome tour for brand-new players (account or guest):
 *   intro (2 cards) → pick a first game (free practice) → after it: +250 RC starter bonus and
 *   where to go next (Quick Match, Lucky Spin, daily streak).
 * Shown once per device; players who already have games on record never see it. Skippable at
 * every step, and replayable from Settings.
 */
type Step = 'intro1' | 'intro2' | 'pick' | 'play' | 'reward' | 'done';
const KEY = 'ra_onboard';
const FIRST_GAMES: GameId[] = ['sky-stack', 'dunk-rush', 'slice-storm'];

const read = (): Step | null => {
  try {
    return (localStorage.getItem(KEY) as Step | null) ?? null;
  } catch {
    return 'done';
  }
};
const write = (s: Step) => {
  try {
    localStorage.setItem(KEY, s);
  } catch {
    /* ignore */
  }
};

export function restartOnboarding() {
  write('intro1');
  window.dispatchEvent(new Event('ra:onboarding'));
}

export default function Onboarding() {
  const s = useUserStore();
  const [step, setStep] = useState<Step | null>(null);
  const [claim, setClaim] = useState<{ coins: number } | 'claimed' | null>(null);
  const [busy, setBusy] = useState(false);
  const played = Object.keys(s.stats.highScores ?? {}).length > 0 || s.stats.totalMatches > 0;

  // Decide once the player's data has loaded.
  useEffect(() => {
    if (s.phase !== 'ready') return;
    const saved = read();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this device's tour progress
    if (saved) setStep(saved);
    // Automated browsers (end-to-end tests) skip the tour unless a test opts in by setting ra_onboard.
    else if (played || navigator.webdriver) {
      write('done'); // existing players skip the tour
      setStep('done');
    } else {
      write('intro1');
      setStep('intro1');
    }
    const replay = () => setStep('intro1');
    window.addEventListener('ra:onboarding', replay);
    return () => window.removeEventListener('ra:onboarding', replay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase]);

  // First game finished → reward step.
  useEffect(() => {
    if (step === 'play' && played) {
      write('reward');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- advances the tour after the first game
      setStep('reward');
    }
  }, [step, played]);

  const go = (next: Step) => {
    write(next);
    setStep(next);
    if (next !== 'done') track('onboard_step');
  };
  const skip = () => {
    track('onboard_skip');
    go('done');
  };
  const pick = (gameId: GameId) => {
    go('play');
    window.dispatchEvent(new CustomEvent('ra:route', { detail: '/?open=play' }));
    setTimeout(() => window.dispatchEvent(new CustomEvent('ra:play', { detail: { gameId, mode: 'practice' } })), 250);
  };
  const claimStarter = async () => {
    setBusy(true);
    try {
      const r = await userStore.call<{ coins: number }>('claimStarter');
      setClaim(r);
      void userStore.refresh();
    } catch (e) {
      setClaim(e instanceof ApiError && e.code === 'already_claimed' ? 'claimed' : null);
    } finally {
      setBusy(false);
    }
  };
  const finish = () => {
    track('onboard_done');
    go('done');
  };

  // Wait for other one-time sheets (guest progress saved, invite welcome) and for any open game to close.
  if (s.phase !== 'ready' || !step || step === 'done' || step === 'play' || s.guestCarry || s.inviteWelcome || s.nudgeHeld > 0) return null;

  return (
    <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Welcome tour" data-testid="onboarding" data-step={step}>
      <div className="absolute inset-0 bg-black/75 backdrop-blur-[2px]" />
      <div className="relative w-full max-w-md rounded-3xl bg-gradient-to-b from-[#161a2c] to-[#0d0f18] border border-white/10 p-6 shadow-2xl">
        {step !== 'reward' && (
          <button onClick={skip} className="absolute top-3 right-3 h-9 px-3 rounded-full text-[12px] font-bold text-white/50 hover:text-white flex items-center gap-1" data-testid="onboard-skip">
            Skip <X className="w-3.5 h-3.5" />
          </button>
        )}
        {step !== 'reward' && (
          <div className="flex gap-1.5 mb-5 mr-20 mt-1" aria-hidden>
            {(['intro1', 'intro2', 'pick'] as const).map((k) => (
              <span key={k} className={`h-1 flex-1 rounded-full ${k === step ? 'bg-amber-400' : 'bg-white/10'}`} />
            ))}
          </div>
        )}

        {step === 'intro1' && (
          <>
            <div className="w-14 h-14 rounded-2xl bg-cyan-400/15 flex items-center justify-center mb-4">
              <Swords className="w-7 h-7 text-cyan-300" />
            </div>
            <h2 className="text-2xl font-black text-white">Welcome{s.username ? `, ${s.username}` : ''}!</h2>
            <p className="mt-2 text-[14px] text-slate-300 leading-relaxed">
              RivalArcade is 12 quick skill games where you beat <b className="text-white">real players</b>. Everyone in a match plays the same level, so the best player wins — never luck, never pay-to-win.
            </p>
            <button onClick={() => go('intro2')} className="mt-6 w-full h-12 rounded-2xl bg-amber-400 text-black font-black flex items-center justify-center gap-1" data-testid="onboard-next">
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {step === 'intro2' && (
          <>
            <div className="w-14 h-14 rounded-2xl bg-amber-400/15 flex items-center justify-center mb-4">
              <Trophy className="w-7 h-7 text-amber-300" />
            </div>
            <h2 className="text-2xl font-black text-white">Climb, earn, collect</h2>
            <ul className="mt-3 space-y-2.5 text-[13.5px] text-slate-300">
              <li className="flex gap-2.5">
                <Swords className="w-4 h-4 mt-0.5 text-cyan-300 shrink-0" /> Win 1v1s and cups to climb the RivalRank ladder from Bronze to Legend.
              </li>
              <li className="flex gap-2.5">
                <RivalCoin size={16} className="mt-0.5" /> Every game earns Rival Coins and XP — even practice.
              </li>
              <li className="flex gap-2.5">
                <Sparkles className="w-4 h-4 mt-0.5 text-pink-300 shrink-0" /> Spend coins on outfits, trails and banners from Common to Mythic.
              </li>
            </ul>
            <button onClick={() => go('pick')} className="mt-6 w-full h-12 rounded-2xl bg-amber-400 text-black font-black flex items-center justify-center gap-1" data-testid="onboard-next">
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {step === 'pick' && (
          <>
            <h2 className="text-2xl font-black text-white">Pick your first game</h2>
            <p className="mt-1 text-[13px] text-slate-400">A free practice run — no opponent, no pressure. Finish it for a +250 RC starter bonus.</p>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {FIRST_GAMES.map((id) => (
                <button key={id} onClick={() => pick(id)} className="group rounded-2xl overflow-hidden ring-1 ring-white/10 hover:ring-amber-300/60 text-left bg-white/[0.03]" data-testid={`onboard-game-${id}`}>
                  <div className="aspect-[3/4] relative">
                    <GameArt id={id} />
                  </div>
                  <div className="px-2 py-1.5">
                    <div className="text-[12px] font-black text-white truncate">{TILES[id].title}</div>
                    <div className="text-[10px] text-white/45 truncate">{TILES[id].genre}</div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 'reward' && (
          <div className="text-center">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-400/15 flex items-center justify-center mb-3">
              <Gift className="w-8 h-8 text-amber-300" />
            </div>
            <h2 className="text-2xl font-black text-white">First game done!</h2>
            {claim && claim !== 'claimed' ? (
              <p className="mt-1.5 text-[14px] text-emerald-300 font-black" data-testid="onboard-claimed">
                +{claim.coins} RC starter bonus added
              </p>
            ) : claim === 'claimed' ? (
              <p className="mt-1.5 text-[13px] text-slate-400">You’ve already collected your starter bonus.</p>
            ) : (
              <button onClick={claimStarter} disabled={busy} className="mt-4 w-full h-12 rounded-2xl bg-amber-400 text-black font-black flex items-center justify-center gap-2 disabled:opacity-60" data-testid="onboard-claim">
                <RivalCoin size={20} /> Collect +250 RC starter bonus
              </button>
            )}
            <div className="mt-5 text-left space-y-2">
              <div className="text-[11px] font-black uppercase tracking-widest text-white/40">What next</div>
              {[
                [Zap, 'text-cyan-300', 'Quick Match', s.guest ? 'Create an account, then one tap finds a rival at your level.' : 'One tap finds a rival at your level.'],
                [Gift, 'text-amber-300', 'Lucky Spin', 'A free spin every 5 hours: coins, 2× boosts and items.'],
                [Flame, 'text-orange-400', 'Daily streak', 'Come back each day — the login reward grows.'],
              ].map(([Icon, c, t, d]) => {
                const I = Icon as React.ElementType;
                return (
                  <div key={t as string} className="flex gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
                    <I className={`w-5 h-5 shrink-0 mt-0.5 ${c as string}`} />
                    <div>
                      <div className="text-[13px] font-black text-white">{t as string}</div>
                      <div className="text-[12px] text-white/55">{d as string}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <button onClick={finish} disabled={busy} className="mt-5 w-full h-12 rounded-2xl bg-white text-black font-black" data-testid="onboard-done">
              {claim ? 'Let’s go' : 'Skip bonus'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
