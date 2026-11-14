'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { track } from '@/lib/client/insights';
import { Coins, Gem, ShoppingBag, Star, Shield, Gift, RefreshCw, Zap, Crown, X, Info, Sparkles } from 'lucide-react';
import { useUserStore, userStore, errorText, type SpinResult } from '@/lib/user-store';
import { SPIN_SEGMENTS, oddsText, type SpinSegment } from '@/lib/spin';
import { findItem } from '@/lib/cosmetics-catalog';
import ItemImage from '@/components/items/ItemImage';
import { RivalCoin } from '@/components/brand/RivalCoin';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';

/** Lucky Spin: free wheel every 5 hours (coins, XP, 2× power-ups, shields, items). */

const N = SPIN_SEGMENTS.length;
const SEG = 360 / N;

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const hms = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const humanLeft = (ms: number) => {
  const m = Math.ceil(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

const ICONS = { coin: Coins, coins: Coins, bag: ShoppingBag, gem: Gem, x2coin: Coins, x2xp: Sparkles, star: Star, shield: Shield, gift: Gift, respin: RefreshCw, bolt: Zap, crown: Crown };
function SegIcon({ icon, className, ...rest }: { icon: SpinSegment['icon']; className?: string } & React.SVGProps<SVGSVGElement>) {
  const I = ICONS[icon];
  return <I className={className} strokeWidth={2.4} {...(rest as object)} />;
}

/** Ready state + countdown for the current player. */
export function useSpinStatus() {
  const s = useUserStore();
  const now = useNow();
  const serverNow = now + s.clockSkew;
  const ready = s.spin.free || serverNow >= s.spin.nextAt;
  return { ready, left: Math.max(0, s.spin.nextAt - serverNow), free: s.spin.free, phase: s.phase };
}

/** Card for the Play and Rewards tabs. */
export function LuckySpinCard() {
  const { ready, left, free, phase } = useSpinStatus();
  const [open, setOpen] = useState(false);
  // "Your Lucky Spin is ready" notification tapped → open the wheel.
  useEffect(() => {
    const go = () => setOpen(true);
    window.addEventListener('ra:open-spin', go);
    return () => window.removeEventListener('ra:open-spin', go);
  }, []);
  if (phase !== 'ready') return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`relative w-full mb-3 overflow-hidden rounded-2xl p-3 pr-4 flex items-center gap-3 text-left ring-1 transition active:scale-[0.99] ${ready ? 'ring-amber-300/60 bg-gradient-to-r from-[#3b1d06] via-[#2a1240] to-[#0c2a3a]' : 'ring-white/10 bg-white/[0.04]'}`}
        data-testid="spin-card"
      >
        <MiniWheel spinning={ready} />
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-black text-white">{free ? 'Free respin waiting!' : ready ? 'Lucky Spin is ready!' : 'Lucky Spin'}</div>
          <div className="text-[12px] text-white/60 truncate">{ready ? 'Coins, 2× power-ups, XP, mystery items and a 2,500 RC jackpot.' : `Next free spin in ${humanLeft(left)}`}</div>
        </div>
        <span className={`shrink-0 h-9 px-4 rounded-full flex items-center text-[13px] font-black ${ready ? 'bg-amber-400 text-black animate-pulse' : 'bg-white/10 text-white/70 tabular-nums'}`}>{ready ? 'SPIN' : hms(left)}</span>
      </button>
      {open && <LuckySpinModal onClose={() => setOpen(false)} />}
    </>
  );
}

function MiniWheel({ spinning }: { spinning: boolean }) {
  return (
    <svg viewBox="-50 -50 100 100" className={`w-12 h-12 shrink-0 ${spinning ? 'animate-[spin_6s_linear_infinite]' : ''}`} aria-hidden>
      {SPIN_SEGMENTS.map((s, i) => (
        <path key={s.id} d={slice(i, 46)} fill={s.color} />
      ))}
      <circle r="10" fill="#111" stroke="#facc15" strokeWidth="3" />
    </svg>
  );
}

/** SVG path for segment i (clockwise from 12 o'clock). */
function slice(i: number, r: number) {
  const a0 = ((i * SEG - 90) * Math.PI) / 180;
  const a1 = (((i + 1) * SEG - 90) * Math.PI) / 180;
  return `M0 0 L${(Math.cos(a0) * r).toFixed(2)} ${(Math.sin(a0) * r).toFixed(2)} A${r} ${r} 0 0 1 ${(Math.cos(a1) * r).toFixed(2)} ${(Math.sin(a1) * r).toFixed(2)} Z`;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 4);

