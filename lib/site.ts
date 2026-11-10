/** Canonical site address (set NEXT_PUBLIC_SITE_URL when a custom domain goes live). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://rivalarcade.vercel.app').replace(/\/$/, '');
