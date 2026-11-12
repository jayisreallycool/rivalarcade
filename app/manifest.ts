import type { MetadataRoute } from 'next';

/** Installed to the Home Screen, RivalArcade runs full screen in portrait with no browser UI. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'RivalArcade',
    short_name: 'RivalArcade',
    scope: '/',
    categories: ['games', 'entertainment'],
    description: 'Competitive skill games: RivalRank, cups, Rival Coins and collectible cosmetics.',
    start_url: '/',
    display: 'fullscreen',
    display_override: ['fullscreen', 'standalone'],
    orientation: 'portrait',
    background_color: '#07070a',
    theme_color: '#07070a',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Play', url: '/', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Results', url: '/?open=results', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Friends', url: '/?open=friends', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
