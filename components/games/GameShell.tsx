'use client';

import React, { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { MatchExtras, MatchInfo, RivalInfo } from '@/lib/game-types';
import { sound, useMuted } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { useLatest } from '@/lib/engine/react';
import { enterGameFullscreen, isIOS, isStandalone } from '@/lib/fullscreen';
import AvatarView from '@/components/avatar/AvatarView';
import { X, Volume2, VolumeX, Play, Zap, Crown } from 'lucide-react';
import { RivalCoin } from '@/components/brand/RivalCoin';

/** Mode extras (stakes, blitz rate, arena field, streak round) provided by the match flow. */
export const MatchExtrasContext = createContext<MatchExtras | null>(null);

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/* ------------------------------------------------------------------ score popups */

export interface PopupApi {
  /** Floating "+150" style text at a screen position (CSS px within the game surface). */
  pop: (text: string, x: number, y: number, opts?: { color?: string; size?: 'sm' | 'md' | 'lg' }) => void;
  /** Big centred banner ("SWISH!", "ON FIRE", "CLUTCH TIME"). */
  banner: (text: string, color?: string) => void;
}

/** Imperative DOM layer: popups never trigger React renders, so they're free at 60fps. */
const PopupLayer = forwardRef<PopupApi>(function PopupLayer(_, ref) {
  const layer = useRef<HTMLDivElement | null>(null);
  useImperativeHandle(ref, () => ({
    pop(text, x, y, opts = {}) {
      const el = document.createElement('div');
      const size = opts.size === 'lg' ? '30px' : opts.size === 'sm' ? '15px' : '21px';
      el.textContent = text;
      el.className = 'ra-pop';
      el.style.cssText = `left:${x}px;top:${y}px;color:${opts.color ?? '#fff'};font-size:${size}`;
      layer.current?.appendChild(el);
      el.addEventListener('animationend', () => el.remove());
    },
    banner(text, color = '#fff') {
      const el = document.createElement('div');
      el.textContent = text;
      el.className = 'ra-banner';
      el.style.color = color;
      layer.current?.appendChild(el);
      el.addEventListener('animationend', () => el.remove());
    },
  }));
  return <div ref={layer} className="absolute inset-0 pointer-events-none z-20 overflow-hidden" aria-hidden />;
});

/* ------------------------------------------------------------------ swipe gestures */

export interface Swipe {
  dx: number;
  dy: number;
  /** Pixels per millisecond. */
  speed: number;
  durationMs: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

/**
 * Pointer-based gesture recognizer (works for touch, mouse and pen).
 * Fires `onSwipe` as soon as the finger has travelled far enough — no need to lift — so lane
 * changes feel instant; `onTap` fires on short presses; `onDrag` streams live movement.
 */
export function useSwipe(handlers: {
  onSwipe?: (s: Swipe) => void;
  onTap?: (x: number, y: number) => void;
  onDrag?: (s: Swipe, phase: 'start' | 'move' | 'end') => void;
  /** The system took the touch away (iOS edge swipe, call, etc.) — treat as a release. */
  onCancel?: () => void;
  /** Fire swipes mid-gesture once this many px are covered (runner lanes). 0 = on release only. */
  earlyThreshold?: number;
}) {
  const h = useLatest(handlers);
  const start = useRef<{ x: number; y: number; t: number; id: number; fired: boolean; rx: number; ry: number } | null>(null);

  const rel = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const build = (e: React.PointerEvent): Swipe => {
    const s = start.current!;
    const p = rel(e);
    const durationMs = Math.max(1, performance.now() - s.t);
    const dx = p.x - s.rx;
    const dy = p.y - s.ry;
    return { dx, dy, speed: Math.hypot(dx, dy) / durationMs, durationMs, startX: s.rx, startY: s.ry, endX: p.x, endY: p.y };
  };

  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (start.current) return; // first finger only
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      const p = rel(e);
      start.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, fired: false, rx: p.x, ry: p.y };
      h.current.onDrag?.(build(e), 'start');
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const sw = build(e);
      h.current.onDrag?.(sw, 'move');
      const th = h.current.earlyThreshold ?? 0;
      if (th > 0 && !s.fired && Math.hypot(sw.dx, sw.dy) >= th) {
        s.fired = true;
        h.current.onSwipe?.(sw);
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const sw = build(e);
      start.current = null;
      h.current.onDrag?.(sw, 'end');
      if (s.fired) return;
      if (Math.hypot(sw.dx, sw.dy) < 14 && sw.durationMs < 350) h.current.onTap?.(sw.endX, sw.endY);
      else if (Math.hypot(sw.dx, sw.dy) >= 24) h.current.onSwipe?.(sw);
    },
    onPointerCancel: () => {
      start.current = null;
      h.current.onCancel?.();
    },
  };
}

