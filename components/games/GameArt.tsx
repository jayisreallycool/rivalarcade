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


/* The ten newer games' covers — each with its own mascot, scene and colour story. */

const INK = '#1b1030';

/** Simple open smile / shout used by the newer mascots. */
const Mouth = ({ x, y, w = 26, open = 14, tongue = true }: { x: number; y: number; w?: number; open?: number; tongue?: boolean }) => (
  <g>
    <path d={`M${x - w / 2} ${y} Q${x} ${y + open * 2} ${x + w / 2} ${y} Z`} fill="#7f1d1d" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
    {tongue && <path d={`M${x - w / 4} ${y + open * 0.9} Q${x} ${y + open * 1.4} ${x + w / 4} ${y + open * 0.9}`} fill="#fb7185" />}
  </g>
);
const Cheeks = ({ x, y, gap = 60 }: { x: number; y: number; gap?: number }) => (
  <g fill="#ff8a8a" opacity="0.6">
    <ellipse cx={x - gap / 2} cy={y} rx="9" ry="5" />
    <ellipse cx={x + gap / 2} cy={y} rx="9" ry="5" />
  </g>
);
const Speed = ({ x, y, n = 3, len = 40, rot = 0, c = '#fff' }: { x: number; y: number; n?: number; len?: number; rot?: number; c?: string }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot})`} stroke={c} strokeLinecap="round">
    {Array.from({ length: n }, (_, i) => (
      <path key={i} d={`M${-i * 8} ${i * 12} h${-len + i * 8}`} strokeWidth={6 - i} opacity={0.9 - i * 0.2} />
    ))}
  </g>
);
const Burst = ({ x, y, r, c1, c2, pts = 12 }: { x: number; y: number; r: number; c1: string; c2: string; pts?: number }) => {
  const d = Array.from({ length: pts * 2 }, (_, i) => {
    const a = (i / (pts * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * 0.62 : r;
    return `${i ? 'L' : 'M'}${(x + Math.cos(a) * rr).toFixed(1)} ${(y + Math.sin(a) * rr).toFixed(1)}`;
  }).join(' ');
  return (
    <g>
      <path d={d + 'Z'} fill={c1} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      <circle cx={x} cy={y} r={r * 0.45} fill={c2} />
    </g>
  );
};

/* ---------------------------------------------------------------- Sky Stack: bright day, hard-hat block on a wobbly tower */
function StackArt() {
  const cols = ['#f97316', '#facc15', '#4ade80', '#22d3ee', '#818cf8', '#f472b6'];
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="ss2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0ea5e9" />
          <stop offset="0.7" stopColor="#7dd3fc" />
          <stop offset="1" stopColor="#e0f2fe" />
        </linearGradient>
        <radialGradient id="ss2-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff7c2" />
          <stop offset="0.6" stopColor="#fde047" />
          <stop offset="1" stopColor="#fde047" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#ss2-bg)" />
      <circle cx="248" cy="58" r="64" fill="url(#ss2-sun)" />
      {/* sun rays */}
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} d="M248 58 L244 -30 L252 -30Z" fill="#fff" opacity="0.18" transform={`rotate(${i * 45 + 10} 248 58)`} />
      ))}
      {/* clouds */}
      {[[50, 120, 1], [200, 190, 0.8], [30, 300, 0.9], [250, 330, 1.1]].map(([x, y, s], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${s})`} fill="#fff">
          <ellipse cx="0" cy="0" rx="34" ry="15" />
          <ellipse cx="18" cy="-10" rx="22" ry="17" />
          <ellipse cx="-16" cy="-6" rx="16" ry="12" />
        </g>
      ))}
      {/* crane */}
      <g stroke={INK} strokeWidth="4" strokeLinejoin="round">
        <path d="M24 430 V96 M24 96 H190" stroke="#f59e0b" strokeWidth="9" />
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} d={`M18 ${410 - i * 36} l12 -18`} stroke="#b45309" strokeWidth="3" />
        ))}
        <path d="M160 96 V132" stroke="#334155" strokeWidth="3" />
      </g>
      {/* falling slab on the hook */}
      <g transform="translate(160 140) rotate(-6)">
        <rect x="-50" y="0" width="100" height="24" rx="4" fill="#a3e635" stroke={INK} strokeWidth="4" />
        <path d="M-50 0 l12 -8 h100 l-12 8z" fill="#d9f99d" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      </g>
      <Speed x={110} y={150} n={2} len={22} rot={90} />
      {/* tower */}
      {cols.map((c, i) => {
        const y = 418 - i * 30;
        const w = 160 - i * 8;
        const x = 150 - w / 2 + [0, 8, -6, 10, -4, 4][i];
        return (
          <g key={i}>
            <rect x={x} y={y - 26} width={w} height="26" rx="4" fill={c} stroke={INK} strokeWidth="4" />
            <path d={`M${x} ${y - 26} l12 -8 h${w} l-12 8z`} fill="#fff" opacity="0.45" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
            <rect x={x + 8} y={y - 20} width={w * 0.3} height="5" rx="2" fill="#fff" opacity="0.45" />
          </g>
        );
      })}
      {/* mascot: Brick the hard-hat block, arms up on the top */}
      <g transform="translate(152 210)">
        <path d="M-34 -6 L-60 -38" stroke={INK} strokeWidth="13" strokeLinecap="round" />
        <path d="M-34 -6 L-60 -38" stroke="#fb923c" strokeWidth="7" strokeLinecap="round" />
        <path d="M34 -6 L62 -34" stroke={INK} strokeWidth="13" strokeLinecap="round" />
        <path d="M34 -6 L62 -34" stroke="#fb923c" strokeWidth="7" strokeLinecap="round" />
        <circle cx="-62" cy="-42" r="9" fill="#fff" stroke={INK} strokeWidth="3.5" />
        <circle cx="64" cy="-38" r="9" fill="#fff" stroke={INK} strokeWidth="3.5" />
        <rect x="-38" y="-30" width="76" height="62" rx="12" fill="#fb923c" stroke={INK} strokeWidth="5" />
        <rect x="-30" y="-24" width="22" height="8" rx="3" fill="#fff" opacity="0.45" />
        {/* hard hat */}
        <path d="M-34 -30 Q0 -70 34 -30 Z" fill="#facc15" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        <rect x="-44" y="-34" width="88" height="9" rx="4" fill="#facc15" stroke={INK} strokeWidth="4" />
        <path d="M0 -62 V-36" stroke="#eab308" strokeWidth="5" />
        <Eyes x={0} y={-4} r={10} gap={32} look={[2, -2]} />
        <Mouth x={0} y={14} w={24} open={8} />
      </g>
      <Sparkle x={86} y={244} s={0.8} c="#fef08a" />
      <Title lines={['SKY', 'STACK']} y={62} fill={['#ffffff', '#fde047']} size={58} tilt={-4} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Axe Spin: moonlit forest, a log target dodging axes */
function AxeArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="ax2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b2a2a" />
          <stop offset="0.6" stopColor="#14532d" />
          <stop offset="1" stopColor="#052e16" />
        </linearGradient>
        <radialGradient id="ax2-log" cx="0.45" cy="0.4" r="0.7">
          <stop offset="0" stopColor="#fde2b5" />
          <stop offset="0.7" stopColor="#e0a86a" />
          <stop offset="1" stopColor="#b97935" />
        </radialGradient>
        <radialGradient id="ax2-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fbbf24" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#ax2-bg)" />
      <circle cx="232" cy="70" r="34" fill="#fef9c3" />
      <circle cx="244" cy="62" r="30" fill="#0b2a2a" opacity="0.35" />
      {/* pines */}
      {[[-10, 300, 1.3], [60, 330, 1], [250, 310, 1.2], [300, 340, 1], [180, 350, 0.8]].map(([x, y, s], i) => (
        <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -170 L36 -100 L18 -100 L50 -40 L24 -40 L60 30 L-60 30 L-24 -40 L-50 -40 L-18 -100 L-36 -100Z" fill="#052e16" opacity={0.85 - i * 0.08} />
      ))}
      {/* fireflies */}
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} cx={(i * 71) % 300} cy={120 + ((i * 47) % 220)} r="2.4" fill="#fde047" opacity="0.8" />
      ))}
      <circle cx="150" cy="230" r="128" fill="url(#ax2-glow)" />
      {/* the spinning log target */}
      <g transform="translate(150 228) rotate(-8)">
        {[-30, 60, 150, 220].map((deg, i) => (
          <g key={i} transform={`rotate(${deg}) translate(0 -88)`}>
            <rect x="-5" y="-64" width="10" height="66" rx="4" fill="#92400e" stroke={INK} strokeWidth="3.5" />
            <path d="M-4 -2 L24 -9 Q33 6 24 20 L-4 14Z" fill="#e2e8f0" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
            <path d="M18 -6 Q26 6 19 17" stroke="#fff" strokeWidth="2.5" fill="none" />
          </g>
        ))}
        <circle r="94" fill="#7c4a1e" stroke={INK} strokeWidth="6" />
        <circle r="82" fill="url(#ax2-log)" stroke={INK} strokeWidth="4" />
        {[64, 48, 33].map((r) => (
          <circle key={r} r={r} fill="none" stroke="#a5652c" strokeWidth="3" opacity="0.55" />
        ))}
        {/* wincing face */}
        <path d="M-40 -20 l18 8 l-18 8" stroke={INK} strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M40 -20 l-18 8 l18 8" stroke={INK} strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-22 24 Q-12 14 0 24 Q12 34 22 24" stroke={INK} strokeWidth="6" fill="none" strokeLinecap="round" />
        <Cheeks x={0} y={14} gap={86} />
        {/* sweat */}
        <path d="M58 -46 q8 12 0 18 q-8 -6 0 -18z" fill="#7dd3fc" stroke={INK} strokeWidth="3" />
        {/* bonus apple */}
        <circle cx="62" cy="-58" r="14" fill="#ef4444" stroke={INK} strokeWidth="4" />
        <path d="M62 -72 q6 -8 12 -6" stroke="#16a34a" strokeWidth="4" fill="none" />
      </g>
      {/* incoming axe */}
      <g transform="translate(118 392) rotate(-30)">
        <rect x="-6" y="-6" width="12" height="70" rx="5" fill="#a16207" stroke={INK} strokeWidth="4" />
        <path d="M-6 -6 L34 -18 Q48 6 34 30 L-6 18Z" fill="#f1f5f9" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M28 -12 Q40 6 30 24" stroke="#94a3b8" strokeWidth="3" fill="none" />
      </g>
      <Speed x={96} y={410} n={3} len={30} rot={-120} />
      <Title lines={['AXE', 'SPIN']} y={66} fill={['#fef3c7', '#f59e0b']} size={62} tilt={-5} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Beat Tiles: neon stage, headphone tile on an equalizer */
