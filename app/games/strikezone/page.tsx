import type { Metadata } from 'next';
import Link from 'next/link';
import { X } from 'lucide-react';

// Rendered per request so each load gets middleware.ts's CSP nonce (same as app/[slug]).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Strikezone — RivalArcade',
  description: 'First-person arena shooter: drop into the Dockside Yard, outgun 6 enemy bots and race to 30 kills.',
};

/**
 * Strikezone is a standalone HTML5 FPS (served by /api/strikezone), not one of the native
 * GameId titles: it runs its own bot deathmatch and doesn't report scores to the match
 * engine, so it gets its own full-screen page instead of the GameModal flow.
 */
export default function StrikezonePage() {
  return (
    <div className="fixed inset-0 z-[60] bg-black">
      <iframe src="/api/strikezone" title="Strikezone" className="h-full w-full border-0" allow="fullscreen; pointer-lock; autoplay; gamepad" allowFullScreen />
      <Link
        href="/"
        aria-label="Back to the arcade"
        className="absolute top-3 right-3 w-10 h-10 rounded-full bg-black/50 backdrop-blur flex items-center justify-center text-white ring-1 ring-white/20"
      >
        <X className="w-5 h-5" />
      </Link>
    </div>
  );
}
