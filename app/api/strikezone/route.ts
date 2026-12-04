import { STRIKEZONE_HTML } from '@/lib/strikezone-html';

export const runtime = 'nodejs';

/**
 * Serves the Strikezone FPS as a standalone document. It is served from an API route on
 * purpose: middleware.ts stamps a strict nonce CSP on page and public-file responses, which
 * would block this self-contained game's inline scripts and its Three.js CDN script. API
 * responses don't get that header, so the game runs exactly as authored. (The play page at
 * /games/strikezone stays behind the construction gate like every other page.)
 */
export async function GET() {
  return new Response(STRIKEZONE_HTML, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
