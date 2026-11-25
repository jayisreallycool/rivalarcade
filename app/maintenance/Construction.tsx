'use client';

import React, { useState } from 'react';
import { Lock, Loader2, Swords, Trophy, Users, Sparkles, Check, Hammer } from 'lucide-react';
import { RivalArcadeMark } from '@/components/brand/RivalArcadeLogo';
import { RivalCoin } from '@/components/brand/RivalCoin';
import GameArt from '@/components/games/GameArt';
import ReplayReel from './ReplayReel';
import { GAME_NAMES, type GameId } from '@/lib/game-types';

/**
 * The under-construction screen. Everyone sees it (every page, game API closed — middleware.ts)
 * until the owner unlocks this browser with the password ("Admin access" at the bottom).
 * Arcade look: neon grid floor, scrolling caution tape, the RivalArcade shield behind a lock,
 * a build-progress bar and a strip of locked game cabinets.
 */
const PREVIEW: GameId[] = ['street-clash', 'gunner-rush', 'duck-blast', 'strike-bowling', 'penalty-kick', 'dunk-rush', 'fight-night', 'slice-storm', 'sky-stack', 'beat-tiles'];
const STEPS: { label: string; done: boolean }[] = [
  { label: `${Object.keys(GAME_NAMES).length} games`, done: true },
  { label: 'Leagues', done: true },
  { label: 'Store', done: true },
  { label: 'Launch', done: false },
];

const CSS = `
@keyframes rc-tape { from { transform: translateX(0) } to { transform: translateX(-50%) } }
@keyframes rc-strip { from { transform: translateX(0) } to { transform: translateX(-50%) } }
@keyframes rc-grid { from { background-position: 0 0 } to { background-position: 0 64px } }
@keyframes rc-stripes { from { background-position: 0 0 } to { background-position: 40px 0 } }
@keyframes rc-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-8px) } }
@keyframes rc-pulse { 0%,100% { opacity: .55; transform: scale(1) } 50% { opacity: .9; transform: scale(1.06) } }
@keyframes rc-twinkle { 0%,100% { opacity: .15 } 50% { opacity: .8 } }
@keyframes rc-swing { 0%,100% { transform: rotate(-8deg) } 50% { transform: rotate(8deg) } }
.rc-grid { background-image: linear-gradient(rgba(233,185,73,.35) 1px, transparent 1px), linear-gradient(90deg, rgba(56,232,255,.28) 1px, transparent 1px); background-size: 64px 64px; animation: rc-grid 2.4s linear infinite; transform: perspective(420px) rotateX(62deg); transform-origin: 50% 0; mask-image: linear-gradient(to bottom, transparent, #000 25%, #000 70%, transparent); }
.rc-tape { animation: rc-tape 22s linear infinite }
.rc-tape-rev { animation: rc-tape 26s linear infinite reverse }
.rc-strip { animation: rc-strip 38s linear infinite }
.rc-bar { background-image: repeating-linear-gradient(-45deg, #f5c542 0 10px, #e09a1a 10px 20px); background-size: 40px 100%; animation: rc-stripes .9s linear infinite }
.rc-float { animation: rc-float 4s ease-in-out infinite }
.rc-pulse { animation: rc-pulse 3s ease-in-out infinite }
.rc-swing { animation: rc-swing 2.6s ease-in-out infinite; transform-origin: 50% 0 }
@media (prefers-reduced-motion: reduce) { .rc-grid, .rc-tape, .rc-tape-rev, .rc-strip, .rc-bar, .rc-float, .rc-pulse, .rc-swing { animation: none } }
`;

function Tape({ className = '', reverse = false }: { className?: string; reverse?: boolean }) {
  const words = Array.from({ length: 8 }, () => ['UNDER CONSTRUCTION', 'RIVALARCADE', 'COMING SOON']).flat();
  const row = (
    <span className="flex shrink-0 items-center">
      {words.map((w, i) => (
        <span key={i} className="flex items-center gap-4 px-4 font-black tracking-[0.18em] text-[12px] text-black whitespace-nowrap">
          {w} <span className="w-2 h-2 rotate-45 bg-black/80" />
        </span>
      ))}
    </span>
  );
  return (
    <div className={`pointer-events-none absolute -inset-x-10 h-9 overflow-hidden shadow-[0_6px_24px_rgba(0,0,0,0.55)] ${className}`} style={{ background: 'repeating-linear-gradient(-45deg,#f5c542 0 22px,#e8b62e 22px 44px)' }} aria-hidden>
      <div className="absolute inset-x-0 top-0 h-1 bg-black/70" />
      <div className="absolute inset-x-0 bottom-0 h-1 bg-black/70" />
      <div className={`flex h-full w-max items-center ${reverse ? 'rc-tape-rev' : 'rc-tape'}`}>
        {row}
        {row}
      </div>
    </div>
  );
}

