'use client';

/**
 * Google Analytics 4 events from the app. The gtag snippet is added by app/layout.tsx when a
 * measurement ID is configured (env GA_MEASUREMENT_ID or Admin → Analytics); without it these
 * calls do nothing. Never send personal data: the player id is the opaque account uid.
 */
type Gtag = (...args: unknown[]) => void;
const gtag = (): Gtag | null => (typeof window !== 'undefined' ? ((window as unknown as { gtag?: Gtag }).gtag ?? null) : null);

export function track(event: string, params: Record<string, unknown> = {}) {
  try {
    gtag()?.('event', event, params);
  } catch {
    /* analytics must never break the app */
  }
}

let lastPage = '';
/** Virtual page view for in-app screens (the app is one page with tabs). */
export function trackPage(path: string, title?: string) {
  if (path === lastPage) return;
  lastPage = path;
  track('page_view', { page_path: path, page_location: `${location.origin}${path}`, page_title: title ?? `RivalArcade · ${path.replace(/^\//, '') || 'home'}` });
}

let lastUser: string | null | undefined;
export function setAnalyticsUser(uid: string | null) {
  if (uid === lastUser) return;
  const first = lastUser === undefined;
  lastUser = uid;
  try {
    gtag()?.('set', { user_id: uid ?? undefined });
    if (uid && !first) track('login');
  } catch {
    /* ignore */
  }
}
