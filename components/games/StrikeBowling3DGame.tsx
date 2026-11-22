'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useStructuralMemo, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import { COSMETICS_CATALOG } from '@/lib/cosmetics-catalog';
import { MARK_PATHS } from '@/components/brand/RivalArcadeLogo';
import { mulberry32, randomSeed } from '@/lib/rng';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { MoveHorizontal, ArrowUp, RotateCw, Lock, Check, X } from 'lucide-react';

/**
 * STRIKE BOWLING — ten frames in a neon disco bowling alley, first person.
 *
 * Controls
 *  · Drag sideways / down on the approach to line up and step back (more run-up = more power).
 *    Touch the ball itself to place it anywhere on the approach.
 *  · Twirl a circle (or use the spin dial) to set your spin: each circle adds a step of hook.
 *  · Swipe up to bowl: the swipe's direction aims, its speed is the ball speed, bending the end
 *    adds extra hook.
 *
 * Strategy
 *  · Every match has an oil pattern (same for everyone, from the match seed): on SHORT oil the ball
 *    hooks early, on LONG oil it hooks late. The hook only bites once the ball leaves the oil.
 *  · Faster balls hook less; slower balls hook more. Run-up adds speed.
 *  · Strikes come from the pocket (just beside the head pin) at a 4–6° entry angle.
 *  · Splits are named; converting one is worth a bonus.
 *
 * Score (small numbers): 1 per pin · spare +2 · strike +3 · split pick-up +3 · turkey +5.
 * No randomness: physics runs on a fixed step, so the same throw always gives the same result.
 * Ball finishes in the locker are cosmetic only; the premium ones are earned by bowling.
 */

const LANE_HALF = 0.53;
const GUTTER = 0.66;
const BALL_R = 0.109;
const PIN_R = 0.062;
const HEAD_Z = -18.3;
const PIT_Z = -19.6;
const SPACING = 0.3048;
const Z_MIN = 0.35; // closest to the foul line
const Z_MAX = 3.4; // furthest back on the approach
const STEP = 1 / 240;

type Phase = 'ready' | 'playing' | 'over';
type CamMode = 'auto' | 'bowler' | 'chase' | 'side' | 'top' | 'ball';
const CAMS: { id: CamMode; label: string }[] = [
  { id: 'auto', label: 'AUTO' },
  { id: 'bowler', label: 'BOWLER' },
  { id: 'chase', label: 'CHASE' },
  { id: 'side', label: 'SIDE' },
  { id: 'top', label: 'OVERHEAD' },
  { id: 'ball', label: 'BALL CAM' },
];
interface Pin {
  g: THREE.Group;
  num: number;
  x0: number;
  z0: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  up: boolean;
  tilt: number;
  fallDir: number;
  gone: boolean;
}

const RACK: [number, number][] = [];
for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) RACK.push([(i - r / 2) * SPACING, HEAD_Z - r * SPACING * 0.866]);

const OILS = [
  { id: 'short', name: 'SHORT OIL', ft: 35, end: -8.6, tip: 'Hooks early: less spin, play straighter.' },
  { id: 'house', name: 'HOUSE SHOT', ft: 40, end: -11, tip: 'Classic: hit the pocket from the 2nd arrow.' },
  { id: 'long', name: 'LONG OIL', ft: 47, end: -13.6, tip: 'Hooks late: add spin and roll it slower.' },
] as const;

// ------------------------------------------------------------------------------------- balls

type SkinKind = 'swirl' | 'pearl' | 'galaxy' | 'flame' | 'chrome' | 'holo' | 'venom' | 'gold';
interface Skin {
  id: string;
  name: string;
  kind: SkinKind;
  a: string;
  b: string;
  c: string;
  unlock?: { key: keyof BowlStats; n: number; label: string };
}
const SKINS: Skin[] = [
  { id: 'signature', name: 'Signature', kind: 'swirl', a: '', b: '#111827', c: '#ffffff' },
  { id: 'pearl', name: 'Pearl Storm', kind: 'pearl', a: '#e0e7ff', b: '#818cf8', c: '#f0abfc' },
  { id: 'galaxy', name: 'Galaxy', kind: 'galaxy', a: '#7c3aed', b: '#22d3ee', c: '#f472b6', unlock: { key: 'games', n: 3, label: 'Bowl 3 games' } },
  { id: 'inferno', name: 'Inferno', kind: 'flame', a: '#7f1d1d', b: '#f97316', c: '#fde047', unlock: { key: 'strikes', n: 10, label: '10 strikes' } },
  { id: 'venom', name: 'Venom', kind: 'venom', a: '#052e16', b: '#84cc16', c: '#d9f99d', unlock: { key: 'spares', n: 15, label: '15 spares' } },
  { id: 'chrome', name: 'Chrome Royale', kind: 'chrome', a: '#e5e7eb', b: '#94a3b8', c: '#ffffff', unlock: { key: 'best', n: 120, label: 'Bowl a 120+ game' } },
  { id: 'holo', name: 'Holo Prism', kind: 'holo', a: '#f0abfc', b: '#67e8f9', c: '#fde68a', unlock: { key: 'turkeys', n: 1, label: 'Roll a turkey' } },
  { id: 'gold', name: 'Gold Crown', kind: 'gold', a: '#fbbf24', b: '#b45309', c: '#fff7c2', unlock: { key: 'best', n: 200, label: 'Bowl a 200 game' } },
];
interface BowlStats {
  games: number;
  strikes: number;
  spares: number;
  turkeys: number;
  best: number;
}
const STATS_KEY = 'ra.bowl.v1';
function loadStats(): BowlStats & { ball: string } {
  const d = { games: 0, strikes: 0, spares: 0, turkeys: 0, best: 0, ball: 'signature' };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem(STATS_KEY) ?? '{}') };
  } catch {
    return d;
  }
}
function saveStats(s: BowlStats & { ball: string }) {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}
const unlocked = (sk: Skin, st: BowlStats) => !sk.unlock || st[sk.unlock.key] >= sk.unlock.n;

/** A detailed resin coverstock: swirls, flecks, an engraved crest and the weight. 1024×512 equirect. */
function ballTexture(sk: Skin, accent: string): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const A = new THREE.Color(sk.a || accent);
  const B = new THREE.Color(sk.b);
  const C = new THREE.Color(sk.c);
  const img = g.createImageData(W, H);
  const rng = mulberry32(sk.id.length * 977 + 13);
  const ph = [rng() * 6, rng() * 6, rng() * 6];
  const mix = new THREE.Color();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x / W) * Math.PI * 2;
      const v = (y / H) * Math.PI;
      // seamless around the ball: build the pattern from sin/cos of the longitude
      const su = Math.sin(u);
      const cu = Math.cos(u);
      let t: number;
      switch (sk.kind) {
        case 'galaxy': {
          const n = Math.sin(su * 3 + v * 4 + ph[0]) * Math.sin(cu * 2.5 - v * 3 + ph[1]) + 0.5 * Math.sin(su * 7 + cu * 5 + v * 9);
          t = Math.max(0, n) ** 1.4;
          mix.setRGB(0.03, 0.01, 0.09).lerp(A, Math.min(1, t * 1.2)).lerp(B, Math.max(0, Math.sin(v * 3 + su * 2 + ph[2])) * t * 0.8);
          break;
        }
        case 'flame': {
          const n = Math.sin(v * 10 + Math.sin(u * 3 + ph[0]) * 3 + Math.sin(su * 6) * 1.5);
          t = (0.5 + 0.5 * n) ** 3;
          mix.copy(A).lerp(B, t).lerp(C, Math.max(0, t - 0.6) * 2.2);
          break;
        }
        case 'chrome': {
          t = 0.5 + 0.5 * Math.sin(v * 6 + su * 2);
          mix.copy(A).lerp(B, t * 0.4);
          break;
        }
        case 'holo': {
          const h = (x / W + 0.25 * Math.sin(v * 4 + su * 3) + 0.2 * v) % 1;
          mix.setHSL((h + 1) % 1, 0.75, 0.72);
          t = 0;
          break;
        }
        case 'gold': {
          t = 0.5 + 0.5 * Math.sin(v * 9 + Math.sin(u * 2 + ph[1]) * 2.5);
          mix.copy(A).lerp(B, t * 0.45).lerp(C, Math.max(0, t - 0.85) * 4);
          break;
        }
        case 'venom': {
          const n = Math.sin(su * 5 + v * 7 + Math.sin(cu * 4 + v * 5 + ph[0]) * 2.2);
          t = Math.abs(n) < 0.18 ? 1 : 0.5 + 0.5 * n * 0.3;
          mix.copy(A).lerp(B, Math.abs(n) < 0.18 ? 1 : (0.5 + 0.5 * n) * 0.35);
          break;
        }
        default: {
          // swirl / pearl: marbled reactive resin
          const n = Math.sin(su * 2.2 + v * 3.1 + 2.6 * Math.sin(cu * 3 + v * 5 + ph[0]) + 1.6 * Math.sin(su * 6 - v * 2 + ph[1]));
          t = 0.5 + 0.5 * n;
          if (sk.kind === 'pearl') mix.copy(A).lerp(B, t * 0.8).lerp(C, Math.max(0, Math.sin(v * 8 + su * 4)) * 0.35);
          else mix.copy(A).lerp(B, t ** 2 * 0.85).lerp(C, Math.max(0, t - 0.92) * 6);
        }
      }
      const i = (y * W + x) * 4;
      img.data[i] = Math.min(255, mix.r * 255);
      img.data[i + 1] = Math.min(255, mix.g * 255);
      img.data[i + 2] = Math.min(255, mix.b * 255);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // flecks / stars
  for (let k = 0; k < (sk.kind === 'galaxy' ? 900 : 260); k++) {
    g.fillStyle = sk.kind === 'galaxy' ? `rgba(255,255,255,${0.4 + rng() * 0.6})` : `rgba(${Math.round(C.r * 255)},${Math.round(C.g * 255)},${Math.round(C.b * 255)},${0.25 + rng() * 0.4})`;
    const r = sk.kind === 'galaxy' ? rng() * 1.6 + 0.3 : rng() * 1.2 + 0.4;
    g.beginPath();
    g.arc(rng() * W, rng() * H, r, 0, Math.PI * 2);
    g.fill();
  }
  // engraved crest + weight on the side facing the bowler at address
  const lx = W * 0.25;
  const ly = H * 0.62;
  g.save();
  g.translate(lx - 46, ly - 46);
  g.scale(1.45, 1.45);
  g.globalAlpha = 0.85;
  g.strokeStyle = sk.kind === 'gold' || sk.kind === 'chrome' ? '#3b2a06' : '#fde68a';
  g.lineWidth = 3;
  g.stroke(new Path2D(MARK_PATHS.shield));
  g.fillStyle = g.strokeStyle;
  g.fill(new Path2D(MARK_PATHS.crown));
  g.lineWidth = 4;
  for (const d of MARK_PATHS.r) g.stroke(new Path2D(d));
  g.restore();
  g.globalAlpha = 0.8;
  g.fillStyle = sk.kind === 'gold' || sk.kind === 'chrome' ? '#3b2a06' : '#fde68a';
  g.font = '900 22px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('RIVAL · 15 LB', lx, ly + 72);
  g.globalAlpha = 1;
  return c;
}

// ------------------------------------------------------------------------------------- scoring

/** Standard ten-pin running totals per frame (null = not decided yet). */
function frameTotals(rolls: number[][]): (number | null)[] {
  const flat: number[] = [];
  const starts: number[] = [];
  rolls.forEach((fr) => {
    starts.push(flat.length);
    flat.push(...fr);
  });
  const out: (number | null)[] = [];
  let total = 0;
  let open = false;
  for (let f = 0; f < 10; f++) {
    const fr = rolls[f];
    if (open || !fr || !fr.length) {
      out.push(null);
      open = true;
      continue;
    }
    const i = starts[f];
    let add: number | null = null;
    if (f < 9) {
      if (fr[0] === 10) add = flat.length >= i + 3 ? 10 + flat[i + 1] + flat[i + 2] : null;
      else if (fr.length < 2) add = null;
      else if (fr[0] + fr[1] === 10) add = flat.length >= i + 3 ? 10 + flat[i + 2] : null;
      else add = fr[0] + fr[1];
    } else {
      const need = fr[0] === 10 || (fr.length >= 2 && fr[0] + fr[1] === 10) ? 3 : 2;
      add = fr.length >= need ? fr.reduce((a, b) => a + b, 0) : null;
    }
    if (add == null) {
      out.push(null);
      open = true;
    } else {
      total += add;
      out.push(total);
    }
  }
  return out;
}
function frameMarks(fr: number[], tenth: boolean): string[] {
  const out: string[] = [];
  for (let k = 0; k < fr.length; k++) {
    const n = fr[k];
    if (!tenth) {
      if (k === 0) out.push(n === 10 ? 'X' : n === 0 ? '-' : String(n));
      else out.push(fr[0] + n === 10 ? '/' : n === 0 ? '-' : String(n));
    } else {
      const prevMark = out[k - 1];
      const fresh = k === 0 || prevMark === 'X' || prevMark === '/';
      if (n === 10 && fresh) out.push('X');
      else if (!fresh && fr[k - 1] + n === 10) out.push('/');
      else out.push(n === 0 ? '-' : String(n));
    }
  }
  return out;
}
type CardFrame = { m: string[]; t: number | null };

