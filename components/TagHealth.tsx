'use client';

import { useEffect } from 'react';

/**
 * Once per browser session, ~8 s after the page loads: did Google's tag load here, and did any data
 * go out to Google Analytics? Reported to /api/tag-health so Admin → Analytics can show whether
 * tracking really works in visitors' browsers (ad blockers and all). No personal data is sent.
 */
export default function TagHealth({ id }: { id: string }) {
  useEffect(() => {
    const KEY = 'ra.taghealth.v1';
    try {
      if (sessionStorage.getItem(KEY)) return;
    } catch {
      /* private mode: report anyway */
    }
    const wait = process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1' ? 2500 : 8000;
    const t = setTimeout(() => {
      const names = performance.getEntriesByType('resource').map((e) => e.name);
      const w = window as unknown as { google_tag_manager?: Record<string, unknown>; google_tag_data?: unknown };
      const loaded = names.some((n) => n.includes('googletagmanager.com/gtm.js') || n.includes('googletagmanager.com/gtag/js')) && !!(w.google_tag_manager || w.google_tag_data);
      const sent = names.some((n) => /google-analytics\.com\/(g\/)?collect|analytics\.google\.com\/g\/collect|googletagmanager\.com\/(td|a)\?|google\.com\/(ccm|g)\/collect/.test(n));
      const page = document.querySelector('[data-testid=construction]') ? '/maintenance' : location.pathname;
      const body = JSON.stringify({ id, loaded, sent, page });
      try {
        sessionStorage.setItem(KEY, '1');
      } catch {
        /* ignore */
      }
      const blob = new Blob([body], { type: 'application/json' });
      if (!navigator.sendBeacon?.('/api/tag-health', blob)) void fetch('/api/tag-health', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
    }, wait);
    return () => clearTimeout(t);
  }, [id]);
  return null;
}
