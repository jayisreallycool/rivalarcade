'use client';

import React, { useId } from 'react';
import type { GameId } from '@/lib/game-types';

/**
 * Illustrated cover art for each game, drawn as inline SVG: crisp at any size, no downloads,
 * and every character is an original RivalArcade mascot.
 * Canvas is 300×430 (the tall card ratio of the lobby grid).
 */

const FONT = "'Lilita One', 'Arial Black', system-ui, sans-serif";

/** Chunky cartoon title: dark outline, gradient fill, drop shadow, slight tilt. */
function Title({ lines, y, fill, size = 62, tilt = -5, stroke = '#1b1030' }: { lines: string[]; y: number; fill: [string, string]; size?: number; tilt?: number; stroke?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <g transform={`rotate(${tilt} 150 ${y})`}>
      <defs>
        <linearGradient id={`tf${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={fill[0]} />
          <stop offset="1" stopColor={fill[1]} />
        </linearGradient>
      </defs>
      {lines.map((l, i) => {
        const ly = y + i * size * 0.92;
        const common = { x: 150, y: ly, textAnchor: 'middle' as const, fontFamily: FONT, fontSize: size, letterSpacing: 0.5 };
        return (
          <g key={i}>
            <text {...common} fill={stroke} stroke={stroke} strokeWidth={14} strokeLinejoin="round" transform="translate(0 7)">
              {l}
            </text>
            <text {...common} fill={`url(#tf${id})`} stroke={stroke} strokeWidth={10} strokeLinejoin="round" paintOrder="stroke">
              {l}
            </text>
            <text {...common} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={2} transform="translate(0 -2)" style={{ mixBlendMode: 'overlay' }}>
              {l}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Cartoon eyes used by all mascots. */
function Eyes({ x, y, r = 13, gap = 30, look = [3, 1], blink = false }: { x: number; y: number; r?: number; gap?: number; look?: [number, number]; blink?: boolean }) {
  return (
    <g>
      {[-1, 1].map((s) => (
        <g key={s}>
          <ellipse cx={x + (s * gap) / 2} cy={y} rx={r} ry={blink ? r * 0.25 : r * 1.15} fill="#fff" stroke="#1b1030" strokeWidth={3.5} />
          {!blink && (
            <>
              <circle cx={x + (s * gap) / 2 + look[0]} cy={y + look[1]} r={r * 0.55} fill="#1b1030" />
              <circle cx={x + (s * gap) / 2 + look[0] - r * 0.2} cy={y + look[1] - r * 0.25} r={r * 0.18} fill="#fff" />
            </>
          )}
        </g>
      ))}
    </g>
  );
}

const Sparkle = ({ x, y, s = 1, c = '#fff' }: { x: number; y: number; s?: number; c?: string }) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 -12 C2 -3 3 -2 12 0 C3 2 2 3 0 12 C-2 3 -3 2 -12 0 C-3 -2 -2 -3 0 -12Z" fill={c} />
);

/* ---------------------------------------------------------------- Dunk Rush */
function DunkArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="dk-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3b1f6e" />
          <stop offset="0.55" stopColor="#c2410c" />
          <stop offset="1" stopColor="#fb923c" />
        </linearGradient>
        <linearGradient id="dk-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9a35c" />
          <stop offset="1" stopColor="#b45f24" />
        </linearGradient>
        <radialGradient id="dk-ball" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffb36b" />
          <stop offset="0.6" stopColor="#f26a1b" />
          <stop offset="1" stopColor="#b8410b" />
        </radialGradient>
        <radialGradient id="dk-spot" cx="0.5" cy="0" r="1">
          <stop offset="0" stopColor="#fff7d6" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff7d6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#dk-bg)" />
      {/* spotlights */}
      <path d="M40 0 L120 0 L190 300 L-30 300Z" fill="url(#dk-spot)" />
      <path d="M220 0 L290 0 L320 300 L130 300Z" fill="url(#dk-spot)" opacity="0.7" />
      {/* crowd dots */}
      {Array.from({ length: 60 }, (_, i) => (
        <circle key={i} cx={(i * 53) % 300} cy={210 + ((i * 29) % 50)} r={6 + (i % 3)} fill={['#4c1d95', '#7c2d12', '#581c87', '#9a3412'][i % 4]} opacity="0.75" />
      ))}
      {/* floor */}
      <path d="M0 268 L300 250 L300 430 L0 430Z" fill="url(#dk-floor)" />
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={`M${i * 40 - 20} 430 L${i * 34 + 10} 262`} stroke="#9a4a17" strokeWidth="2" opacity="0.35" />
      ))}
      <ellipse cx="150" cy="330" rx="150" ry="34" fill="none" stroke="#fff" strokeWidth="5" opacity="0.7" />
      {/* hoop */}
      <g transform="translate(196 52)">
        <rect x="0" y="0" width="92" height="64" rx="6" fill="#ffffff" stroke="#1b1030" strokeWidth="4" />
        <rect x="30" y="24" width="32" height="24" fill="none" stroke="#ef4444" strokeWidth="4" />
        <rect x="40" y="64" width="12" height="16" fill="#334155" stroke="#1b1030" strokeWidth="3" />
        <path d="M14 98 L26 132 L38 104 L46 134 L54 104 L66 132 L78 98" fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
        <path d="M18 112 L74 112 M24 124 L68 124" stroke="#fff" strokeWidth="2.5" />
        <ellipse cx="46" cy="96" rx="36" ry="9" fill="none" stroke="#1b1030" strokeWidth="9" />
        <ellipse cx="46" cy="96" rx="36" ry="9" fill="none" stroke="#f97316" strokeWidth="5" />
      </g>
      {/* motion trail */}
      {[0, 1, 2].map((i) => (
        <path key={i} d={`M${40 - i * 14} ${300 - i * 22} Q ${70 - i * 10} ${200 - i * 18} ${110} ${170 - i * 12}`} stroke="#fff" strokeOpacity={0.5 - i * 0.12} strokeWidth={10 - i * 2} fill="none" strokeLinecap="round" />
      ))}
      {/* mascot: Bounce the basketball */}
      <g transform="translate(150 168) rotate(-12)">
        {/* arms */}
        <path d="M-58 -10 Q-92 -42 -86 -78" stroke="#1b1030" strokeWidth="18" fill="none" strokeLinecap="round" />
        <path d="M-58 -10 Q-92 -42 -86 -78" stroke="#f26a1b" strokeWidth="11" fill="none" strokeLinecap="round" />
        <circle cx="-86" cy="-84" r="13" fill="#fff" stroke="#1b1030" strokeWidth="4" />
        <path d="M58 -6 Q96 -30 108 -70" stroke="#1b1030" strokeWidth="18" fill="none" strokeLinecap="round" />
        <path d="M58 -6 Q96 -30 108 -70" stroke="#f26a1b" strokeWidth="11" fill="none" strokeLinecap="round" />
        <circle cx="110" cy="-76" r="13" fill="#fff" stroke="#1b1030" strokeWidth="4" />
        {/* legs + sneakers */}
        <path d="M-22 60 L-34 98" stroke="#1b1030" strokeWidth="14" strokeLinecap="round" />
        <path d="M24 60 L44 92" stroke="#1b1030" strokeWidth="14" strokeLinecap="round" />
        <path d="M-50 96 q16 -14 30 0 l2 10 h-36z" fill="#22d3ee" stroke="#1b1030" strokeWidth="4" strokeLinejoin="round" />
        <path d="M30 90 q16 -14 30 0 l2 10 h-36z" fill="#22d3ee" stroke="#1b1030" strokeWidth="4" strokeLinejoin="round" />
        {/* ball body */}
        <circle r="66" fill="url(#dk-ball)" stroke="#1b1030" strokeWidth="5" />
        <path d="M-66 0 Q0 18 66 0 M0 -66 Q-16 0 0 66 M-46 -48 Q-18 0 -46 48 M46 -48 Q18 0 46 48" stroke="#5a1d05" strokeWidth="4" fill="none" />
        <Eyes x={2} y={-14} r={14} gap={42} look={[5, -3]} />
        <path d="M-22 16 Q4 46 30 16 Z" fill="#7f1d1d" stroke="#1b1030" strokeWidth="4" strokeLinejoin="round" />
        <path d="M-10 30 Q4 38 18 30" fill="#fb7185" />
        <ellipse cx="-38" cy="10" rx="9" ry="5" fill="#ff8a8a" opacity="0.6" />
        <ellipse cx="44" cy="8" rx="9" ry="5" fill="#ff8a8a" opacity="0.6" />
        {/* headband */}
        <path d="M-58 -36 Q0 -58 58 -36" stroke="#1b1030" strokeWidth="14" fill="none" />
        <path d="M-58 -36 Q0 -58 58 -36" stroke="#22d3ee" strokeWidth="8" fill="none" />
      </g>
      <Sparkle x={60} y={70} s={1.1} />
      <Sparkle x={270} y={210} s={0.8} c="#fde68a" />
      <Title lines={['DUNK', 'RUSH']} y={330} fill={['#fff7c2', '#fb923c']} size={64} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Neon Dash */
function DashArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="nd-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e0b4b" />
          <stop offset="0.5" stopColor="#7e22ce" />
          <stop offset="0.75" stopColor="#ec4899" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
        <linearGradient id="nd-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fde047" />
          <stop offset="1" stopColor="#f43f5e" />
        </linearGradient>
        <linearGradient id="nd-road" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2e1065" />
          <stop offset="1" stopColor="#0b0420" />
        </linearGradient>
        <linearGradient id="nd-bolt" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fef08a" />
          <stop offset="1" stopColor="#facc15" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#nd-sky)" />
      <circle cx="150" cy="190" r="86" fill="url(#nd-sun)" />
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x="60" y={196 + i * 15} width="180" height={3 + i * 1.6} fill="#7e22ce" />
      ))}
      {/* skyline */}
      <path d="M0 250 V170 h24 v-30 h20 v50 h18 v-70 h26 v100 h20 v-40 h16 v40 H0Z" fill="#170a34" />
      <path d="M300 250 V160 h-22 v-40 h-24 v70 h-18 v-50 h-22 v90 h-16 v-30 h-14 v50 H300Z" fill="#170a34" />
      {Array.from({ length: 22 }, (_, i) => (
        <rect key={i} x={i < 11 ? 6 + (i % 4) * 18 : 214 + (i % 4) * 18} y={160 + ((i * 17) % 70)} width="5" height="7" fill={i % 3 ? '#22d3ee' : '#f0abfc'} />
      ))}
      {/* road */}
      <path d="M118 250 L182 250 L330 430 L-30 430Z" fill="url(#nd-road)" />
      <path d="M118 250 L-30 430 M182 250 L330 430" stroke="#22d3ee" strokeWidth="5" />
      <path d="M140 250 L80 430 M160 250 L220 430" stroke="#22d3ee" strokeWidth="2" opacity="0.6" />
      {[262, 284, 316, 362, 420].map((y, i) => (
        <path key={y} d={`M${118 - (y - 250) * 0.82} ${y} L${182 + (y - 250) * 0.82} ${y}`} stroke="#22d3ee" strokeWidth={1 + i * 0.6} opacity="0.55" />
      ))}
      {/* speed lines */}
      {[[20, 120], [250, 100], [30, 300], [262, 320], [12, 210]].map(([x, y], i) => (
        <path key={i} d={`M${x} ${y} l${i % 2 ? -50 : 50} 0`} stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.7" />
      ))}
      {/* mascot: Zip the lightning bolt */}
      <g transform="translate(150 150) rotate(10)">
        <path d="M-20 -110 L10 -110 L-6 -42 L32 -42 L-20 70 L-8 -6 L-40 -6Z" fill="#1b1030" transform="translate(5 7)" />
        <path d="M-20 -110 L10 -110 L-6 -42 L32 -42 L-20 70 L-8 -6 L-40 -6Z" fill="url(#nd-bolt)" stroke="#1b1030" strokeWidth="5" strokeLinejoin="round" />
        <Eyes x={-8} y={-74} r={10} gap={26} look={[4, 0]} />
        <path d="M-18 -50 Q-4 -36 12 -52" stroke="#1b1030" strokeWidth="4" fill="#7f1d1d" strokeLinejoin="round" />
        {/* running legs */}
        <path d="M-14 40 l-22 34 l-16 -4" stroke="#1b1030" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-6 40 l22 26 l18 -8" stroke="#1b1030" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-60 66 q8 -12 22 -2 l2 8 h-26z" fill="#f43f5e" stroke="#1b1030" strokeWidth="3.5" />
        <path d="M30 54 q10 -10 22 0 l2 8 h-26z" fill="#f43f5e" stroke="#1b1030" strokeWidth="3.5" />
      </g>
      <Sparkle x={52} y={60} />
      <Sparkle x={250} y={70} s={0.7} c="#fde047" />
      <Title lines={['NEON', 'DASH']} y={340} fill={['#a5f3fc', '#22d3ee']} size={64} tilt={-6} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Brick Blitz */
