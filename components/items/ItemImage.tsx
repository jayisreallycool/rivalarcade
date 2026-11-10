'use client';

import React, { useState } from 'react';
import type { CosmeticItem } from '@/lib/avatar-types';
import { RARITY, itemImage } from '@/lib/cosmetics-catalog';

/**
 * Product image for a cosmetic: the generated render (public/items/<id>.webp) in its rarity frame.
 * Each tier escalates: Common plain line → Uncommon/Rare sheen and double line → Epic gradient
 * frame with shimmer → Legendary gold gradient with sparkles → Mythic animated holo foil, aurora
 * and rising particles.
 */
export default function ItemImage({ item, size = 'md', badge = true, className = '' }: { item: CosmeticItem; size?: 'sm' | 'md' | 'lg'; badge?: boolean; className?: string }) {
  const r = RARITY[item.rarity];
  const [broken, setBroken] = useState(false);
  const radius = size === 'sm' ? 'rounded-lg' : 'rounded-xl';
  const vars = { '--r-c': r.color, '--r-a': r.accent, '--r-glow': r.glow } as React.CSSProperties;
  return (
    <div
      className={`ra-frame ra-frame-${r.border} relative aspect-square ${radius} ${className}`}
      style={{ ...vars, background: `radial-gradient(circle at 50% 38%, ${r.from}, ${r.to})` }}
      data-testid="item-image"
      data-rarity={item.rarity}
    >
      <div className={`absolute inset-0 overflow-hidden ${radius}`}>
        {!broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={itemImage(item.id)} alt={item.name} loading={size === "lg" ? "eager" : "lazy"} decoding="async" draggable={false} onError={() => setBroken(true)} className="absolute inset-0 w-full h-full object-cover select-none" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-2xl font-black" style={{ color: r.color }}>
            {item.name.charAt(0)}
          </span>
        )}
        {r.effect === 'sheen' && <span className="ra-sheen ra-fx opacity-60" aria-hidden />}
        {r.effect === 'shimmer' && <span className="ra-fx ra-fx-shimmer" aria-hidden />}
        {r.effect === 'sparkle' && (
          <>
            <span className="ra-fx ra-fx-shimmer" aria-hidden />
            <span className="ra-fx ra-fx-sparkle" aria-hidden />
          </>
        )}
        {r.effect === 'aurora' && (
          <>
            <span className="ra-fx ra-fx-aurora" aria-hidden />
            <span className="ra-fx ra-fx-shimmer" aria-hidden />
            {size !== 'sm' && (
              <span className="ra-fx ra-mythic-particles" aria-hidden>
                {[12, 30, 48, 66, 84].map((x, i) => (
                  <span key={x} style={{ left: `${x}%`, animationDelay: `${i * 0.6}s` }} />
                ))}
              </span>
            )}
          </>
        )}
      </div>
      {badge && size !== 'sm' && (
        <span className="absolute left-1.5 top-1.5 z-[4] px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide text-black" style={{ background: r.color }}>
          {r.label}
        </span>
      )}
    </div>
  );
}

/** Small rarity pill: coloured gems count up with the tier. */
export function RarityTag({ rarity, className = '' }: { rarity: CosmeticItem['rarity']; className?: string }) {
  const r = RARITY[rarity];
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide ${className}`} style={{ color: r.color, background: `${r.color}1f`, boxShadow: `inset 0 0 0 1px ${r.color}55` }}>
      <span className="flex gap-[2px]" aria-hidden>
        {Array.from({ length: r.rank + 1 }, (_, i) => (
          <span key={i} className="w-1 h-1 rotate-45" style={{ background: r.color }} />
        ))}
      </span>
      {r.label}
    </span>
  );
}
