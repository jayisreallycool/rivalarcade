'use client';

import React, { useId } from 'react';
import { compactRc, CURRENCY } from '@/lib/economy';

/**
 * The Rival Coin: a milled metallic coin with an interlocked RA monogram (the R's leg is the A's
 * left stroke). Variants: gold (standard), silver, mythic (holo), mono (single colour, uses
 * currentColor). `detail="small"` drops the milling and inner ring so it stays crisp at 12–20px.
 */
export type CoinVariant = 'gold' | 'silver' | 'mythic' | 'mono';

const PALETTE: Record<Exclude<CoinVariant, 'mono'>, { rim: [string, string, string]; face: [string, string]; mark: [string, string]; deep: string; hi: string }> = {
  gold: { rim: ['#fff1b8', '#e3a92b', '#7a4b06'], face: ['#f8d572', '#b8790f'], mark: ['#fff6d0', '#f0c04a'], deep: '#5c3705', hi: '#fffbe8' },
  silver: { rim: ['#ffffff', '#b9c0cc', '#4b5260'], face: ['#e8ecf2', '#8a93a3'], mark: ['#ffffff', '#d6dbe4'], deep: '#2e333d', hi: '#ffffff' },
  mythic: { rim: ['#ffd6f1', '#c04de0', '#3b0a52'], face: ['#7c2bb8', '#2a0b45'], mark: ['#fff3fd', '#fbcfe8'], deep: '#1d0630', hi: '#ffe8fb' },
};