function BrickArt() {
  const bricks = [
    ['#f43f5e', 12], ['#f97316', 7], ['#facc15', 3], ['#22c55e', 9], ['#06b6d4', 5],
    ['#8b5cf6', 14], ['#ec4899', 6], ['#3b82f6', 2], ['#f97316', 11], ['#22c55e', 4],
  ] as const;
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bb-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
        <radialGradient id="bb-ball" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#c7d2fe" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#bb-bg)" />
      {/* clouds */}
      <g fill="#fff" opacity="0.35">
        <ellipse cx="60" cy="40" rx="50" ry="16" />
        <ellipse cx="250" cy="70" rx="44" ry="14" />
      </g>
      {/* brick wall */}
      {bricks.map(([c, n], i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        const x = 12 + col * 56;
        const y = 34 + row * 52;
        return (
          <g key={i} transform={`translate(${x} ${y}) rotate(${(i % 3) - 1} 25 22)`}>
            <rect width="50" height="44" rx="9" fill="#1b1030" transform="translate(0 5)" />
            <rect width="50" height="44" rx="9" fill={c} stroke="#1b1030" strokeWidth="4" />
            <rect x="6" y="5" width="38" height="8" rx="4" fill="#fff" opacity="0.35" />
            <text x="25" y="34" textAnchor="middle" fontFamily={FONT} fontSize="24" fill="#fff" stroke="#1b1030" strokeWidth="4" paintOrder="stroke">
              {n}
            </text>
          </g>
        );
      })}
      {/* shattered brick */}
      {[[236, 146, 20], [256, 160, -30], [220, 170, 45]].map(([x, y, r], i) => (
        <rect key={i} x={x} y={y} width="16" height="12" rx="3" fill="#facc15" stroke="#1b1030" strokeWidth="3" transform={`rotate(${r} ${x} ${y})`} />
      ))}
      {/* aim dots + volley */}
      {Array.from({ length: 8 }, (_, i) => (
        <circle key={i} cx={128 + i * 11} cy={250 - i * 16} r="4" fill="#fff" opacity={0.9 - i * 0.09} />
      ))}
      {[[206, 166], [186, 204], [228, 196], [168, 236]].map(([x, y], i) => (
        <g key={i}>
          <path d={`M${x} ${y} l-10 22`} stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity="0.4" />
          <circle cx={x} cy={y} r="9" fill="url(#bb-ball)" stroke="#1b1030" strokeWidth="3" />
        </g>
      ))}
      {/* mascot: Bolt the launcher ball */}
      <g transform="translate(92 270) scale(0.85)">
        <ellipse cx="0" cy="52" rx="46" ry="9" fill="#1b1030" opacity="0.35" />
        <circle r="46" fill="url(#bb-ball)" stroke="#1b1030" strokeWidth="5" />
        <Eyes x={6} y={-8} r={11} gap={32} look={[4, -4]} />
        <path d="M-12 14 Q8 32 26 12" stroke="#1b1030" strokeWidth="5" fill="#7f1d1d" strokeLinejoin="round" />
        <path d="M-40 -30 Q-20 -60 20 -52" stroke="#f43f5e" strokeWidth="10" fill="none" strokeLinecap="round" />
        <path d="M30 -10 q22 -30 36 -54" stroke="#1b1030" strokeWidth="12" fill="none" strokeLinecap="round" />
        <circle cx="68" cy="-68" r="11" fill="#fff" stroke="#1b1030" strokeWidth="4" />
      </g>
      <Sparkle x={36} y={176} s={0.9} />
      <Sparkle x={272} y={236} s={0.6} c="#fde047" />
      <Title lines={['BRICK', 'BLITZ']} y={348} fill={['#fef9c3', '#facc15']} size={62} tilt={-5} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Cyber Reflex */
function ReflexArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="cr-bg" cx="0.5" cy="0.38" r="0.8">
          <stop offset="0" stopColor="#14b8a6" />
          <stop offset="0.6" stopColor="#065f46" />
          <stop offset="1" stopColor="#042f2e" />
        </radialGradient>
        <linearGradient id="cr-bot" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e2e8f0" />
          <stop offset="1" stopColor="#94a3b8" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#cr-bg)" />
      {/* grid floor */}
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} d={`M0 ${300 + i * i * 2.6} H300`} stroke="#5eead4" strokeWidth="1.5" opacity={0.15 + i * 0.05} />
      ))}
      {Array.from({ length: 11 }, (_, i) => (
        <path key={i} d={`M150 290 L${-150 + i * 60} 430`} stroke="#5eead4" strokeWidth="1.5" opacity="0.25" />
      ))}
      {/* targets */}
      {[[62, 110, 26, '#22d3ee'], [244, 150, 22, '#fbbf24'], [56, 250, 18, '#f43f5e'], [250, 262, 20, '#22d3ee']].map(([x, y, r, c], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={Number(r) * 1.9} fill="none" stroke={String(c)} strokeWidth="3" opacity="0.5" />
          <circle cx={x} cy={y} r={r} fill={String(c)} stroke="#1b1030" strokeWidth="4" />
          <circle cx={Number(x) - Number(r) * 0.3} cy={Number(y) - Number(r) * 0.3} r={Number(r) * 0.3} fill="#fff" opacity="0.6" />
        </g>
      ))}
      {/* tap burst */}
      <g transform="translate(244 150)">
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d="M0 -34 L0 -48" stroke="#fde68a" strokeWidth="5" strokeLinecap="round" transform={`rotate(${i * 45})`} />
        ))}
      </g>
      {/* mascot: Pix the robot */}
      <g transform="translate(150 195)">
        <path d="M0 -92 V-70" stroke="#1b1030" strokeWidth="6" />
        <circle cy="-98" r="10" fill="#f43f5e" stroke="#1b1030" strokeWidth="4" />
        <rect x="-78" y="-70" width="156" height="120" rx="34" fill="url(#cr-bot)" stroke="#1b1030" strokeWidth="5" />
        <rect x="-60" y="-50" width="120" height="66" rx="22" fill="#0f172a" stroke="#1b1030" strokeWidth="4" />
        <g>
          <ellipse cx="-24" cy="-18" rx="14" ry="16" fill="#5eead4" />
          <ellipse cx="24" cy="-18" rx="14" ry="16" fill="#5eead4" />
          <circle cx="-20" cy="-22" r="5" fill="#fff" />
          <circle cx="28" cy="-22" r="5" fill="#fff" />
        </g>
        <path d="M-22 30 Q0 44 22 30" stroke="#1b1030" strokeWidth="5" fill="none" strokeLinecap="round" />
        <rect x="-92" y="-24" width="16" height="40" rx="6" fill="#64748b" stroke="#1b1030" strokeWidth="4" />
        <rect x="76" y="-24" width="16" height="40" rx="6" fill="#64748b" stroke="#1b1030" strokeWidth="4" />
        {/* pointing arm */}
        <path d="M70 30 Q110 20 128 -14" stroke="#1b1030" strokeWidth="16" fill="none" strokeLinecap="round" />
        <path d="M70 30 Q110 20 128 -14" stroke="#cbd5e1" strokeWidth="9" fill="none" strokeLinecap="round" />
        <circle cx="132" cy="-22" r="11" fill="#e2e8f0" stroke="#1b1030" strokeWidth="4" />
      </g>
      <Sparkle x={150} y={60} s={0.8} c="#a7f3d0" />
      <Title lines={['CYBER', 'REFLEX']} y={330} fill={['#d9f99d', '#4ade80']} size={58} tilt={-4} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Gem Surge */