export function LuckySpinModal({ onClose }: { onClose: () => void }) {
  const s = useUserStore();
  useEffect(() => track('spin_open'), []);
  const { ready, left } = useSpinStatus();
  const [angle, setAngle] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [odds, setOdds] = useState(false);
  const angleRef = useRef(0);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [busy, onClose]);

  const spin = async () => {
    if (busy) return;
    setErr(null);
    setResult(null);
    setBusy(true);
    sound.unlock();
    haptic('tap');
    // Start turning straight away; the server's answer decides where it stops.
    const start = angleRef.current;
    // eslint-disable-next-line react-hooks/purity -- runs in the click handler, not during render
    const t0 = performance.now();
    let target: number | null = null;
    let landAt = 0;
    let from = start;
    let res: SpinResult | null = null;
    let lastSeg = Math.floor(start / SEG);
    const frame = (t: number) => {
      let a: number;
      if (target === null) {
        a = start + ((t - t0) / 1000) * 540; // free-spinning while we wait (1.5 turns / s)
      } else {
        const p = Math.min(1, (t - landAt) / 4200);
        a = from + (target - from) * ease(p);
        if (p >= 1) {
          angleRef.current = target;
          setAngle(target);
          finish(res!);
          return;
        }
      }
      const seg = Math.floor(a / SEG);
      if (seg !== lastSeg) {
        lastSeg = seg;
        sound.playTap();
      }
      angleRef.current = a;
      setAngle(a);
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    try {
      res = await userStore.spinWheel();
      // Land with segment `index` under the pointer (12 o'clock), a little off-centre.
      // eslint-disable-next-line react-hooks/purity -- runs in the click handler, not during render
      const jitter = (Math.random() - 0.5) * SEG * 0.6;
      const want = (360 - (res.index * SEG + SEG / 2) + jitter + 3600) % 360;
      from = angleRef.current;
      // eslint-disable-next-line react-hooks/purity -- runs in the click handler, not during render
      landAt = performance.now();
      const base = from - (from % 360);
      target = base + 360 * 4 + want;
      while (target - from < 360 * 3) target += 360;
    } catch (e) {
      cancelAnimationFrame(raf.current);
      setBusy(false);
      setErr(errorText(e));
    }
  };

  const finish = (r: SpinResult) => {
    setBusy(false);
    setResult(r);
    const seg = SPIN_SEGMENTS[r.index];
    if (seg.id === 'jackpot') {
      sound.playWin();
      sound.playFirework(0.1);
      haptic('big');
    } else if (r.boosts.length || r.item) {
      sound.playPowerup();
      haptic('big');
    } else {
      sound.playScore(1.2);
      haptic('score');
    }
    void userStore.refresh();
  };

  const canSpin = !busy && (ready || result?.respin === true);
  const winning = result ? SPIN_SEGMENTS[result.index] : null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Lucky Spin" data-testid="spin-modal">
      <button aria-label="Close" className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => !busy && onClose()} />
      <div className="relative w-full sm:max-w-md max-h-[100dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-gradient-to-b from-[#1a0f2e] via-[#120b1f] to-[#07060c] border border-white/10 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-black text-white tracking-tight">Lucky Spin</h2>
            <p className="text-[12px] text-white/50">One free spin every 5 hours</p>
          </div>
          <div className="flex gap-1">
            <button onClick={() => setOdds((o) => !o)} className="h-9 px-3 rounded-full bg-white/[0.07] text-[12px] font-black text-white/70 flex items-center gap-1" data-testid="spin-odds-toggle">
              <Info className="w-3.5 h-3.5" /> Odds
            </button>
            <button onClick={() => !busy && onClose()} disabled={busy} aria-label="Close" className="w-9 h-9 rounded-full bg-white/[0.07] flex items-center justify-center text-white/70 disabled:opacity-30">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {odds ? (
          <div className="mt-4 rounded-2xl bg-black/30 ring-1 ring-white/10 divide-y divide-white/[0.06]" data-testid="spin-odds">
            {SPIN_SEGMENTS.map((seg) => (
              <div key={seg.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: seg.color }}>
                  <SegIcon icon={seg.icon} className="w-4 h-4 text-white" />
                </span>
                <span className="flex-1 text-[12.5px] text-white/80">{seg.detail}</span>
                <span className="text-[12.5px] font-black text-white tabular-nums">{oddsText(seg)}</span>
              </div>
            ))}
            <p className="px-3 py-2 text-[11px] text-white/40">The server picks every result with a secure random number using exactly these odds. Spins are free and can’t be bought.</p>
          </div>
        ) : (
          <Wheel angle={angle} busy={busy} highlight={result && !busy ? result.index : null} />
        )}

        {result && winning && !busy ? (
          <ResultCard r={result} seg={winning} />
        ) : (
          <p className="mt-1 text-center text-[12px] text-white/45 h-5">{busy ? 'Good luck…' : ready ? 'Tap SPIN to try your luck' : `Next free spin in ${hms(left)}`}</p>
        )}
        {err && <p className="mt-2 text-center text-sm text-rose-300">{err}</p>}

        <div className="mt-4 grid gap-2">
          {canSpin ? (
            <button onClick={spin} className="h-14 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-black text-lg font-black shadow-[0_6px_0_#92400e] active:translate-y-[3px] active:shadow-[0_3px_0_#92400e] transition" data-testid="spin-go">
              {result?.respin ? 'SPIN AGAIN — FREE' : 'SPIN'}
            </button>
          ) : (
            <button onClick={onClose} disabled={busy} className="h-14 rounded-2xl bg-white/[0.08] text-white font-black disabled:opacity-40" data-testid="spin-done">
              {busy ? 'Spinning…' : result ? 'Awesome!' : `Come back in ${humanLeft(left)}`}
            </button>
          )}
        </div>
        <ActiveBoosts className="mt-3 justify-center" />
        <p className="mt-2 text-center text-[10.5px] text-white/30">{s.spin.total > 0 ? `${s.spin.total.toLocaleString()} spin${s.spin.total === 1 ? '' : 's'} so far` : 'Your first spin is on us'}</p>
      </div>
    </div>
  );
}

