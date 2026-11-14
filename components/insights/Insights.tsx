'use client';

import { useEffect } from 'react';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { startInsights } from '@/lib/client/insights';
import { captureRef } from '@/lib/client/referral';

/**
 * Vercel Web Analytics (page views, countries, devices) + Speed Insights (real-phone load
 * times), and the app's own event/crash reporting (Admin → Insights). The Vercel scripts only
 * load on Vercel deployments; local and test builds skip them.
 */
export default function Insights({ vercel }: { vercel: boolean }) {
  useEffect(() => {
    captureRef();
    startInsights();
  }, []);
  if (!vercel) return null;
  return (
    <>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
