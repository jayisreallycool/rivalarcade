'use client';

import { userStore } from '@/lib/user-store';
import { track } from './insights';

/**
 * Device push notifications (Web Push). Works in Chrome/Edge/Firefox/Android and Safari on Mac;
 * on iPhone/iPad only once RivalArcade is added to the Home Screen (iOS 16.4+).
 */
export type PushState = 'unsupported' | 'install-first' | 'not-configured' | 'blocked' | 'off' | 'on';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
const standalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true);

function keyBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

let status: { configured: boolean; publicKey: string } | null = null;
async function serverStatus() {
  return (status ??= await userStore.social<{ configured: boolean; publicKey: string }>('pushStatus'));
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !standalone() ? 'install-first' : 'unsupported';
  const s = await serverStatus().catch(() => null);
  if (!s?.configured || !s.publicKey) return 'not-configured';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
}

/** Ask permission (must run from a tap), subscribe this device and register it with the server. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return isIos() && !standalone() ? 'install-first' : 'unsupported';
  const s = await serverStatus();
  if (!s.configured || !s.publicKey) return 'not-configured';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(s.publicKey) }));
  await userStore.social('pushSubscribe', { subscription: sub.toJSON() });
  track('push_enabled');
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const reg = supported() ? await navigator.serviceWorker.getRegistration('/') : undefined;
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await userStore.social('pushUnsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return 'off';
}

/** On app start: re-register an existing subscription (browsers rotate them) — never prompts. */
export async function syncPush() {
  try {
    if (!supported() || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await userStore.social('pushSubscribe', { subscription: sub.toJSON() });
  } catch {
    /* offline or signed out */
  }
}

export const PUSH_HELP: Record<PushState, string> = {
  unsupported: 'This browser can’t show notifications.',
  'install-first': 'On iPhone/iPad: tap Share → Add to Home Screen, open RivalArcade from there, then turn this on.',
  'not-configured': 'Device notifications aren’t set up on the server yet.',
  blocked: 'Notifications are blocked for this site — allow them in your browser or phone settings.',
  off: 'Get challenges, live-room invites, friend requests and 1v1 results even when the app is closed.',
  on: 'This device gets challenges, invites, friend requests and 1v1 results.',
};