// ------------------------------------------------------------------------------------- big texts

type Shout = { id: number; text: string; sub?: string; tone: 'strike' | 'spare' | 'nice' | 'split' | 'bad' | 'unlock' };
const SHOUT_STYLE: Record<Shout['tone'], { fill: string; glow: string }> = {
  strike: { fill: 'linear-gradient(180deg,#fff7c2,#facc15 45%,#f97316)', glow: '#f59e0b' },
  spare: { fill: 'linear-gradient(180deg,#ecfeff,#22d3ee 50%,#6366f1)', glow: '#22d3ee' },
  nice: { fill: 'linear-gradient(180deg,#fdf4ff,#f0abfc 50%,#c026d3)', glow: '#e879f9' },
  split: { fill: 'linear-gradient(180deg,#fff1f2,#fb7185 50%,#be123c)', glow: '#fb7185' },
  bad: { fill: 'linear-gradient(180deg,#f1f5f9,#94a3b8)', glow: '#64748b' },
  unlock: { fill: 'linear-gradient(180deg,#fefce8,#a3e635 50%,#16a34a)', glow: '#a3e635' },
};

const spinLabel = (s: number) => (Math.abs(s) < 0.15 ? 'NO SPIN' : `${s < 0 ? '◀ HOOK LEFT' : 'HOOK RIGHT ▶'} ${Math.abs(s).toFixed(1)}`);