function GemArt() {
  const gem = (x: number, y: number, s: number, c1: string, c2: string, r = 0) => (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M-30 -12 L-16 -30 L16 -30 L30 -12 L0 30Z" fill="#1b1030" transform="translate(0 5)" />
      <path d="M-30 -12 L-16 -30 L16 -30 L30 -12 L0 30Z" fill={c1} stroke="#1b1030" strokeWidth="4" strokeLinejoin="round" />
      <path d="M-30 -12 H30 M-16 -30 L-8 -12 L0 30 M16 -30 L8 -12 L0 30 M-8 -12 L0 -30 L8 -12" stroke={c2} strokeWidth="2.5" fill="none" />
      <path d="M-20 -24 L-10 -24 L-16 -16Z" fill="#fff" opacity="0.7" />
    </g>
  );
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="gs-bg" cx="0.5" cy="0.45" r="0.85">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="0.55" stopColor="#6b21a8" />
          <stop offset="1" stopColor="#2e1065" />
        </radialGradient>
        <linearGradient id="gs-big" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#67e8f9" />
          <stop offset="1" stopColor="#0891b2" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#gs-bg)" />
      {/* light rays */}
      {Array.from({ length: 10 }, (_, i) => (
        <path key={i} d="M150 190 L140 -40 L160 -40Z" fill="#fff" opacity="0.07" transform={`rotate(${i * 36} 150 190)`} />
      ))}
      {/* treasure pile */}
      <ellipse cx="150" cy="300" rx="150" ry="40" fill="#3b0764" />
      {gem(40, 270, 0.9, '#f43f5e', '#fecdd3', -12)}
      {gem(262, 262, 1, '#22c55e', '#bbf7d0', 14)}
      {gem(86, 300, 0.7, '#facc15', '#fef9c3', 8)}
      {gem(214, 302, 0.75, '#a855f7', '#e9d5ff', -8)}
      {gem(60, 120, 0.6, '#22c55e', '#bbf7d0', 20)}
      {gem(244, 110, 0.7, '#f43f5e', '#fecdd3', -18)}
      {/* mascot: Glint the big gem */}
      <g transform="translate(150 196)">
        <path d="M-82 -30 L-46 -80 L46 -80 L82 -30 L0 86Z" fill="#1b1030" transform="translate(0 8)" />
        <path d="M-82 -30 L-46 -80 L46 -80 L82 -30 L0 86Z" fill="url(#gs-big)" stroke="#1b1030" strokeWidth="5" strokeLinejoin="round" />
        <path d="M-82 -30 H82 M-46 -80 L-22 -30 L0 86 M46 -80 L22 -30 L0 86 M-22 -30 L0 -80 L22 -30" stroke="#cffafe" strokeWidth="3" fill="none" opacity="0.8" />
        <path d="M-60 -66 L-36 -66 L-50 -44Z" fill="#fff" opacity="0.8" />
        <Eyes x={0} y={-2} r={13} gap={46} look={[2, 2]} />
        <path d="M-18 26 Q0 44 18 26 Z" fill="#7f1d1d" stroke="#1b1030" strokeWidth="4" strokeLinejoin="round" />
        {/* crown */}
        <path d="M-34 -84 L-30 -112 L-14 -96 L0 -118 L14 -96 L30 -112 L34 -84Z" fill="#facc15" stroke="#1b1030" strokeWidth="4" strokeLinejoin="round" />
      </g>
      <Sparkle x={150} y={52} s={1.2} c="#fde68a" />
      <Sparkle x={34} y={190} s={0.7} />
      <Sparkle x={270} y={190} s={0.8} />
      <Title lines={['GEM', 'SURGE']} y={346} fill={['#fbcfe8', '#ec4899']} size={62} tilt={-5} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Canopy Swing */
function SwingArt() {
  const leaf = (x: number, y: number, s: number, r: number, c: string) => (
    <path d="M0 0 Q26 -22 56 0 Q26 22 0 0Z" fill={c} stroke="#0b2a17" strokeWidth="3" transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} />
  );
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="cs-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bef264" />
          <stop offset="0.45" stopColor="#22c55e" />
          <stop offset="1" stopColor="#065f46" />
        </linearGradient>
        <linearGradient id="cs-frog" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#86efac" />
          <stop offset="1" stopColor="#16a34a" />
        </linearGradient>
        <linearGradient id="cs-river" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#cs-bg)" />
      {/* sun shafts */}
      {[40, 120, 210].map((x, i) => (
        <path key={i} d={`M${x} -10 L${x + 40} -10 L${x + 110} 430 L${x + 60} 430Z`} fill="#fefce8" opacity="0.13" />
      ))}
      {/* trunks */}
      <rect x="-14" y="0" width="54" height="430" fill="#5b3a24" stroke="#2b190e" strokeWidth="4" />
      <rect x="262" y="0" width="56" height="430" fill="#5b3a24" stroke="#2b190e" strokeWidth="4" />
      {/* river */}
      <path d="M0 360 Q150 340 300 360 V430 H0Z" fill="url(#cs-river)" />
      <path d="M30 380 Q60 374 90 380 M180 392 Q210 386 240 392" stroke="#ccfbf1" strokeWidth="4" fill="none" strokeLinecap="round" />
      {/* canopy */}
      {leaf(-10, 30, 1.6, 20, '#15803d')}
      {leaf(60, 10, 1.4, -10, '#16a34a')}
      {leaf(150, 22, 1.5, 15, '#15803d')}
      {leaf(230, 6, 1.5, -20, '#166534')}
      {/* far vine */}
      <path d="M230 30 Q236 130 222 196" stroke="#365314" strokeWidth="7" fill="none" strokeLinecap="round" />
      <circle cx="222" cy="200" r="9" fill="#a16207" stroke="#2b190e" strokeWidth="3" />
      {/* banana arc */}
      {[[176, 150], [196, 170]].map(([x, y], i) => (
        <path key={i} d={`M${x - 12} ${y} Q${x} ${y + 14} ${x + 12} ${y - 2}`} stroke="#1b1030" strokeWidth="10" fill="none" strokeLinecap="round" />
      ))}
      {[[176, 150], [196, 170]].map(([x, y], i) => (
        <path key={`b${i}`} d={`M${x - 12} ${y} Q${x} ${y + 14} ${x + 12} ${y - 2}`} stroke="#facc15" strokeWidth="6" fill="none" strokeLinecap="round" />
      ))}
      {/* main vine + mascot: Hopper the tree frog */}
      <path d="M96 0 Q110 80 132 150" stroke="#1b1030" strokeWidth="11" fill="none" strokeLinecap="round" />
      <path d="M96 0 Q110 80 132 150" stroke="#4d7c0f" strokeWidth="7" fill="none" strokeLinecap="round" />
      {leaf(104, 60, 0.4, 40, '#65a30d')}
      <g transform="translate(140 196) rotate(-14)">
        <ellipse cx="0" cy="8" rx="62" ry="54" fill="#1b1030" transform="translate(0 6)" />
        <ellipse cx="0" cy="8" rx="62" ry="54" fill="url(#cs-frog)" stroke="#1b1030" strokeWidth="5" />
        <ellipse cx="0" cy="26" rx="38" ry="26" fill="#dcfce7" />
        {/* eyes on top */}
        <circle cx="-30" cy="-40" r="20" fill="#4ade80" stroke="#1b1030" strokeWidth="5" />
        <circle cx="30" cy="-40" r="20" fill="#4ade80" stroke="#1b1030" strokeWidth="5" />
        <circle cx="-28" cy="-40" r="11" fill="#fff" />
        <circle cx="32" cy="-40" r="11" fill="#fff" />
        <circle cx="-25" cy="-38" r="6" fill="#1b1030" />
        <circle cx="35" cy="-38" r="6" fill="#1b1030" />
        <path d="M-30 6 Q0 32 30 6" stroke="#1b1030" strokeWidth="5" fill="#be123c" strokeLinejoin="round" />
        {/* arms up on the vine */}
        <path d="M-40 -10 Q-40 -60 -14 -66" stroke="#1b1030" strokeWidth="16" fill="none" strokeLinecap="round" />
        <path d="M-40 -10 Q-40 -60 -14 -66" stroke="#22c55e" strokeWidth="9" fill="none" strokeLinecap="round" />
        <circle cx="-10" cy="-68" r="10" fill="#86efac" stroke="#1b1030" strokeWidth="4" />
        <path d="M40 0 Q70 10 84 40" stroke="#1b1030" strokeWidth="16" fill="none" strokeLinecap="round" />
        <path d="M40 0 Q70 10 84 40" stroke="#22c55e" strokeWidth="9" fill="none" strokeLinecap="round" />
        <circle cx="86" cy="44" r="10" fill="#86efac" stroke="#1b1030" strokeWidth="4" />
      </g>
      <Sparkle x={70} y={110} s={0.8} c="#fef08a" />
      <Sparkle x={250} y={120} s={0.7} c="#fef08a" />
      <Title lines={['CANOPY', 'SWING']} y={318} fill={['#fef08a', '#f59e0b']} size={56} tilt={-5} />
    </svg>
  );
}