function Wheel({ angle, busy, highlight }: { angle: number; busy: boolean; highlight: number | null }) {
  const lights = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  return (
    <div className="relative mx-auto mt-4 w-full max-w-[320px] aspect-square select-none" data-testid="spin-wheel">
      {/* pointer */}
      <div className="absolute left-1/2 -top-1 -translate-x-1/2 z-20 drop-shadow-[0_3px_6px_rgba(0,0,0,0.6)]">
        <svg width="34" height="40" viewBox="0 0 34 40" aria-hidden>
          <path d="M17 39 L3 9 A14 14 0 1 1 31 9 Z" fill="#facc15" stroke="#78350f" strokeWidth="2" />
          <circle cx="17" cy="13" r="5" fill="#78350f" />
        </svg>
      </div>
      <svg viewBox="-160 -160 320 320" className="w-full h-full">
        <defs>
          <radialGradient id="rimg" cx="50%" cy="50%" r="50%">
            <stop offset="88%" stopColor="#3b0764" />
            <stop offset="100%" stopColor="#1e0533" />
          </radialGradient>
          <radialGradient id="shine" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle r="158" fill="url(#rimg)" stroke="#facc15" strokeWidth="3" />
        {lights.map((i) => {
          const a = ((i * 15 - 90) * Math.PI) / 180;
          const on = busy ? (Math.floor(angle / 15) + i) % 2 === 0 : i % 2 === 0;
          return <circle key={i} cx={Math.cos(a) * 148} cy={Math.sin(a) * 148} r="4.2" fill={on ? '#fde68a' : '#78350f'} style={on ? { filter: 'drop-shadow(0 0 4px #fde68a)' } : undefined} />;
        })}
        <g transform={`rotate(${angle})`}>
          {SPIN_SEGMENTS.map((seg, i) => {
            const mid = i * SEG + SEG / 2;
            const lit = highlight === i;
            return (
              <g key={seg.id}>
                <path d={slice(i, 136)} fill={seg.color} stroke="#1e0533" strokeWidth="2" opacity={highlight !== null && !lit ? 0.45 : 1} />
                <g transform={`rotate(${mid})`}>
                  {/* Nested <svg> icon (not foreignObject — that misplaces content on iOS Safari). */}
                  <SegIcon icon={seg.icon} x={-11} y={-128} width={22} height={22} color={seg.id === 'jackpot' ? '#78350f' : '#ffffff'} />
                  {/* Label runs along the radius, from the rim toward the hub. */}
                  <text transform="translate(0 -98) rotate(90)" dominantBaseline="central" fontSize={seg.label.length > 7 ? 11 : seg.label.length > 4 ? 13 : 16} fontWeight="900" fill={seg.id === 'jackpot' ? '#78350f' : '#fff'} style={{ paintOrder: 'stroke', stroke: seg.id === 'jackpot' ? 'none' : 'rgba(0,0,0,0.35)', strokeWidth: 3, letterSpacing: '0.02em' }}>
                    {seg.label}
                  </text>
                </g>
              </g>
            );
          })}
        </g>
        <circle r="136" fill="url(#shine)" pointerEvents="none" />
        <circle r="30" fill="#1e0533" stroke="#facc15" strokeWidth="4" />
        <text y="6" textAnchor="middle" fontSize="15" fontWeight="900" fill="#facc15">
          RA
        </text>
      </svg>
    </div>
  );
}