/* ------------------------------------------------------------------ controls guide */

export type Gesture = 'tap' | 'flick-up' | 'swipe-x' | 'swipe-up' | 'swipe-down' | 'drag' | 'release' | 'slash' | 'swap' | 'timing' | 'avoid' | 'chain' | 'auto';
export type PointTone = 'base' | 'bonus' | 'gold' | 'jackpot' | 'fire' | 'clutch' | 'bad';

/** What a player needs before the first round: controls, the goal, what points are worth, how it ends. */
export interface GameGuide {
  goal: string;
  controls: { gesture: Gesture; label: string }[];
  points: { label: string; value: string; tone?: PointTone }[];
  ends: string;
}

const TONE: Record<PointTone, string> = {
  base: 'bg-white/10 text-white',
  bonus: 'bg-yellow-300/15 text-yellow-200',
  gold: 'bg-amber-400/20 text-amber-300',
  jackpot: 'bg-pink-400/20 text-pink-300',
  fire: 'bg-orange-500/20 text-orange-300',
  clutch: 'bg-amber-300/20 text-amber-200',
  bad: 'bg-rose-500/20 text-rose-300',
};

/** A tiny looping demo of a gesture: a fingertip moving the way you should move yours. */
export function GestureDemo({ gesture, accent }: { gesture: Gesture; accent: string }) {
  const finger = (
    <span className={`ra-finger ra-g-${gesture}`} style={{ ['--accent' as string]: accent }}>
      <span className="ra-finger-dot" />
      <span className="ra-finger-trail" />
    </span>
  );
  return (
    <span className="relative block w-14 h-14 rounded-2xl bg-black/50 border border-white/10 overflow-hidden" aria-hidden>
      {gesture === 'avoid' && <span className="absolute inset-0 flex items-center justify-center text-rose-400 text-2xl font-black">✕</span>}
      {gesture === 'timing' && <span className="ra-g-ring absolute inset-[14px] rounded-full border-[3px]" style={{ borderColor: accent }} />}
      {gesture === 'swap' && (
        <>
          <span className="ra-g-gemA absolute w-4 h-4 rounded-md bg-fuchsia-400 top-5 left-2.5" />
          <span className="ra-g-gemB absolute w-4 h-4 rounded-md bg-cyan-300 top-5 right-2.5" />
        </>
      )}
      {gesture === 'chain' && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="ra-g-chain w-6 h-2 rounded-full" style={{ background: accent, animationDelay: `${i * 0.25}s` }} />
          ))}
        </span>
      )}
      {gesture === 'auto' && <span className="absolute inset-0 flex items-center justify-center text-2xl" style={{ color: accent }}>⟳</span>}
      {gesture !== 'avoid' && gesture !== 'chain' && gesture !== 'auto' && finger}
    </span>
  );
}