function TilesArt() {
  const eq = [60, 110, 80, 150, 120, 70, 140, 95, 55, 125];
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bt2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0a0a0f" />
          <stop offset="1" stopColor="#3a0a2a" />
        </linearGradient>
        <linearGradient id="bt2-eq" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#06b6d4" />
          <stop offset="0.6" stopColor="#ec4899" />
          <stop offset="1" stopColor="#fde047" />
        </linearGradient>
        <radialGradient id="bt2-spot" cx="0.5" cy="0" r="1">
          <stop offset="0" stopColor="#f0abfc" stopOpacity="0.5" />
          <stop offset="1" stopColor="#f0abfc" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#bt2-bg)" />
      <path d="M100 0 L200 0 L280 360 L20 360Z" fill="url(#bt2-spot)" />
      <path d="M0 0 L40 0 L110 360 L-60 360Z" fill="#22d3ee" opacity="0.08" />
      <path d="M260 0 L300 0 L360 360 L190 360Z" fill="#22d3ee" opacity="0.08" />
      {/* equalizer */}
      {eq.map((h, i) => (
        <g key={i}>
          {Array.from({ length: Math.floor(h / 16) }, (_, k) => (
            <rect key={k} x={6 + i * 29.5} y={338 - k * 16} width="24" height="12" rx="3" fill="url(#bt2-eq)" opacity={0.25 + (k / (h / 16)) * 0.5} />
          ))}
        </g>
      ))}
      {/* stage */}
      <path d="M-10 340 H310 V430 H-10Z" fill="#14081f" />
      <path d="M-10 340 H310" stroke="#ec4899" strokeWidth="4" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={10 + i * 72} y="356" width="62" height="60" rx="8" fill={['#22d3ee', '#ec4899', '#a3e635', '#fde047'][i]} opacity={i === 1 ? 1 : 0.25} stroke={INK} strokeWidth="3" />
      ))}
      <circle cx="113" cy="386" r="24" fill="#fff" opacity="0.35" />
      {/* falling tiles */}
      <rect x="30" y="140" width="50" height="70" rx="8" fill="#22d3ee" stroke={INK} strokeWidth="4" />
      <rect x="226" y="180" width="50" height="70" rx="8" fill="#a3e635" stroke={INK} strokeWidth="4" />
      <Speed x={55} y={130} n={2} len={22} rot={-90} />
      <Speed x={251} y={170} n={2} len={22} rot={-90} />
      {/* notes */}
      {[[42, 266, '#fde047'], [262, 112, '#f472b6'], [236, 292, '#22d3ee']].map(([x, y, c], i) => (
        <g key={i} transform={`translate(${x} ${y}) rotate(${i % 2 ? 12 : -12})`} fill={c as string} stroke={INK} strokeWidth="3">
          <ellipse cx="0" cy="18" rx="10" ry="8" />
          <rect x="7" y="-14" width="5" height="32" />
          <path d="M12 -14 q14 4 14 16 q-6 -8 -14 -6z" />
        </g>
      ))}
      {/* mascot: Keys the pink tile, dancing in headphones */}
      <g transform="translate(152 232) rotate(-6)">
        <path d="M-36 30 L-50 66 M30 30 L48 62" stroke={INK} strokeWidth="12" strokeLinecap="round" />
        <path d="M-60 64 h22 v10 h-28z M38 60 h22 l4 10 h-26z" fill="#fde047" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M-46 -6 L-78 -40" stroke={INK} strokeWidth="13" strokeLinecap="round" />
        <path d="M-46 -6 L-78 -40" stroke="#f472b6" strokeWidth="7" strokeLinecap="round" />
        <path d="M46 0 L80 20" stroke={INK} strokeWidth="13" strokeLinecap="round" />
        <path d="M46 0 L80 20" stroke="#f472b6" strokeWidth="7" strokeLinecap="round" />
        <circle cx="-80" cy="-44" r="9" fill="#fff" stroke={INK} strokeWidth="3.5" />
        <circle cx="84" cy="22" r="9" fill="#fff" stroke={INK} strokeWidth="3.5" />
        <rect x="-48" y="-64" width="96" height="100" rx="14" fill="#ec4899" stroke={INK} strokeWidth="5" />
        <rect x="-40" y="-56" width="30" height="10" rx="4" fill="#fff" opacity="0.4" />
        {/* headphones */}
        <path d="M-52 -26 Q-52 -96 0 -96 Q52 -96 52 -26" stroke={INK} strokeWidth="13" fill="none" />
        <path d="M-52 -26 Q-52 -96 0 -96 Q52 -96 52 -26" stroke="#22d3ee" strokeWidth="7" fill="none" />
        <rect x="-64" y="-40" width="20" height="34" rx="8" fill="#22d3ee" stroke={INK} strokeWidth="4" />
        <rect x="44" y="-40" width="20" height="34" rx="8" fill="#22d3ee" stroke={INK} strokeWidth="4" />
        <Eyes x={0} y={-16} r={11} gap={36} blink />
        <Mouth x={0} y={6} w={34} open={12} />
        <Cheeks x={0} y={2} gap={66} />
      </g>
      <Sparkle x={40} y={90} s={0.9} c="#f0abfc" />
      <Sparkle x={276} y={250} s={0.7} c="#67e8f9" />
      <Title lines={['BEAT', 'TILES']} y={64} fill={['#ffffff', '#f472b6']} size={60} tilt={-4} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Slice Storm: dojo, rising sun, a shocked melon split in two */
function SliceArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sl2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffbeb" />
          <stop offset="1" stopColor="#fde68a" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#sl2-bg)" />
      {/* shoji paper grid */}
      {[80, 150, 220].map((x) => (
        <path key={x} d={`M${x} 34 V336`} stroke="#d6b07a" strokeWidth="3" opacity="0.6" />
      ))}
      {[110, 190, 270].map((y) => (
        <path key={y} d={`M30 ${y} H270`} stroke="#d6b07a" strokeWidth="3" opacity="0.6" />
      ))}
      {/* ink-brush circle */}
      <path d="M150 92 C230 90 272 150 266 214 C260 290 190 326 130 318 C64 308 30 250 36 196 C42 132 92 96 160 98" stroke="#1c1917" strokeWidth="16" fill="none" strokeLinecap="round" opacity="0.9" />
      <path d="M156 96 C224 98 262 148 258 210" stroke="#1c1917" strokeWidth="6" fill="none" strokeLinecap="round" opacity="0.5" transform="translate(6 -4)" />
      <circle cx="252" cy="66" r="16" fill="#dc2626" />
      {/* dojo eave + floor */}
      <path d="M-20 20 Q150 -4 320 20 L320 34 Q150 12 -20 34Z" fill="#3b0d0d" />
      <path d="M-20 34 H320" stroke="#7f1d1d" strokeWidth="4" />
      {[30, 270].map((x) => (
        <rect key={x} x={x - 7} y="30" width="14" height="306" fill="#3b0d0d" opacity="0.85" />
      ))}
      <path d="M0 336 H300 V430 H0Z" fill="#5b2a0e" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={i} d={`M${i * 60} 336 V430`} stroke="#3b1607" strokeWidth="3" />
      ))}
      <path d="M0 336 H300" stroke="#2a0f04" strokeWidth="5" />
      {/* blade arc */}
      <path d="M-20 360 Q140 220 320 96" stroke="#fff" strokeWidth="18" fill="none" strokeLinecap="round" opacity="0.55" />
      <path d="M-20 360 Q140 220 320 96" stroke="#e0f2fe" strokeWidth="7" fill="none" strokeLinecap="round" />
      {/* mascot: Mel the watermelon, split clean in two */}
      <g transform="translate(150 204) scale(0.92)">
        {/* top half flying up-left */}
        <g transform="translate(-14 -22) rotate(-24)">
          <path d="M-74 0 A74 74 0 0 1 74 0 Z" fill="#16a34a" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
          <path d="M-62 0 A62 62 0 0 1 62 0 Z" fill="#ef4444" />
          <path d="M-74 0 A74 74 0 0 1 74 0" fill="none" stroke="#86efac" strokeWidth="4" strokeDasharray="10 12" opacity="0.6" />
          <Eyes x={0} y={-26} r={13} gap={42} look={[0, -2]} />
          <path d="M-30 -52 l14 6 M30 -52 l-14 6" stroke={INK} strokeWidth="5" strokeLinecap="round" />
          <ellipse cx="0" cy="-4" rx="10" ry="7" fill="#7f1d1d" stroke={INK} strokeWidth="4" />
        </g>
        {/* bottom half */}
        <g transform="translate(14 22) rotate(-24)">
          <path d="M-74 0 A74 74 0 0 0 74 0 Z" fill="#16a34a" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
          <path d="M-62 0 A62 62 0 0 0 62 0 Z" fill="#ef4444" />
          {[-36, -14, 10, 32].map((x) => (
            <ellipse key={x} cx={x} cy={18 + (x % 3)} rx="3.5" ry="6" fill={INK} />
          ))}
        </g>
      </g>
      {/* juice */}
      {[[92, 170, 9], [212, 226, 7], [234, 172, 5], [76, 240, 6], [182, 140, 5]].map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="#ef4444" stroke={INK} strokeWidth="2.5" />
      ))}
      {/* flying fruit + bomb */}
      <g transform="translate(252 286)">
        <circle r="24" fill="#f97316" stroke={INK} strokeWidth="4" />
        <path d="M0 -24 q4 -10 12 -10" stroke="#16a34a" strokeWidth="4" fill="none" />
      </g>
      <g transform="translate(52 290)">
        <circle r="24" fill="#1f2937" stroke={INK} strokeWidth="4" />
        <circle cx="-8" cy="-8" r="6" fill="#fff" opacity="0.4" />
        <path d="M10 -20 q10 -14 22 -10" stroke="#78716c" strokeWidth="4" fill="none" />
        <Burst x={34} y={-34} r={10} c1="#fde047" c2="#fff" pts={7} />
      </g>
      <Title lines={['SLICE', 'STORM']} y={372} fill={['#fff7ed', '#f97316']} size={58} tilt={-5} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Prism Hop: teal galaxy, a star-ball leaping through rainbow rings */
function PrismArt() {
  const cols = ['#22d3ee', '#f43f5e', '#facc15', '#a3e635'];
  const ring = (cx: number, cy: number, r: number, rot: number, w = 18) =>
    cols.map((c, k) => {
      const a0 = ((k * 90 + rot) * Math.PI) / 180;
      const a1 = (((k + 1) * 90 + rot) * Math.PI) / 180;
      const d = `M${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A${r} ${r} 0 0 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)}`;
      return (
        <g key={k}>
          <path d={d} stroke={INK} strokeWidth={w + 8} fill="none" />
          <path d={d} stroke={c} strokeWidth={w} fill="none" />
        </g>
      );
    });
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="ph2-bg" cx="0.5" cy="0.45" r="0.85">
          <stop offset="0" stopColor="#0f766e" />
          <stop offset="0.6" stopColor="#0c3b4a" />
          <stop offset="1" stopColor="#04121a" />
        </radialGradient>
        <radialGradient id="ph2-ball" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fef9c3" />
          <stop offset="0.6" stopColor="#facc15" />
          <stop offset="1" stopColor="#ca8a04" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#ph2-bg)" />
      {/* nebula + stars */}
      <ellipse cx="70" cy="140" rx="120" ry="50" fill="#2dd4bf" opacity="0.12" transform="rotate(-20 70 140)" />
      <ellipse cx="240" cy="320" rx="120" ry="44" fill="#f43f5e" opacity="0.1" transform="rotate(-20 240 320)" />
      {Array.from({ length: 46 }, (_, i) => (
        <circle key={i} cx={(i * 67) % 300} cy={(i * 113) % 430} r={0.8 + (i % 3) * 0.7} fill="#ccfbf1" opacity="0.7" />
      ))}
      {/* rings */}
      {ring(150, 120, 70, 30, 14)}
      {ring(150, 380, 86, -60)}
      {/* trail */}
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} cx={150} cy={330 - i * 26} r={18 - i * 3} fill="#fde047" opacity={0.18 + i * 0.06} />
      ))}
      {/* mascot: Pip the star-ball, mid-hop */}
      <g transform="translate(150 222)">
        <circle r="50" fill="url(#ph2-ball)" stroke={INK} strokeWidth="5" />
        <path d="M0 -72 l9 20 l22 2 l-16 15 l5 21 l-20 -11 l-20 11 l5 -21 l-16 -15 l22 -2z" fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" transform="scale(0.7) translate(0 -36)" />
        <path d="M-34 -24 q10 -12 22 -10" stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none" opacity="0.7" />
        <Eyes x={0} y={-4} r={11} gap={34} look={[0, -4]} />
        <Mouth x={0} y={16} w={22} open={9} />
        <Cheeks x={0} y={10} gap={58} />
        <path d="M-48 10 L-76 -8 M48 10 L76 -10" stroke={INK} strokeWidth="11" strokeLinecap="round" />
        <path d="M-48 10 L-76 -8 M48 10 L76 -10" stroke="#facc15" strokeWidth="5" strokeLinecap="round" />
      </g>
      <Sparkle x={58} y={250} s={1} c="#5eead4" />
      <Sparkle x={250} y={196} s={0.8} c="#fde047" />
      <Sparkle x={240} y={60} s={0.6} />
      <Title lines={['PRISM', 'HOP']} y={64} fill={['#ffffff', '#5eead4']} size={60} tilt={-4} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Street Clash: red vs blue, two mascot fighters and a VS burst */
function ClashArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sc2-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7f1d1d" />
          <stop offset="1" stopColor="#ef4444" />
        </linearGradient>
        <linearGradient id="sc2-blue" x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#1e3a8a" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <path d="M0 0 H300 V40 L0 330Z" fill="url(#sc2-red)" />
      <path d="M0 330 L300 40 V430 H0Z" fill="url(#sc2-blue)" />
      {/* halftone */}
      {Array.from({ length: 70 }, (_, i) => (
        <circle key={i} cx={(i % 10) * 32 + 8} cy={Math.floor(i / 10) * 60 + 20} r={3 + (i % 3)} fill="#000" opacity="0.12" />
      ))}
      <path d="M0 330 L300 40" stroke="#fde047" strokeWidth="10" />
      <path d="M0 330 L300 40" stroke={INK} strokeWidth="3" />
      {/* red fighter: Blaze, flying kick */}
      <g transform="translate(82 214) rotate(-8)">
        <path d="M14 24 L64 6" stroke={INK} strokeWidth="18" strokeLinecap="round" />
        <path d="M14 24 L64 6" stroke="#111827" strokeWidth="11" strokeLinecap="round" />
        <path d="M60 -6 h20 v20 h-24z" fill="#fde047" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M-6 28 L-22 66" stroke={INK} strokeWidth="18" strokeLinecap="round" />
        <path d="M-6 28 L-22 66" stroke="#111827" strokeWidth="11" strokeLinecap="round" />
        <rect x="-30" y="-24" width="54" height="56" rx="16" fill="#ef4444" stroke={INK} strokeWidth="5" />
        <path d="M-30 18 H24" stroke="#fde047" strokeWidth="6" />
        <path d="M14 -10 L44 -26" stroke={INK} strokeWidth="13" strokeLinecap="round" />
        <path d="M14 -10 L44 -26" stroke="#f2c9a0" strokeWidth="7" strokeLinecap="round" />
        <circle cx="48" cy="-28" r="10" fill="#ef4444" stroke={INK} strokeWidth="4" />
        <circle cx="-2" cy="-52" r="28" fill="#f2c9a0" stroke={INK} strokeWidth="5" />
        <path d="M-30 -58 Q-2 -96 26 -58 L22 -66 L14 -60 L8 -72 L0 -62 L-8 -74 L-14 -62 L-22 -68Z" fill="#111827" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <path d="M-30 -60 H26" stroke="#fff" strokeWidth="7" />
        <path d="M-30 -60 H26" stroke="#ef4444" strokeWidth="4" />
        <path d="M-24 -50 l12 4 M18 -50 l-12 4" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        <circle cx="-12" cy="-42" r="3.5" fill={INK} />
        <circle cx="10" cy="-42" r="3.5" fill={INK} />
        <path d="M-10 -30 h18" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      </g>
      {/* blue fighter: Volt, taking the hit */}
      <g transform="translate(230 250) rotate(14)">
        <path d="M-8 30 L-18 76 M10 30 L22 76" stroke={INK} strokeWidth="18" strokeLinecap="round" />
        <path d="M-8 30 L-18 76 M10 30 L22 76" stroke="#f8fafc" strokeWidth="11" strokeLinecap="round" />
        <rect x="-28" y="-24" width="54" height="58" rx="16" fill="#3b82f6" stroke={INK} strokeWidth="5" />
        <path d="M-24 -6 L-54 -26" stroke={INK} strokeWidth="13" strokeLinecap="round" />
        <path d="M-24 -6 L-54 -26" stroke="#8d5524" strokeWidth="7" strokeLinecap="round" />
        <circle cx="-58" cy="-28" r="10" fill="#3b82f6" stroke={INK} strokeWidth="4" />
        <circle cx="0" cy="-52" r="28" fill="#8d5524" stroke={INK} strokeWidth="5" />
        <path d="M-28 -60 Q0 -94 28 -60 Q14 -70 0 -66 Q-14 -70 -28 -60Z" fill="#111827" stroke={INK} strokeWidth="3" />
        <path d="M-18 -56 l8 6 l-8 6 M18 -56 l-8 6 l8 6" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <ellipse cx="0" cy="-32" rx="8" ry="6" fill="#7f1d1d" stroke={INK} strokeWidth="3" />
      </g>
      {/* hit spark */}
      <Burst x={176} y={214} r={28} c1="#fde047" c2="#fff" pts={9} />
      {/* VS */}
      <g transform="translate(212 108) rotate(-10)">
        <text x="0" y="0" textAnchor="middle" fontFamily={FONT} fontSize="64" fill={INK} stroke={INK} strokeWidth="12" strokeLinejoin="round" transform="translate(0 6)">VS</text>
        <text x="0" y="0" textAnchor="middle" fontFamily={FONT} fontSize="64" fill="#fde047" stroke={INK} strokeWidth="8" strokeLinejoin="round" paintOrder="stroke">VS</text>
      </g>
      <Title lines={['STREET', 'CLASH']} y={360} fill={['#ffffff', '#fde047']} size={56} tilt={-6} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Duck Blast: sunrise marsh, a cocky duck in shades dodging the crosshair */
function DuckArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="db2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e1b4b" />
          <stop offset="0.35" stopColor="#be185d" />
          <stop offset="0.65" stopColor="#fb923c" />
          <stop offset="1" stopColor="#fde68a" />
        </linearGradient>
        <linearGradient id="db2-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0e7490" />
          <stop offset="1" stopColor="#083344" />
        </linearGradient>
      </defs>
      <rect width="300" height="430" fill="url(#db2-bg)" />
      <circle cx="150" cy="300" r="70" fill="#fef3c7" opacity="0.9" />
      <rect y="300" width="300" height="130" fill="url(#db2-water)" />
      {[312, 330, 352, 378].map((y, i) => (
        <path key={y} d={`M${60 - i * 10} ${y} h${180 + i * 20}`} stroke="#fde68a" strokeWidth={4 - i * 0.6} opacity={0.6 - i * 0.1} strokeLinecap="round" />
      ))}
      {/* reeds */}
      {Array.from({ length: 16 }, (_, i) => {
        const x = i < 8 ? i * 11 : 300 - (i - 8) * 11;
        const h = 90 + ((i * 37) % 60);
        return (
          <g key={i}>
            <path d={`M${x} 430 q${i % 2 ? 6 : -6} -${h / 2} ${i % 2 ? 2 : -2} -${h}`} stroke="#14532d" strokeWidth="5" fill="none" />
            {i % 3 === 0 && <rect x={x - 4 + (i % 2 ? 2 : -2)} y={430 - h - 18} width="8" height="22" rx="4" fill="#78350f" />}
          </g>
        );
      })}
      {/* distant ducks */}
      {[[60, 110], [236, 150]].map(([x, y], i) => (
        <path key={i} d={`M${x} ${y} q8 -8 16 0 q8 -8 16 0`} stroke={INK} strokeWidth="4" fill="none" strokeLinecap="round" />
      ))}
      {/* crosshair, just missing */}
      <g transform="translate(206 250)" stroke="#fff" strokeWidth="5" fill="none" opacity="0.95">
        <circle r="30" />
        <path d="M-44 0 h24 M20 0 h24 M0 -44 v24 M0 20 v24" />
        <circle r="4" fill="#ef4444" stroke="none" />
      </g>
      {/* mascot: Mack the mallard, flying past in shades */}
      <g transform="translate(120 206) rotate(-10)">
        <Speed x={-70} y={-6} n={3} len={46} />
        {/* wings */}
        <path d="M-10 -10 Q-40 -80 18 -70 Q20 -40 10 -12Z" fill="#a16207" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        <path d="M-2 -60 q10 4 16 -2 M-8 -44 q12 4 20 -2" stroke="#fde68a" strokeWidth="3" fill="none" />
        {/* body */}
        <ellipse cx="0" cy="12" rx="56" ry="34" fill="#92400e" stroke={INK} strokeWidth="5" />
        <path d="M-50 22 Q0 52 50 22 Q20 40 -50 22" fill="#d6d3d1" />
        <path d="M-56 4 l-22 -10 l6 18z" fill="#78350f" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        {/* head */}
        <circle cx="50" cy="-22" r="30" fill="#15803d" stroke={INK} strokeWidth="5" />
        <path d="M24 -2 h50" stroke="#fff" strokeWidth="6" />
        <path d="M72 -20 Q104 -18 100 -6 Q90 0 72 -6Z" fill="#f59e0b" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        {/* shades */}
        <path d="M30 -34 H82 M34 -34 q4 16 18 14 q10 -2 10 -14 M60 -34 q4 16 16 14 q8 -2 8 -14" fill="#111827" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M40 -30 l8 0" stroke="#fff" strokeWidth="3" opacity="0.7" />
        <path d="M76 -6 q-6 8 -16 6" stroke={INK} strokeWidth="3.5" fill="none" strokeLinecap="round" />
      </g>
      <Sparkle x={260} y={92} s={0.8} c="#fde68a" />
      <Title lines={['DUCK', 'BLAST']} y={66} fill={['#ffffff', '#fdba74']} size={62} tilt={-5} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Gunner Rush: desert war zone, headband hero, mech and explosions */
function GunnerArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="gr2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fcd34d" />
          <stop offset="0.6" stopColor="#d97706" />
          <stop offset="1" stopColor="#78350f" />
        </linearGradient>
        <radialGradient id="gr2-boom" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff7c2" />
          <stop offset="0.4" stopColor="#fb923c" />
          <stop offset="0.8" stopColor="#dc2626" />
          <stop offset="1" stopColor="#dc2626" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#gr2-bg)" />
      {/* dunes + ruins */}
      <path d="M0 250 Q70 210 140 240 T300 220 V430 H0Z" fill="#b45309" opacity="0.6" />
      <path d="M190 236 h22 v-40 h14 v26 h18 v14z" fill="#92400e" opacity="0.7" />
      <path d="M0 300 Q90 270 170 300 T300 290 V430 H0Z" fill="#a16207" />
      <path d="M0 360 H300 V430 H0Z" fill="#713f12" />
      {/* explosion */}
      <circle cx="232" cy="200" r="74" fill="url(#gr2-boom)" />
      {[[214, 150, 26], [256, 176, 22], [240, 230, 20]].map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="#57534e" stroke={INK} strokeWidth="3" opacity="0.85" />
      ))}
      {/* mech */}
      <g transform="translate(236 300)" stroke={INK} strokeWidth="4.5" strokeLinejoin="round">
        <path d="M-24 10 l-12 50 M24 10 l14 50" stroke="#3f6212" strokeWidth="14" strokeLinecap="round" />
        <path d="M-46 60 h26 v8 h-30z M26 60 h26 l4 8 h-30z" fill="#1f2937" />
        <rect x="-40" y="-40" width="80" height="56" rx="10" fill="#65a30d" />
        <rect x="-26" y="-30" width="34" height="18" rx="5" fill="#fde047" />
        <path d="M-40 -6 H-76" stroke="#1f2937" strokeWidth="12" strokeLinecap="round" />
        <rect x="16" y="-56" width="20" height="20" rx="4" fill="#4d7c0f" />
        <circle cx="-80" cy="-6" r="8" fill="#fde047" stroke="#f59e0b" />
      </g>
      {/* missile */}
      <g transform="translate(150 110) rotate(28)" stroke={INK} strokeWidth="4" strokeLinejoin="round">
        <path d="M-30 -8 H20 Q34 0 20 8 H-30Z" fill="#e5e7eb" />
        <path d="M-30 -8 l-10 -10 v36 l10 -10" fill="#ef4444" />
        <path d="M-42 0 q-20 -6 -34 0 q14 6 34 0" fill="#fde047" stroke="none" />
      </g>
      {/* mascot: Ace the gunner, running and firing */}
      <g transform="translate(96 268)">
        <path d="M-6 36 L-30 72 M10 36 L30 66" stroke={INK} strokeWidth="16" strokeLinecap="round" />
        <path d="M-6 36 L-30 72 M10 36 L30 66" stroke="#57534e" strokeWidth="9" strokeLinecap="round" />
        <path d="M-44 70 h22 v10 h-26z M26 62 h22 l4 10 h-26z" fill="#1f2937" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <rect x="-26" y="-12" width="50" height="52" rx="14" fill="#4d7c0f" stroke={INK} strokeWidth="5" />
        <path d="M-26 6 H24" stroke="#365314" strokeWidth="5" />
        <path d="M-20 -6 L10 36" stroke="#a16207" strokeWidth="6" />
        {/* blaster */}
        <rect x="10" y="-2" width="62" height="18" rx="5" fill="#334155" stroke={INK} strokeWidth="4" />
        <rect x="62" y="0" width="16" height="14" rx="3" fill="#64748b" stroke={INK} strokeWidth="3" />
        <Burst x={92} y={7} r={16} c1="#fde047" c2="#fff" pts={7} />
        <path d="M110 7 h26 M144 7 h18" stroke="#fde047" strokeWidth="7" strokeLinecap="round" />
        <path d="M4 4 L22 10" stroke={INK} strokeWidth="12" strokeLinecap="round" />
        <path d="M4 4 L22 10" stroke="#f2c9a0" strokeWidth="6" strokeLinecap="round" />
        {/* head */}
        <circle cx="0" cy="-40" r="30" fill="#f2c9a0" stroke={INK} strokeWidth="5" />
        <path d="M-30 -48 Q0 -82 30 -48 Q20 -58 0 -56 Q-20 -58 -30 -48Z" fill="#78350f" stroke={INK} strokeWidth="3" />
        <path d="M-31 -50 H31" stroke="#dc2626" strokeWidth="8" />
        <path d="M-30 -50 l-20 -6 l4 12z M-30 -50 l-18 8 l10 4z" fill="#dc2626" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <Eyes x={6} y={-38} r={9} gap={26} look={[3, 0]} />
        <path d="M-6 -36 l8 -4 M18 -36 l-8 -4" stroke={INK} strokeWidth="4" strokeLinecap="round" transform="translate(0 -10)" />
        <path d="M-4 -20 Q8 -12 18 -20" stroke={INK} strokeWidth="4" fill="#fff" strokeLinejoin="round" />
      </g>
      {/* shell casings */}
      {[[60, 236], [48, 220], [70, 210]].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="5" height="11" rx="2" fill="#fbbf24" stroke={INK} strokeWidth="1.5" transform={`rotate(${i * 30} ${x} ${y})`} />
      ))}
      <Title lines={['GUNNER', 'RUSH']} y={62} fill={['#ffffff', '#fde047']} size={56} tilt={-5} stroke="#3b1607" />
    </svg>
  );
}

