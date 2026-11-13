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
  // Genkit (and its OpenTelemetry tracing) runs as plain Node modules on the server.
  serverExternalPackages: ['genkit', '@genkit-ai/googleai', '@genkit-ai/core', '@opentelemetry/sdk-node'],
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://www.google.com https://*.firebaseapp.com",
      "frame-src https://*.firebaseapp.com https://www.google.com https://www.recaptcha.net https://accounts.google.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self' https://checkout.stripe.com",
      "frame-ancestors 'none'",
    ].join('; ');
    return [
      {
        // Not on /__/… — those are Firebase's own sign-in pages, proxied below, with their own rules.
        source: '/((?!__/).*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self)' },
        ],
      },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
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
