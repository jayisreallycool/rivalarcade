import React from 'react';
import { findItem } from '@/lib/cosmetics-catalog';

/** The equipped banner, drawn as the backdrop behind an avatar (wardrobe preview, profile card). */
export function bannerStyle(bannerId?: string): React.CSSProperties {
  switch (bannerId) {
    case 'banner_neon_city':
      return {
        background: [
          'radial-gradient(circle at 50% 52%, #fde68a 0 17%, rgba(253,230,138,0) 17.5%)',
          'linear-gradient(0deg, #0f0524 0 16%, transparent 16%)',
          'repeating-linear-gradient(90deg, #0f0524 0 9%, transparent 9% 12%, #0f0524 12% 18%, transparent 18% 22%)',
          'linear-gradient(180deg, #2e1065 0%, #db2777 62%, #f59e0b 100%)',
        ].join(','),
        backgroundSize: '100% 100%, 100% 100%, 100% 34%, 100% 100%',
        backgroundPosition: 'center, center, bottom, center',
        backgroundRepeat: 'no-repeat',
      };
    case 'banner_grandmaster':
      return {
        background: [
          'radial-gradient(circle at 50% 40%, rgba(255,247,237,0.35), rgba(255,247,237,0) 55%)',
          'repeating-linear-gradient(60deg, rgba(255,255,255,0.12) 0 2px, transparent 2px 22px)',
          'repeating-linear-gradient(-60deg, rgba(255,255,255,0.12) 0 2px, transparent 2px 22px)',
          'linear-gradient(135deg, #78350f, #f59e0b 50%, #92400e)',
        ].join(','),
      };
    default: {
      const item = findItem(bannerId);
      const pal = item?.category === 'banner' ? item.palette : undefined;
      if (pal?.length) {
        const [c0, c1, c2 = c1] = pal;
        const motif =
          item!.pattern === 'stripes'
            ? `repeating-radial-gradient(ellipse 60% 20% at 50% 120%, transparent 0 14px, ${c2}55 14px 17px)`
            : item!.pattern === 'stars'
              ? `radial-gradient(circle at 65% 40%, ${c2}88, transparent 55%), radial-gradient(#ffffffcc 1px, transparent 1.5px)`
              : item!.pattern === 'circuit'
                ? `linear-gradient(${c2}44 2px, transparent 2px), linear-gradient(90deg, ${c2}44 2px, transparent 2px)`
                : `radial-gradient(ellipse 80% 60% at 50% 110%, ${c2}cc, transparent 70%)`;
        return {
          background: `${motif}, linear-gradient(180deg, ${c0} 0%, ${c1} 65%, ${c0} 100%)`,
          backgroundSize: item!.pattern === 'stars' ? '100% 100%, 26px 26px, 100% 100%' : item!.pattern === 'circuit' ? '34px 34px, 34px 34px, 100% 100%' : '100% 100%, 100% 100%',
        };
      }
      return {
        background: [
          'linear-gradient(rgba(56,189,248,0.18) 1px, transparent 1px)',
          'linear-gradient(90deg, rgba(56,189,248,0.18) 1px, transparent 1px)',
          'radial-gradient(circle at 50% 45%, #16213a, #0a0b12 70%)',
        ].join(','),
        backgroundSize: '22px 22px, 22px 22px, 100% 100%',
      };
    }
  }
}

export default function BannerBackdrop({ bannerId, className = '' }: { bannerId?: string; className?: string }) {
  return <div className={`absolute inset-0 ${className}`} style={bannerStyle(bannerId)} data-testid="banner-backdrop" data-banner={bannerId ?? 'banner_rookie'} aria-hidden />;
}
