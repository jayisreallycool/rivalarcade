'use client';

/**
 * Invite links: rivalarcade.app/?ref=CODE. The code is remembered on this device (for up to
 * 7 days) until the player signs up, then redeemed once for the welcome bonus.
 */
const KEY = 'ra_ref';
const CODE = /^[A-HJ-KM-NP-Z2-9]{6}$/;

export function captureRef() {
  try {
    const u = new URL(window.location.href);
    const c = u.searchParams.get('ref')?.toUpperCase();
    if (c && CODE.test(c)) {
      localStorage.setItem(KEY, JSON.stringify({ c, at: Date.now() }));
      u.searchParams.delete('ref');
      window.history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + u.hash);
    }
  } catch {
    /* private mode */
  }
}

export function pendingRef(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { c?: string; at?: number } | null;
    if (v?.c && CODE.test(v.c) && Date.now() - (v.at ?? 0) < 7 * 86_400_000) return v.c;
  } catch {
    /* ignore */
  }
  return null;
}

export function clearRef() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export const inviteLink = (code: string) => `${window.location.origin}/?ref=${code}`;