export default function StrikeBowling3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const stableAvatar = useStructuralMemo(avatar);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hud, pushHud] = useThrottledHud({
    score: 0,
    frame: 1,
    ball: 1,
    standing: 10,
    total: 0,
    card: [] as CardFrame[],
    spin: 0,
    idle: false,
    bx: 0,
    by: 0,
    oil: 1,
    entry: '',
    power: 0,
    held: false,
  });
  const [shout, setShout] = useState<Shout | null>(null);
  const [locker, setLocker] = useState(false);
  const [cam, setCam] = useState<CamMode>('auto');
  const [stats, setStats] = useState<(BowlStats & { ball: string }) | null>(null);
  const trail = useRef<HTMLCanvasElement | null>(null);
  const trailPts = useRef<{ x: number; y: number; t: number }[]>([]);
  const api = useRef({
    start: () => {},
    drag: (_dx: number, _dy: number, _ph: 'start' | 'move' | 'end', _speed: number, _sx: number, _sy: number) => {},
    setSpin: (_s: number) => {},
    setSkin: (_id: string) => {},
    setCam: (_m: CamMode) => {},
  });
  const shoutSeq = useRef(0);
  const doShout = useCallback((text: string, tone: Shout['tone'], sub?: string) => {
    shoutSeq.current += 1;
    setShout({ id: shoutSeq.current, text, tone, sub });
  }, []);
  const shoutRef = useLatest(doShout);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read saved stats once
    setStats(loadStats());
    try {
      setCam((localStorage.getItem('ra.bowl.cam') as CamMode) || 'auto');
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    if (!shout) return;
    const t = setTimeout(() => setShout((s) => (s?.id === shout.id ? null : s)), shout.tone === 'strike' ? 2100 : 1600);
    return () => clearTimeout(t);
  }, [shout]);

  // Glowing swipe trail (screen space).
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = trail.current;
      if (!c) return;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== w * 2) {
        c.width = w * 2;
        c.height = h * 2;
      }
      const g = c.getContext('2d')!;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.clearRect(0, 0, w, h);
      const now = performance.now();
      const pts = trailPts.current.filter((p) => now - p.t < 520);
      trailPts.current = pts;
      if (pts.length < 2) return;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const [width, color] of [
        [16, 'rgba(244,114,182,0.18)'],
        [9, 'rgba(34,211,238,0.45)'],
        [3.5, 'rgba(255,255,255,0.95)'],
      ] as const) {
        g.strokeStyle = color;
        for (let i = 1; i < pts.length; i++) {
          const a = 1 - (now - pts[i].t) / 520;
          g.globalAlpha = Math.max(0, a);
          g.lineWidth = width * (0.4 + 0.6 * a);
          g.beginPath();
          g.moveTo(pts[i - 1].x, pts[i - 1].y);
          g.lineTo(pts[i].x, pts[i].y);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({
    onDrag: (s, ph) => {
      if (ph === 'start') trailPts.current = [];
      trailPts.current.push({ x: s.startX + s.dx, y: s.startY + s.dy, t: performance.now() });
      api.current.drag(s.dx, s.dy, ph, s.speed, s.startX, s.startY);
    },
  });

  const { hostRef } = useGameEngine(
    {
      background: 0x07040f,
      fog: { color: 0x0b0618, density: 0.01 },
      camera: { fov: 50, near: 0.05, far: 60, position: [0, 1.45, 4.3], lookAt: [0, -2.2, -14] },
      exposure: 1.12,
      bloom: { strength: 0.32, radius: 0.45, threshold: 0.9 },
      environment: 0.8,
      studio: { top: 0xffffff, left: 0xf472b6, right: 0x22d3ee },
      grade: { saturation: 1.08, vignette: 0.28 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      const testMode = process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1';
      const feel = new CameraFeel();
      engine.onResize((_w, _h, aspect) => {
        camera.fov = aspect < 0.7 ? 60 : 48;
        camera.updateProjectionMatrix();
      });
      const own = <T,>(x: T) => engine.own(x as never) as T;

      // ------------------------------------------------------------------ lighting
      const hemi = new THREE.HemisphereLight(0xf5f3ff, 0x2a2140, 1.0);
      scene.add(hemi);
      const pinLight = new THREE.SpotLight(0xffffff, 30, 12, 0.5, 0.6, 1.4);
      pinLight.position.set(0, 4, HEAD_Z + 1.5);
      pinLight.target.position.set(0, 0, HEAD_Z - 0.4);
      pinLight.castShadow = quality.shadows;
      scene.add(pinLight, pinLight.target);
      const laneLight = new THREE.DirectionalLight(0xffffff, 1.25);
      laneLight.position.set(0, 6, 2);
      scene.add(laneLight);
      // clean white house lights down the lane, so the lane and the ball always read clearly
      for (const z of [-2, -7, -12, -16.5]) {
        const l = new THREE.PointLight(0xfff8ee, 9, 8, 1.5);
        l.position.set(0, 2.6, z);
        scene.add(l);
      }
      // a soft light that rides with the ball
      const ballLight = new THREE.PointLight(0xffffff, 2.2, 1.6, 1.8);
      scene.add(ballLight);
      const keyLight = new THREE.PointLight(0xfff1d6, 6, 6, 1.6);
      keyLight.position.set(0, 1.6, 1.6);
      scene.add(keyLight);

      // ------------------------------------------------------------------ lane + approach
      const laneC = document.createElement('canvas');
      laneC.width = 256;
      laneC.height = 2048;
      {
        const g = laneC.getContext('2d')!;
        for (let i = 0; i < 39; i++) {
          g.fillStyle = i % 2 ? '#d9a865' : '#e6bb7c';
          g.fillRect((i / 39) * 256, 0, 256 / 39 + 1, 2048);
          g.fillStyle = 'rgba(80,40,10,0.2)';
          g.fillRect((i / 39) * 256, 0, 1, 2048);
        }
        for (let k = 0; k < 40; k++) {
          g.fillStyle = 'rgba(90,50,15,0.07)';
          g.fillRect(0, k * 51, 256, 2);
        }
        const gr = g.createLinearGradient(0, 0, 0, 2048);
        gr.addColorStop(0, 'rgba(255,255,255,0.2)');
        gr.addColorStop(0.45, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 256, 2048);
        g.fillStyle = '#5b1a0a';
        for (let k = 0; k < 7; k++) {
          const x = 256 * (0.14 + k * 0.12);
          const y = 2048 * (1 - 4.6 / 19.6) + Math.abs(k - 3) * 20;
          g.beginPath();
          g.moveTo(x, y - 26);
          g.lineTo(x - 7, y + 4);
          g.lineTo(x + 7, y + 4);
          g.fill();
        }
        for (let k = 0; k < 5; k++) {
          g.beginPath();
          g.arc(256 * (0.18 + k * 0.16), 2048 * (1 - 2 / 19.6), 4, 0, Math.PI * 2);
          g.fill();
        }
      }
      const laneTex = own(new THREE.CanvasTexture(laneC));
      laneTex.colorSpace = THREE.SRGBColorSpace;
      laneTex.anisotropy = 8;
      const lane = new THREE.Mesh(own(new THREE.PlaneGeometry(LANE_HALF * 2, 19.6)), own(new THREE.MeshPhysicalMaterial({ map: laneTex, roughness: 0.22, metalness: 0.02, clearcoat: 0.8, clearcoatRoughness: 0.08 })));
      lane.rotation.x = -Math.PI / 2;
      lane.position.z = -9.8;
      lane.receiveShadow = quality.shadows;
      scene.add(lane);
      // oil sheen (length depends on the pattern)
      const oilMat = own(new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending }));
      const oilSheet = new THREE.Mesh(own(new THREE.PlaneGeometry(LANE_HALF * 1.6, 1)), oilMat);
      oilSheet.rotation.x = -Math.PI / 2;
      scene.add(oilSheet);
      // approach: lots of room to step back
      const apC = document.createElement('canvas');
      apC.width = 256;
      apC.height = 512;
      {
        const g = apC.getContext('2d')!;
        for (let i = 0; i < 24; i++) {
          g.fillStyle = i % 2 ? '#c99358' : '#d4a066';
          g.fillRect((i / 24) * 256, 0, 256 / 24 + 1, 512);
        }
        g.fillStyle = '#5b1a0a';
        for (const yy of [0.25, 0.62]) for (let k = 0; k < 5; k++) {
          g.beginPath();
          g.arc(256 * (0.22 + k * 0.14), 512 * yy, 4.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      const apTex = own(new THREE.CanvasTexture(apC));
      apTex.colorSpace = THREE.SRGBColorSpace;
      const approach = new THREE.Mesh(own(new THREE.PlaneGeometry(2.2, 5)), own(new THREE.MeshStandardMaterial({ map: apTex, roughness: 0.4 })));
      approach.rotation.x = -Math.PI / 2;
      approach.position.set(0, -0.001, 2.5);
      approach.receiveShadow = quality.shadows;
      scene.add(approach);
      const foul = new THREE.Mesh(own(new THREE.BoxGeometry(2.2, 0.01, 0.04)), own(new THREE.MeshStandardMaterial({ color: 0xff2d55, emissive: 0xff2d55, emissiveIntensity: 1.6 })));
      foul.position.set(0, 0.004, 0);
      scene.add(foul);
      // approach edge strips
      for (const s of [-1, 1]) {
        const st = new THREE.Mesh(own(new THREE.BoxGeometry(0.04, 0.02, 5)), own(new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0xf472b6, emissiveIntensity: 1.2 })));
        st.position.set(s * 1.1, 0.01, 2.5);
        scene.add(st);
      }
      // gutters + chase-light rails
      const gutterGeo = own(new THREE.CylinderGeometry(0.12, 0.12, 19.6, 12, 1, true, 0, Math.PI));
      const gutterMat = own(new THREE.MeshStandardMaterial({ color: 0x241c3c, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }));
      const chase: THREE.MeshStandardMaterial[] = [];
      const CHASE_N = 28;
      const chaseGeo = own(new THREE.BoxGeometry(0.05, 0.06, 19.6 / CHASE_N - 0.05));
      for (const s of [-1, 1]) {
        const gt = new THREE.Mesh(gutterGeo, gutterMat);
        gt.rotation.x = -Math.PI / 2;
        gt.rotation.z = Math.PI;
        gt.position.set(s * (LANE_HALF + 0.12), 0.0, -9.8);
        scene.add(gt);
        for (let i = 0; i < CHASE_N; i++) {
          const m = own(new THREE.MeshStandardMaterial({ color: s < 0 ? 0xa78bfa : 0x22d3ee, emissive: s < 0 ? 0xa78bfa : 0x22d3ee, emissiveIntensity: 0.6 }));
          const seg = new THREE.Mesh(chaseGeo, m);
          seg.position.set(s * (GUTTER + 0.1), 0.06, -(i + 0.5) * (19.6 / CHASE_N));
          scene.add(seg);
          chase.push(m);
        }
      }
      // pit + back wall + masking unit with the RivalArcade sign
      const pit = new THREE.Mesh(own(new THREE.BoxGeometry(2.2, 0.4, 1)), own(new THREE.MeshStandardMaterial({ color: 0x050308 })));
      pit.position.set(0, -0.2, PIT_Z - 0.5);
      scene.add(pit);
      const back = new THREE.Mesh(own(new THREE.PlaneGeometry(14, 6)), own(new THREE.MeshStandardMaterial({ color: 0x0e0920, roughness: 0.9 })));
      back.position.set(0, 1.8, PIT_Z - 1);
      scene.add(back);
      const signC = document.createElement('canvas');
      signC.width = 1024;
      signC.height = 300;
      const signTex = own(new THREE.CanvasTexture(signC));
      signTex.colorSpace = THREE.SRGBColorSpace;
      const drawSign = (flash = 0) => {
        const g = signC.getContext('2d')!;
        g.clearRect(0, 0, 1024, 300);
        const bg = g.createLinearGradient(0, 0, 0, 300);
        bg.addColorStop(0, '#120a26');
        bg.addColorStop(1, '#07040f');
        g.fillStyle = bg;
        g.beginPath();
        g.roundRect(8, 8, 1008, 284, 40);
        g.fill();
        g.lineWidth = 10;
        const edge = g.createLinearGradient(0, 0, 1024, 0);
        edge.addColorStop(0, '#f472b6');
        edge.addColorStop(0.5, '#fde047');
        edge.addColorStop(1, '#22d3ee');
        g.strokeStyle = edge;
        g.shadowColor = '#f472b6';
        g.shadowBlur = 24;
        g.stroke();
        // crest
        g.save();
        g.translate(70, 30);
        g.scale(3.7, 3.7);
        g.shadowColor = '#fbbf24';
        g.shadowBlur = 10;
        g.fillStyle = '#101014';
        g.strokeStyle = '#fbbf24';
        g.lineWidth = 3;
        const sh = new Path2D(MARK_PATHS.shield);
        g.fill(sh);
        g.stroke(sh);
        g.fillStyle = '#fbbf24';
        g.fill(new Path2D(MARK_PATHS.crown));
        g.lineWidth = 4.4;
        for (const d of MARK_PATHS.r) g.stroke(new Path2D(d));
        g.restore();
        g.shadowBlur = 26;
        // fit "RIVAL ARCADE" into the space right of the crest
        let fs = 130;
        g.font = `${fs}px 'Lilita One', 'Arial Black', sans-serif`;
        const gap = 24;
        const fit = () => g.measureText('RIVAL').width + gap + g.measureText('ARCADE').width;
        while (fit() > 680 && fs > 60) {
          fs -= 4;
          g.font = `${fs}px 'Lilita One', 'Arial Black', sans-serif`;
        }
        const x0 = 300 + (680 - fit()) / 2;
        const x1 = x0 + g.measureText('RIVAL').width + gap;
        g.textBaseline = 'middle';
        g.textAlign = 'left';
        g.shadowColor = '#ffffff';
        g.fillStyle = flash > 0 ? `hsl(${(flash * 900) % 360},100%,80%)` : '#ffffff';
        g.fillText('RIVAL', x0, 150);
        const gold = g.createLinearGradient(0, 80, 0, 210);
        gold.addColorStop(0, '#fff1b8');
        gold.addColorStop(0.5, '#fbbf24');
        gold.addColorStop(1, '#b45309');
        g.fillStyle = gold;
        g.shadowColor = '#f59e0b';
        g.fillText('ARCADE', x1, 150);
        g.shadowBlur = 0;
        g.font = '900 26px system-ui, sans-serif';
        g.fillStyle = 'rgba(255,255,255,0.65)';
        g.textAlign = 'center';
        g.fillText('S T R I K E   L A N E S', 640, 250);
        signTex.needsUpdate = true;
      };
      drawSign();
      void document.fonts?.load("130px 'Lilita One'").then(() => drawSign());
      const sign = new THREE.Mesh(own(new THREE.PlaneGeometry(2.6, 0.76)), own(new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, transparent: true })));
      sign.position.set(0, 1.02, PIT_Z + 0.25);
      scene.add(sign);
      const mask = new THREE.Mesh(own(new THREE.BoxGeometry(3, 0.9, 0.2)), own(new THREE.MeshStandardMaterial({ color: 0x0a0614, roughness: 0.6 })));
      mask.position.set(0, 1.02, PIT_Z + 0.12);
      scene.add(mask);
      // neighbouring lanes, glowing
      const sideLaneMat = own(new THREE.MeshStandardMaterial({ color: 0x7a5530, roughness: 0.35 }));
      for (const s of [-1, 1]) {
        const sl = new THREE.Mesh(own(new THREE.PlaneGeometry(1.1, 24)), sideLaneMat);
        sl.rotation.x = -Math.PI / 2;
        sl.position.set(s * 1.75, -0.01, -8);
        scene.add(sl);
        const glow = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, 0.03, 24)), own(new THREE.MeshStandardMaterial({ color: s < 0 ? 0xf472b6 : 0xfde047, emissive: s < 0 ? 0xf472b6 : 0xfde047, emissiveIntensity: 0.8 })));
        glow.position.set(s * 1.2, 0.01, -8);
        scene.add(glow);
      }

      // ------------------------------------------------------------------ overhead scoreboard
      const boardC = document.createElement('canvas');
      boardC.width = 1024;
      boardC.height = 256;
      const boardTex = own(new THREE.CanvasTexture(boardC));
      boardTex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Group();
      const screen = new THREE.Mesh(own(new THREE.PlaneGeometry(2.6, 0.65)), own(new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false })));
      const bezel = new THREE.Mesh(own(new THREE.BoxGeometry(2.72, 0.76, 0.08)), own(new THREE.MeshStandardMaterial({ color: 0x0b0b12, metalness: 0.6, roughness: 0.3 })));
      bezel.position.z = -0.045;
      board.add(bezel, screen);
      for (const s of [-1, 1]) {
        const rod = new THREE.Mesh(own(new THREE.CylinderGeometry(0.012, 0.012, 1.2)), own(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8 })));
        rod.position.set(s * 1.0, 0.98, -0.05);
        board.add(rod);
      }
      board.position.set(0, 2.25, -5.2);
      board.rotation.x = 0.18;
      scene.add(board);
      const drawBoard = (card: CardFrame[], total: number, frame: number) => {
        const g = boardC.getContext('2d')!;
        g.fillStyle = '#06070d';
        g.fillRect(0, 0, 1024, 256);
        g.fillStyle = '#0f172a';
        g.fillRect(0, 0, 1024, 52);
        g.font = '900 30px system-ui, sans-serif';
        g.textBaseline = 'middle';
        g.fillStyle = '#fbbf24';
        g.fillText('RIVAL ARCADE LANES', 20, 27);
        g.fillStyle = '#67e8f9';
        g.textAlign = 'right';
        g.fillText(`FRAME ${Math.min(10, frame)}`, 1004, 27);
        g.textAlign = 'center';
        const fw = 86;
        for (let f = 0; f < 10; f++) {
          const x = 14 + f * fw;
          const cur = f === frame - 1;
          g.fillStyle = cur ? '#1e1b4b' : '#0b1020';
          g.fillRect(x, 62, fw - 6, 180);
          g.strokeStyle = cur ? '#a78bfa' : '#334155';
          g.lineWidth = 3;
          g.strokeRect(x, 62, fw - 6, 180);
          g.fillStyle = '#94a3b8';
          g.font = '700 20px system-ui, sans-serif';
          g.fillText(String(f + 1), x + (fw - 6) / 2, 80);
          const cf = card[f];
          const marks = cf?.m ?? [];
          const slots = f === 9 ? 3 : 2;
          for (let k = 0; k < slots; k++) {
            const sx = x + (fw - 6) - (slots - k) * 26;
            g.strokeStyle = '#334155';
            g.strokeRect(sx, 96, 26, 34);
            const mk = f < 9 && marks[0] === 'X' ? (k === 1 ? 'X' : '') : marks[k] ?? '';
            g.fillStyle = mk === 'X' ? '#fbbf24' : mk === '/' ? '#22d3ee' : '#e2e8f0';
            g.font = '900 24px system-ui, sans-serif';
            g.fillText(mk, sx + 13, 114);
          }
          g.fillStyle = '#ffffff';
          g.font = '900 40px system-ui, sans-serif';
          g.fillText(cf?.t != null ? String(cf.t) : '', x + (fw - 6) / 2, 192);
        }
        g.fillStyle = '#fbbf24';
        g.font = '900 22px system-ui, sans-serif';
        g.fillText('TOTAL', 940, 84);
        g.font = '900 64px system-ui, sans-serif';
        g.fillText(String(total), 940, 170);
        boardTex.needsUpdate = true;
      };

      // ------------------------------------------------------------------ disco ball, spotlights, fog beams, haze, floor dots
      const disco = new THREE.Group();
      const discoBall = new THREE.Mesh(own(new THREE.IcosahedronGeometry(0.42, 3)), own(new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 1, roughness: 0.12, flatShading: true, envMapIntensity: 2 })));
      const cord = new THREE.Mesh(own(new THREE.CylinderGeometry(0.006, 0.006, 1.4)), own(new THREE.MeshBasicMaterial({ color: 0x222222 })));
      cord.position.y = 1;
      disco.add(discoBall, cord);
      disco.position.set(0.95, 1.95, -10.5);
      scene.add(disco);
      const sparkleMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const sparkGeo = own(new THREE.PlaneGeometry(0.06, 0.06));
      for (let i = 0; i < 18; i++) {
        const sp = new THREE.Mesh(sparkGeo, sparkleMat);
        const a = (i / 18) * Math.PI * 2;
        sp.position.set(Math.cos(a) * 0.43, ((i * 7) % 5) * 0.1 - 0.2, Math.sin(a) * 0.43);
        discoBall.add(sp);
      }
      const beamGeo = own(new THREE.ConeGeometry(0.55, 1, 28, 1, true));
      beamGeo.translate(0, -0.5, 0);
      beamGeo.rotateX(-Math.PI / 2);
      const spots: { light: THREE.SpotLight; beam: THREE.Mesh; mat: THREE.MeshBasicMaterial; base: THREE.Color; ph: number }[] = [];
      const spotCols = quality.shadows ? [0xf472b6, 0x22d3ee, 0xfbbf24, 0xa78bfa] : [0xf472b6, 0x22d3ee, 0xfbbf24];
      spotCols.forEach((col, i) => {
        const light = new THREE.SpotLight(col, 5, 22, 0.24, 0.6, 1.2);
        light.position.set((i % 2 ? 1 : -1) * 1.6, 3.4, -3 - i * 4);
        scene.add(light, light.target);
        const mat = own(new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        const beam = new THREE.Mesh(beamGeo, mat);
        beam.position.copy(light.position);
        scene.add(beam);
        spots.push({ light, beam, mat, base: new THREE.Color(col), ph: i * 1.7 });
      });
      // fixed "fog lights" from the back corners onto the pin deck
      for (const s of [-1, 1]) {
        const mat = own(new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.022, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        const b = new THREE.Mesh(beamGeo, mat);
        b.position.set(s * 1.4, 2.6, HEAD_Z + 3.2);
        b.lookAt(0, 0, HEAD_Z - 0.3);
        b.scale.set(1.2, 1.2, b.position.distanceTo(new THREE.Vector3(0, 0, HEAD_Z - 0.3)));
        scene.add(b);
      }
      // haze
      const hazeC = document.createElement('canvas');
      hazeC.width = hazeC.height = 128;
      {
        const g = hazeC.getContext('2d')!;
        const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        r.addColorStop(0, 'rgba(255,255,255,0.55)');
        r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r;
        g.fillRect(0, 0, 128, 128);
      }
      const hazeTex = own(new THREE.CanvasTexture(hazeC));
      const hazes: THREE.Mesh[] = [];
      for (let i = 0; i < 9; i++) {
        const m = new THREE.Mesh(own(new THREE.PlaneGeometry(3.2, 1.4)), own(new THREE.MeshBasicMaterial({ map: hazeTex, color: [0xc4b5fd, 0x99f6e4, 0xfbcfe8][i % 3], transparent: true, opacity: 0.035, depthWrite: false, blending: THREE.AdditiveBlending })));
        m.position.set(((i * 37) % 5) * 0.5 - 1, 0.35 + (i % 3) * 0.3, HEAD_Z + 1 + (i % 5) * -0.6 + (i > 4 ? 6 : 0));
        scene.add(m);
        hazes.push(m);
      }
      // disco dots sweeping the lane
      const dotGeo = own(new THREE.CircleGeometry(0.06, 14));
      const dots: { m: THREE.Mesh; r: number; a: number; s: number; z: number }[] = [];
      for (let i = 0; i < (quality.shadows ? 24 : 14); i++) {
        const mat = own(new THREE.MeshBasicMaterial({ color: [0xffffff, 0xf472b6, 0x67e8f9, 0xfde047][i % 4], transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        const m = new THREE.Mesh(dotGeo, mat);
        m.rotation.x = -Math.PI / 2;
        scene.add(m);
        dots.push({ m, r: 0.3 + ((i * 53) % 100) / 60, a: (i * 2.39) % (Math.PI * 2), s: 0.25 + (i % 5) * 0.06, z: -3 - ((i * 31) % 120) / 10 });
      }

      // ------------------------------------------------------------------ pins
      const prof: THREE.Vector2[] = [
        [0, 0], [0.026, 0], [0.04, 0.03], [0.058, 0.1], [0.062, 0.14], [0.055, 0.2], [0.036, 0.26], [0.024, 0.29], [0.022, 0.31], [0.03, 0.34], [0.032, 0.36], [0.026, 0.38], [0.012, 0.384], [0, 0.385],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const pinGeo = own(new THREE.LatheGeometry(prof, 24));
      const pinC = document.createElement('canvas');
      pinC.width = 64;
      pinC.height = 256;
      {
        const g = pinC.getContext('2d')!;
        g.fillStyle = '#fbfbf8';
        g.fillRect(0, 0, 64, 256);
        g.fillStyle = '#e11d48';
        g.fillRect(0, 256 - 0.71 * 256, 64, 7);
        g.fillRect(0, 256 - 0.665 * 256, 64, 7);
        g.fillStyle = '#1e293b';
        g.font = '900 14px sans-serif';
        g.fillText('RA', 22, 256 - 0.45 * 256);
      }
      const pinTex = own(new THREE.CanvasTexture(pinC));
      pinTex.colorSpace = THREE.SRGBColorSpace;
      const pinMat = own(new THREE.MeshPhysicalMaterial({ map: pinTex, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06 }));

      // ------------------------------------------------------------------ the ball (detailed)
      const shirt = COSMETICS_CATALOG.find((c) => c.id === stableAvatar.shirtId);
      const accent = shirt?.accentColor ?? '#7c3aed';
      const ball = new THREE.Group();
      const ballMat = own(new THREE.MeshPhysicalMaterial({ roughness: 0.12, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.03 }));
      const ballMesh = new THREE.Mesh(own(new THREE.SphereGeometry(BALL_R, 48, 32)), ballMat);
      ballMesh.castShadow = quality.shadows;
      ball.add(ballMesh);
      const holeMat = own(new THREE.MeshBasicMaterial({ color: 0x030303 }));
      const insertMat = own(new THREE.MeshPhysicalMaterial({ color: 0xfde047, roughness: 0.3, clearcoat: 1 }));
      const holes: [THREE.Vector3, number][] = [
        [new THREE.Vector3(0, 0.5, 0.86), 0.017], // thumb
        [new THREE.Vector3(-0.16, 0.88, 0.45), 0.013],
        [new THREE.Vector3(0.16, 0.88, 0.45), 0.013],
      ];
      for (const [n0, r] of holes) {
        const n = n0.clone().normalize();
        const hole = new THREE.Mesh(own(new THREE.CircleGeometry(r, 20)), holeMat);
        hole.position.copy(n).multiplyScalar(BALL_R + 0.0006);
        hole.lookAt(n.clone().multiplyScalar(2));
        const ring = new THREE.Mesh(own(new THREE.TorusGeometry(r + 0.0015, 0.0022, 8, 24)), insertMat);
        ring.position.copy(n).multiplyScalar(BALL_R + 0.0004);
        ring.lookAt(n.clone().multiplyScalar(2));
        ballMesh.add(hole, ring);
      }
      // spin ring (shows your spin while lining up)
      const revMat = own(new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const revRing = new THREE.Mesh(own(new THREE.TorusGeometry(BALL_R * 1.45, 0.006, 8, 48, Math.PI * 1.4)), revMat);
      revRing.rotation.x = Math.PI / 2;
      ball.add(revRing);
      // wind swirling around the ball (grows with spin momentum)
      const windC = document.createElement('canvas');
      windC.width = 256;
      windC.height = 8;
      {
        const g = windC.getContext('2d')!;
        const gr = g.createLinearGradient(0, 0, 256, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(0.75, 'rgba(255,255,255,0.55)');
        gr.addColorStop(1, 'rgba(255,255,255,1)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 256, 8);
      }
      const windTex = own(new THREE.CanvasTexture(windC));
      const wind = new THREE.Group();
      const windArcs: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; speed: number }[] = [];
      [
        [1.55, 0.25, 0, 0xffffff],
        [1.85, -0.35, 1.2, 0x67e8f9],
        [2.15, 0.55, 2.4, 0xf0abfc],
        [1.7, -0.7, 3.6, 0xffffff],
        [2.4, 0.1, 4.8, 0x67e8f9],
      ].forEach(([r, tilt, ph, col], i) => {
        const mat = own(new THREE.MeshBasicMaterial({ map: windTex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        const m = new THREE.Mesh(own(new THREE.TorusGeometry(BALL_R * r, BALL_R * 0.05, 4, 40, Math.PI * 1.3)), mat);
        const holder = new THREE.Group();
        holder.rotation.set(Math.PI / 2 + tilt, 0, ph);
        holder.add(m);
        wind.add(holder);
        windArcs.push({ m, mat, speed: 1 + i * 0.18 });
      });
      scene.add(wind);
      // the stance pad the ball pops up on
      const pad = new THREE.Group();
      const padRing = new THREE.Mesh(own(new THREE.RingGeometry(BALL_R * 1.5, BALL_R * 1.9, 36)), own(new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false })));
      padRing.rotation.x = -Math.PI / 2;
      const padGlow = new THREE.Mesh(own(new THREE.CircleGeometry(BALL_R * 2.6, 36)), own(new THREE.MeshBasicMaterial({ map: hazeTex, color: 0xfde047, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
      padGlow.rotation.x = -Math.PI / 2;
      pad.add(padGlow, padRing);
      scene.add(pad);
      const shadowBlob = new THREE.Mesh(own(new THREE.CircleGeometry(BALL_R * 1.3, 24)), own(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })));
      shadowBlob.rotation.x = -Math.PI / 2;
      scene.add(ball, shadowBlob);
      let ballTex: THREE.CanvasTexture | null = null;
      const applySkin = (id: string) => {
        const sk = SKINS.find((s) => s.id === id) ?? SKINS[0];
        ballTex?.dispose();
        ballTex = new THREE.CanvasTexture(ballTexture(sk, accent));
        ballTex.colorSpace = THREE.SRGBColorSpace;
        ballTex.anisotropy = 4;
        ballMat.map = ballTex;
        ballMat.metalness = sk.kind === 'chrome' ? 1 : sk.kind === 'gold' ? 0.85 : 0.15;
        ballMat.roughness = sk.kind === 'chrome' ? 0.04 : sk.kind === 'gold' ? 0.18 : 0.12;
        ballMat.iridescence = sk.kind === 'holo' || sk.kind === 'pearl' ? 1 : 0;
        ballMat.sheen = sk.kind === 'pearl' ? 1 : 0;
        ballMat.emissive.set(sk.kind === 'flame' ? 0x7c2d12 : sk.kind === 'venom' ? 0x14532d : 0x000000);
        ballMat.emissiveIntensity = sk.kind === 'flame' || sk.kind === 'venom' ? 0.5 : 0;
        ballMat.needsUpdate = true;
        revMat.color.set(sk.kind === 'flame' ? 0xf97316 : sk.kind === 'gold' ? 0xfbbf24 : sk.kind === 'venom' ? 0x84cc16 : 0x67e8f9);
      };
      applySkin(loadStats().ball);
      // ballTex is disposed on skin change and on unmount (below)

      // aim guide: arrows-length dotted line + a faint "ghost" path showing how your spin bends on this oil
      const guideGeo = own(new THREE.CircleGeometry(0.022, 12));
      const guideMat = own(new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85, toneMapped: false }));
      const ghostMat = own(new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.3, toneMapped: false, depthWrite: false }));
      const guide = new THREE.Group();
      const G_N = 34;
      for (let i = 0; i < G_N; i++) {
        const d = new THREE.Mesh(guideGeo, i < 12 ? guideMat : ghostMat);
        d.rotation.x = -Math.PI / 2;
        guide.add(d);
      }
      scene.add(guide);
      const particles = new ParticleBursts(engine);

      // ------------------------------------------------------------------ state
      let oil: (typeof OILS)[number] = OILS[1];
      let pins: Pin[] = [];
      const bp = { x: 0, z: 1.4, vx: 0, vz: 0, spin: 0, rolling: false, gutter: false, settle: 0, t: 0, entry: NaN, pocketCam: false };
      let lineX = 0;
      let lineZ = 1.4;
      let spinSel = 0; // spin momentum gathered while holding the ball (−3…3, continuous)
      let twirlVis = 0; // pick-up animation timer
      let held = false; // ball in hand
      let holdT = 0; // 0 → 1 lift animation
      let rubbing = 0; // >0 while the finger is spinning the ball
      let lastTick = 0;
      let camMode: CamMode = (() => {
        try {
          return (localStorage.getItem('ra.bowl.cam') as CamMode) || 'auto';
        } catch {
          return 'auto';
        }
      })();
      let resultT = 0; // after a roll: show the pins
      let frame = 1;
      let ballNo = 1;
      let standingAtStart = 10;
      let splitLeave = false;
      let rolls: number[][] = [];
      let strikeRun = 0;
      let playing = false;
      let over = false;
      let book = new ScoreBook();
      let pause = 0;
      let slow = 1;
      let slowT = 0;
      let party = 0;
      let acc = 0;
      let simT = 0;
      let lastHudT = 0;
      const gameStats = { strikes: 0, spares: 0, turkeys: 0 };
      // gesture
      type Mode = 'none' | 'place' | 'line' | 'throw' | 'spin';
      let mode: Mode = 'none';
      let g0 = { x: 0, z: 0, t: 0, spin: 0 };
      let path: { dx: number; dy: number; t: number }[] = [];
      let lastP = { x: 0, y: 0 };
      let onBall = false;
      const camPos = new THREE.Vector3(0, 1.45, 4.3);
      const camLook = new THREE.Vector3(0, -2.2, -14);
      const lookCur = camLook.clone();

      const makePin = (num: number, x: number, z: number): Pin => {
        const g = new THREE.Group();
        const m = new THREE.Mesh(pinGeo, pinMat);
        m.castShadow = quality.shadows;
        g.add(m);
        g.position.set(x, 0, z);
        scene.add(g);
        return { g, num, x0: x, z0: z, x, z, vx: 0, vz: 0, up: true, tilt: 0, fallDir: 0, gone: false };
      };
      const rack = (keep?: Pin[]) => {
        const keepNums = new Set(keep?.filter((p) => p.up && !p.gone).map((p) => p.num));
        pins.forEach((p) => scene.remove(p.g));
        pins = RACK.map(([x, z], i) => ({ num: i + 1, x, z }))
          .filter((p) => !keep || keepNums.has(p.num))
          .map((p) => makePin(p.num, p.x, p.z));
        standingAtStart = pins.length;
      };
      const standing = () => pins.filter((p) => p.up && !p.gone);
      const isSplit = (st: Pin[]) => {
        if (st.length < 2 || st.some((p) => p.num === 1)) return false;
        const seen = new Set<number>();
        const visit = (p: Pin) => {
          seen.add(p.num);
          for (const q of st) if (!seen.has(q.num) && Math.hypot(p.x0 - q.x0, p.z0 - q.z0) < SPACING * 1.1) visit(q);
        };
        visit(st[0]);
        return seen.size < st.length;
      };
      const resetBall = () => {
        bp.x = lineX;
        bp.z = lineZ;
        bp.vx = bp.vz = bp.spin = 0;
        bp.rolling = false;
        bp.gutter = false;
        bp.settle = 0;
        bp.t = 0;
        bp.entry = NaN;
        bp.pocketCam = false;
        held = false;
        holdT = 0;
        spinSel = 0;
        twirlVis = 0.6;
        slow = 1;
        ball.position.set(bp.x, BALL_R, bp.z);
        ballMesh.rotation.set(0, 0, 0);
        guide.visible = true;
        revRing.visible = true;
      };
      const card = (): CardFrame[] => {
        const tot = frameTotals(rolls);
        return rolls.map((r, i) => ({ m: frameMarks(r, i === 9), t: tot[i] }));
      };
      const bowlingTotal = () => {
        const tot = frameTotals(rolls).filter((x): x is number => x != null);
        return tot.length ? tot[tot.length - 1] : 0;
      };
      const push = () => {
        const c = card();
        const total = bowlingTotal();
        pushHud({ frame: Math.min(10, frame), ball: ballNo, standing: standing().length, card: c, total, spin: spinSel, oil: OILS.indexOf(oil) }, true);
        drawBoard(c, total, frame);
      };

      const reset = () => {
        oil = OILS[Math.floor(mulberry32((seedRef.current ?? randomSeed()) ^ 0x5bd1e995)() * 3)];
        if (testMode && localStorage.getItem('ra.bowl.oil')) oil = OILS.find((o) => o.id === localStorage.getItem('ra.bowl.oil')) ?? oil;
        oilSheet.scale.set(1, -oil.end, 1);
        oilSheet.position.set(0, 0.003, oil.end / 2);
        frame = 1;
        ballNo = 1;
        rolls = [[]];
        strikeRun = 0;
        book = new ScoreBook();
        lineX = 0;
        lineZ = 1.4;
        spinSel = 0;
        over = false;
        pause = 0;
        party = 0;
        gameStats.strikes = gameStats.spares = gameStats.turkeys = 0;
        particles.clear();
        rack();
        resetBall();
        push();
      };
      reset();

      const points = (parts: Record<string, number>, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, b) => a + b, 0);
        if (!raw) return;
        const a = award(raw, {});
        book.record(a, parts);
        const p = engine.toScreen(new THREE.Vector3(0, 0.7, HEAD_Z));
        popups.current?.pop(`+${a.total}`, p.x, p.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      /** Fireworks + sparkler fountains + party lights. */
      const celebrate = (big: number) => {
        party = 2.6;
        drawSign(1);
        const cols = [0xf472b6, 0x22d3ee, 0xfde047, 0xa3e635, 0xf97316, 0xffffff];
        const shots = 3 + big * 2;
        for (let i = 0; i < shots; i++) {
          const delay = i * 0.22;
          setTimeout(() => {
            const x = (i % 2 ? 1 : -1) * (0.5 + ((i * 37) % 60) / 100);
            const at = new THREE.Vector3(x, 1.6 + ((i * 13) % 7) / 10, HEAD_Z + 0.6 - (i % 3) * 0.4);
            particles.emit(at, cols[i % cols.length], { count: 70, speed: 4.5, life: 1.3, gravity: 1.6, size: 0.9 });
            particles.emit(at, 0xffffff, { count: 16, speed: 2, life: 0.6, gravity: 0, size: 0.6 });
          }, delay * 1000);
          sound.playFirework(delay);
        }
      };

      const finish = () => {
        playing = false;
        over = true;
        const total = bowlingTotal();
        const prev = loadStats();
        const next = { ...prev, games: prev.games + 1, strikes: prev.strikes + gameStats.strikes, spares: prev.spares + gameStats.spares, turkeys: prev.turkeys + gameStats.turkeys, best: Math.max(prev.best, total) };
        saveStats(next);
        const fresh = SKINS.filter((s) => s.unlock && !unlocked(s, prev) && unlocked(s, next));
        setStats(next);
        shoutRef.current(`${total}`, total >= 200 ? 'strike' : 'nice', fresh.length ? `GAME · NEW BALL: ${fresh.map((f) => f.name).join(', ')}` : 'FINAL SCORE');
        if (total >= 150) celebrate(2);
        sound.playWin();
        pushHud({ score: book.score }, true);
        setPhase('over');
        const strikes = rolls.flat().filter((n) => n === 10).length;
        setTimeout(() => onFinishRef.current(book.score, { maxCombo: strikes, breakdown: book.breakdown() }), 2200);
      };

      /** The roll has settled: count pins, score it, advance the frame. */
      const endRoll = () => {
        const left = standing().length;
        const down = standingAtStart - left;
        const fr = rolls[frame - 1];
        fr.push(down);
        const firstOfRack = standingAtStart === 10;
        const parts: Record<string, number> = { Pins: down };
        let tone: 'bonus' | 'gold' | 'jackpot' | undefined;
        let fullRack = false;
        const entry = Number.isFinite(bp.entry) ? `${Math.abs(bp.entry).toFixed(1)}°` : '';
        if (down === 10 && firstOfRack) {
          parts.Strikes = 3;
          strikeRun += 1;
          gameStats.strikes += 1;
          tone = 'gold';
          fullRack = true;
          const name = strikeRun === 1 ? 'STRIKE!' : strikeRun === 2 ? 'DOUBLE!' : strikeRun === 3 ? 'TURKEY!' : strikeRun === 4 ? 'HAMBONE!' : `${strikeRun}-BAGGER!`;
          if (strikeRun % 3 === 0) {
            parts.Turkeys = 5;
            gameStats.turkeys += 1;
            tone = 'jackpot';
          }
          shoutRef.current(name, 'strike', entry ? `ENTRY ${entry}` : undefined);
          sound.playPins(10);
          sound.playCombo(Math.min(6, 2 + strikeRun));
          haptic('big');
          engine.flash(0.7);
          particles.emit(new THREE.Vector3(0, 0.3, HEAD_Z - 0.4), 0xfde047, { count: 80, speed: 5, life: 1, gravity: 4 });
          celebrate(strikeRun >= 3 ? 3 : strikeRun);
        } else if (!firstOfRack && left === 0) {
          parts.Spares = 2;
          gameStats.spares += 1;
          if (splitLeave) parts['Split pick-ups'] = 3;
          tone = 'bonus';
          strikeRun = 0;
          fullRack = true;
          shoutRef.current(splitLeave ? 'WHAT A PICKUP!' : 'SPARE!', 'spare', splitLeave ? 'SPLIT CONVERTED +3' : undefined);
          sound.playCombo(2);
          haptic('light');
          celebrate(splitLeave ? 1 : 0);
        } else {
          strikeRun = 0;
          const st = standing();
          splitLeave = firstOfRack && isSplit(st);
          if (bp.gutter && down === 0) shoutRef.current('GUTTER!', 'bad');
          else if (down === 0) shoutRef.current('MISS', 'bad');
          else if (splitLeave) shoutRef.current('SPLIT!', 'split', `${st.map((p) => p.num).sort((a, b) => a - b).join('-')} · CONVERT FOR +3`);
          else if (firstOfRack && down === 9) shoutRef.current('SO CLOSE!', 'nice', `${st[0]?.num ?? ''} PIN LEFT`);
          else if (firstOfRack && down >= 7) shoutRef.current('NICE!', 'nice', `${down} PINS`);
          else if (firstOfRack && down >= 5) shoutRef.current('GOOD JOB!', 'nice', `${down} PINS`);
          else if (!firstOfRack && down > 0) shoutRef.current(`+${down}`, 'nice', left ? `${left} LEFT` : undefined);
          if (down) sound.playPins(down);
        }
        if (fullRack) splitLeave = false;
        points(parts, tone);
        pushHud({ entry }, true);

        const tenth = frame === 10;
        let nextFrame = false;
        let rerack = false;
        if (!tenth) {
          if (fr.length === 1 && down === 10) nextFrame = true;
          else if (fr.length === 2) nextFrame = true;
        } else {
          const [a, b] = fr;
          if (fr.length === 1) rerack = a === 10;
          else if (fr.length === 2) {
            if (a === 10) rerack = b === 10;
            else if (a + b === 10) rerack = true;
            else nextFrame = true;
          } else nextFrame = true;
        }
        if (nextFrame) {
          splitLeave = false;
          if (frame >= 10) {
            pause = 99;
            push();
            setTimeout(finish, 1500);
            return;
          }
          frame += 1;
          ballNo = 1;
          rolls.push([]);
          pause = 1.6;
          setTimeout(() => {
            rack();
            resetBall();
            push();
          }, 1500);
        } else {
          ballNo += 1;
          pause = 1.6;
          setTimeout(() => {
            if ((fullRack && !tenth) || rerack) rack();
            else rack(pins);
            resetBall();
            push();
          }, 1500);
        }
        push();
      };

      const throwBall = (aimSlope: number, speedPx: number, bend: number) => {
        const back = (bp.z - Z_MIN) / (Z_MAX - Z_MIN);
        const power = 1 + back * 0.15;
        const v = THREE.MathUtils.clamp(5 + speedPx * 3.2, 5.5, 10.5) * power;
        const ang = THREE.MathUtils.clamp(Math.atan(aimSlope) * 0.12, -0.06, 0.06);
        bp.vx = Math.sin(ang) * v;
        bp.vz = -Math.cos(ang) * v;
        bp.spin = THREE.MathUtils.clamp(spinSel * 0.42 + bend, -2, 2);
        held = false;
        resultT = 0;
        bp.rolling = true;
        bp.t = 0;
        guide.visible = false;
        revRing.visible = false;
        pushHud({ power: Math.round(back * 15), idle: false }, true);
        sound.playWhiff();
        haptic('light');
      };

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.16);
        pushHud({ score: 0 }, true);
      };
      api.current.setSpin = (v: number) => {
        spinSel = THREE.MathUtils.clamp(v, -3, 3);
        pushHud({ spin: Math.round(spinSel * 10) / 10 });
      };
      api.current.setCam = (m: CamMode) => {
        camMode = m;
        try {
          localStorage.setItem('ra.bowl.cam', m);
        } catch {
          /* ignore */
        }
      };
      api.current.setSkin = (id: string) => {
        applySkin(id);
        twirlVis = 0.7;
      };
      const pickUp = () => {
        if (held) return;
        held = true;
        holdT = 0;
        sound.playSwish();
        haptic('light');
        pushHud({ held: true }, true);
      };
      api.current.drag = (dx, dy, ph, speed, sx, sy) => {
        if (!playing || bp.rolling || pause > 0 || over) return;
        if (ph === 'start') {
          const bs = engine.toScreen(ball.position);
          onBall = Math.hypot(sx - bs.x, sy - bs.y) < (held ? 95 : 75);
          mode = 'none';
          g0 = { x: lineX, z: lineZ, t: performance.now(), spin: spinSel };
          path = [{ dx: 0, dy: 0, t: performance.now() }];
          lastP = { x: 0, y: 0 };
          return;
        }
        const now = performance.now();
        const stepX = dx - lastP.x;
        lastP = { x: dx, y: dy };
        path.push({ dx, dy, t: now });
        // Touching the ball: pick it up, then rub sideways to spin it up (momentum), flick up to bowl.
        if (mode === 'none' && Math.hypot(dx, dy) > 14) {
          if (onBall || held) {
            if (!held && onBall) pickUp();
            mode = onBall ? 'spin' : dy < -20 && Math.abs(dy) > Math.abs(dx) * 1.1 ? 'throw' : 'line';
          } else mode = dy < -20 && Math.abs(dy) > Math.abs(dx) * 1.1 ? 'throw' : 'line';
        }
        if (ph === 'move') {
          if (mode === 'spin') {
            // sideways rubbing adds momentum in that direction (more speed = more spin)
            // strokes with the spin add fully, strokes against it only brake: rubbing back and
            // forth winds the ball up in the direction you started
            const same = spinSel === 0 || Math.sign(stepX) === Math.sign(spinSel);
            const add = stepX * 0.016 * (same ? 1 : 0.35);
            if (Math.abs(stepX) > 0.5) {
              spinSel = THREE.MathUtils.clamp(spinSel + add, -3, 3);
              rubbing = 0.25;
              const lvl = Math.floor(Math.abs(spinSel));
              if (lvl !== lastTick) {
                lastTick = lvl;
                if (lvl > 0) {
                  sound.playSwish();
                  haptic('light');
                }
              }
            }
          } else if (mode === 'place' || mode === 'line') {
            lineX = THREE.MathUtils.clamp(g0.x + dx * 0.0032, -LANE_HALF + BALL_R, LANE_HALF - BALL_R);
            lineZ = THREE.MathUtils.clamp(g0.z + dy * 0.009, Z_MIN, Z_MAX);
            bp.x = lineX;
            bp.z = lineZ;
          }
          return;
        }
        // release
        if (mode === 'none') {
          // a tap: pick the ball up
          if (!held) pickUp();
          return;
        }
        if (mode === 'line' || mode === 'place') return;
        const n = path.length;
        const tail = path.filter((q) => q.t >= path[n - 1].t - 120);
        const t0 = tail[0];
        const t1 = tail[tail.length - 1];
        const tdx = t1.dx - t0.dx;
        const tdy = t1.dy - t0.dy;
        const relV = tail.length > 1 ? Math.hypot(tdx, tdy) / Math.max(16, t1.t - t0.t) : speed;
        if (tdy < -45 && relV > 0.3 && Math.abs(tdy) > Math.abs(tdx) * 0.9) {
          if (!held) pickUp();
          throwBall(tdx / -tdy, Math.max(relV, speed), 0);
        } else if (mode === 'throw') {
          // slow upward drag: step forward instead of bowling
          lineX = THREE.MathUtils.clamp(g0.x + dx * 0.0032, -LANE_HALF + BALL_R, LANE_HALF - BALL_R);
          lineZ = THREE.MathUtils.clamp(g0.z + dy * 0.009, Z_MIN, Z_MAX);
          bp.x = lineX;
          bp.z = lineZ;
        }
      };
      if (testMode) {
        (window as unknown as Record<string, unknown>).__bowl = {
          throw: (x: number, z: number, aim: number, speed: number, spin: number) => {
            if (!playing || bp.rolling || pause > 0) return false;
            lineX = x;
            lineZ = z;
            bp.x = x;
            bp.z = z;
            spinSel = spin;
            held = true;
            throwBall(aim, speed, 0);
            return true;
          },
          state: () => ({ playing, over, frame, ballNo, rolling: bp.rolling, pause, oil: oil.id, rolls: rolls.map((r) => [...r]), total: bowlingTotal(), spin: spinSel, held, cam: camMode, z: lineZ, screen: engine.toScreen(ball.position) }),
        };
      }

      // ------------------------------------------------------------------ physics (fixed step → deterministic)
      const stepPhysics = (dt: number) => {
        if (bp.rolling) {
          bp.t += dt;
          if (!bp.gutter && bp.z < oil.end) {
            const sp = Math.max(4, Math.hypot(bp.vx, bp.vz));
            bp.vx += bp.spin * 2.1 * (8 / sp) * dt; // slower balls hook more
          }
          bp.x += bp.vx * dt;
          bp.z += bp.vz * dt;
          if (!Number.isFinite(bp.entry) && bp.z < HEAD_Z + 0.2) bp.entry = (Math.atan2(bp.vx, -bp.vz) * 180) / Math.PI;
          if (!bp.gutter && Math.abs(bp.x) > LANE_HALF + BALL_R * 0.2 && bp.z > HEAD_Z + 0.5 && bp.z < 0) {
            bp.gutter = true;
            bp.x = Math.sign(bp.x) * (LANE_HALF + 0.12);
            bp.vx = 0;
            sound.playThunk(0.6);
          }
          if (bp.z < PIT_Z - 0.3) bp.vz = 0;
        }
        if (bp.rolling && !bp.gutter) {
          for (const p of pins) {
            if (p.gone) continue;
            const dx = p.x - bp.x;
            const dz = p.z - bp.z;
            const d = Math.hypot(dx, dz);
            const min = BALL_R + PIN_R;
            if (d < min && d > 1e-4) {
              const nx = dx / d;
              const nz = dz / d;
              const rel = (bp.vx - p.vx) * nx + (bp.vz - p.vz) * nz;
              if (rel > 0) {
                p.vx += nx * rel * 1.55;
                p.vz += nz * rel * 1.55;
                bp.vx -= nx * rel * 0.18;
                bp.vz -= nz * rel * 0.12;
                if (p.up) {
                  p.up = false;
                  p.fallDir = Math.atan2(p.vx, -p.vz);
                  sound.playPins(2);
                }
              }
              p.x = bp.x + nx * min;
              p.z = bp.z + nz * min;
            }
          }
        }
        for (let i = 0; i < pins.length; i++) {
          const a = pins[i];
          if (a.gone) continue;
          for (let j = i + 1; j < pins.length; j++) {
            const b = pins[j];
            if (b.gone) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const d = Math.hypot(dx, dz);
            const reach = PIN_R * 2 + (a.up ? 0 : 0.14 * Math.sin(a.tilt)) + (b.up ? 0 : 0.14 * Math.sin(b.tilt));
            if (d < reach && d > 1e-4) {
              const nx = dx / d;
              const nz = dz / d;
              const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
              if (rel > 0) {
                const imp = rel * 0.9;
                a.vx -= nx * imp;
                a.vz -= nz * imp;
                b.vx += nx * imp;
                b.vz += nz * imp;
                for (const p of [a, b])
                  if (p.up && Math.hypot(p.vx, p.vz) > 0.25) {
                    p.up = false;
                    p.fallDir = Math.atan2(p.vx, -p.vz);
                  }
              }
              const push2 = (reach - d) / 2;
              a.x -= nx * push2;
              a.z -= nz * push2;
              b.x += nx * push2;
              b.z += nz * push2;
            }
          }
        }
        for (const p of pins) {
          if (p.gone) continue;
          const sp = Math.hypot(p.vx, p.vz);
          if (sp > 0) {
            const dec = Math.min(sp, (p.up ? 6 : 2.2) * dt);
            p.vx -= (p.vx / sp) * dec;
            p.vz -= (p.vz / sp) * dec;
          }
          p.x += p.vx * dt;
          p.z += p.vz * dt;
          if (!p.up) p.tilt = Math.min(Math.PI / 2, p.tilt + dt * 9);
          if (Math.abs(p.x) > GUTTER + 0.05 || p.z < PIT_Z - 0.2 || p.z > HEAD_Z + 1.2) {
            p.gone = true;
            p.up = false;
            scene.remove(p.g);
          }
        }
      };

      const tmpV = new THREE.Vector3();
      engine.addUpdate((dt, t) => {
        if (playing) {
          if (pause > 0) pause -= dt;
          // slow-motion pin-cam when a first ball is heading into the pocket (visual only: fixed-step physics)
          if (bp.rolling && !bp.pocketCam && standingAtStart === 10 && bp.z < HEAD_Z + 1.6 && !bp.gutter) {
            const px = bp.x;
            if (Math.abs(px) > 0.02 && Math.abs(px) < 0.16) {
              bp.pocketCam = true;
              slowT = 1.1;
            }
          }
          if (slowT > 0) {
            slowT -= dt;
            slow = slowT > 0 ? 0.28 : 1;
          }
          acc += dt * slow;
          let guard = 0;
          while (acc >= STEP && guard++ < 40) {
            stepPhysics(STEP);
            simT += STEP;
            acc -= STEP;
          }
          if (bp.rolling) {
            const moving = pins.some((p) => !p.gone && Math.hypot(p.vx, p.vz) > 0.04) || (bp.vz !== 0 && bp.z > PIT_Z - 0.3);
            if (!moving || bp.t > 9) {
              bp.settle += dt;
              if (bp.settle > 0.6) {
                bp.rolling = false;
                slow = 1;
                slowT = 0;
                endRoll();
              }
            } else bp.settle = 0;
          }
        }
        void simT;
        // ball (lifted into the hand when held)
        if (held && !bp.rolling) holdT = Math.min(1, holdT + dt * 4);
        const lift = held && !bp.rolling ? 0.32 * (1 - (1 - holdT) ** 3) + Math.sin(t * 3) * 0.008 : 0;
        const pop = !held && !bp.rolling && twirlVis > 0 ? Math.sin((1 - twirlVis / 0.6) * Math.PI) * 0.05 : 0;
        if (!bp.rolling && !held) twirlVis = Math.max(0, twirlVis - dt);
        ball.position.set(bp.x, (bp.gutter ? BALL_R - 0.06 : BALL_R) + lift + pop, bp.z);
        ballLight.position.set(bp.x, ball.position.y + 0.45, bp.z + 0.35);
        pad.visible = !bp.rolling && pause <= 0 && playing;
        pad.position.set(lineX, 0.004, lineZ);
        padRing.scale.setScalar(1 + 0.08 * Math.sin(t * 5));
        (padRing.material as THREE.MeshBasicMaterial).opacity = held ? 0.25 : 0.55 + 0.35 * Math.sin(t * 5);
        // momentum slowly fades unless you keep spinning it
        rubbing = Math.max(0, rubbing - dt);
        if (!bp.rolling && rubbing <= 0 && spinSel !== 0) {
          spinSel *= Math.exp(-0.32 * dt);
          if (Math.abs(spinSel) < 0.05) spinSel = 0;
        }
        shadowBlob.position.set(bp.x, 0.002, bp.z);
        shadowBlob.visible = !bp.gutter;
        if (bp.rolling) {
          const sdt = dt * slow;
          ballMesh.rotation.x -= (bp.vz * sdt) / BALL_R;
          ballMesh.rotation.z -= (bp.vx * sdt) / BALL_R;
          ballMesh.rotation.y += bp.spin * sdt * 6;
          if (Math.hypot(bp.vx, bp.vz) > 1 && !bp.gutter && Math.floor(t * 30) % 2 === 0) particles.emit(tmpV.set(bp.x, 0.03, bp.z + 0.08), bp.spin < 0 ? 0xf472b6 : 0x67e8f9, { count: 1, speed: 0.2, life: 0.35, gravity: 0, size: 0.35 });
        } else {
          // in hand: the ball spins with the momentum you've gathered
          ballMesh.rotation.y += dt * spinSel * 9;
          ballMesh.rotation.x = Math.sin(t * 1.2) * 0.06;
        }
        revRing.visible = !bp.rolling && Math.abs(spinSel) > 0.15;
        revRing.rotation.z += dt * spinSel * 6;
        revRing.scale.setScalar(1 + Math.abs(spinSel) * 0.08);
        // wind: swirls faster and brighter with spin (in hand) or spin × speed (rolling)
        const windAmt = bp.rolling ? Math.min(1, (Math.abs(bp.spin) / 1.2) * 0.8 + 0.15) : Math.min(1, Math.abs(spinSel) / 2.4);
        wind.position.copy(ball.position);
        wind.visible = windAmt > 0.04;
        const wdir = (bp.rolling ? bp.spin : spinSel) < 0 ? -1 : 1;
        windArcs.forEach((w, i) => {
          w.m.rotation.z += dt * wdir * (4 + windAmt * 16) * w.speed;
          w.mat.opacity = windAmt * (0.35 + 0.25 * Math.sin(t * 7 + i));
        });
        if (!bp.rolling && Math.abs(spinSel) > 1.2 && Math.floor(t * 24) % 3 === 0) {
          const a = t * 9 * wdir;
          particles.emit(tmpV.set(ball.position.x + Math.cos(a) * 0.2, ball.position.y + Math.sin(t * 5) * 0.06, ball.position.z + Math.sin(a) * 0.2), spinSel < 0 ? 0xf0abfc : 0x67e8f9, { count: 1, speed: 0.4, life: 0.3, gravity: 0, size: 0.35 });
        }
        // pins
        for (const p of pins) {
          if (p.gone) continue;
          p.g.position.set(p.x, 0, p.z);
          p.g.rotation.set(0, 0, 0);
          if (p.tilt > 0) {
            p.g.rotation.order = 'YXZ';
            p.g.rotation.y = -p.fallDir;
            p.g.rotation.x = -p.tilt;
          }
        }
        // aim guide + ghost path
        if (guide.visible) {
          let x = lineX;
          let z = bp.z - 0.35;
          let vx = 0;
          const vz = -8;
          const s = spinSel * 0.42;
          guide.children.forEach((d, i) => {
            const stepZ = i < 12 ? 0.42 : 0.55;
            for (let k = 0; k < 6; k++) {
              const h = stepZ / 8 / 6;
              if (z < oil.end) vx += s * 2.1 * h;
              x += vx * h;
            }
            z -= stepZ;
            d.position.set(x, 0.004 + (i < 12 ? 0.0006 * Math.sin(t * 6 - i) : 0), z);
            d.visible = z > HEAD_Z + 0.4 && Math.abs(x) < LANE_HALF;
            void vz;
          });
          guideMat.opacity = 0.65 + 0.25 * Math.sin(t * 4);
        }
        // disco + lights
        disco.rotation.y += dt * 0.6;
        const pz = party > 0 ? 1 : 0;
        party = Math.max(0, party - dt);
        spots.forEach((s, i) => {
          const sp = 0.5 + i * 0.13 + pz * 1.5;
          const tx = Math.sin(t * sp + s.ph) * 0.9;
          const tz = -6 - i * 3 + Math.cos(t * sp * 0.7 + s.ph) * 3.5;
          s.light.target.position.set(tx, 0, tz);
          s.light.target.updateMatrixWorld();
          if (pz) s.light.color.setHSL((t * 0.8 + i * 0.25) % 1, 1, 0.6);
          else s.light.color.copy(s.base);
          s.light.intensity = pz ? 11 : 5;
          s.mat.color.copy(s.light.color);
          s.mat.opacity = pz ? 0.06 : 0.032;
          s.beam.lookAt(s.light.target.position);
          s.beam.scale.set(1, 1, s.beam.position.distanceTo(s.light.target.position));
        });
        pinLight.color.setHSL(pz ? (t * 1.5) % 1 : 0, pz ? 0.6 : 0, pz ? 0.8 : 1);
        for (const d of dots) {
          const a = d.a + t * d.s * (pz ? 3 : 1);
          d.m.position.set(Math.cos(a) * d.r * 0.5, 0.005, d.z + Math.sin(a) * d.r);
          d.m.visible = Math.abs(d.m.position.x) < LANE_HALF + 0.5;
        }
        hazes.forEach((h, i) => {
          h.position.x += Math.sin(t * 0.2 + i) * dt * 0.08;
          h.lookAt(camera.position);
        });
        // chase lights along the gutters while the ball rolls (and during a party)
        chase.forEach((m, i) => {
          const k = i % CHASE_N;
          const ballSeg = Math.floor((-bp.z / 19.6) * CHASE_N);
          const near = bp.rolling && Math.abs(k - ballSeg) < 2 ? 3 : 0;
          const wave = pz ? 1.5 + 1.5 * Math.sin(t * 14 - k * 0.8) : 0.5 + 0.25 * Math.sin(t * 2 - k * 0.4);
          m.emissiveIntensity = Math.max(near, wave);
          if (pz) m.emissive.setHSL((t + k / CHASE_N) % 1, 1, 0.55);
        });
        if (pz && Math.floor(t * 8) % 2 === 0) drawSign(t);
        if (!pz && party === 0 && Math.floor(t * 8) % 16 === 0) {
          /* keep sign static */
        }
        if (pz && Math.floor(t * 20) % 3 === 0) {
          for (const s of [-1, 1]) particles.emit(tmpV.set(s * 0.85, 0.05, HEAD_Z + 0.9), 0xfde047, { count: 3, speed: 2.6, life: 0.7, gravity: 5, size: 0.4 });
        }
        // camera director: your chosen view, or AUTO cutting chase → side → pins-eye; slow-mo pocket cam
        const eff: CamMode | 'pins' | 'deck' = camMode === 'auto' ? (bp.z > -6 ? 'chase' : bp.z > HEAD_Z + 5 ? 'side' : bp.z > HEAD_Z + 1.6 ? 'pins' : 'deck') : camMode;
        const camZ = (z: number, min: number) => Math.max(min, z);
        if (bp.rolling && bp.pocketCam && bp.z < HEAD_Z + 1.8 && (camMode === 'auto' || camMode === 'bowler')) {
          const side = bp.x >= 0 ? 1 : -1;
          camPos.set(side * 0.95, 0.42, HEAD_Z + 1.15);
          camLook.set(0, 0.18, HEAD_Z - 0.35);
        } else if (bp.rolling) {
          switch (eff) {
            case 'chase':
              camPos.set(bp.x * 0.8, 0.38, camZ(bp.z + 1.25, HEAD_Z + 1.9));
              camLook.set(bp.x * 0.6, 0.12, bp.z - 5);
              break;
            case 'side':
              camPos.set(bp.x + 1.45, 0.5, camZ(bp.z + 0.9, HEAD_Z + 1.4));
              camLook.set(bp.x, 0.1, bp.z - 0.6);
              break;
            case 'top':
              camPos.set(0, 4.2, camZ(bp.z + 2.2, HEAD_Z + 2));
              camLook.set(0, 0, Math.max(HEAD_Z - 0.3, bp.z - 1.2));
              break;
            case 'ball':
              camPos.set(bp.x, 0.2, camZ(bp.z + 0.28, HEAD_Z + 0.95));
              camLook.set(bp.x + bp.vx * 0.3, 0.12, bp.z - 4);
              break;
            case 'pins':
              // pins-eye: from behind the rack, watching the ball come in
              camPos.set(0, 0.5, PIT_Z - 0.55);
              camLook.set(bp.x * 0.5, 0.14, bp.z);
              break;
            case 'deck':
              camPos.set(bp.x * 0.3, 0.95, HEAD_Z + 2.7);
              camLook.set(0, 0.15, HEAD_Z - 0.4);
              break;
            default:
              camPos.set(bp.x * 0.5, 0.85, camZ(bp.z + 2.4, HEAD_Z + 4.5));
              camLook.set(0, 0.1, HEAD_Z - 0.4);
          }
        } else if (playing && pause > 0) {
          // result: look at what's left standing
          camPos.set(0, 1.0, HEAD_Z + 3.2);
          camLook.set(0, 0.15, HEAD_Z - 0.4);
        } else if (held) {
          camPos.set(lineX * 0.7, 1.32, lineZ + 2.45);
          camLook.set(lineX * 0.15, -2.0, -14);
        } else {
          camPos.set(lineX * 0.7, 1.45, lineZ + 2.9);
          camLook.set(lineX * 0.15, -2.2, -14);
        }
        const off = feel.update(dt, t, 0);
        const k = Math.min(1, dt * (bp.pocketCam ? 4 : bp.rolling ? (eff === 'ball' || eff === 'chase' ? 9 : 5) : 4));
        camera.position.lerp(camPos, k);
        camera.position.x += off.x * 0.3;
        lookCur.lerp(camLook, Math.min(1, k * 1.4));
        camera.lookAt(lookCur);
        // HUD: ball's screen position (for the swipe hint) + idle state
        if (t - lastHudT > 0.25) {
          lastHudT = t;
          const idle = playing && !bp.rolling && pause <= 0 && !over;
          const s = engine.toScreen(ball.position);
          pushHud({ idle, held, spin: Math.round(spinSel * 10) / 10, bx: Math.round(s.x), by: Math.round(s.y), power: Math.round(((lineZ - Z_MIN) / (Z_MAX - Z_MIN)) * 15) });
        }
      });

      return () => {
        api.current = { start: () => {}, drag: () => {}, setSpin: () => {}, setSkin: () => {}, setCam: () => {} };
        ballTex?.dispose();
        if (testMode) delete (window as unknown as Record<string, unknown>).__bowl;
      };
    },
    [stableAvatar],
  );

  const oilInfo = OILS[hud.oil] ?? OILS[1];
  const playingIdle = phase === 'playing' && hud.idle;
  const firstThrows = hud.frame <= 2;
  return (
    <GameShell
      title="STRIKE BOWLING"
      accent="#f472b6"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={
        <>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-fuchsia-200 text-[11px] font-black whitespace-nowrap" data-testid="bowl-frame">
            FRAME {hud.frame}/10 · BALL {hud.ball}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-white text-[11px] font-black whitespace-nowrap" data-testid="bowl-standing">
            🎳 {hud.standing}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-cyan-200 text-[11px] font-black whitespace-nowrap" data-testid="bowl-oil">
            {oilInfo.name}
          </span>
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Tap the ball · rub it sideways to spin · flick up to bowl"
      guide={{
        goal: 'Ten frames in the disco lanes. Read the oil, pick your line and spin, and carry the pocket for strikes.',
        controls: [
          { gesture: 'tap', label: 'Tap ball = pick it up' },
          { gesture: 'drag', label: 'Rub ball sideways = spin' },
          { gesture: 'swipe-up', label: 'Flick up = bowl' },
          { gesture: 'swipe-x', label: 'Drag lane = line up / step back' },
        ],
        points: [
          { label: 'Each pin', value: '1' },
          { label: 'Spare', value: '+2', tone: 'bonus' },
          { label: 'Strike', value: '+3', tone: 'gold' },
          { label: 'Split pick-up', value: '+3', tone: 'bonus' },
          { label: 'Turkey (3 strikes in a row)', value: '+5', tone: 'jackpot' },
        ],
        ends: 'After the 10th frame',
      }}
      tutorial={[
        { icon: <MoveHorizontal className="w-6 h-6" />, label: 'Tap ball, rub to spin' },
        { icon: <RotateCw className="w-6 h-6" />, label: 'Faster rub = more spin' },
        { icon: <ArrowUp className="w-6 h-6" />, label: 'Flick up to bowl' },
      ]}
      scoring="Tap the ball to pick it up. While you hold it, rub it sideways to spin it up: rubbing right builds right hook, left builds left hook, and the faster and longer you rub the more momentum you gather (it slowly fades if you stop). Then flick up to bowl: the flick aims and sets the speed. Drag on the lane (not the ball) to pick your board, or drag down to step back for a longer run-up (+15% speed). Every match has an oil pattern (the same for everyone): the hook only bites once the ball leaves the oil, early on SHORT oil and late on LONG oil, and slower balls hook more. Hit the pocket beside the head pin at a 4–6° entry angle to carry strikes. Tap 🎥 to switch views: Auto, Bowler, Chase, Side, Overhead or Ball cam. Each pin 1 · spare +2 · strike +3 · split pick-up +3 · turkey +5. Physics runs on a fixed step, so the same throw always knocks down the same pins. Ball finishes are cosmetic only."
    >
      {/* swipe trail */}
      <canvas ref={trail} className="absolute inset-0 w-full h-full pointer-events-none z-[15]" aria-hidden />

      {/* scorecard */}
      {phase !== 'ready' && (
        <div className="absolute inset-x-2 top-[calc(max(env(safe-area-inset-top),10px)+96px)] z-[45] pointer-events-none flex justify-center" data-testid="bowl-scorecard">
          <div className="flex items-stretch rounded-xl overflow-hidden bg-black/60 backdrop-blur ring-1 ring-white/10">
            {Array.from({ length: 10 }, (_, f) => {
              const cf = hud.card[f];
              const marks = cf?.m ?? [];
              const slots = f === 9 ? 3 : 2;
              const cur = f === hud.frame - 1 && phase === 'playing';
              return (
                <div key={f} className={`w-[30px] sm:w-[40px] border-r border-white/10 ${cur ? 'bg-fuchsia-500/25' : ''}`}>
                  <div className="text-[8px] text-white/40 text-center leading-3">{f + 1}</div>
                  <div className="flex justify-end">
                    {Array.from({ length: slots }, (_, k) => {
                      const mk = f < 9 && marks[0] === 'X' ? (k === 1 ? 'X' : '') : marks[k] ?? '';
                      return (
                        <span key={k} className={`w-[10px] sm:w-[13px] h-3 text-[9px] font-black leading-3 text-center ${mk === 'X' ? 'text-amber-300' : mk === '/' ? 'text-cyan-300' : 'text-white/85'}`}>
                          {mk}
                        </span>
                      );
                    })}
                  </div>
                  <div className="text-[11px] font-black text-white text-center leading-4 tabular-nums">{cf?.t ?? ''}</div>
                </div>
              );
            })}
            <div className="px-1.5 flex flex-col items-center justify-center bg-amber-400/15">
              <span className="text-[7px] font-black text-amber-300 tracking-widest">TOTAL</span>
              <span className="text-sm font-black text-amber-200 tabular-nums leading-4" data-testid="bowl-total">
                {hud.total}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* oil + entry info */}
      {phase === 'playing' && (
        <div className="absolute left-3 top-[calc(max(env(safe-area-inset-top),10px)+146px)] z-[45] pointer-events-none max-w-[60%]">
          <div className="inline-flex flex-col gap-1 rounded-xl bg-black/45 backdrop-blur px-2.5 py-1.5 ring-1 ring-cyan-300/20">
            <span className="text-[10px] font-black text-cyan-200 tracking-wider">
              🛢 {oilInfo.name} · {oilInfo.ft} FT
            </span>
            <span className="text-[10px] text-white/60 leading-tight">{oilInfo.tip}</span>
            {hud.entry && <span className="text-[10px] font-black text-amber-200">LAST ENTRY {hud.entry} · BEST 4–6°</span>}
          </div>
        </div>
      )}

      {/* huge texts */}
      {shout && (
        <div key={shout.id} className="absolute inset-0 z-[46] pointer-events-none flex flex-col items-center justify-center" data-testid="bowl-shout">
          <style>{SHOUT_CSS}</style>
          <div
            className="bowl-shout font-[family-name:var(--font-display)] text-center leading-none px-4"
            style={{ backgroundImage: SHOUT_STYLE[shout.tone].fill, filter: `drop-shadow(0 6px 0 #1b1030) drop-shadow(0 0 28px ${SHOUT_STYLE[shout.tone].glow})`, fontSize: `min(${Math.min(22, 84 / (0.62 * shout.text.length)).toFixed(1)}vw, ${Math.round(Math.min(128, 620 / (0.62 * shout.text.length)))}px)` }}
          >
            {shout.text}
          </div>
          {shout.sub && <div className="bowl-sub mt-3 px-3 py-1 rounded-full bg-black/55 text-white text-xs sm:text-sm font-black tracking-widest">{shout.sub}</div>}
        </div>
      )}

      {/* animated hints: pick up → rub to spin → flick to bowl */}
      {playingIdle && (
        <div className="absolute inset-0 z-[16] pointer-events-none" aria-hidden data-testid="bowl-hint">
          <style>{HINT_CSS}</style>
          {!hud.held ? (
            <div className="absolute flex flex-col items-center" style={{ left: hud.bx - 70, top: hud.by - 120, width: 140 }}>
              <span className="px-3 py-1 rounded-full bg-black/60 text-[11px] font-black text-amber-200 tracking-wider whitespace-nowrap bw-bob">TAP THE BALL TO PICK IT UP</span>
              <span className="mt-12 relative w-14 h-14">
                <span className="absolute inset-0 rounded-full border-4 border-amber-300 bw-ping" />
                <span className="absolute inset-3 rounded-full bg-white/90 bw-tap" />
              </span>
            </div>
          ) : (
            <svg className={`absolute ${firstThrows ? 'opacity-100' : 'opacity-70'}`} style={{ left: hud.bx - 90, top: hud.by - 250, width: 180, height: 300 }} viewBox="0 0 180 300">
              <defs>
                <linearGradient id="bw-hint" x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0" stopColor="#22d3ee" stopOpacity="0" />
                  <stop offset="0.4" stopColor="#22d3ee" />
                  <stop offset="1" stopColor="#f472b6" />
                </linearGradient>
              </defs>
              {/* rub left-right on the ball, then flick up */}
              <path className="bw-rub-path" d="M50 250 L130 250 L50 250 L130 250" stroke="#fde047" strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray="10 9" />
              <path className="bw-hint-path" d={`M90 250 C90 190 ${90 - hud.spin * 5} 110 ${90 + hud.spin * 10} 30`} stroke="url(#bw-hint)" strokeWidth="7" fill="none" strokeLinecap="round" />
              <path className="bw-hint-arrow" d={`M${78 + hud.spin * 10} 44 L${90 + hud.spin * 10} 22 L${102 + hud.spin * 10} 44`} stroke="#f472b6" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <g className="bw-hint-finger" style={{ offsetPath: `path('M90 250 L130 250 L50 250 L130 250 L90 250 C90 190 ${90 - hud.spin * 5} 110 ${90 + hud.spin * 10} 30')` } as React.CSSProperties}>
                <circle r="15" fill="#fff" fillOpacity="0.3" />
                <circle r="9" fill="#fff" />
              </g>
              <text x="90" y="292" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fde68a" letterSpacing="1">RUB TO SPIN · FLICK UP TO BOWL</text>
            </svg>
          )}
        </div>
      )}

      {/* spin momentum (gathered by rubbing the ball) + power */}
      {playingIdle && (
        <div className="absolute inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom),16px)+38px)] z-[47] flex justify-center pointer-events-none">
          <div className="flex items-center gap-3 rounded-full bg-black/55 backdrop-blur px-4 py-2 ring-1 ring-white/15" data-testid="bowl-spin">
            <div className="w-[170px] text-center">
              <div className="text-[9px] font-black tracking-[0.2em] text-white/50">SPIN MOMENTUM</div>
              <div className={`text-xs font-black ${hud.spin < 0 ? 'text-pink-200' : hud.spin > 0 ? 'text-cyan-200' : 'text-white/70'}`} data-testid="bowl-spin-value">
                {spinLabel(hud.spin)}
              </div>
              <div className="mt-1 h-2 rounded-full bg-white/10 relative overflow-hidden">
                <span className="absolute top-0 bottom-0 left-1/2 w-px bg-white/40" />
                <span className={`absolute top-0 bottom-0 transition-[width] duration-150 ${hud.spin < 0 ? 'bg-gradient-to-l from-pink-300 to-fuchsia-500 right-1/2' : 'bg-gradient-to-r from-cyan-300 to-sky-500 left-1/2'}`} style={{ width: `${(Math.min(3, Math.abs(hud.spin)) / 3) * 50}%` }} />
              </div>
            </div>
            <div className="pl-3 border-l border-white/10 text-center">
              <div className="text-[9px] font-black tracking-[0.2em] text-white/50">POWER</div>
              <div className="text-xs font-black text-amber-300 tabular-nums">+{hud.power}%</div>
            </div>
          </div>
        </div>
      )}

      {/* camera picker */}
      {phase === 'playing' && (
        <button
          onClick={() => {
            const next = CAMS[(CAMS.findIndex((c) => c.id === cam) + 1) % CAMS.length].id;
            setCam(next);
            api.current.setCam(next);
          }}
          className="absolute right-3 top-[calc(max(env(safe-area-inset-top),10px)+192px)] z-[48] pointer-events-auto flex items-center gap-1.5 h-9 px-3 rounded-full bg-black/60 backdrop-blur text-white text-xs font-black ring-1 ring-white/20 active:scale-95"
          data-testid="bowl-cam"
        >
          🎥 {CAMS.find((c) => c.id === cam)?.label}
        </button>
      )}

      {/* ball locker */}
      {(phase === 'ready' || playingIdle) && stats && (
        <button onClick={() => setLocker(true)} className="absolute right-3 top-[calc(max(env(safe-area-inset-top),10px)+146px)] z-[48] pointer-events-auto flex items-center gap-1.5 h-9 px-3 rounded-full bg-gradient-to-r from-fuchsia-500/80 to-cyan-500/80 text-white text-xs font-black shadow-lg ring-1 ring-white/20" data-testid="bowl-locker-open">
          🎳 BALLS
        </button>
      )}
      {locker && stats && (
        <div className="absolute inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3" onClick={() => setLocker(false)} data-testid="bowl-locker">
          <div className="w-full max-w-md rounded-3xl bg-[#100a1e] ring-1 ring-white/10 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center mb-3">
              <h3 className="text-lg font-black text-white">Ball locker</h3>
              <span className="ml-2 text-[10px] font-black text-white/40 tracking-widest">COSMETIC ONLY</span>
              <button onClick={() => setLocker(false)} className="ml-auto w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {SKINS.map((sk) => {
                const open = unlocked(sk, stats);
                const on = stats.ball === sk.id;
                const bg = sk.kind === 'holo' ? 'conic-gradient(#f0abfc,#67e8f9,#fde68a,#a3e635,#f0abfc)' : `radial-gradient(circle at 35% 30%, ${sk.c}, ${sk.a || '#7c3aed'} 45%, ${sk.b})`;
                return (
                  <button
                    key={sk.id}
                    disabled={!open}
                    onClick={() => {
                      const next = { ...stats, ball: sk.id };
                      saveStats(next);
                      setStats(next);
                      api.current.setSkin(sk.id);
                    }}
                    className={`relative rounded-2xl p-2 text-center ring-2 transition ${on ? 'ring-amber-300 bg-white/10' : 'ring-transparent bg-white/[0.04]'} ${open ? 'active:scale-95' : 'opacity-60'}`}
                    data-testid={`bowl-skin-${sk.id}`}
                  >
                    <span className="block mx-auto w-12 h-12 rounded-full shadow-[inset_-6px_-8px_14px_rgba(0,0,0,0.45),0_6px_14px_rgba(0,0,0,0.5)]" style={{ background: bg }} />
                    <span className="block mt-1 text-[10px] font-black text-white leading-tight">{sk.name}</span>
                    {!open && sk.unlock && (
                      <span className="mt-0.5 flex items-center justify-center gap-0.5 text-[9px] text-white/55">
                        <Lock className="w-2.5 h-2.5" /> {sk.unlock.label}
                      </span>
                    )}
                    {on && <Check className="absolute top-1 right-1 w-4 h-4 text-amber-300" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-white/45">
              Premium balls are earned by bowling — games {stats.games} · strikes {stats.strikes} · spares {stats.spares} · turkeys {stats.turkeys} · best {stats.best}.
            </p>
          </div>
        </div>
      )}
    </GameShell>
  );
}

const SHOUT_CSS = `
.bowl-shout{-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:2px rgba(27,16,48,.9);animation:bowlShout 1.9s cubic-bezier(.2,1.4,.3,1) both}
@keyframes bowlShout{0%{transform:scale(3) rotate(-8deg);opacity:0;filter:blur(10px)}14%{transform:scale(.92) rotate(-4deg);opacity:1}22%{transform:scale(1.06) rotate(-3deg)}30%{transform:scale(1) rotate(-3deg)}82%{opacity:1;transform:scale(1.04) rotate(-3deg)}100%{opacity:0;transform:scale(1.25) rotate(-3deg) translateY(-30px)}}
.bowl-sub{animation:bowlSub 1.9s ease-out both}
@keyframes bowlSub{0%,12%{opacity:0;transform:translateY(16px)}24%,82%{opacity:1;transform:none}100%{opacity:0}}
`;
const HINT_CSS = `
.bw-bob{animation:bwBob 1.4s ease-in-out infinite}
@keyframes bwBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
.bw-ping{animation:bwPing 1.2s ease-out infinite}
@keyframes bwPing{0%{transform:scale(.5);opacity:1}100%{transform:scale(1.5);opacity:0}}
.bw-tap{animation:bwTap 1.2s ease-in-out infinite}
@keyframes bwTap{0%,100%{transform:scale(1)}40%{transform:scale(.7)}}
.bw-rub-path{animation:bwRub 3.2s linear infinite}
@keyframes bwRub{0%,55%{opacity:.9}70%,100%{opacity:0}}
.bw-hint-path{stroke-dasharray:320;animation:bwDraw 3.2s ease-in-out infinite}
.bw-hint-arrow{opacity:0;animation:bwArrow 3.2s ease-in-out infinite}
.bw-hint-finger{offset-rotate:0deg;animation:bwFinger 3.2s linear infinite}
@keyframes bwDraw{0%,55%{stroke-dashoffset:320;opacity:0}60%{opacity:1}85%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes bwArrow{0%,80%{opacity:0}86%,95%{opacity:1}100%{opacity:0}}
@keyframes bwFinger{0%{offset-distance:0%;opacity:0}5%{opacity:1}85%{offset-distance:100%;opacity:1}95%,100%{offset-distance:100%;opacity:0}}
`;
