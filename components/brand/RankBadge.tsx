'use client';

import React, { useId } from 'react';
import { RANK_TIERS } from '@/lib/rivalrank';

/**
 * RivalRank emblem: a faceted shield in the tier's metal. Higher tiers add wings, a crown and
 * finally a gold halo (Rival Elite), so ranks read at a glance even small.
 */
export function RankBadge({ tier, size = 28, className = '' }: { tier: string; size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  const i = Math.max(0, RANK_TIERS.findIndex((t) => t.id === tier || t.name === tier));
  const t = RANK_TIERS[i];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label={`${t.name} rank`} style={{ flexShrink: 0 }}>
      <title>{t.name}</title>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="0.25" stopColor={t.color} />
          <stop offset="1" stopColor={t.accent} />
        </linearGradient>
      </defs>
      {i >= 7 && <circle cx="32" cy="30" r="29" fill="none" stroke={t.accent} strokeWidth="2" strokeDasharray="3 3" opacity="0.8" />}
      {i >= 4 && (
        <g fill={t.accent} opacity="0.9">
          <path d="M14 22 L2 18 L8 30 L2 34 L14 36 Z" />
          <path d="M50 22 L62 18 L56 30 L62 34 L50 36 Z" />
        </g>
      )}
      <path d="M32 6 L52 13 V32 C52 44 43 53 32 58 C21 53 12 44 12 32 V13 Z" fill={`url(#${id}m)`} stroke="#0008" strokeWidth="1.5" />
      <path d="M32 11 L47 16.5 V32 C47 41 40 48 32 52.5 C24 48 17 41 17 32 V16.5 Z" fill="#0000004d" />
      {/* chevrons = tier step within the shield */}
      {Array.from({ length: Math.min(3, (i % 3) + 1) }, (_, k) => (
        <path key={k} d={`M23 ${40 - k * 8} L32 ${34 - k * 8} L41 ${40 - k * 8}`} fill="none" stroke={t.color} strokeWidth="3.4" strokeLinejoin="round" />
      ))}
      {i >= 6 && <path d="M22 9 L26 2 L32 7 L38 2 L42 9 Z" fill="#fde68a" stroke="#a16207" strokeWidth="1" />}
    </svg>
  );
}

export function RankPill({ tier, name, className = '' }: { tier: string; name?: string; className?: string }) {
  const t = RANK_TIERS.find((x) => x.id === tier || x.name === tier) ?? RANK_TIERS[0];
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-black ${className}`} style={{ color: t.color }}>
      <RankBadge tier={t.id} size={16} /> {name ?? t.name}
    </span>
  );
}