function FightArt() {
  const glove = (cx: number, cy: number, rot: number, c: [string, string], id: string) => (
    <g transform={`translate(${cx} ${cy}) rotate(${rot})`}>
      <defs>
        <radialGradient id={id} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor={c[0]} />
          <stop offset="1" stopColor={c[1]} />
        </radialGradient>
      </defs>
      <ellipse cx="4" cy="10" rx="52" ry="58" fill="#1b1030" />
      <ellipse cx="0" cy="0" rx="52" ry="58" fill={`url(#${id})`} stroke="#1b1030" strokeWidth="6" />
      <ellipse cx="-30" cy="6" rx="16" ry="26" fill={c[1]} stroke="#1b1030" strokeWidth="5" />
      <path d="M-14 -38 Q8 -48 28 -34" stroke="rgba(255,255,255,0.55)" strokeWidth="7" fill="none" strokeLinecap="round" />
      <rect x="-34" y="46" width="68" height="34" rx="8" fill="#f8fafc" stroke="#1b1030" strokeWidth="6" />
      <path d="M-26 60 H26" stroke="#1b1030" strokeWidth="4" />
    </g>
  );
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="fn-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b0a14" />
          <stop offset="0.6" stopColor="#3b0a0a" />
          <stop offset="1" stopColor="#7f1d1d" />
        </linearGradient>
        <radialGradient id="fn-spot" cx="0.5" cy="0" r="1">
          <stop offset="0" stopColor="#fff7d6" stopOpacity="0.6" />
          <stop offset="1" stopColor="#fff7d6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#fn-bg)" />
      <path d="M95 0 L205 0 L300 330 L0 330Z" fill="url(#fn-spot)" />
      {/* crowd + camera flashes */}
      {Array.from({ length: 50 }, (_, i) => (
        <circle key={i} cx={(i * 47) % 300} cy={250 + ((i * 31) % 40)} r={7 + (i % 3)} fill="#1f0d14" opacity="0.9" />
      ))}
      {[[40, 236], [120, 244], [210, 232], [262, 250], [80, 262]].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <path d="M0 -9 L2 -2 L9 0 L2 2 L0 9 L-2 2 L-9 0 L-2 -2Z" fill="#fff" opacity="0.9" />
        </g>
      ))}
      {/* ring ropes */}
      {[300, 318, 336].map((y, i) => (
        <path key={y} d={`M0 ${y} Q150 ${y - 8} 300 ${y}`} stroke={['#dc2626', '#f1f5f9', '#2563eb'][i]} strokeWidth="7" fill="none" />
      ))}
      <rect y="350" width="300" height="80" fill="#1e293b" />
      {/* the two gloves meeting */}
      {glove(92, 168, -18, ['#f87171', '#b91c1c'], 'fn-g1')}
      {glove(208, 150, 22, ['#60a5fa', '#1d4ed8'], 'fn-g2')}
      {/* impact */}
      <path d="M150 112 l10 22 l24 -6 l-14 20 l18 16 l-24 2 l-4 24 l-12 -20 l-20 12 l6 -24 l-22 -10 l24 -6z" fill="#fde047" stroke="#1b1030" strokeWidth="5" strokeLinejoin="round" />
      <Title lines={['FIGHT', 'NIGHT']} y={74} fill={['#fef2f2', '#f87171']} size={60} tilt={-4} />
    </svg>
  );
}


function StackArt() {
  const cols = ['#f9a8d4', '#f0abfc', '#c4b5fd', '#a5b4fc', '#93c5fd', '#7dd3fc', '#67e8f9', '#5eead4'];
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="ss-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a1b6e" />
          <stop offset="1" stopColor="#ff9ad5" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#ss-bg)" />
      {[[40, 200], [230, 150], [190, 330]].map(([x, y], i) => (
        <g key={i} fill="#fff" opacity="0.85">
          <ellipse cx={x} cy={y} rx="30" ry="14" />
          <ellipse cx={x + 22} cy={y - 8} rx="20" ry="14" />
        </g>
      ))}
      {cols.map((c, i) => {
        const y = 400 - i * 28;
        const w = 150 - i * 6 + (i % 3 === 2 ? 10 : 0);
        const x = 150 - w / 2 + (i % 2 ? 6 : -4);
        return (
          <g key={i}>
            <path d={`M${x} ${y} l${w} 0 l24 -14 l-${w} 0z`} fill="#fff" opacity="0.55" />
            <rect x={x} y={y} width={w} height="24" fill={c} stroke="#1b1030" strokeWidth="4" />
            <path d={`M${x + w} ${y} l24 -14 l0 24 l-24 14z`} fill={c} stroke="#1b1030" strokeWidth="4" opacity="0.8" />
          </g>
        );
      })}
      {/* the falling slab */}
      <g transform="translate(70 120) rotate(-12)">
        <rect width="120" height="24" fill="#fde68a" stroke="#1b1030" strokeWidth="4" />
      </g>
      <path d="M200 138 l26 0" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <Title lines={['SKY', 'STACK']} y={62} fill={['#ffffff', '#f9a8d4']} size={58} tilt={-4} />
    </svg>
  );
}

function AxeArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="ax-bg" cx="0.5" cy="0.45" r="0.8">
          <stop offset="0" stopColor="#a1622c" />
          <stop offset="1" stopColor="#2b1709" />
        </radialGradient>
        <radialGradient id="ax-log" cx="0.45" cy="0.4" r="0.7">
          <stop offset="0" stopColor="#f1c48a" />
          <stop offset="1" stopColor="#c98a4b" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#ax-bg)" />
      <circle cx="150" cy="215" r="92" fill="#5b3a1f" stroke="#1b1030" strokeWidth="6" />
      <circle cx="150" cy="215" r="80" fill="url(#ax-log)" stroke="#1b1030" strokeWidth="4" />
      {[60, 45, 30, 16].map((r) => (
        <circle key={r} cx="150" cy="215" r={r} fill="none" stroke="#8a5428" strokeWidth="3" opacity="0.6" />
      ))}
      {[-20, 70, 160, 230].map((deg, i) => (
        <g key={i} transform={`rotate(${deg} 150 215) translate(150 120)`}>
          <rect x="-5" y="-70" width="10" height="72" rx="4" fill="#9a5b2b" stroke="#1b1030" strokeWidth="3" />
          <path d="M-4 0 L22 -6 Q30 8 22 22 L-4 16Z" fill="#cbd5e1" stroke="#1b1030" strokeWidth="3" />
        </g>
      ))}
      <circle cx="226" cy="168" r="13" fill="#ffc83a" stroke="#1b1030" strokeWidth="4" />
      {/* the axe flying up */}
      <g transform="translate(150 360)">
        <rect x="-6" y="0" width="12" height="62" rx="4" fill="#9a5b2b" stroke="#1b1030" strokeWidth="4" />
        <path d="M-6 0 L30 -10 Q42 10 30 30 L-6 20Z" fill="#e5e7eb" stroke="#1b1030" strokeWidth="4" />
      </g>
      <path d="M130 410 l0 -30 M170 410 l0 -30" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.6" />
      <Title lines={['AXE', 'SPIN']} y={66} fill={['#fff7ed', '#fbbf24']} size={60} tilt={-5} />
    </svg>
  );
}

