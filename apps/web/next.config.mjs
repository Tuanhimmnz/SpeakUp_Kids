/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@speakup/contracts'],
  poweredByHeader: false,
  images: {
    unoptimized: true,
    dangerouslyAllowSVG: false,
    remotePatterns: [],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), geolocation=(), payment=(), usb=(), microphone=(self)',
          },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http://localhost:4000 http://127.0.0.1:4000; media-src 'self' data: blob: http://localhost:4000 http://127.0.0.1:4000; font-src 'self' data:; connect-src 'self' http://localhost:4000 http://127.0.0.1:4000 http://localhost:3117 http://127.0.0.1:3117; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
      {
        source: '/:path*.svg',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
};

export default nextConfig;