export function RivalCoin({ size = 20, variant = 'gold', detail, className = '', title }: { size?: number; variant?: CoinVariant; detail?: 'full' | 'small'; className?: string; title?: string }) {
  const id = useId().replace(/:/g, '');
  const full = (detail ?? (size >= 32 ? 'full' : 'small')) === 'full';
  const mono = variant === 'mono';
  const p = mono ? null : PALETTE[variant];
  const stroke = full ? 5.2 : 6.2;
  const label = title ?? CURRENCY.name;
  const mark = (
    <>
      {/* R: stem, bowl, leg — the leg runs on as the A's left stroke */}
      <path d="M18.6 19.5 V44.5" />
      <path d="M18.6 21.6 H28.2 a5.4 5.4 0 0 1 0 10.8 H18.6" />
      <path d="M24.4 32.4 L31.6 44.5 L39.4 19.2 L47.2 44.5" />
      {/* A crossbar as a chevron */}
      <path d="M35.2 37.4 L39.4 34.4 L43.6 37.4" strokeWidth={stroke * 0.62} />
    </>
  );
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label={label} style={{ flexShrink: 0 }}>
      <title>{label}</title>
      {!mono && p && (
        <defs>
          <linearGradient id={`${id}rim`} x1="0" y1="0" x2="0.3" y2="1">
            <stop offset="0" stopColor={p.rim[0]} />
            <stop offset="0.45" stopColor={p.rim[1]} />
            <stop offset="1" stopColor={p.rim[2]} />
          </linearGradient>
          <radialGradient id={`${id}face`} cx="0.38" cy="0.3" r="0.85">
            <stop offset="0" stopColor={p.face[0]} />
            <stop offset="1" stopColor={p.face[1]} />
          </radialGradient>
          <linearGradient id={`${id}mark`} gradientUnits="userSpaceOnUse" x1="0" y1="18" x2="0" y2="46">
            <stop offset="0" stopColor={p.mark[0]} />
            <stop offset="1" stopColor={p.mark[1]} />
          </linearGradient>
          {variant === 'mythic' && (
            <linearGradient id={`${id}holo`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#38e8ff" stopOpacity="0.55" />
              <stop offset="0.5" stopColor="#f472b6" stopOpacity="0" />
              <stop offset="1" stopColor="#fde68a" stopOpacity="0.5" />
            </linearGradient>
          )}
        </defs>
      )}
      {mono ? (
        <>
          <circle cx="32" cy="32" r="29.5" fill="none" stroke="currentColor" strokeWidth="3.5" />
          {full && <circle cx="32" cy="32" r="24.5" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.6" />}
          <g fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinejoin="miter" strokeLinecap="butt" transform="translate(-1 0)">
            {mark}
          </g>
        </>
      ) : (
        p && (
          <>
            {/* rim + edge depth */}
            <circle cx="32" cy="33.4" r="30.6" fill={p.deep} />
            <circle cx="32" cy="32" r="30.6" fill={`url(#${id}rim)`} />
            {full &&
              Array.from({ length: 48 }, (_, i) => {
                const a = (i / 48) * Math.PI * 2;
                return <line key={i} x1={32 + Math.cos(a) * 27.9} y1={32 + Math.sin(a) * 27.9} x2={32 + Math.cos(a) * 30} y2={32 + Math.sin(a) * 30} stroke={p.deep} strokeOpacity="0.45" strokeWidth="1" />;
              })}
            {/* face */}
            <circle cx="32" cy="32" r={full ? 27 : 26.5} fill={`url(#${id}face)`} stroke={p.deep} strokeOpacity="0.55" strokeWidth="1" />
            {full && <circle cx="32" cy="32" r="24" fill="none" stroke={p.deep} strokeOpacity="0.5" strokeWidth="0.9" strokeDasharray="0.1 2.2" strokeLinecap="round" />}
            {variant === 'mythic' && <circle cx="32" cy="32" r="27" fill={`url(#${id}holo)`} />}
            {/* engraved monogram: shadow cut, then raised metal */}
            <g fill="none" strokeLinejoin="miter" strokeLinecap="butt" transform="translate(-1 0)">
              {full ? (
                <>
                  <g stroke={p.deep} strokeOpacity="0.75" strokeWidth={stroke} transform="translate(0.9 1.3)">
                    {mark}
                  </g>
                  <g stroke={`url(#${id}mark)`} strokeWidth={stroke}>
                    {mark}
                  </g>
                </>
              ) : (
                // Small sizes: a dark stamped mark reads better than a light one on the metal.
                <g stroke={variant === 'mythic' ? p.mark[0] : p.deep} strokeWidth={stroke}>
                  {mark}
                </g>
              )}
            </g>
            {/* top light */}
            <path d="M12 22 A22 22 0 0 1 46 11" fill="none" stroke={p.hi} strokeOpacity={full ? 0.55 : 0.4} strokeWidth={full ? 1.6 : 2} strokeLinecap="round" />
          </>
        )
      )}
    </svg>
  );
}

/** Coin + amount, e.g. in balances and price tags. */
export function Rc({ amount, size = 16, compact = false, variant = 'gold', className = '', showCode = false }: { amount: number; size?: number; compact?: boolean; variant?: CoinVariant; className?: string; showCode?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${className}`}>
      <RivalCoin size={size} variant={variant} />
      <span>{compact ? compactRc(amount) : Math.round(amount).toLocaleString('en-US')}</span>
      {showCode && <span className="opacity-60 text-[0.8em] font-bold">{CURRENCY.code}</span>}
      <span className="sr-only"> {CURRENCY.name}</span>
    </span>
  );
}

/** Primary lockup: coin + RIVAL COINS wordmark. */
export function RivalCoinsLogo({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <RivalCoin size={size} detail="full" className="ra-coin-spin" />
      <span className="leading-none" style={{ fontFamily: "'Lilita One', system-ui, sans-serif" }}>
        <span className="block ra-gold-text" style={{ fontSize: size * 0.5 }}>
          RIVAL COINS
        </span>
        <span className="block text-white/50 font-black tracking-[0.3em]" style={{ fontSize: size * 0.22 }}>
          {CURRENCY.code} · COSMETIC CURRENCY
        </span>
      </span>
    </span>
  );
}