/* ---------------------------------------------------------------- Strike Bowling: retro alley, ball mascot smashing scared pins */
function BowlArt() {
  const pin = (x: number, y: number, s: number, r = 0, scared = false) => (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} stroke={INK} strokeWidth={4 / s} strokeLinejoin="round">
      <path d="M0 -44 C10 -44 10 -30 7 -22 C18 -8 16 14 9 22 L-9 22 C-16 14 -18 -8 -7 -22 C-10 -30 -10 -44 0 -44Z" fill="#fff" />
      <path d="M-7 -24 h14 M-8 -19 h16" stroke="#ef4444" strokeWidth={4 / s} />
      {scared && (
        <g strokeWidth={2.5 / s}>
          <circle cx="-4" cy="-34" r="3.5" fill="#fff" />
          <circle cx="4" cy="-34" r="3.5" fill="#fff" />
          <circle cx="-4" cy="-33" r="1.5" fill={INK} stroke="none" />
          <circle cx="4" cy="-33" r="1.5" fill={INK} stroke="none" />
          <ellipse cx="0" cy="-2" rx="4" ry="5" fill="#7f1d1d" />
        </g>
      )}
    </g>
  );
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bw2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#115e59" />
          <stop offset="1" stopColor="#042f2e" />
        </linearGradient>
        <linearGradient id="bw2-lane" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9b872" />
          <stop offset="1" stopColor="#fbe3b8" />
        </linearGradient>
        <radialGradient id="bw2-ball" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fca5a5" />
          <stop offset="0.55" stopColor="#dc2626" />
          <stop offset="1" stopColor="#7f1d1d" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#bw2-bg)" />
      {/* retro wall: checker band + neon STRIKE sign */}
      {Array.from({ length: 15 }, (_, i) => (
        <rect key={i} x={i * 20} y={(i % 2) * 12 + 128} width="20" height="12" fill={i % 2 ? '#fef3c7' : INK} />
      ))}
      {Array.from({ length: 15 }, (_, i) => (
        <rect key={`b${i}`} x={i * 20} y={((i + 1) % 2) * 12 + 128} width="20" height="12" fill={i % 2 ? INK : '#fef3c7'} />
      ))}
      <g transform="translate(150 196) rotate(-4)">
        <rect x="-96" y="-28" width="192" height="50" rx="25" fill="#0f172a" stroke="#f472b6" strokeWidth="5" />
        <text x="0" y="12" textAnchor="middle" fontFamily={FONT} fontSize="34" fill="#fdf2f8" stroke="#f472b6" strokeWidth="2" style={{ filter: 'drop-shadow(0 0 6px #f472b6)' }}>
          STRIKE!
        </text>
      </g>
      {/* lane */}
      <path d="M112 236 L188 236 L300 430 L0 430Z" fill="url(#bw2-lane)" stroke={INK} strokeWidth="5" />
      <path d="M150 236 V430" stroke="#c08a48" strokeWidth="2" opacity="0.5" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <path key={i} d={`M${96 + i * 18} 392 l7 -14 l7 14z`} fill="#7c2d12" opacity="0.6" />
      ))}
      {/* pins flying */}
      {pin(132, 248, 0.5, -30, true)}
      {pin(170, 244, 0.5, 26, true)}
      {pin(100, 214, 0.55, -70, true)}
      {pin(208, 212, 0.55, 60, true)}
      {pin(66, 270, 0.5, -110)}
      {pin(240, 262, 0.5, 120)}
      <Burst x={150} y={262} r={26} c1="#fde047" c2="#fff" pts={8} />
      {/* mascot: Rolly the bowling ball, charging */}
      <g transform="translate(150 336)">
        <Speed x={-58} y={30} n={3} len={40} rot={-60} c="#fef3c7" />
        <Speed x={58} y={30} n={3} len={40} rot={-120} c="#fef3c7" />
        <circle r="58" fill="url(#bw2-ball)" stroke={INK} strokeWidth="5" />
        <circle cx="-18" cy="-30" r="7" fill={INK} />
        <circle cx="0" cy="-36" r="7" fill={INK} />
        <circle cx="18" cy="-30" r="7" fill={INK} />
        <Eyes x={0} y={0} r={12} gap={40} look={[0, -4]} />
        <path d="M-30 -14 l16 6 M30 -14 l-16 6" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        <Mouth x={0} y={22} w={32} open={10} />
        <path d="M-38 -38 q12 -10 24 -8" stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none" opacity="0.5" />
      </g>
      <Title lines={['STRIKE', 'BOWLING']} y={60} fill={['#ffffff', '#5eead4']} size={50} tilt={-5} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Penalty Kick: floodlit night stadium, ball mascot curling into the top corner */
