import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ApiError } from './errors.js';

export const ROLES = [
  'PARENT',
  'CO_GUARDIAN',
  'SPECIALIST',
  'SUPERVISOR',
  'CONTENT_EDITOR',
  'AUDITOR',
  'ADMIN',
] as const;

export type RoleName = (typeof ROLES)[number];

export type PermissionName =
  | 'CHILD_READ_OWNED'
  | 'CHILD_WRITE_OWNED'
  | 'CHILD_DELETE_OWNED'
  | 'CHILD_READ_ASSIGNED'
  | 'CHILD_REVIEW_ASSIGNED'
  | 'CHILD_PLAN_ASSIGNED'
  | 'CHILD_ADMIN_ALL'
  | 'SPECIALIST_SUPERVISE'
  | 'CONTENT_EDIT'
  | 'CONTENT_APPROVE'
  | 'AUDIT_READ_SYSTEM'
  | 'ACCOUNT_ADMIN'
  | 'OPS_METRICS_READ';

const ROLE_PERMISSIONS: Record<RoleName, ReadonlySet<PermissionName>> = {
  PARENT: new Set(['CHILD_READ_OWNED', 'CHILD_WRITE_OWNED', 'CHILD_DELETE_OWNED']),
  CO_GUARDIAN: new Set(['CHILD_READ_OWNED', 'CHILD_WRITE_OWNED']),
  SPECIALIST: new Set(['CHILD_READ_ASSIGNED', 'CHILD_REVIEW_ASSIGNED', 'CHILD_PLAN_ASSIGNED']),
  SUPERVISOR: new Set(['CHILD_READ_ASSIGNED', 'CHILD_REVIEW_ASSIGNED', 'CHILD_PLAN_ASSIGNED', 'SPECIALIST_SUPERVISE']),
  CONTENT_EDITOR: new Set(['CONTENT_EDIT']),
  AUDITOR: new Set(['AUDIT_READ_SYSTEM', 'OPS_METRICS_READ']),
  ADMIN: new Set([
    'CONTENT_EDIT',
    'CONTENT_APPROVE',
    'AUDIT_READ_SYSTEM',
    'ACCOUNT_ADMIN',
    'OPS_METRICS_READ',
    'CHILD_ADMIN_ALL',
  ]),
};

export const SPECIALIST_ROLE_NAMES = [
  'SPECIALIST',
  'SLP_SPECIALIST',
  'SUPERVISOR',
  'THERAPIST',
  'TEACHER',
] as const;

const ROLE_ALIASES: Record<string, RoleName> = {
  CAREGIVER: 'CO_GUARDIAN',
  SLP_SPECIALIST: 'SPECIALIST',
  THERAPIST: 'SPECIALIST',
  TEACHER: 'SPECIALIST',
  CONTENT_ADMIN: 'CONTENT_EDITOR',
  SUPPORT_OPS: 'AUDITOR',
  SECURITY_AUDITOR: 'AUDITOR',
};

export function normalizeRole(role: string): RoleName | null {
  const canonical = ROLE_ALIASES[role] ?? role;
  return (ROLES as readonly string[]).includes(canonical) ? (canonical as RoleName) : null;
}

export function canRolePerform(role: string, permission: PermissionName): boolean {
  const canonical = normalizeRole(role);
  if (!canonical) return false;
  const perms = ROLE_PERMISSIONS[canonical];
  return Boolean(perms && perms.has(permission));
}

export function hashPassword(password: string): string {
  const salt = randomBytes(32).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const expectedBytes = Buffer.from(expected, 'hex');
  return expectedBytes.length === actual.length && timingSafeEqual(actual, expectedBytes);
}

export function issueToken(userId: string, secret: string, claims?: { role?: string; tokenVersion?: number }): string {
  const payload: Record<string, unknown> = { tv: claims?.tokenVersion ?? 0 };
  if (claims?.role) payload.role = claims.role;
  return jwt.sign(payload, secret, { algorithm: 'HS256', subject: userId, issuer: 'speakup-local', audience: 'speakup', expiresIn: '1h' });
}

export function issueAccessToken(userId: string, secret: string, claims?: { role?: string; tokenVersion?: number }): string {
  const payload: Record<string, unknown> = { tv: claims?.tokenVersion ?? 0 };
  if (claims?.role) payload.role = claims.role;
  return jwt.sign(payload, secret, { algorithm: 'HS256', subject: userId, issuer: 'speakup-local', audience: 'speakup', expiresIn: '15m' });
}

export function authenticate(header: string | undefined, secret: string): string {
  return authenticateClaims(header, secret).userId;
}

