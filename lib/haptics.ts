/**
 * Vibration feedback on supporting phones (Android Chrome; iOS Safari ignores it silently).
 * On/off in Settings (independent of sound).
 */

const PATTERNS = {
  tap: 8,
  light: 12,
  score: 18,
  big: [20, 40, 30],
  fail: [40, 30, 60],
  countdown: 10,
  go: 35,
} as const;

export type HapticKind = keyof typeof PATTERNS;

let hapticsOn: boolean | null = null;
/** Settings → Vibration (separate from sound; on by default). */
export function hapticsEnabled() {
  if (hapticsOn === null) {
    try {
      hapticsOn = localStorage.getItem('ra_haptics') !== 'off';
    } catch {
      hapticsOn = true;
    }
  }
  return hapticsOn;
}
export function setHaptics(on: boolean) {
  hapticsOn = on;
  try {
    localStorage.setItem('ra_haptics', on ? 'on' : 'off');
  } catch {
    /* storage unavailable */
  }
}

export function haptic(kind: HapticKind) {
  if (!hapticsEnabled() || typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
  try {
    navigator.vibrate(PATTERNS[kind] as number | number[]);
  } catch {
    /* unsupported */
  }
}