function KickArt() {
  return (
    <svg viewBox="0 0 300 430" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="pk2-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#020617" />
          <stop offset="0.42" stopColor="#0f2c5c" />
          <stop offset="0.43" stopColor="#16a34a" />
          <stop offset="1" stopColor="#14532d" />
        </linearGradient>
        <radialGradient id="pk2-flood" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.3" stopColor="#e0f2fe" stopOpacity="0.8" />
          <stop offset="1" stopColor="#e0f2fe" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="430" fill="url(#pk2-bg)" />
      {/* floodlights + beams */}
      {[30, 270].map((x) => (
        <g key={x}>
          <path d={`M${x} 40 L${x < 150 ? x + 140 : x - 140} 185 L${x < 150 ? x + 40 : x - 40} 185Z`} fill="#e0f2fe" opacity="0.08" />
          <circle cx={x} cy="40" r="40" fill="url(#pk2-flood)" />
          <rect x={x - 14} y="30" width="28" height="18" rx="3" fill="#f8fafc" stroke={INK} strokeWidth="3" />
        </g>
      ))}
      {/* crowd */}
      {Array.from({ length: 80 }, (_, i) => (
        <circle key={i} cx={(i * 41) % 300} cy={150 + ((i * 17) % 32)} r={4 + (i % 2)} fill={['#1d4ed8', '#f8fafc', '#facc15', '#1e3a8a'][i % 4]} opacity="0.55" />
      ))}
      {/* pitch stripes */}
      {Array.from({ length: 6 }, (_, i) => (
        <path key={i} d={`M0 ${200 + i * 40} H300 V${220 + i * 40} H0Z`} fill="#22c55e" opacity="0.3" />
      ))}
      <path d="M-40 430 L60 270 H240 L340 430" stroke="#fff" strokeWidth="4" fill="none" opacity="0.7" />
      {/* goal */}
      <g>
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d={`M${36 + i * 21} 170 V262`} stroke="#fff" strokeWidth="1.2" opacity="0.35" />
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <path key={i} d={`M36 ${178 + i * 20} H266`} stroke="#fff" strokeWidth="1.2" opacity="0.35" />
        ))}
        <path d="M36 264 V170 H266 V264" stroke={INK} strokeWidth="12" fill="none" strokeLinejoin="round" />
        <path d="M36 264 V170 H266 V264" stroke="#fff" strokeWidth="7" fill="none" strokeLinejoin="round" />
      </g>
      {/* keeper, full-stretch dive (just too late) */}
      <g transform="translate(150 234) rotate(-24)" stroke={INK} strokeLinejoin="round">
        <path d="M-30 6 L-62 16 M-28 -4 L-58 -14" stroke={INK} strokeWidth="14" strokeLinecap="round" />
        <path d="M-30 6 L-62 16 M-28 -4 L-58 -14" stroke="#1f2937" strokeWidth="8" strokeLinecap="round" />
        <rect x="-34" y="-14" width="52" height="28" rx="12" fill="#f97316" strokeWidth="4.5" />
        <path d="M-10 -14 V14" stroke="#fde047" strokeWidth="5" />
        <path d="M16 -6 L48 -22" stroke={INK} strokeWidth="14" strokeLinecap="round" />
        <path d="M16 -6 L48 -22" stroke="#f97316" strokeWidth="8" strokeLinecap="round" />
        <rect x="44" y="-34" width="22" height="24" rx="8" fill="#a3e635" strokeWidth="4" />
        <circle cx="28" cy="-24" r="13" fill="#f2c9a0" strokeWidth="4" />
        <path d="M18 -32 Q28 -42 38 -32" fill="#111827" strokeWidth="3" />
        <circle cx="32" cy="-24" r="2.5" fill={INK} stroke="none" />
        <ellipse cx="30" cy="-16" rx="3.5" ry="2.5" fill="#7f1d1d" strokeWidth="2" />
      </g>
      {/* curl trail */}
      <path d="M110 400 Q290 360 240 196" stroke="#fde047" strokeWidth="6" strokeDasharray="10 10" fill="none" strokeLinecap="round" />
      {/* mascot: Kix the football, top-corner bound */}
      <g transform="translate(232 196) rotate(16)">
        <circle r="34" fill="#fff" stroke={INK} strokeWidth="5" />
        <path d="M0 -14 l13 9 l-5 15 h-16 l-5 -15z" fill={INK} />
        <path d="M0 -34 v20 M13 -5 l20 -6 M8 10 l12 18 M-8 10 l-12 18 M-13 -5 l-20 -6" stroke={INK} strokeWidth="3" />
        <g transform="translate(0 4)">
          <ellipse cx="-11" cy="-4" rx="7" ry="8" fill="#fff" stroke={INK} strokeWidth="3" />
          <ellipse cx="11" cy="-4" rx="7" ry="8" fill="#fff" stroke={INK} strokeWidth="3" />
          <circle cx="-9" cy="-6" r="3.5" fill={INK} />
          <circle cx="13" cy="-6" r="3.5" fill={INK} />
          <path d="M-10 10 Q0 20 10 10Z" fill="#7f1d1d" stroke={INK} strokeWidth="3" />
        </g>
      </g>
      <Speed x={196} y={226} n={3} len={34} rot={110} />
      {/* confetti */}
      {Array.from({ length: 14 }, (_, i) => (
        <rect key={i} x={(i * 53) % 300} y={60 + ((i * 29) % 90)} width="6" height="10" rx="1" fill={['#facc15', '#f472b6', '#38bdf8', '#a3e635'][i % 4]} transform={`rotate(${i * 37} ${(i * 53) % 300} ${60 + ((i * 29) % 90)})`} />
      ))}
      <Title lines={['PENALTY', 'KICK']} y={350} fill={['#ffffff', '#a3e635']} size={54} tilt={-5} />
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
