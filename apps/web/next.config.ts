import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Opening the dev site from another device (a phone on the same Wi-Fi): set DEV_LAN_HOST to this computer's address,
  // for example DEV_LAN_HOST=192.168.1.20. Development only; nothing is allowed unless the variable is set.
  allowedDevOrigins: (process.env.DEV_LAN_HOST ?? '').split(',').map((h) => h.trim()).filter(Boolean),
  async headers() {
    return [
      {
        // Browser protections for every page: no framing (clickjacking), no MIME sniffing, no leaking the full URL,
        // no camera/microphone/location, HTTPS only once seen over HTTPS. The CSP here only covers framing, base URL,
        // form targets and plugins; a script-src policy needs per-request nonces and is a separate piece of work.
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        ],
      },
      {
        // The staff area is never cached by the browser or a proxy, and never indexed.
        source: '/admin/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
    ];
  },
  partialPrefetching: true,
  async rewrites() {
    // Uploaded photos live in the API; passing /uploads/* through keeps their addresses on the site's own domain.
    const api = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
    return [{ source: '/uploads/:path*', destination: `${api}/uploads/:path*` }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
