import type {Metadata, Viewport} from 'next';
import '@fontsource/lilita-one/400.css';
import '@fontsource-variable/nunito';
import './globals.css';
import { headers } from 'next/headers';
import { gaTagIds, DEFAULT_MEASUREMENT_ID } from '@/lib/server/ga';
import TagHealth from '@/components/TagHealth';
import { engine } from '@/lib/server/backend';

/** Google tag ID to install (GA4 first, else Ads), never slowing the page by more than ~300 ms. */
async function tagIds(): Promise<string[]> {
  try {
    let store = null;
    try {
      store = engine().store;
    } catch {
      store = null;
    }
    const t = await Promise.race([gaTagIds(store), gaTagIds(null).then((v) => new Promise<typeof v>((r) => setTimeout(() => r(v), 300)))]);
    // GA must always fire with the site's own measurement ID. The stored console settings can
    // resolve to a blank GA ID (an empty value saved there reads as "off"), which used to leave
    // every page with no GA tag at all — fall back to the built-in default instead.
    return [t.ga || DEFAULT_MEASUREMENT_ID, t.ads].filter(Boolean);
  } catch {
    return [DEFAULT_MEASUREMENT_ID];
  }
}
import { SITE_URL } from '@/lib/site';
import Insights from '@/components/insights/Insights';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'RivalArcade — Competitive Skill Games', template: '%s · RivalArcade' },
  description: 'Free competitive skill games on your phone: 1v1 duels, live arenas and cups, a RivalRank ladder, Rival Coins and collectible cosmetics. No pay-to-win.',
  alternates: { canonical: '/' },
  openGraph: {
    title: 'RivalArcade — Competitive Skill Games',
    description: '1v1 duels, cups and the RivalRank ladder. Earn Rival Coins and collect Mythic cosmetics. No pay-to-win.',
    type: 'website',
    url: SITE_URL,
    siteName: 'RivalArcade',
    images: [{ url: '/icon-512.png', width: 512, height: 512, alt: 'RivalArcade' }],
  },
  applicationName: 'RivalArcade',
  verification: { google: 'zGEHQI-uhin2egMbTfyFD6MHNAzXX-kVKPPhzfqet1Y' },
  appleWebApp: { capable: true, title: 'RivalArcade', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icon.svg', apple: '/apple-icon.png' },
  other: { 'mobile-web-app-capable': 'yes' },
  twitter: {
    card: 'summary_large_image',
    title: 'RivalArcade - Competitive Skill Gaming',
    description: 'Play competitive arcade games with your own custom avatar.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#07070a',
  // Draw under the notch / home indicator; layouts pad with env(safe-area-inset-*).
  viewportFit: 'cover',
};

export default async function RootLayout({children}: {children: React.ReactNode}) {
  // Reading the request makes every page render per request, so each gets middleware.ts's
  // fresh CSP nonce (Next.js applies it to its own scripts).
  const h = await headers();
  const nonce = h.get('x-nonce') ?? undefined;
  // The Google tag, exactly as Google issues it (gtm.js, no config lines: the container sets
  // itself up). One Google tag per page: GA4 G-546HXFX1TY (link Google Ads as a destination of it
  // in Google's tag settings). Not on the admin console.
  const tag = h.get('x-ra-admin') ? '' : ((await tagIds())[0] ?? '');
  return (
    <html lang="en" className="dark bg-[#07070a] text-slate-100 antialiased selection:bg-cyan-500 selection:text-black">
      <head>
        {tag && (
          <>
            <link rel="preconnect" href="https://www.googletagmanager.com" />
            <script nonce={nonce} async src={`https://www.googletagmanager.com/gtm.js?id=${tag}`} />
            <script
              nonce={nonce}
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer = window.dataLayer || [];\nfunction gtag(){dataLayer.push(arguments);}\ngtag('js', new Date());`,
              }}
            />
          </>
        )}
      </head>
      <body suppressHydrationWarning className="min-h-screen bg-[#07070a] overflow-x-hidden font-sans">
        <script
          nonce={nonce}
          type="application/ld+json"
          // Structured data for search engines (public facts only).
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebApplication',
              name: 'RivalArcade',
              url: SITE_URL,
              applicationCategory: 'GameApplication',
              operatingSystem: 'Web, iOS, Android',
              offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
              description: 'Free competitive skill games with 1v1 duels, cups, a ranked ladder and collectible cosmetics.',
            }),
          }}
        />
        {children}
        {tag && <TagHealth id={tag} />}
        <Insights vercel={!!process.env.VERCEL} />
      </body>
    </html>
  );
}
