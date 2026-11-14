'use client';

import { userStore } from '../user-store';

/**
 * Product analytics + crash reporting from the browser (see lib/server/insights.ts).
 * Events are batched and sent every 20 s, and with sendBeacon when the app is hidden, so
 * tracking never slows a game down. No personal data: an anonymous device id, event names
 * and the game played. Errors carry the message, stack, page and game.
 */
type Ev = { n: string; g?: string };
type Er = { msg: string; stack?: string; kind?: string; url?: string; game?: string };

let queue: Ev[] = [];
let errs: Er[] = [];
let sid = '';
let started = false;
let currentGame = '';
const reported = new Set<string>();

function deviceId() {
  try {
    let id = localStorage.getItem('ra_device');
    if (!id || !/^[A-Za-z0-9_-]{20,64}$/.test(id)) {
      const a = new Uint8Array(18);
      crypto.getRandomValues(a);
      id = btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      localStorage.setItem('ra_device', id);
    }
    return id;
  } catch {
    return 'nostorage_' + Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  }
}

/** Record a product event (name must be on the server's allow-list). */
export function track(n: string, game?: string) {
  if (typeof window === 'undefined') return;
  if (queue.length < 100) queue.push(game ? { n, g: game } : { n });
}

/** Which game is on screen, so crashes are tagged with it. */
export function setCurrentGame(game: string | null) {
  currentGame = game ?? '';
}

export function reportError(err: unknown, kind = 'error') {
  if (typeof window === 'undefined') return;
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err)?.slice(0, 200) ?? 'Unknown');
  const msg = `${e.name && e.name !== 'Error' ? e.name + ': ' : ''}${e.message}`.slice(0, 300);
  // Noise from browser extensions and cancelled loads isn't ours to fix.
  if (/ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|AbortError|The user aborted/i.test(msg + (e.stack ?? ''))) return;
  const key = msg + (e.stack ?? '').slice(0, 120);
  if (reported.has(key) || reported.size > 30) return; // once per page load per bug
  reported.add(key);
  errs.push({ msg, stack: (e.stack ?? '').slice(0, 2000), kind, url: location.pathname, game: currentGame || undefined });
  if (errs.length >= 3) void flush();
}

async function flush(beacon = false) {
  if (!queue.length && !errs.length) return;
  const body = JSON.stringify({ sid, events: queue.splice(0, 60), errors: errs.splice(0, 5) });
  if (beacon && navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'text/plain' }))) return;
  try {
    const token = await userStore.authToken().catch(() => null);
    await fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body, keepalive: true });
  } catch {
    /* offline: these are lost, which is fine for analytics */
  }
}

export function startInsights() {
  if (started || typeof window === 'undefined') return;
  started = true;
  sid = deviceId();
  track('app_open');
  window.addEventListener('error', (ev) => {
    if (ev.error || ev.message) reportError(ev.error ?? ev.message, 'error');
  });
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason ?? 'Unhandled rejection', 'promise'));
  // Same name as ENGINE_FAILURE_EVENT in lib/engine/GameEngine.ts (not imported: that pulls in three.js).
  window.addEventListener('ra:engine-failure', (ev) => {
    const d = (ev as CustomEvent<{ reason: string; message: string }>).detail;
    reportError(new Error(`3D engine ${d.reason}: ${d.message}`), 'webgl');
  });
  setTimeout(() => void flush(), 4000);
  setInterval(() => void flush(), 20_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush(true);
  });
  window.addEventListener('pagehide', () => void flush(true));
}
