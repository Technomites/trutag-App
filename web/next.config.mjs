/** @type {import('next').NextConfig} */
const API = process.env.API_URL || 'http://localhost:4200';
export default {
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    const security = [
      { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      // No script-src here (Next injects inline scripts); these directives block clickjacking, <base> hijacking,
      // plugins and forms posting off-site without affecting the app.
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    ];
    return [
      { source: '/:path*', headers: security },
      { source: '/(console|dashboard)/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
  // The browser calls these paths on the Next server, which forwards them to the Node API. Same origin: no CORS.
  async rewrites() {
    return [
      { source: '/console/api/:path*', destination: `${API}/console/api/:path*` },
      { source: '/api/:path*', destination: `${API}/api/:path*` },
      { source: '/public/api/:path*', destination: `${API}/public/api/:path*` },
    ];
  },
};
