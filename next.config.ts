import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Tells the browser bundle whether this deployment's server can sign players in (a yes/no flag
  // only — the service-account key itself never leaves the server).
  env: {
    NEXT_PUBLIC_RA_SERVER_READY: process.env.FIREBASE_SERVICE_ACCOUNT ? '1' : '0',
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Allow access to remote image placeholder.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
    ],
  },
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    // Pages get a strict, per-request nonce CSP from middleware.ts. Everything else (API JSON,
    // images, files) gets a lock-down policy: nothing in it may run or be framed.
    const lockdown = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    const common = [
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self), usb=(), serial=()' },
      // Keeps other sites' windows from scripting ours; popups stay allowed for Google sign-in.
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
      { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
    ];
    return [
      // Not on /__/… — those are Firebase's own sign-in pages, proxied below, with their own rules.
      { source: '/((?!__/).*)', headers: common },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }, { key: 'Content-Security-Policy', value: lockdown }] },
      { source: '/items/:path*', headers: [{ key: 'Content-Security-Policy', value: lockdown }] },
      // Admin console: never indexed, cached or embedded.
      { source: '/admin', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Cache-Control', value: 'no-store' }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    ];
  },
  // Firebase's sign-in pages, served from this site's own address (see SAME_SITE_AUTH_HOSTS).
  async rewrites() {
    const fb = `https://${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'rivalarcadedev'}.firebaseapp.com`;
    return [
      { source: '/__/auth/:path*', destination: `${fb}/__/auth/:path*` },
      { source: '/__/firebase/:path*', destination: `${fb}/__/firebase/:path*` },
    ];
  },
  transpilePackages: ['motion'],
  webpack: (config, {dev}) => {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
