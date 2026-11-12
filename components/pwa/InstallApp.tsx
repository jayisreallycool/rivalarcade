'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';

interface BIPEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BIPEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BIPEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const standalone = () =>
  typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true);
const ios = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);

/** Register the service worker (push + offline screen) once the app has loaded. */
export function useServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const go = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    if (document.readyState === 'complete') void go();
    else window.addEventListener('load', go, { once: true });
  }, []);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const never = () => false;

function useInstall() {
  const installed = useSyncExternalStore(subscribe, standalone, never);
  const canPrompt = useSyncExternalStore(subscribe, () => !!deferred, never);
  const onIos = useSyncExternalStore(subscribe, ios, never);
  return {
    installed,
    canPrompt,
    ios: onIos,
    prompt: async () => {
      if (!deferred) return false;
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null;
      listeners.forEach((l) => l());
      return outcome === 'accepted';
    },
  };
}

function IosSteps() {
  return (
    <ol className="mt-2 space-y-1.5 text-xs text-white/70">
      <li className="flex items-center gap-2">
        <Share className="w-4 h-4 text-cyan-300 shrink-0" /> Tap the Share button in Safari
      </li>
      <li className="flex items-center gap-2">
        <PlusSquare className="w-4 h-4 text-cyan-300 shrink-0" /> Choose “Add to Home Screen”, then Add
      </li>
      <li className="text-white/45">Open RivalArcade from your Home Screen — full screen, and notifications work.</li>
    </ol>
  );
}

/** Profile → settings row. */
export function InstallRow() {
  const s = useInstall();
  const [steps, setSteps] = useState(false);
  if (s.installed) return null;
  if (!s.canPrompt && !s.ios) return null;
  return (
    <div className="pt-4 border-t border-white/[0.06]" data-testid="install-row">
      <div className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-bold text-white">Install the app</span>
          <span className="block text-[11px] text-white/40">Full screen, on your Home Screen, with notifications.</span>
        </span>
        <button onClick={() => (s.canPrompt ? void s.prompt() : setSteps((v) => !v))} className="h-9 px-4 rounded-full ra-gold-btn text-xs font-black flex items-center gap-1.5" data-testid="install-app">
          <Download className="w-3.5 h-3.5" /> Install
        </button>
      </div>
      {steps && <IosSteps />}
    </div>
  );
}

const DISMISS = 'ra_install_dismissed';
let eligibleOnce: boolean | null = null;
/** Counted once per page load: show from the second visit, not again for 14 days after "not now". */
function bannerEligible() {
  if (eligibleOnce !== null) return eligibleOnce;
  try {
    const visits = Number(localStorage.getItem('ra_visits') ?? '0') + 1;
    localStorage.setItem('ra_visits', String(visits));
    const dismissed = Number(localStorage.getItem(DISMISS) ?? '0');
    eligibleOnce = visits >= 2 && Date.now() - dismissed > 14 * 86_400_000;
  } catch {
    eligibleOnce = false;
  }
  return eligibleOnce;
}

/** One-time, dismissible banner on the Play tab (from the second visit). */
export function InstallBanner() {
  const s = useInstall();
  const eligible = useSyncExternalStore(subscribe, bannerEligible, never);
  const [closed, setClosed] = useState(false);
  const [steps, setSteps] = useState(false);
  const show = eligible && !closed;
  const setShow = (v: boolean) => setClosed(!v);
  if (!show || s.installed || (!s.canPrompt && !s.ios)) return null;
  const close = () => {
    try {
      localStorage.setItem(DISMISS, String(Date.now()));
    } catch {
      /* private mode */
    }
    setShow(false);
  };
  return (
    <section className="ra-panel rounded-2xl p-4 mb-4 relative" data-testid="install-banner">
      <button onClick={close} className="absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center text-white/50" aria-label="Not now">
        <X className="w-4 h-4" />
      </button>
      <div className="flex items-center gap-3 pr-6">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static app icon */}
        <img src="/icon-192.png" alt="" className="w-11 h-11 rounded-xl" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-black text-white">Get the RivalArcade app</div>
          <div className="text-[11px] text-white/50">Full screen play, one tap from your Home Screen, and alerts for challenges and invites.</div>
        </div>
      </div>
      {s.canPrompt ? (
        <button onClick={() => void s.prompt().then((ok) => ok && setShow(false))} className="mt-3 w-full h-10 rounded-full ra-gold-btn text-sm font-black" data-testid="install-banner-btn">
          Install
        </button>
      ) : steps ? (
        <IosSteps />
      ) : (
        <button onClick={() => setSteps(true)} className="mt-3 w-full h-10 rounded-full ra-gold-btn text-sm font-black">
          Show me how
        </button>
      )}
    </section>
  );
}