function ResultCard({ r, seg }: { r: SpinResult; seg: SpinSegment }) {
  const item = r.item ? findItem(r.item) : null;
  const title =
    seg.id === 'jackpot'
      ? 'JACKPOT!'
      : r.coins
        ? `+${r.coins.toLocaleString()} Rival Coins`
        : r.xp
          ? `+${r.xp} XP`
          : r.boosts.length === 2
            ? 'FRENZY!'
            : r.boosts[0] === 'coins2x'
              ? '2× Coins activated'
              : r.boosts[0] === 'xp2x'
                ? '2× XP activated'
                : r.shields
                  ? 'Streak Shield'
                  : item
                    ? 'Mystery item!'
                    : r.respin
                      ? 'Free respin!'
                      : seg.label;
  return (
    <div className="mt-3 rounded-2xl p-3 flex items-center gap-3 ring-1 animate-[ra-pop_0.35s_ease-out]" style={{ background: `${seg.color}26`, borderColor: seg.color, boxShadow: `0 0 30px ${seg.color}44` }} data-testid="spin-result">
      {item ? (
        <ItemImage item={item} size="sm" badge={false} className="w-14 shrink-0" />
      ) : r.coins ? (
        <RivalCoin size={48} detail="full" />
      ) : (
        <span className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: seg.color }}>
          <SegIcon icon={seg.icon} className="w-7 h-7 text-white" />
        </span>
      )}
      <div className="min-w-0">
        <div className="text-lg font-black text-white leading-tight" data-testid="spin-result-title">
          {title}
        </div>
        <div className="text-[12px] text-white/65">{item ? `${item.name} is in your wardrobe.` : seg.id === 'item' && r.coins ? 'You own every item in that tier — here are coins instead.' : r.coins ? 'Added to your balance.' : r.xp ? 'Added to your level and season pass.' : seg.detail}</div>
      </div>
      <style>{`@keyframes ra-pop{0%{transform:scale(.85);opacity:0}100%{transform:scale(1);opacity:1}}`}</style>
    </div>
  );
}

/** Running power-ups with countdowns (header strip, spin sheet). */
export function ActiveBoosts({ className = '' }: { className?: string }) {
  const s = useUserStore();
  const now = useNow() + s.clockSkew;
  const c = Math.max(0, s.boosts.coins2x - now);
  const x = Math.max(0, s.boosts.xp2x - now);
  if (!c && !x && !s.shields) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`} data-testid="active-boosts">
      {c > 0 && (
        <span className="h-7 px-2.5 rounded-full bg-emerald-500/20 ring-1 ring-emerald-400/40 text-emerald-200 text-[11.5px] font-black flex items-center gap-1 tabular-nums" title="Double coins from every game">
          <Coins className="w-3.5 h-3.5" /> 2× COINS {hms(c)}
        </span>
      )}
      {x > 0 && (
        <span className="h-7 px-2.5 rounded-full bg-violet-500/20 ring-1 ring-violet-400/40 text-violet-200 text-[11.5px] font-black flex items-center gap-1 tabular-nums" title="Double XP from every game and quest">
          <Sparkles className="w-3.5 h-3.5" /> 2× XP {hms(x)}
        </span>
      )}
      {s.shields > 0 && (
        <span className="h-7 px-2.5 rounded-full bg-cyan-500/20 ring-1 ring-cyan-400/40 text-cyan-200 text-[11.5px] font-black flex items-center gap-1" title="Your next 1v1 loss won't break your win streak">
          <Shield className="w-3.5 h-3.5" /> SHIELD{s.shields > 1 ? ` ×${s.shields}` : ''}
        </span>
      )}
    </div>
  );
}

/** Strip under the header while a power-up is running. */
export function BoostStrip() {
  const s = useUserStore();
  if (s.phase !== 'ready') return null;
  return <ActiveBoosts className="px-4 pt-2 justify-center max-w-3xl mx-auto" />;
}
