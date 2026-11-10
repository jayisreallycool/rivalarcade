'use client';

import { useEffect } from 'react';
import { RivalArcadeMark } from '@/components/brand/RivalArcadeLogo';

/**
 * Launch splash. The markup (SplashMarkup) is server-rendered into the page so it shows the
 * instant the app opens — before any JavaScript runs. SplashGate removes it once the app has
 * hydrated and the display font is ready (with a short minimum so it never just flickers).
 * It never takes taps (pointer-events: none), so it can't block the app.
 */

const TIPS = [
  'Every basket, gem, brick and branch is worth 1 point.',
  'Gold items are worth 3 — jackpots are worth 5.',
  '5 in a row sets you ON FIRE: points ×2.',
  'The last 10 seconds are CLUTCH time: points ×2.',
  'Same seed for everyone — pure skill decides it.',
];

export function SplashMarkup() {
  const tip = TIPS.slice(0, 3).join(' · ');
  return (
    <div id="ra-splash" className="ra-splash" aria-hidden suppressHydrationWarning>
      <div className="ra-splash-glow" />
      <RivalArcadeMark size={112} className="ra-splash-logo" animate />
      <div className="ra-splash-word">
        <span>RIVAL</span>
        <span className="ra-splash-word2">ARCADE</span>
      </div>
      <div className="ra-splash-loading">
        <span className="ra-splash-label">LOADING</span>
        <span className="ra-splash-dots">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="ra-splash-bar">
        <span />
      </div>
      <p className="ra-splash-tip">{tip}</p>
    </div>
  );
}

export function SplashGate() {
  useEffect(() => {
    const el = document.getElementById('ra-splash');
    if (!el) return;
    let gone = false;
    const MIN_MS = 900;
    const wait = Math.max(0, MIN_MS - performance.now());
    const fonts = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready ?? Promise.resolve();
    const timeout = new Promise((r) => setTimeout(r, 2500)); // never wait on fonts forever
    const t = setTimeout(() => {
      void Promise.race([fonts, timeout]).then(() => {
        if (gone) return;
        el.classList.add('ra-splash-done');
        // Hidden, not removed: React owns this node.
        setTimeout(() => (el.style.display = 'none'), 450);
      });
    }, wait);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, []);
  return null;
}