export function authenticateClaims(
  header: string | undefined,
  secret: string,
): { userId: string; role?: string; tokenVersion?: number } {
  if (!header?.startsWith('Bearer ')) throw new ApiError('UNAUTHENTICATED', 401);
  try {
    const decoded = jwt.verify(header.slice(7), secret, { algorithms: ['HS256'], issuer: 'speakup-local', audience: 'speakup' });
    if (typeof decoded === 'string') throw new Error('Invalid token');
    const userId = z.string().uuid().parse(decoded.sub);
    const role = typeof decoded.role === 'string' ? decoded.role : undefined;
    const tokenVersion =
      typeof decoded.tv === 'number' && Number.isInteger(decoded.tv) && decoded.tv >= 0
        ? decoded.tv
        : undefined;
    return { userId, role, tokenVersion };
  } catch {
    throw new ApiError('UNAUTHENTICATED', 401);
  }
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateOpaqueToken(bytes = 32): { token: string; tokenHash: string } {
  const token = randomBytes(bytes).toString('base64url');
  return { token, tokenHash: hashOpaqueToken(token) };
}

export function generateInviteOrResetCode(): { code: string; codeHash: string } {
  // 10-character readable uppercase alphanumeric code (excluding ambiguous 0/O/1/I)
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const raw = randomBytes(10);
  let code = '';
  for (let i = 0; i < 10; i++) {
    code += alphabet[raw[i]! % alphabet.length];
  }
  const formatted = `${code.slice(0, 5)}-${code.slice(5)}`;
  return { code: formatted, codeHash: hashOpaqueToken(formatted) };
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function computeTotpCode(secretBase32: string, timestampMs = Date.now(), stepSeconds = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  const otp = binary % 1_000_000;
  return String(otp).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  timestampMs = Date.now(),
  windowSteps = 1,
  stepSeconds = 30,
): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const codeBytes = Buffer.from(code, 'utf8');
  let matched = false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpCode(secretBase32, timestampMs + delta * stepSeconds * 1000, stepSeconds);
    const candidateBytes = Buffer.from(candidate, 'utf8');
    if (candidateBytes.length === codeBytes.length && timingSafeEqual(candidateBytes, codeBytes)) {
      matched = true;
    }
  }
  return matched;
}

export function encryptTotpSecret(secretBase32: string, masterKey: string): string {
  const key = createHash('sha256').update(masterKey, 'utf8').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(stored: string, masterKey: string): string {
  const parts = stored.split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted TOTP secret');
  const [ivHex, tagHex, encHex] = parts;
  if (
    !ivHex ||
    !tagHex ||
    !encHex ||
    !/^[0-9a-f]{24}$/i.test(ivHex) ||
    !/^[0-9a-f]{32}$/i.test(tagHex) ||
    encHex.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(encHex)
  ) {
    throw new Error('Invalid encrypted TOTP secret');
  }
  const key = createHash('sha256').update(masterKey, 'utf8').digest();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

export class LoginRateLimiter {
  private readonly buckets = new Map<string, { failures: number; windowResetAt: number; lockedUntil: number }>();
  private readonly quotaWindows = new Map<string, number[]>();

  constructor(
    private readonly maxFailures = 5,
    private readonly windowMs = 15 * 60 * 1000,
    private readonly lockDurationMs = 15 * 60 * 1000,
  ) {}

  private key(email: string, ip: string): string {
    return hashOpaqueToken(`${email.trim().toLowerCase()}|${ip.trim()}`);
  }

  consumeQuota(
    emailOrBucket: string,
    ip: string | undefined = '127.0.0.1',
    maxRequests = 20,
    windowMs = 60_000,
    now = Date.now(),
  ): void {
    const k = this.key(emailOrBucket, ip ?? '127.0.0.1');
    const cutoff = now - windowMs;
    const existing = this.quotaWindows.get(k);
    const active = existing ? existing.filter(ts => ts > cutoff) : [];
    if (active.length >= maxRequests) {
      this.quotaWindows.set(k, active);
      throw new ApiError('RATE_LIMITED', 429, 'Too many requests, try again later');
    }
    if (!existing && this.quotaWindows.size >= 10_000) {
      for (const [oldKey, timestamps] of this.quotaWindows.entries()) {
        if (timestamps.every(ts => ts <= cutoff)) {
          this.quotaWindows.delete(oldKey);
        }
      }
      if (this.quotaWindows.size >= 10_000) {
        for (const [oldKey, timestamps] of this.quotaWindows.entries()) {
          const activeCount = timestamps.filter(ts => ts > cutoff).length;
          if (activeCount < maxRequests) {
            this.quotaWindows.delete(oldKey);
            if (this.quotaWindows.size < 10_000) break;
          }
        }
      }
      if (this.quotaWindows.size >= 10_000) {
        throw new ApiError('RATE_LIMITED', 429, 'Too many requests, try again later');
      }
    }
    active.push(now);
    this.quotaWindows.set(k, active);
  }

  check(email: string, ip = '127.0.0.1', now = Date.now()): void {
    const k = this.key(email, ip);
    const entry = this.buckets.get(k);
    if (!entry) return;
    if (entry.lockedUntil > now) {
      throw new ApiError('RATE_LIMITED', 429);
    }
    if (entry.windowResetAt <= now) {
      this.buckets.delete(k);
    }
  }

  recordFailure(email: string, ip = '127.0.0.1', now = Date.now()): void {
    const k = this.key(email, ip);
    const current = this.buckets.get(k);
    if (current && current.lockedUntil > now) {
      return;
    }
    if (!current || current.windowResetAt <= now) {
      if (!current && this.buckets.size >= 10_000) {
        for (const [oldKey, bucket] of this.buckets.entries()) {
          if (bucket.lockedUntil <= now && bucket.windowResetAt <= now) {
            this.buckets.delete(oldKey);
          }
        }
        if (this.buckets.size >= 10_000) {
          for (const [oldKey, bucket] of this.buckets.entries()) {
            if (bucket.lockedUntil <= now) {
              this.buckets.delete(oldKey);
              if (this.buckets.size < 10_000) break;
            }
          }
        }
        if (this.buckets.size >= 10_000) {
          throw new ApiError('RATE_LIMITED', 429);
        }
      }
      this.buckets.set(k, { failures: 1, windowResetAt: now + this.windowMs, lockedUntil: 0 });
      return;
    }
    current.failures += 1;
    if (current.failures >= this.maxFailures) {
      current.lockedUntil = now + this.lockDurationMs;
    }
  }

  recordSuccess(email: string, ip = '127.0.0.1'): void {
    this.buckets.delete(this.key(email, ip));
  }
}

