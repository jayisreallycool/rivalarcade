import { NextResponse, type NextRequest } from 'next/server';
import { BYPASS_COOKIE, PASS_COOKIE, bypassOk, maintenanceOn, passOk } from './lib/maintenance';

/** API routes players use; closed while the site is under construction (unless unlocked). */
const PLAYER_API = /^\/api\/(rpc|events|presence|replay|support|announcements|item-image)(\/|$)/;

/**
 * Strict Content-Security-Policy with a fresh nonce on every page load.
 *
 * Only scripts that carry this request's nonce (Next.js adds it to its own) — and scripts those
 * load ('strict-dynamic': Firebase sign-in, reCAPTCHA) — may run. Injected <script> tags, inline
 * event handlers (onerror=…) and javascript: URLs are blocked, so even if text from a player ever
 * slipped into the page unescaped, it could not run code. Older browsers that don't understand
 * nonces fall back to the https: allowlist.
 */
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Under construction: everything except /maintenance shows the construction page until the
  // owner unlocks it with the password (cookie). Payments webhook, cron and health stay open.
  const on = maintenanceOn();
  const closed = on && !(await bypassOk(req.cookies.get(BYPASS_COOKIE)?.value));
  // Pages: the owner needs the password for every full page load (visit or reload). The one-time
  // pass from the password lets exactly one load through, then it's cleared. In-app navigations
  // (Next's RSC fetches) only need the bypass, so moving around the open app keeps working.
  const rsc = req.headers.has('rsc') || req.headers.has('next-router-state-tree') || req.nextUrl.searchParams.has('_rsc');
  const passTok = req.cookies.get(PASS_COOKIE)?.value;
  const passed = on && !closed && !rsc && !!passTok && (await passOk(passTok));
  // Strikezone exception: it is the only game on its own route — every other game opens as a
  // modal inside the lobby page, so it never needs a second page load. The game page does
  // (its own route, an iframe document, and phones reload the heavy WebGL tab), and the
  // one-time pass is never there for those loads, so even the unlocked owner kept bouncing
  // to the construction screen and the game looked broken because of the lock screen.
  // A valid bypass cookie is only ever issued after the password, so it is enough for this
  // one page: no bypass (never unlocked) still gets the construction screen here, and every
  // other page still needs the one-time pass on every full load, exactly as before.
  // The lobby root "/" gets the same treatment: Strikezone's close/back control leaves the
  // game with a full page load of "/", and the lobby itself can be pull-to-refreshed — the
  // one-time pass is never there for those loads either, so the unlocked owner bounced to
  // the construction screen on the way back in. Only "/" itself is exempt alongside the
  // game page; every other page still needs the one-time pass on every full load.
  const pageClosed = closed || (on && !rsc && !passed && path !== '/games/strikezone' && path !== '/');
  if (path.startsWith('/api/')) {
    if (closed && PLAYER_API.test(path)) return NextResponse.json({ error: 'maintenance' }, { status: 503, headers: { 'Retry-After': '3600' } });
    return NextResponse.next();
  }
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== 'production';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https: 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https://*.public.blob.vercel-storage.com",
    "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://www.google.com https://google.com https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://www.google.com https://*.firebaseapp.com https://www.recaptcha.net",
    "frame-src 'self' https://td.doubleclick.net https://www.googletagmanager.com https://*.firebaseapp.com https://www.google.com https://www.recaptcha.net https://accounts.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self' https://checkout.stripe.com",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  // Next.js reads the nonce from the request's CSP header and stamps it on its scripts.
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  // The admin console isn't tracked by Google Analytics (header is set here only, never trusted from outside).
  headers.delete('x-ra-admin');
  if (path === '/admin' || path.startsWith('/admin/')) headers.set('x-ra-admin', '1');
  const showConstruction = pageClosed && path !== '/maintenance';
  const res = showConstruction ? NextResponse.rewrite(new URL('/maintenance', req.url), { request: { headers } }) : NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  if (passed && !showConstruction) res.cookies.set(PASS_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
  if (showConstruction || path === '/maintenance') {
    res.headers.set('X-Robots-Tag', 'noindex');
    res.headers.set('Cache-Control', 'no-store');
  }
  return res;
}

export const config = {
  // Pages (plus the player API routes, for the construction lock) — not Next's static files,
  // Firebase's proxied sign-in pages, or public files.
  matcher: [
    '/api/:path*',
    {
      source: '/((?!api/|_next/static|_next/image|__/|favicon|icon-|sw\\.js|manifest|robots\\.txt|sitemap\\.xml|items/|replays/|offline\\.html|.*\\.(?:png|jpg|jpeg|webp|svg|ico|txt|xml|json|webmanifest|mp4|webm|mp3|m4a|ogg|wav)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
