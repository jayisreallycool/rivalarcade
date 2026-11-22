import React, { useId } from 'react';

/**
 * RivalArcade brand mark: a gold crest (crown over a faceted shield) carrying the same
 * interlocked RA monogram as the Rival Coin. `RivalArcadeLogo` adds the wordmark; `RivalArcadeMark`
 * is the compact version (icons, favicon, loading).
 */
export const MARK_PATHS = {
  shield: 'M32 9 L54 16 V33 C54 46 44 55 32 60 C20 55 10 46 10 33 V16 Z',
  crown: 'M21 10 L24 1 L32 6 L40 1 L43 10 L32 13.5 Z',
  r: ['M20.6 22.5 V47', 'M20.6 24.6 H29.4 a5.2 5.2 0 0 1 0 10.4 H20.6', 'M25.8 35 L32.4 47 L39.4 22.2 L46.4 47'],
  bar: 'M35.6 40 L39.4 37 L43.2 40',
};

export function RivalArcadeMark({ size = 40, className = '', animate = false }: { size?: number; className?: string; animate?: boolean }) {
  // Each mark gets its own gradient id: a shared id breaks every copy when one is removed.
  const gid = `ra-mark-gold-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label="RivalArcade">
      <title>RivalArcade</title>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset="0.45" stopColor="#e9b949" />
          <stop offset="1" stopColor="#8a5a0c" />
        </linearGradient>
      </defs>
      <path d={MARK_PATHS.shield} fill="#101014" stroke={`url(#${gid})`} strokeWidth="3.2" />
      <path d="M32 13.5 L50 19.4 V33 C50 43.5 42 51 32 55.3 Z" fill="#ffffff" opacity="0.04" />
      <g fill="none" stroke={`url(#${gid})`} strokeWidth="4.6" strokeLinejoin="miter" strokeLinecap="butt" transform="translate(-1.5 0)">
        {MARK_PATHS.r.map((d) => (
          <path key={d} d={d} />
        ))}
        <path d={MARK_PATHS.bar} strokeWidth="2.8" />
      </g>
      <path d={MARK_PATHS.crown} fill={`url(#${gid})`} stroke="#5c3705" strokeWidth="1.2" strokeLinejoin="round" />
      {animate && (
        <path d={MARK_PATHS.shield} fill="none" stroke="#fff6d0" strokeWidth="2" strokeDasharray="30 170" className="ra-mark-trace" />
      )}
    </svg>
  );
}

export default function RivalArcadeLogo({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <RivalArcadeMark size={size} />
      <span className="leading-none" style={{ fontFamily: "'Lilita One', system-ui, sans-serif", fontSize: size * 0.62 }}>
        <span className="text-white">RIVAL</span>
        <span className="ra-gold-text">ARCADE</span>
      </span>
    </span>
  );
}