export default function Construction() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/maintenance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }) });
      if (r.ok) {
        // straight to the homepage, where the movie intro plays
        try {
          sessionStorage.setItem('ra.intro.next', '1'); // MovieIntro's PLAY_NEXT_KEY
        } catch {
          /* private mode */
        }
        window.location.replace(window.location.pathname === '/maintenance' ? '/' : `${window.location.pathname}${window.location.search}${window.location.hash}`);
        return;
      }
      setErr(r.status === 429 ? 'Too many tries. Wait 15 minutes.' : 'Wrong password.');
    } catch {
      setErr('Couldn’t reach the server.');
    }
    setBusy(false);
  };

  return (
    <main className="relative min-h-[100dvh] overflow-hidden text-white flex flex-col" style={{ background: 'radial-gradient(110% 70% at 50% 0%, #2b1d06 0%, #0d0b14 48%, #05050a 100%)' }} data-testid="construction">
      <style>{CSS}</style>

      {/* Real gameplay replays crossfading behind everything */}
      <ReplayReel />
      {/* Sky: stars and two big glows */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        {Array.from({ length: 36 }, (_, i) => (
          <span key={i} className="absolute w-[3px] h-[3px] rounded-full bg-white" style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 55}%`, animation: `rc-twinkle ${2 + (i % 5)}s ease-in-out ${(i % 7) * 0.4}s infinite` }} />
        ))}
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[46rem] h-[46rem] rounded-full bg-amber-400/[0.12] blur-3xl" />
        <div className="absolute top-1/3 -right-40 w-[30rem] h-[30rem] rounded-full bg-cyan-400/[0.07] blur-3xl" />
      </div>
      {/* Neon grid floor */}
      <div className="pointer-events-none absolute inset-x-[-50%] bottom-0 h-[42%] rc-grid" aria-hidden />

      <Tape className="top-6 -rotate-[4deg]" />

      <section className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 pt-24 pb-36 text-center">
        {/* The shield behind a padlock, swinging work light */}
        <div className="relative rc-float">
          <div className="absolute inset-[-28px] rounded-full bg-amber-400/25 blur-2xl rc-pulse" aria-hidden />
          <div className="relative w-36 h-36 rounded-[2.2rem] bg-gradient-to-b from-[#1b1710] to-[#0b0a0e] ring-2 ring-amber-300/50 shadow-[0_0_60px_rgba(233,185,73,0.35),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center justify-center">
            <RivalArcadeMark size={104} animate />
          </div>
          <div className="absolute -bottom-3 -right-3 w-14 h-14 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-black flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.5)] ring-4 ring-[#0d0b14] rotate-[8deg]">
            <Lock className="w-7 h-7" strokeWidth={2.6} />
          </div>
          <div className="absolute -top-8 -left-10 rc-swing" aria-hidden>
            <div className="mx-auto w-px h-6 bg-white/25" />
            <div className="w-9 h-9 rounded-xl bg-[#1c1a22] ring-1 ring-white/15 flex items-center justify-center shadow-[0_0_24px_rgba(251,191,36,0.35)]">
              <Hammer className="w-5 h-5 text-amber-300" />
            </div>
          </div>
        </div>

        <p className="mt-10 text-[11px] font-black tracking-[0.36em] text-amber-300">RIVALARCADE</p>
        <h1 className="mt-2 text-[44px] sm:text-6xl leading-[0.95] bg-gradient-to-b from-white via-[#fff1b8] to-[#e9b949] bg-clip-text text-transparent drop-shadow-[0_4px_24px_rgba(233,185,73,0.25)]" style={{ fontFamily: 'var(--font-display)' }}>
          Under construction
        </h1>
        <p className="mt-4 max-w-md text-[15px] text-white/65 leading-relaxed">The arena is being built. Live 1v1s against real players, cups, crews and a whole store of gear — almost ready.</p>

        {/* Build progress */}
        <div className="mt-7 w-full max-w-sm text-left" data-testid="build-progress">
          <div className="flex items-center justify-between text-[11px] font-black tracking-wider text-white/55">
            <span>BUILDING THE ARENA</span>
            <span className="text-amber-300">FINAL TOUCHES</span>
          </div>
          <div className="mt-2 h-3.5 rounded-full bg-white/[0.07] ring-1 ring-white/10 overflow-hidden">
            <div className="h-full w-[88%] rounded-full rc-bar shadow-[0_0_18px_rgba(245,197,66,0.6)]" />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {STEPS.map((s) => (
              <span key={s.label} className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-black ${s.done ? 'bg-emerald-400/12 text-emerald-300 ring-1 ring-emerald-400/25' : 'bg-amber-400/12 text-amber-200 ring-1 ring-amber-300/30'}`}>
                {s.done ? <Check className="w-3 h-3" strokeWidth={3} /> : <Loader2 className="w-3 h-3 animate-spin" />}
                {s.label}
              </span>
            ))}
          </div>
        </div>

        {/* Locked game cabinets */}
        <div className="mt-8 w-screen max-w-[1100px] overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]" aria-label="Games coming soon">
          <div className="flex w-max gap-3 rc-strip">
            {[...PREVIEW, ...PREVIEW].map((id, i) => (
              <figure key={`${id}${i}`} className="relative w-28 h-40 shrink-0 rounded-2xl overflow-hidden ring-1 ring-white/15 bg-black">
                <div className="absolute inset-0 opacity-60 saturate-[0.85]">
                  <GameArt id={id} />
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/30" />
                <div className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/60 ring-1 ring-white/15 flex items-center justify-center">
                  <Lock className="w-3.5 h-3.5 text-amber-300" />
                </div>
                <figcaption className="absolute inset-x-0 bottom-0 p-2 text-left text-[11px] font-black leading-tight">{GAME_NAMES[id]}</figcaption>
              </figure>
            ))}
          </div>
        </div>

        {/* What's coming */}
        <ul className="mt-7 grid grid-cols-2 sm:grid-cols-4 gap-2 w-full max-w-lg text-[11px] font-bold text-white/65">
          {(
            [
              [Swords, 'Live 1v1s'],
              [Trophy, 'Cups & knockouts'],
              [Users, 'Crews'],
              [Sparkles, 'Collect gear'],
            ] as const
          ).map(([I, label]) => (
            <li key={label} className="rounded-2xl bg-white/[0.04] ring-1 ring-white/10 backdrop-blur-sm py-3 flex flex-col items-center gap-1.5">
              <I className="w-5 h-5 text-amber-300" />
              {label}
            </li>
          ))}
        </ul>

        <div className="mt-7 flex items-center gap-2 text-[12px] font-bold text-white/45" aria-hidden>
          <RivalCoin size={22} detail="full" />
          <span>Coins only · skill decides every match</span>
          <RivalCoin size={22} detail="full" className="ra-coin-spin" />
        </div>
      </section>

      <Tape className="bottom-24 rotate-[3deg]" reverse />

      <div className="absolute bottom-7 inset-x-0 z-20 flex justify-center px-6">
        {!open ? (
          <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 text-[11px] font-bold text-white/30 hover:text-white/60" data-testid="admin-unlock-open">
            <Lock className="w-3 h-3" /> Admin access
          </button>
        ) : (
          <form onSubmit={unlock} className="w-full max-w-xs flex gap-2" data-testid="admin-unlock">
            <input
              type="password"
              autoFocus
              autoComplete="current-password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="Password"
              aria-label="Admin password"
              className="flex-1 min-w-0 h-11 rounded-xl bg-black/60 ring-1 ring-white/15 px-3 text-white outline-none focus:ring-amber-300/70 backdrop-blur"
              data-testid="admin-password"
            />
            <button disabled={busy || !pw} className="h-11 px-4 rounded-xl bg-amber-400 text-black font-black disabled:opacity-50 flex items-center gap-1.5">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Enter
            </button>
          </form>
        )}
      </div>
      {err && (
        <p className="absolute bottom-[4.6rem] inset-x-0 z-20 text-sm text-rose-300 font-bold" role="alert" data-testid="admin-unlock-error">
          {err}
        </p>
      )}
    </main>
  );
}