function ControlsRow({ guide, accent }: { guide: GameGuide; accent: string }) {
  return (
    <div className="grid grid-cols-3 gap-2" data-testid="controls-guide">
      {guide.controls.map((c, i) => (
        <div key={i} className="flex flex-col items-center gap-1.5 rounded-xl bg-white/5 border border-white/10 py-2.5 px-1 text-center">
          <GestureDemo gesture={c.gesture} accent={accent} />
          <span className="text-[10px] font-bold text-white/80 leading-tight">{c.label}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ shell */

export type ShellPhase = 'ready' | 'playing' | 'over';

interface GameShellProps {
  title: string;
  accent: string;
  hostRef: React.Ref<HTMLDivElement>;
  popupsRef: React.Ref<PopupApi>;
  phase: ShellPhase;
  /** Called when the 3-2-1 countdown hits GO. */
  onStart: () => void;
  score: number;
  timeLeft?: number;
  roundSeconds?: number;
  /** Small chips under the score (combo, streak, level). */
  chips?: React.ReactNode;
  clutch?: boolean;
  rival?: RivalInfo | null;
  match?: MatchInfo;
  onExit?: () => void;
  tutorial: { icon: React.ReactNode; label: string }[];
  scoring: string;
  /** Controls guide shown before the game starts (fades away at GO). */
  guide?: GameGuide;
  /** Optional picture directions that replace the gesture row (start card + 3-2-1, gone at GO). */
  directions?: React.ReactNode;
  /** Pointer handlers for the play surface (from useSwipe). */
  surface: React.HTMLAttributes<HTMLDivElement>;
  /** Hint shown at the bottom for the first seconds of play. */
  hint?: string;
  children?: React.ReactNode;
}

export default function GameShell(props: GameShellProps) {
  const { title, accent, hostRef, popupsRef, phase, onStart, score, timeLeft, roundSeconds, chips, clutch, rival, match, onExit, tutorial, scoring, surface, hint, children, guide, directions } = props;
  const [count, setCount] = useState<number | 'GO' | null>(null);
  const [showHint, setShowHint] = useState(false);
  // Controls reminder during the countdown: 'on' → 'fading' at GO → 'off'.
  const [reminder, setReminder] = useState<'on' | 'fading' | 'off'>('off');
  const muted = useMuted();
  const extras = useContext(MatchExtrasContext);
  const extrasRef = useLatest(extras);
  // Live room: report the score as it changes (the room throttles what it sends).
  useEffect(() => {
    extrasRef.current?.onLiveScore?.(score);
    extrasRef.current?.recorder?.setScore(score);
  }, [score, extrasRef]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // iPhone Safari can't hide its bars from a web page; installing to the Home Screen can.
  const [iosTip] = useState(() => isIOS() && !isStandalone());

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const begin = useCallback(() => {
    // Re-enter full screen if the player left it (Android back gesture, notification shade…).
    enterGameFullscreen();
    sound.unlock();
    setReminder('on');
    const steps: (number | 'GO')[] = [3, 2, 1, 'GO'];
    steps.forEach((v, i) => {
      timers.current.push(
        setTimeout(() => {
          setCount(v);
          if (v === 'GO') {
            sound.playPowerup();
            haptic('go');
            onStart();
            extrasRef.current?.onStarted?.();
            extrasRef.current?.recorder?.start();
            setShowHint(true);
            setReminder('fading');
            timers.current.push(setTimeout(() => setReminder('off'), 750));
            timers.current.push(setTimeout(() => setCount(null), 550));
            timers.current.push(setTimeout(() => setShowHint(false), 4500));
          } else {
            sound.playScore(0.7);
            haptic('countdown');
          }
        }, i * 650),
      );
    });
  }, [onStart, extrasRef]);

  const rivalNow = rival && roundSeconds && timeLeft !== undefined && phase !== 'ready' ? Math.round(rival.score * Math.min(1, 1 - timeLeft / roundSeconds)) : rival?.score ?? 0;
  const lowTime = timeLeft !== undefined && timeLeft <= 10 && phase === 'playing';
  const progress = roundSeconds && timeLeft !== undefined && phase !== 'ready' ? Math.min(1, 1 - timeLeft / roundSeconds) : 0;
  const blitzCoins = extras?.coinRate ? Math.min(extras.coinCap ?? Infinity, Math.floor(score * extras.coinRate)) : null;
  const field = extras?.field
    ? [...extras.field.map((f) => ({ name: f.name, score: Math.round(f.score * progress), you: false })), { name: 'YOU', score, you: true }].sort((a, b) => b.score - a.score)
    : null;
  const myPlace = field ? field.findIndex((f) => f.you) + 1 : 0;

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-black select-none touch-none overscroll-none"
      style={{ ['--accent' as string]: accent, WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
      data-testid="game-shell"
    >
      {/* Play surface */}
      <div {...surface} className="absolute inset-0 touch-none" data-testid="game-surface">
        <div ref={hostRef} className="absolute inset-0" />
      </div>

      <PopupLayer ref={popupsRef} />

      {/* Live room scoreboard */}
      {extras?.liveBoard && (
        <div className="absolute right-2 top-[calc(max(env(safe-area-inset-top),10px)+56px)] z-50 pointer-events-none rounded-xl bg-black/55 backdrop-blur px-2.5 py-1.5 min-w-[8.5rem]" data-testid="live-board">
          <div className="text-[9px] font-black tracking-[0.2em] text-[var(--ra-gold)] mb-0.5">LIVE</div>
          {[...extras.liveBoard]
            .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
            .map((p, i) => (
              <div key={p.uid} className={`flex items-center justify-between gap-3 text-xs tabular-nums ${p.you ? 'text-white font-black' : 'text-white/75'}`}>
                <span className="truncate max-w-[6rem]">
                  {i + 1}. {p.you ? 'You' : p.name}
                  {!p.online && !p.finished && !p.you ? ' ⋯' : ''}
                </span>
                <span>
                  {p.you ? score.toLocaleString() : p.score == null ? '—' : p.score.toLocaleString()}
                  {p.finished ? ' ✓' : ''}
                </span>
              </div>
            ))}
        </div>
      )}

      {/* HUD */}
      <div className="absolute top-0 inset-x-0 z-50 pointer-events-none px-3 pt-[max(env(safe-area-inset-top),10px)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {onExit && (
              <button onClick={onExit} aria-label="Close match" className="w-10 h-10 rounded-full bg-black/50 backdrop-blur border border-white/10 flex items-center justify-center text-white/80 active:scale-90">
                <X className="w-5 h-5" />
              </button>
            )}
            <button onClick={() => sound.toggleMute()} aria-label={muted ? 'Unmute' : 'Mute'} className="w-10 h-10 rounded-full bg-black/50 backdrop-blur border border-white/10 flex items-center justify-center text-white/80 active:scale-90">
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          <div className="flex flex-col items-center -mt-0.5">
            <span className="text-[10px] font-black tracking-[0.2em] text-white/60">{title}</span>
            <span className="text-4xl font-black text-white tabular-nums leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]" data-testid="hud-score">
              {score.toLocaleString()}
            </span>
            {chips && <div className="flex items-center gap-1.5 mt-1">{chips}</div>}
            {blitzCoins !== null && (
              <span className="mt-1 flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-black text-xs font-black tabular-nums" data-testid="blitz-coins">
                <RivalCoin size={14} /> +{blitzCoins}
              </span>
            )}
            {extras?.round && (
              <span className="mt-1 flex items-center gap-1" data-testid="streak-round">
                {Array.from({ length: extras.round.total }, (_, i) => (
                  <span key={i} className={`w-2.5 h-2.5 rounded-full border ${i < extras.round!.index ? 'bg-emerald-400 border-emerald-300' : i === extras.round!.index ? 'bg-amber-400 border-amber-200 animate-pulse' : 'bg-white/10 border-white/30'}`} />
                ))}
                <span className="text-[10px] font-black text-white/70 ml-1">ROUND {extras.round.index + 1}/{extras.round.total}</span>
              </span>
            )}
          </div>

          <div className="flex flex-col items-end gap-1 min-w-[84px]">
            {timeLeft !== undefined && (
              <div
                className={`px-3 h-10 rounded-full backdrop-blur border flex items-center font-black tabular-nums text-lg ${
                  lowTime ? 'bg-rose-600/80 border-rose-300/60 text-white animate-pulse' : 'bg-black/50 border-white/10 text-white'
                }`}
                data-testid="hud-time"
              >
                {Math.max(0, Math.ceil(timeLeft))}s
              </div>
            )}
            {clutch && phase === 'playing' && (
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black animate-pulse">
                <Zap className="w-3 h-3 fill-black" /> CLUTCH ×2
              </span>
            )}
          </div>
        </div>

        {field && phase !== 'ready' && (
          <div className="mt-2 mx-auto max-w-md flex items-center gap-2 px-2 py-1 rounded-full bg-black/45 backdrop-blur border border-white/10 text-[11px] font-bold" data-testid="arena-board">
            <span className={`px-2 py-0.5 rounded-full font-black ${myPlace <= 3 ? 'bg-emerald-400 text-black' : 'bg-rose-500 text-white'}`}>{ordinal(myPlace).toUpperCase()}/{field.length}</span>
            <div className="flex-1 flex items-center gap-1 min-w-0 overflow-hidden">
              <span className="shrink-0 px-1.5 py-0.5 rounded-md tabular-nums bg-cyan-400/25 text-cyan-200">YOU {score.toLocaleString()}</span>
              {field
                .map((f, i) => ({ ...f, place: i + 1 }))
                .filter((f) => !f.you && (f.place === 1 || f.place === 3 || f.place === myPlace - 1))
                .map((f) => (
                  <span key={f.name} className={`shrink-0 px-1.5 py-0.5 rounded-md tabular-nums ${f.place <= 3 ? 'text-white/80' : 'text-white/45'}`}>
                    <span className="text-amber-300">{ordinal(f.place)}</span> {f.name.slice(0, 7)} {f.score.toLocaleString()}
                  </span>
                ))}
            </div>
          </div>
        )}

        {rival && (
          <div className="mt-2 mx-auto max-w-md flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/45 backdrop-blur border border-white/10 text-[11px] font-bold" data-testid="rival-bar">
            <span className={score > rivalNow ? 'text-emerald-300' : 'text-white/80'}>YOU</span>
            <div className="relative flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-200" style={{ width: `${(score / Math.max(1, score, rivalNow, roundSeconds ? 0 : rival.score)) * 100}%`, background: 'var(--accent)' }} />
              <div className="absolute inset-y-0 w-1 bg-rose-400 shadow-[0_0_6px_#fb7185]" style={{ left: `calc(${(rivalNow / Math.max(1, score, rivalNow, roundSeconds ? 0 : rival.score)) * 100}% - 2px)` }} />
            </div>
            <span className="text-rose-300 tabular-nums">{rivalNow.toLocaleString()}</span>
            <span className="text-white/50 truncate max-w-[90px]">
              {rival.label ?? ''} {rival.name}
            </span>
          </div>
        )}
      </div>

      {children}

      {/* First-seconds control hint */}
      {hint && showHint && phase === 'playing' && (
        <div className="absolute bottom-[max(env(safe-area-inset-bottom),18px)] inset-x-0 z-20 flex justify-center pointer-events-none">
          <span className="px-4 py-2 rounded-full bg-black/55 backdrop-blur text-white/90 text-sm font-bold animate-pulse">{hint}</span>
        </div>
      )}

      {/* Controls reminder during 3-2-1, fading away as the game starts */}
      {guide && reminder !== 'off' && (
        <div
          className={`absolute inset-x-0 bottom-0 z-30 px-4 pb-[max(env(safe-area-inset-bottom),20px)] pointer-events-none transition-all duration-700 ease-out ${reminder === 'fading' ? 'opacity-0 translate-y-6' : 'opacity-100'}`}
          data-testid="controls-reminder"
          data-state={reminder}
        >
          <div className="mx-auto max-w-sm rounded-3xl bg-black/60 backdrop-blur border border-white/10 p-3">
            <div className="text-[10px] font-black tracking-[0.25em] text-white/60 text-center mb-2">GET READY</div>
            {directions ?? <ControlsRow guide={guide} accent={accent} />}
          </div>
        </div>
      )}

      {/* Countdown */}
      {count !== null && (
        <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none" data-testid="countdown">
          <span key={String(count)} className="ra-count text-9xl font-black italic text-white" style={{ WebkitTextStroke: `3px ${accent}`, textShadow: `0 0 30px ${accent}, 0 6px 0 rgba(0,0,0,0.6)` }}>
            {count}
          </span>
        </div>
      )}

      {/* Ready / VS card */}
      {phase === 'ready' && count === null && (
        <div className="absolute inset-0 z-40 flex items-end sm:items-center justify-center bg-gradient-to-t from-black via-black/70 to-black/20 p-4 pb-[max(env(safe-area-inset-bottom),20px)]">
          <div className="w-full max-w-sm rounded-3xl bg-[#0e1018]/90 backdrop-blur border border-white/10 p-5 shadow-2xl">
            <div className="text-center mb-4">
              <div className="text-[10px] font-black tracking-[0.25em] text-white/50">{match?.modeLabel?.toUpperCase() ?? 'PRACTICE'}</div>
              <h2 className="text-3xl font-black italic tracking-tight" style={{ color: accent }}>
                {title}
              </h2>
              {match?.seedCode && <div className="text-[10px] font-mono text-white/40 mt-0.5">SEED {match.seedCode} · same for every player</div>}
              {extras?.stakeLine && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs font-black" data-testid="stake-line">
                  {extras.mode === 'streak' || extras.mode === 'arena' ? <Crown className="w-3.5 h-3.5" /> : <RivalCoin size={14} />} {extras.stakeLine}
                </div>
              )}
            </div>

            {extras?.field && (
              <div className="rounded-2xl bg-black/40 border border-white/10 px-3 py-2.5 mb-4" data-testid="arena-lobby">
                <div className="text-[10px] font-black tracking-widest text-white/50 mb-1.5">{extras.field.length + 1} PLAYERS · SAME SEED · TOP 3 PAID</div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-200 text-[11px] font-bold">{match?.playerName ?? 'You'}</span>
                  {extras.field.map((f) => (
                    <span key={f.name} className="px-2 py-0.5 rounded-full bg-white/10 text-white/70 text-[11px] font-bold">{f.name}</span>
                  ))}
                </div>
              </div>
            )}

            {rival && (
              <div className="flex items-center justify-between rounded-2xl bg-black/40 border border-white/10 px-3 py-2.5 mb-4" data-testid="vs-card">
                <div className="flex flex-col items-center w-24 min-w-0">
                  <span className="text-xs font-bold text-cyan-300 truncate max-w-full">{match?.playerName ?? 'You'}</span>
                  {match?.playerRating && <span className="text-[10px] text-white/40 font-mono">{match.playerRating}</span>}
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-lg font-black italic text-white/70">VS</span>
                  <span className="text-[10px] text-white/50">Score to beat</span>
                  <span className="text-base font-black text-rose-300 tabular-nums">{rival.score.toLocaleString()}</span>
                </div>
                <div className="flex flex-col items-center w-24 min-w-0">
                  {match?.rivalAvatar && <AvatarView avatar={match.rivalAvatar} size={40} animate={false} />}
                  <span className="text-xs font-bold text-rose-300 truncate max-w-full">{rival.name}</span>
                  {match?.rivalRating && <span className="text-[10px] text-white/40 font-mono">{match.rivalRating}</span>}
                </div>
              </div>
            )}

            {guide ? (
              <div className="mb-4 space-y-3" data-testid="game-guide">
                <div className="text-[10px] font-black tracking-[0.25em] text-white/50 text-center">HOW TO PLAY</div>
                {directions ?? <ControlsRow guide={guide} accent={accent} />}
                <p className="text-sm font-bold text-white text-center leading-snug" data-testid="guide-goal">
                  🎯 {guide.goal}
                </p>
                <div className="flex flex-wrap justify-center gap-1.5" data-testid="guide-points">
                  {guide.points.map((pt) => (
                    <span key={pt.label} className={`px-2 py-1 rounded-lg text-[11px] font-black ${TONE[pt.tone ?? 'base']}`}>
                      {pt.label} <span className="tabular-nums">{pt.value}</span>
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-white/55 text-center">⏱ {guide.ends}</p>
                <details className="text-[11px] text-white/45 text-center">
                  <summary className="cursor-pointer select-none text-white/60 font-bold">Full rules</summary>
                  <p className="mt-1 leading-snug">{scoring}</p>
                </details>
              </div>
            ) : (
            <>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {tutorial.map((t, i) => (
                <div key={i} className="flex flex-col items-center gap-1 rounded-xl bg-white/5 border border-white/10 py-2.5 px-1 text-center">
                  <span className="text-white/90" style={{ color: accent }}>
                    {t.icon}
                  </span>
                  <span className="text-[10px] font-bold text-white/70 leading-tight">{t.label}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-white/50 text-center mb-4 leading-snug">{scoring}</p>
            </>
            )}
            {iosTip && (
              <p className="text-[10px] text-cyan-200/80 text-center -mt-2 mb-3" data-testid="ios-fullscreen-tip">
                Full screen on iPhone: tap Share → Add to Home Screen
              </p>
            )}

            <button
              onClick={begin}
              className="w-full h-14 rounded-2xl text-black font-black text-lg flex items-center justify-center gap-2 active:scale-[0.97] transition-transform shadow-lg"
              style={{ background: accent, boxShadow: `0 8px 30px -8px ${accent}` }}
            >
              <Play className="w-5 h-5 fill-black" /> TAP TO PLAY
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
