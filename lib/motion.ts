/**
 * Reduced motion (Settings → Accessibility): follow the phone's setting, or force it on/off.
 * When on, the app's CSS animations are cut to a minimum (html.ra-reduce-motion) and games
 * soften camera shake and head bob.
 */
export type MotionPref = 'system' | 'reduce' | 'full';
const KEY = 'ra_motion';
let pref: MotionPref | null = null;

export function motionPref(): MotionPref {
  if (pref) return pref;
  try {
    const v = localStorage.getItem(KEY);
    pref = v === 'reduce' || v === 'full' ? v : 'system';
  } catch {
    pref = 'system';
  }
  return pref;
}

export function reducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  const p = motionPref();
  if (p !== 'system') return p === 'reduce';
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function applyMotion() {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('ra-reduce-motion', reducedMotion());
}

export function setMotionPref(p: MotionPref) {
  pref = p;
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage unavailable */
  }
  applyMotion();
}
