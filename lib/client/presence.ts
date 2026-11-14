'use client';

import { userStore } from '../user-store';

/**
 * Keeps this device counted in "players online" while the app is open and on screen, and
 * shares the live count with the UI. One session per device (all tabs share it, so a player
 * with two tabs counts once); the id is random and only this device knows it.
 */
type Listener = (n: number | null) => void;
const listeners = new Set<Listener>();
let online: number | null = null;
let sid = '';
let timer: ReturnType<typeof setInterval> | null = null;
let every = 30_000;
let started = 0;

const newSid = () => {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const emit = (n: number | null) => {
  online = n;
  listeners.forEach((l) => l(n));
};

async function beat() {
  if (document.visibilityState !== 'visible') return;
  try {
    const token = await userStore.authToken();
    const r = await fetch('/api/presence', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ sid }),
      keepalive: true,
    });
    if (!r.ok) return;
    const d = (await r.json()) as { online?: number; every?: number };
    if (typeof d.online === 'number') emit(d.online);
    if (typeof d.every === 'number' && d.every >= 10_000 && d.every !== every) {
      every = d.every;
      schedule();
    }
  } catch {
    /* offline: try again next beat */
  }
}

function bye() {
  if (!sid) return;
  const body = new Blob([JSON.stringify({ sid, leave: true })], { type: 'application/json' });
  if (!navigator.sendBeacon?.('/api/presence', body)) void fetch('/api/presence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid, leave: true }), keepalive: true }).catch(() => {});
}

function schedule() {
  if (timer) clearInterval(timer);
  timer = setInterval(beat, every);
}

const onVis = () => {
  if (document.visibilityState === 'visible') void beat();
  else bye(); // phone locked, app switched or tab hidden: not "online" right now
};
const onHide = () => bye();
const onShow = (e: PageTransitionEvent) => e.persisted && void beat();

/** Start counting this tab as online (idempotent; returns stop). */
export function startPresence() {
  started++;
  if (started === 1) {
    try {
      sid = localStorage.getItem('ra_presence') ?? '';
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(sid)) {
        sid = newSid();
        localStorage.setItem('ra_presence', sid);
      }
    } catch {
      sid = sid || newSid();
    }
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    void beat();
    schedule();
  }
  return () => {
    started--;
    if (started > 0) return;
    if (timer) clearInterval(timer);
    timer = null;
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pageshow', onShow);
    bye();
  };
}

/** Live count from this tab's heartbeats (null until the first answer). */
export function onOnline(l: Listener) {
  listeners.add(l);
  if (online !== null) l(online);
  return () => listeners.delete(l);
}

/** Re-send right away (e.g. after signing in, so the account is linked). */
export const presenceNow = () => void beat();
