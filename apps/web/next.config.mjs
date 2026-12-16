import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../.env');

/**
 * @param {string | undefined} raw
 * @returns {Record<string, string>}
 */
export function parseDotEnvText(raw) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cleaned = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = cleaned.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = cleaned.slice(0, eqIdx).trim();
    let val = cleaned.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

/**
 * @param {string} [envFilePath]
 * @param {Record<string, string | undefined>} [targetEnv]
 * @returns {Record<string, string | undefined>}
 */
export function loadMissingRootEnv(envFilePath = rootEnvPath, targetEnv = process.env) {
  if (!fs.existsSync(envFilePath)) return targetEnv;
  const parsed = parseDotEnvText(fs.readFileSync(envFilePath, 'utf8'));
  for (const [key, val] of Object.entries(parsed)) {
    if (targetEnv[key] === undefined || targetEnv[key] === '') {
      targetEnv[key] = val;
    }
  }
  return targetEnv;
}

export function resolveConfiguredApiOrigin(rawApiUrl) {
  const candidate = String(rawApiUrl ?? '').trim();
  if (!candidate || candidate.startsWith('/')) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildWebCspValue(rawApiUrl = process.env.NEXT_PUBLIC_API_URL) {
  const extraOrigin = resolveConfiguredApiOrigin(rawApiUrl);
  const mediaImgOrigins = ['http://localhost:4000', 'http://127.0.0.1:4000'];
  const connectOrigins = [
    'http://localhost:4000',
    'http://127.0.0.1:4000',
    'http://localhost:3117',
    'http://127.0.0.1:3117',
  ];
  if (extraOrigin && !mediaImgOrigins.includes(extraOrigin)) {
    mediaImgOrigins.push(extraOrigin);
  }
  if (extraOrigin && !connectOrigins.includes(extraOrigin)) {
    connectOrigins.push(extraOrigin);
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${mediaImgOrigins.join(' ')}`,
    `media-src 'self' data: blob: ${mediaImgOrigins.join(' ')}`,
    "font-src 'self' data:",
    `connect-src 'self' ${connectOrigins.join(' ')}`,
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

loadMissingRootEnv();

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
            value: buildWebCspValue(),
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