function TilesArt() {
  const lanes = [2, 0, 3, 1, 2, 0];
  const cols = ['#22d3ee', '#a855f7', '#f472b6', '#34d399'];
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bt-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#12052b" />
          <stop offset="1" stopColor="#3b0764" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#bt-bg)" />
      {[75, 150, 225].map((x) => (
        <rect key={x} x={x - 1} y="0" width="2" height="430" fill="#ffffff" opacity="0.12" />
      ))}
      {lanes.map((l, i) => (
        <rect key={i} x={l * 75 + 5} y={150 + i * 50 - (i > 3 ? 0 : 0)} width="65" height="46" rx="8" fill={cols[l]} opacity={i === 5 ? 0.35 : 1} stroke="#1b1030" strokeWidth="4" />
      ))}
      <rect x="0" y="330" width="300" height="100" fill="#a855f7" opacity="0.18" />
      <rect x="0" y="328" width="300" height="4" fill="#e9d5ff" />
      {/* music notes */}
      {[[40, 120], [250, 105], [205, 300]].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`} fill="#fde047" stroke="#1b1030" strokeWidth="3">
          <ellipse cx="0" cy="18" rx="10" ry="8" />
          <rect x="7" y="-14" width="5" height="32" />
          <path d="M12 -14 q14 4 14 16 q-6 -8 -14 -6z" />
        </g>
      ))}
      {/* a tapping finger */}
      <g transform="translate(190 365)">
        <circle cx="0" cy="0" r="18" fill="#fff" opacity="0.35" />
        <ellipse cx="0" cy="0" rx="10" ry="14" fill="#ffd7b5" stroke="#1b1030" strokeWidth="3" />
      </g>
      <Title lines={['BEAT', 'TILES']} y={62} fill={['#ffffff', '#c084fc']} size={58} tilt={-4} />
    </svg>
  );
}

function SliceArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sl-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#64391b" />
          <stop offset="1" stopColor="#2b1306" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#sl-bg)" />
      {[60, 140, 220, 300, 380].map((y) => (
        <rect key={y} x="0" y={y} width="300" height="4" fill="#000" opacity="0.25" />
      ))}
      {/* sliced melon halves */}
      <g transform="translate(110 230) rotate(-25)">
        <path d="M-60 0 A60 60 0 0 1 60 0 Z" fill="#1f9d55" stroke="#1b1030" strokeWidth="5" transform="translate(0 -10)" />
        <path d="M-52 0 A52 52 0 0 1 52 0 Z" fill="#ff3b5c" transform="translate(0 -10)" />
        <path d="M-60 0 A60 60 0 0 0 60 0 Z" fill="#1f9d55" stroke="#1b1030" strokeWidth="5" transform="translate(0 14)" />
        <path d="M-52 0 A52 52 0 0 0 52 0 Z" fill="#ff3b5c" transform="translate(0 14)" />
        {[-30, -10, 10, 30].map((x) => (
          <ellipse key={x} cx={x} cy={-26} rx="3" ry="5" fill="#1b1030" />
        ))}
      </g>
      <circle cx="225" cy="160" r="34" fill="#ff8a1f" stroke="#1b1030" strokeWidth="5" />
      <circle cx="215" cy="150" r="8" fill="#fff" opacity="0.5" />
      <circle cx="230" cy="320" r="26" fill="#7c3aed" stroke="#1b1030" strokeWidth="5" />
      {/* bomb */}
      <g transform="translate(70 345)">
        <circle cx="0" cy="0" r="26" fill="#1f2937" stroke="#1b1030" strokeWidth="5" />
        <path d="M10 -24 q10 -14 22 -10" stroke="#9ca3af" strokeWidth="4" fill="none" />
        <circle cx="34" cy="-36" r="7" fill="#ffb02e" />
      </g>
      {/* the blade swoosh */}
      <path d="M20 330 Q150 180 290 110" stroke="#e0f2fe" strokeWidth="9" fill="none" strokeLinecap="round" opacity="0.9" />
      <path d="M20 330 Q150 180 290 110" stroke="#67e8f9" strokeWidth="3" fill="none" strokeLinecap="round" />
      {[[150, 200], [175, 230], [95, 185]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={5 + i} fill="#ff3b5c" />
      ))}
      <Title lines={['SLICE', 'STORM']} y={62} fill={['#fff7ed', '#fb923c']} size={58} tilt={-5} />
    </svg>
  );
}

function PrismArt() {
  const cols = ['#22d3ee', '#f43f5e', '#facc15', '#a855f7'];
  const arcs = (cx: number, cy: number, r: number, rot: number) =>
    cols.map((c, k) => {
      const a0 = ((k * 90 + rot) * Math.PI) / 180;
      const a1 = (((k + 1) * 90 + rot) * Math.PI) / 180;
      return <path key={k} d={`M${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A${r} ${r} 0 0 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)}`} stroke={c} strokeWidth="16" fill="none" />;
    });
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="ph-bg" cx="0.5" cy="0.5" r="0.8">
          <stop offset="0" stopColor="#2e1065" />
          <stop offset="1" stopColor="#0b0718" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#ph-bg)" />
      {Array.from({ length: 40 }, (_, i) => (
        <circle key={i} cx={(i * 67) % 300} cy={(i * 113) % 430} r={1 + (i % 3)} fill="#c4b5fd" opacity="0.6" />
      ))}
      {arcs(150, 215, 82, 20)}
      <path d="M150 192 l7 15 l16 2 l-12 11 l3 16 l-14 -8 l-14 8 l3 -16 l-12 -11 l16 -2z" fill="#fff" />
      {arcs(150, 410, 60, -40)}
      <circle cx="150" cy="345" r="16" fill="#facc15" stroke="#1b1030" strokeWidth="4" />
      <circle cx="145" cy="340" r="5" fill="#fff" opacity="0.7" />
      <path d="M150 368 l0 22" stroke="#fde047" strokeWidth="4" strokeDasharray="4 5" />
      <Title lines={['PRISM', 'HOP']} y={64} fill={['#ffffff', '#a855f7']} size={58} tilt={-4} />
    </svg>
  );
}


function ClashArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sc-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="0.55" stopColor="#f43f5e" />
          <stop offset="1" stopColor="#1e0b2b" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#sc-bg)" />
      {[30, 80, 140, 200, 250].map((x, i) => (
        <rect key={i} x={x} y={250 - (i % 3) * 30} width="40" height={180} fill="#1e0b2b" opacity="0.7" />
      ))}
      <rect y="350" width="300" height="80" fill="#2b1236" />
      <path d="M0 350 H300" stroke="#fde68a" strokeWidth="3" opacity="0.5" />
      {/* left fighter: kick */}
      <g stroke="#1b1030" strokeWidth="5" strokeLinejoin="round">
        <circle cx="88" cy="232" r="17" fill="#f2c9a0" />
        <rect x="74" y="250" width="30" height="48" rx="8" fill="#ef4444" />
        <path d="M100 262 L132 250" stroke="#f2c9a0" strokeWidth="11" strokeLinecap="round" />
        <path d="M80 296 L70 346" stroke="#1d4ed8" strokeWidth="13" strokeLinecap="round" />
        <path d="M96 292 L150 276" stroke="#1d4ed8" strokeWidth="13" strokeLinecap="round" />
      </g>
      {/* right fighter: hit */}
      <g stroke="#1b1030" strokeWidth="5" strokeLinejoin="round" transform="rotate(10 215 290)">
        <circle cx="218" cy="232" r="17" fill="#8d5524" />
        <rect x="204" y="250" width="30" height="48" rx="8" fill="#22c55e" />
        <path d="M206 262 L186 280" stroke="#8d5524" strokeWidth="11" strokeLinecap="round" />
        <path d="M210 296 L204 346 M226 296 L236 346" stroke="#111827" strokeWidth="13" strokeLinecap="round" />
      </g>
      <path d="M150 276 l18 -18 l-4 14 l18 -6 l-14 16 l16 2 l-22 6z" fill="#fde047" stroke="#1b1030" strokeWidth="3" />
      {/* fireball */}
      <circle cx="160" cy="195" r="16" fill="#38bdf8" stroke="#1b1030" strokeWidth="4" />
      <path d="M144 195 q-30 -10 -46 4 q20 -2 26 10" fill="#7dd3fc" stroke="#1b1030" strokeWidth="3" />
      <Title lines={['STREET', 'CLASH']} y={70} fill={['#ffffff', '#fb7185']} size={56} tilt={-6} />
    </svg>
  );
}

function DuckArt() {
  const duck = (x: number, y: number, s: number, gold = false, flip = false) => (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} stroke="#1b1030" strokeWidth={4 / s} strokeLinejoin="round">
      <ellipse cx="0" cy="0" rx="26" ry="15" fill={gold ? '#fbbf24' : '#8b5a2b'} />
      <path d="M-6 -6 L-26 -38 L6 -10Z" fill={gold ? '#fde68a' : '#a16207'} />
      <circle cx="24" cy="-12" r="11" fill={gold ? '#f59e0b' : '#15803d'} />
      <path d="M33 -12 L46 -8 L33 -5Z" fill="#f59e0b" />
      <circle cx="26" cy="-14" r="2.5" fill="#111" stroke="none" />
    </g>
  );
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="db-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="0.7" stopColor="#bae6fd" />
          <stop offset="1" stopColor="#14532d" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#db-bg)" />
      <circle cx="235" cy="150" r="28" fill="#fef9c3" opacity="0.9" />
      <path d="M0 330 Q60 290 120 320 T240 305 T300 315 V430 H0Z" fill="#166534" />
      {Array.from({ length: 22 }, (_, i) => (
        <path key={i} d={`M${i * 14} 430 q4 -60 ${8 + (i % 3) * 3} -${70 + (i % 4) * 14}`} stroke="#15803d" strokeWidth="6" fill="none" />
      ))}
      {duck(95, 210, 1.15)}
      {duck(205, 260, 0.9, false, true)}
      {duck(150, 165, 0.75, true)}
      <g transform="translate(150 300)" stroke="#fff" strokeWidth="4" fill="none">
        <circle r="26" />
        <path d="M-38 0 h22 M16 0 h22 M0 -38 v22 M0 16 v22" />
      </g>
      <Title lines={['DUCK', 'BLAST']} y={70} fill={['#ffffff', '#fde047']} size={60} tilt={-5} />
    </svg>
  );
}

function GunnerArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="gr-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fb923c" />
          <stop offset="0.6" stopColor="#7c2d12" />
          <stop offset="1" stopColor="#1c0f06" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#gr-bg)" />
      <path d="M0 300 L40 250 L80 280 L130 220 L180 270 L230 230 L300 280 V430 H0Z" fill="#451a03" opacity="0.8" />
      <rect y="345" width="300" height="85" fill="#3f2a14" />
      <path d="M0 345 H300" stroke="#a16207" strokeWidth="4" />
      {/* tank */}
      <g stroke="#1b1030" strokeWidth="5" strokeLinejoin="round">
        <rect x="186" y="300" width="96" height="40" rx="10" fill="#4d7c0f" />
        <rect x="206" y="276" width="52" height="30" rx="8" fill="#65a30d" />
        <path d="M206 288 L160 282" stroke="#365314" strokeWidth="10" strokeLinecap="round" />
        <circle cx="204" cy="342" r="9" fill="#1f2937" /><circle cx="234" cy="342" r="9" fill="#1f2937" /><circle cx="264" cy="342" r="9" fill="#1f2937" />
      </g>
      {/* gunner */}
      <g stroke="#1b1030" strokeWidth="5" strokeLinejoin="round">
        <circle cx="74" cy="262" r="16" fill="#f2c9a0" />
        <path d="M58 256 q16 -20 32 0z" fill="#15803d" />
        <rect x="60" y="278" width="30" height="40" rx="8" fill="#16a34a" />
        <rect x="80" y="286" width="56" height="12" rx="4" fill="#374151" />
        <path d="M66 316 L58 344 M84 316 L96 344" stroke="#713f12" strokeWidth="12" strokeLinecap="round" />
      </g>
      <path d="M140 292 h14 M162 292 h14" stroke="#fde047" strokeWidth="6" strokeLinecap="round" />
      <circle cx="176" cy="292" r="10" fill="#fef08a" stroke="#f59e0b" strokeWidth="4" />
      <g transform="translate(120 170)" stroke="#1b1030" strokeWidth="4"><rect x="-26" y="-10" width="52" height="16" rx="6" fill="#64748b" /><path d="M-30 -16 h20 M10 -16 h20" stroke="#cbd5e1" strokeWidth="5" /></g>
      <Title lines={['GUNNER', 'RUSH']} y={70} fill={['#fff7ed', '#f59e0b']} size={54} tilt={-5} />
    </svg>
  );
}

function BowlArt() {
  const pin = (x: number, y: number, s: number) => (
    <g transform={`translate(${x} ${y}) scale(${s})`} stroke="#1b1030" strokeWidth={4 / s}>
      <path d="M0 -44 C9 -44 9 -30 6 -22 C16 -8 15 14 8 22 L-8 22 C-15 14 -16 -8 -6 -22 C-9 -30 -9 -44 0 -44Z" fill="#fff" />
      <path d="M-6 -24 h12 M-7 -19 h14" stroke="#ef4444" strokeWidth={4 / s} />
    </g>
  );
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bw-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#312e81" />
          <stop offset="1" stopColor="#0f0a2a" />
        </linearGradient>
        <linearGradient id="bw-lane" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d6a35c" />
          <stop offset="1" stopColor="#f3d29a" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#bw-bg)" />
      <path d="M118 170 L182 170 L270 430 L30 430Z" fill="url(#bw-lane)" stroke="#1b1030" strokeWidth="5" />
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={`M${120 + i * 15} 330 l6 -14 l6 14z`} fill="#7c2d12" opacity="0.7" />
      ))}
      {[[150, 196, 0.5], [138, 192, 0.48], [162, 192, 0.48], [126, 188, 0.46], [150, 188, 0.46], [174, 188, 0.46]].map(([x, y, sc], i) => (
        <g key={i}>{pin(x, y, sc)}</g>
      ))}
      {pin(205, 232, 0.6)}
      <g transform="rotate(25 205 232)">{pin(215, 222, 0.55)}</g>
      <circle cx="150" cy="370" r="40" fill="#7c3aed" stroke="#1b1030" strokeWidth="6" />
      <circle cx="140" cy="356" r="5" fill="#1b1030" /><circle cx="156" cy="354" r="5" fill="#1b1030" /><circle cx="148" cy="370" r="5" fill="#1b1030" />
      <path d="M190 300 q-10 -40 -30 -70" stroke="#fde047" strokeWidth="4" strokeDasharray="6 8" fill="none" />
      <Title lines={['STRIKE', 'BOWLING']} y={66} fill={['#ffffff', '#c4b5fd']} size={50} tilt={-5} />
    </svg>
  );
}

function KickArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="pk-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0f172a" />
          <stop offset="0.45" stopColor="#1e3a8a" />
          <stop offset="0.46" stopColor="#15803d" />
          <stop offset="1" stopColor="#052e16" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#pk-bg)" />
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} y={200 + i * 40} width="300" height="20" fill="#16a34a" opacity="0.35" />
      ))}
      {/* goal */}
      <g stroke="#fff" strokeWidth="6" fill="none">
        <path d="M40 210 V120 H260 V210" />
      </g>
      {Array.from({ length: 11 }, (_, i) => (
        <path key={i} d={`M${40 + i * 22} 120 V210`} stroke="#fff" strokeWidth="1" opacity="0.35" />
      ))}
      {Array.from({ length: 4 }, (_, i) => (
        <path key={i} d={`M40 ${130 + i * 22} H260`} stroke="#fff" strokeWidth="1" opacity="0.35" />
      ))}
      <circle cx="226" cy="140" r="16" fill="none" stroke="#fde047" strokeWidth="5" />
      {/* keeper diving */}
      <g stroke="#1b1030" strokeWidth="4" transform="rotate(-30 120 175)">
        <rect x="100" y="160" width="44" height="22" rx="8" fill="#f97316" />
        <circle cx="152" cy="168" r="10" fill="#f2c9a0" />
        <path d="M100 166 l-22 -8 M144 162 l20 -14" stroke="#f97316" strokeWidth="8" strokeLinecap="round" />
      </g>
      {/* ball curving */}
      <path d="M150 380 Q260 300 226 150" stroke="#fde047" strokeWidth="4" strokeDasharray="7 9" fill="none" />
      <circle cx="150" cy="378" r="30" fill="#fff" stroke="#1b1030" strokeWidth="5" />
      <path d="M150 366 l10 7 l-4 12 h-12 l-4 -12z" fill="#1b1030" />
      <Title lines={['PENALTY', 'KICK']} y={66} fill={['#ffffff', '#86efac']} size={52} tilt={-5} />
    </svg>
  );
}

const ART: Record<GameId, () => React.ReactElement> = {
  'dunk-rush': DunkArt,
  'neon-dash': DashArt,
  'brick-blitz': BrickArt,
  'cyber-reflex': ReflexArt,
  'gem-surge': GemArt,
  'canopy-swing': SwingArt,
  'fight-night': FightArt,
  'sky-stack': StackArt,
  'axe-spin': AxeArt,
  'beat-tiles': TilesArt,
  'slice-storm': SliceArt,
  'prism-hop': PrismArt,
  'street-clash': ClashArt,
  'duck-blast': DuckArt,
  'gunner-rush': GunnerArt,
  'strike-bowling': BowlArt,
  'penalty-kick': KickArt,
};

export default function GameArt({ id }: { id: GameId }) {
  const Art = ART[id];
  return <Art />;
}
