import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ApiError } from './errors.js';
import {
  MailService,
  type MailTransport,
  type OtpMailPurpose,
  type SafeMailLogEntry,
  hashEmail,
  maskEmail,
} from './mail-service.js';
import {
  decryptTotpSecret,
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  issueAccessToken,
  verifyPassword,
  verifyTotpCode,
} from './security.js';

const OTP_TTL_SECONDS = 300;
const OTP_COOLDOWN_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_HOURLY_LIMIT = 5;
const OTP_DEFAULT_IP_HOURLY_LIMIT = 300;
const ACCOUNT_LOCK_MAX_FAILURES = 5;
const ACCOUNT_LOCK_DURATION_MS = 15 * 60_000;
export const DEFAULT_DEVICE_LABEL = 'Trình duyệt web';
export const PLACEHOLDER_OTP_HMAC_SECRET = 'GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES';

function isDefaultGenericDeviceLabel(label: string): boolean {
  return label === DEFAULT_DEVICE_LABEL || label === 'Browser/Device';
}

export function resolveOtpHmacSecret(params: {
  explicitSecret?: string;
  envSecret?: string;
  jwtSecret: string;
  appEnv?: string;
}): string {
  if (typeof params.explicitSecret === 'string' && params.explicitSecret.length > 0) {
    return params.explicitSecret;
  }
  const trimmedEnv = params.envSecret?.trim() ?? '';
  const envLower = (params.appEnv ?? '').trim().toLowerCase();
  const isStrictProd = envLower === 'production' || envLower === 'demo';
  const isWeakOrPlaceholder =
    !trimmedEnv || trimmedEnv === PLACEHOLDER_OTP_HMAC_SECRET || trimmedEnv.length < 32;
  if (isStrictProd) {
    if (isWeakOrPlaceholder) {
      throw new Error(
        'OTP_HMAC_SECRET phải có độ dài tối thiểu 32 ký tự và khác giá trị mẫu trên môi trường production/demo.',
      );
    }
    return trimmedEnv;
  }
  if (isWeakOrPlaceholder) {
    return createHmac('sha256', params.jwtSecret).update('speakup-otp-hmac-v1').digest('hex');
  }
  return trimmedEnv;
}

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '1234567890ab',
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'qwerty123',
  'qwertyuiop',
  'qwerty1234',
  'qwertyuiop12',
  'iloveyou1',
  'iloveyou123',
  'iloveyou1234',
  'admin123',
  'admin1234',
  'admin@123',
  'admin1234567',
  'speakup123',
  'speakup12345',
  'speakupkids1',
  'letmein123',
  'welcome123',
  'welcome12345',
  'abc12345',
  'abc123456',
  '11111111a',
  'aaaaaaa1',
  'aaaaaaaa1',
  'matkhau123',
  'matkhau12345',
  'vietnam123',
]);

export interface PasswordStrengthResult {
  valid: boolean;
  code: 'OK' | 'TOO_SHORT' | 'TOO_LONG' | 'MISSING_LETTER' | 'MISSING_DIGIT' | 'COMMON_PASSWORD';
  message: string;
  score: number;
}

export function checkPasswordStrength(password: string): PasswordStrengthResult {
  if (typeof password !== 'string' || password.length < 12) {
    return {
      valid: false,
      code: 'TOO_SHORT',
      message: 'Mật khẩu phải có ít nhất 12 ký tự.',
      score: 0,
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      code: 'TOO_LONG',
      message: 'Mật khẩu không được vượt quá 128 ký tự.',
      score: 0,
    };
  }
  if (!/\p{L}|[A-Za-z]/u.test(password)) {
    return {
      valid: false,
      code: 'MISSING_LETTER',
      message: 'Mật khẩu phải chứa ít nhất 1 chữ cái.',
      score: 1,
    };
  }
  if (!/\d/.test(password)) {
    return {
      valid: false,
      code: 'MISSING_DIGIT',
      message: 'Mật khẩu phải chứa ít nhất 1 chữ số.',
      score: 1,
    };
  }
  const normalized = password.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(normalized) || /^(.)\1{6,}\d+$/.test(normalized)) {
    return {
      valid: false,
      code: 'COMMON_PASSWORD',
      message: 'Mật khẩu này quá phổ biến và dễ đoán, vui lòng chọn mật khẩu khác.',
      score: 1,
    };
  }

  let score = 3;
  if (/[^A-Za-z0-9\s]/.test(password) && /[A-Z]/.test(password) && /[a-z]/.test(password)) {
    score += 1;
  }
  return {
    valid: true,
    code: 'OK',
    message: 'Mật khẩu hợp lệ.',
    score,
  };
}

export function validatePasswordStrength(password: string): PasswordStrengthResult {
  const result = checkPasswordStrength(password);
  if (!result.valid) {
    throw new ApiError('WEAK_PASSWORD', 400, result.message);
  }
  return result;
}

function generateOtpCode(): string {
  return randomInt(100000, 1000000).toString();
}

export function computeOtpHmac(
  otpHmacSecret: string,
  salt: string,
  purpose: string,
  emailHash: string,
  code: string,
): string {
  return createHmac('sha256', otpHmacSecret)
    .update(salt + ':' + purpose + ':' + emailHash + ':' + code)
    .digest('hex');
}

function verifyOtpHmac(
  otpHmacSecret: string,
  salt: string,
  purpose: string,
  emailHash: string,
  code: string,
  expectedHmacHex: string,
): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const actualHex = computeOtpHmac(otpHmacSecret, salt, purpose, emailHash, code);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedHmacHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export interface SafeAuthLogEntry {
  event: string;
  purpose?: string;
  recipientMasked?: string;
  userId?: string;
  status: string;
  errorCode?: string | null;
}

export interface EmailDeliveryLogFilter {
  status?: string;
  purpose?: string;
  from?: string | Date;
  to?: string | Date;
  limit?: number;
  cursor?: string;
}

export const MAX_CONSUMED_MFA_TOKENS = 10_000;
export const AUTH_COMPACTION_MIN_INTERVAL_MS = 15 * 60_000;
export const AUTH_COMPACTION_BATCH_LIMIT = 500;
export const OTP_CHALLENGE_RETENTION_DAYS = 7;
export const REFRESH_SESSION_RETENTION_DAYS = 30;
export const EMAIL_DELIVERY_LOG_RETENTION_DAYS = 90;

const DAY_MS = 24 * 60 * 60_000;

export interface AuthCompactionResult {
  skippedByThrottle: boolean;
  prunedOtpChallenges: number;
  prunedRefreshSessions: number;
  prunedEmailDeliveryLogs: number;
  checkedAt: string;
}

export interface OtpAuthServiceOptions {
  db: PrismaClient;
  mailService?: MailService;
  transport?: MailTransport;
  jwtSecret?: string;
  otpHmacSecret?: string;
  otpTtlSeconds?: number;
  cooldownSeconds?: number;
  maxAttempts?: number;
  hourlyLimit?: number;
  ipHourlyLimit?: number;
  maxConsumedMfaTokens?: number;
  now?: () => Date;
  logger?: (entry: SafeAuthLogEntry | SafeMailLogEntry) => void;
}

const ALLOWED_EMAIL_LOG_ROLES = new Set(['ADMIN', 'SECURITY_AUDITOR', 'AUDITOR']);

export class OtpAuthService {
  readonly db: PrismaClient;
  readonly mailService: MailService;
  readonly jwtSecret: string;
  readonly otpHmacSecret: string;
  readonly otpTtlSeconds: number;
  readonly cooldownSeconds: number;
  readonly maxAttempts: number;
  readonly hourlyLimit: number;
  readonly ipHourlyLimit: number;
  readonly maxConsumedMfaTokens: number;
  private nowFn: () => Date;
  private readonly loggerFn?: (entry: SafeAuthLogEntry | SafeMailLogEntry) => void;
  private readonly capturedAuthLogs: Array<SafeAuthLogEntry | SafeMailLogEntry> = [];
  private readonly dummyPasswordHash = hashPassword('dummy-anti-enumeration-password-99');
  private readonly ipBuckets = new Map<string, number[]>();
  private readonly consumedMfaTokens = new Map<string, number>();
  private readonly mfaUserLocks = new Map<string, Promise<void>>();
  private lastCompactionAtMs: number | null = null;
  private activeCompactionPromise: Promise<AuthCompactionResult> | null = null;

  constructor(options: OtpAuthServiceOptions) {
    this.db = options.db;
    this.nowFn = options.now ?? (() => new Date());
    this.loggerFn = options.logger;
    this.jwtSecret =
      options.jwtSecret ??
      process.env.JWT_SECRET ??
      'speakup-default-jwt-secret-key-at-least-32-bytes';
    this.otpHmacSecret = resolveOtpHmacSecret({
      explicitSecret: options.otpHmacSecret,
      envSecret: process.env.OTP_HMAC_SECRET,
      jwtSecret: this.jwtSecret,
      appEnv: process.env.APP_ENV,
    });
    this.otpTtlSeconds = Math.max(30, Number(options.otpTtlSeconds ?? process.env.OTP_TTL_SECONDS ?? OTP_TTL_SECONDS));
    this.cooldownSeconds = Math.max(1, options.cooldownSeconds ?? OTP_COOLDOWN_SECONDS);
    this.maxAttempts = Math.max(1, options.maxAttempts ?? OTP_MAX_ATTEMPTS);
    this.hourlyLimit = Math.max(1, options.hourlyLimit ?? OTP_HOURLY_LIMIT);
    const rawEnvIpLimit = Number(process.env.OTP_IP_HOURLY_LIMIT);
    const defaultIpLimit =
      Number.isFinite(rawEnvIpLimit) && rawEnvIpLimit >= 1
        ? Math.trunc(rawEnvIpLimit)
        : OTP_DEFAULT_IP_HOURLY_LIMIT;
    this.ipHourlyLimit = Math.max(1, options.ipHourlyLimit ?? defaultIpLimit);
    this.maxConsumedMfaTokens = Math.max(
      1,
      Math.trunc(options.maxConsumedMfaTokens ?? MAX_CONSUMED_MFA_TOKENS),
    );

    this.mailService =
      options.mailService ??
      new MailService({
        db: this.db,
        transport: options.transport,
        now: () => this.nowFn(),
        logger: entry => {
          if (this.capturedAuthLogs.length >= 1_000) {
            this.capturedAuthLogs.shift();
          }
          this.capturedAuthLogs.push(entry);
          if (this.loggerFn) this.loggerFn(entry);
        },
      });
  }

  setClock(now: () => Date): void {
    this.nowFn = now;
    this.mailService.setClock(now);
  }

  getLogs(): Array<SafeAuthLogEntry | SafeMailLogEntry> {
    return [...this.capturedAuthLogs];
  }

  getConsumedMfaTokenCount(): number {
    return this.consumedMfaTokens.size;
  }

  async pruneExpiredAuthArtifacts(options?: {
    force?: boolean;
    now?: Date;
    batchLimit?: number;
    minIntervalMs?: number;
  }): Promise<AuthCompactionResult> {
    if (this.activeCompactionPromise) {
      return this.activeCompactionPromise;
    }

    const effectiveNow = options?.now ?? this.nowFn();
    const nowMs = effectiveNow.getTime();
    const minIntervalMs = Math.max(
      0,
      Math.trunc(options?.minIntervalMs ?? AUTH_COMPACTION_MIN_INTERVAL_MS),
    );

    if (
      !options?.force &&
      this.lastCompactionAtMs !== null &&
      nowMs - this.lastCompactionAtMs < minIntervalMs
    ) {
      return {
        skippedByThrottle: true,
        prunedOtpChallenges: 0,
        prunedRefreshSessions: 0,
        prunedEmailDeliveryLogs: 0,
        checkedAt: effectiveNow.toISOString(),
      };
    }

    this.lastCompactionAtMs = nowMs;
    const cap = Math.min(
      AUTH_COMPACTION_BATCH_LIMIT,
      Math.max(1, Math.trunc(options?.batchLimit ?? AUTH_COMPACTION_BATCH_LIMIT)),
    );
    this.sweepExpiredConsumedMfaTokens(Math.floor(nowMs / 1000));

    const otpCutoff = new Date(nowMs - OTP_CHALLENGE_RETENTION_DAYS * DAY_MS);
    const sessionCutoff = new Date(nowMs - REFRESH_SESSION_RETENTION_DAYS * DAY_MS);
    const emailLogCutoff = new Date(nowMs - EMAIL_DELIVERY_LOG_RETENTION_DAYS * DAY_MS);

    const deleteBoundedBatch = async (
      delegate: unknown,
      where: Record<string, unknown>,
    ): Promise<number> => {
      if (!delegate || typeof delegate !== 'object') return 0;
      const model = delegate as {
        findMany?: (args: Record<string, unknown>) => Promise<Array<{ id?: unknown }>>;
        deleteMany?: (args: Record<string, unknown>) => Promise<{ count?: number }>;
      };
      if (typeof model.deleteMany !== 'function') return 0;
      if (typeof model.findMany === 'function') {
        const candidates = await model.findMany({
          where,
          orderBy: { createdAt: 'asc' },
          take: cap,
          select: { id: true },
        });
        const ids = candidates
          .map(row => (typeof row?.id === 'string' ? row.id : ''))
          .filter(Boolean);
        if (ids.length === 0) return 0;
        const deleted = await model.deleteMany({
          where: { id: { in: ids } },
        });
        return Number(deleted?.count ?? ids.length);
      }
      const deleted = await model.deleteMany({ where });
      return Number(deleted?.count ?? 0);
    };

    const run = (async (): Promise<AuthCompactionResult> => {
      const dbAny = this.db as unknown as Record<string, unknown> | null | undefined;
      const prunedOtpChallenges = await deleteBoundedBatch(dbAny?.otpChallenge, {
        OR: [
          { expiresAt: { lte: otpCutoff } },
          { consumedAt: { not: null, lte: otpCutoff } },
          { supersededAt: { not: null, lte: otpCutoff } },
        ],
      });
      const prunedRefreshSessions = await deleteBoundedBatch(dbAny?.refreshSession, {
        OR: [
          { expiresAt: { lte: sessionCutoff } },
          { revokedAt: { not: null, lte: sessionCutoff } },
        ],
      });
      const prunedEmailDeliveryLogs = await deleteBoundedBatch(dbAny?.emailDeliveryLog, {
        createdAt: { lte: emailLogCutoff },
      });
      return {
        skippedByThrottle: false,
        prunedOtpChallenges,
        prunedRefreshSessions,
        prunedEmailDeliveryLogs,
        checkedAt: effectiveNow.toISOString(),
      };
    })();

    this.activeCompactionPromise = run;
    try {
      return await run;
    } finally {
      if (this.activeCompactionPromise === run) {
        this.activeCompactionPromise = null;
      }
    }
  }

  private sweepExpiredConsumedMfaTokens(nowSec: number): void {
    for (const [k, exp] of this.consumedMfaTokens.entries()) {
      if (exp <= nowSec) {
        this.consumedMfaTokens.delete(k);
      }
    }
  }

  private recordConsumedMfaToken(mfaTokenKey: string, expiresAtSec: number, nowSec: number): void {
    this.sweepExpiredConsumedMfaTokens(nowSec);
    if (this.consumedMfaTokens.has(mfaTokenKey)) {
      this.consumedMfaTokens.delete(mfaTokenKey);
    }
    while (this.consumedMfaTokens.size >= this.maxConsumedMfaTokens) {
      const oldestKey = this.consumedMfaTokens.keys().next().value;
      if (oldestKey === undefined) break;
      this.consumedMfaTokens.delete(oldestKey);
    }
    this.consumedMfaTokens.set(mfaTokenKey, expiresAtSec);
  }

  private emitAuthLog(entry: SafeAuthLogEntry): void {
    const safe: SafeAuthLogEntry = {
      event: entry.event,
      ...(entry.purpose ? { purpose: entry.purpose } : {}),
      ...(entry.recipientMasked ? { recipientMasked: entry.recipientMasked } : {}),
      ...(entry.userId ? { userId: entry.userId } : {}),
      status: entry.status,
      errorCode: entry.errorCode ?? null,
    };
    if (this.capturedAuthLogs.length >= 1_000) {
      this.capturedAuthLogs.shift();
    }
    this.capturedAuthLogs.push(safe);
    if (this.loggerFn) {
      this.loggerFn(safe);
    }
  }

  private checkIpRateLimit(ip: string): void {
    const nowMs = this.nowFn().getTime();
    const ipHash = hashEmail(ip || '127.0.0.1');
    const windowStart = nowMs - 3_600_000;
    const existing = this.ipBuckets.get(ipHash);
    const recent = (existing ?? []).filter(ts => ts > windowStart);
    if (recent.length >= this.ipHourlyLimit) {
      this.ipBuckets.set(ipHash, recent);
      this.emitAuthLog({
        event: 'auth.otp.rate_limited',
        status: 'REJECTED',
        errorCode: 'RATE_LIMITED',
      });
      throw new ApiError('RATE_LIMITED', 429);
    }
    if (!existing && this.ipBuckets.size >= 10_000) {
      for (const [oldIp, stamps] of this.ipBuckets.entries()) {
        if (stamps.every(ts => ts <= windowStart)) {
          this.ipBuckets.delete(oldIp);
        }
      }
      while (this.ipBuckets.size >= 10_000) {
        const oldestKey = this.ipBuckets.keys().next().value;
        if (oldestKey === undefined) break;
        this.ipBuckets.delete(oldestKey);
      }
    }
    recent.push(nowMs);
    this.ipBuckets.set(ipHash, recent);
  }

  private async withMfaUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.mfaUserLocks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>(resolveLock => {
      release = resolveLock;
    });
    const chain = prev.then(() => current, () => current);
    this.mfaUserLocks.set(userId, chain);
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.mfaUserLocks.get(userId) === chain) {
        this.mfaUserLocks.delete(userId);
      }
    }
  }

  private async runInTx<T>(fn: (tx: PrismaClient) => Promise<T>): Promise<T> {
    if (typeof (this.db as { $transaction?: unknown }).$transaction === 'function') {
      return this.db.$transaction(tx => fn(tx as unknown as PrismaClient));
    }
    return fn(this.db);
  }

  private async issueOtpChallenge(params: {
    email: string;
    purpose: OtpMailPurpose;
    userId?: string | null;
    ip?: string;
    deviceLabel?: string;
    targetEmail?: string | null;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const emailHash = hashEmail(normalizedEmail);
    const recipientMasked = maskEmail(normalizedEmail);
    const ipHash = params.ip ? hashEmail(params.ip) : null;

    this.checkIpRateLimit(params.ip ?? '127.0.0.1');

    const { challenge, otpCode, expiresAt, now } = await this.runInTx(async tx => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(4904, hashtext(${normalizedEmail}))::text`;
      }
      const txNow = this.nowFn();
      const oneHourAgo = new Date(txNow.getTime() - 3_600_000);
      const sentLastHour = await tx.otpChallenge.count({
        where: {
          emailHash,
          createdAt: { gt: oneHourAgo },
        },
      });
      if (sentLastHour >= this.hourlyLimit) {
        this.emitAuthLog({
          event: 'auth.otp.hourly_limit',
          purpose: params.purpose,
          recipientMasked,
          status: 'REJECTED',
          errorCode: 'OTP_HOURLY_LIMIT',
        });
        throw new ApiError('OTP_HOURLY_LIMIT', 429);
      }

      const cooldownCutoff = new Date(txNow.getTime() - this.cooldownSeconds * 1000);
      const recentSamePurpose = await tx.otpChallenge.findFirst({
        where: {
          emailHash,
          purpose: params.purpose,
          createdAt: { gt: cooldownCutoff },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (recentSamePurpose) {
        this.emitAuthLog({
          event: 'auth.otp.cooldown',
          purpose: params.purpose,
          recipientMasked,
          status: 'REJECTED',
          errorCode: 'OTP_COOLDOWN',
        });
        throw new ApiError('OTP_COOLDOWN', 429);
      }

      // Supersede all previous unconsumed challenges for the same (emailHash, purpose)
      await tx.otpChallenge.updateMany({
        where: {
          emailHash,
          purpose: params.purpose,
          consumedAt: null,
          supersededAt: null,
        },
        data: {
          supersededAt: txNow,
        },
      });

      const generatedOtpCode = generateOtpCode();
      const salt = randomBytes(16).toString('hex');
      const codeHmac = computeOtpHmac(this.otpHmacSecret, salt, params.purpose, emailHash, generatedOtpCode);
      const txExpiresAt = new Date(txNow.getTime() + this.otpTtlSeconds * 1000);

      const createdChallenge = await tx.otpChallenge.create({
        data: {
          userId: params.userId ?? null,
          emailHash,
          recipientMasked,
          purpose: params.purpose,
          codeHmac,
          salt,
          attempts: 0,
          maxAttempts: this.maxAttempts,
          expiresAt: txExpiresAt,
          ipHash,
          targetEmail: params.targetEmail ?? null,
          createdAt: txNow,
        },
      });

      return {
        challenge: createdChallenge,
        otpCode: generatedOtpCode,
        expiresAt: txExpiresAt,
        now: txNow,
      };
    });

    await this.mailService.sendOtpMail({
      to: normalizedEmail,
      purpose: params.purpose,
      otpCode,
      expiresAt,
      occurredAt: now,
      deviceLabel: params.deviceLabel,
      newEmailMasked: params.targetEmail ? maskEmail(params.targetEmail) : undefined,
    });

    this.emitAuthLog({
      event: 'auth.otp.issued',
      purpose: params.purpose,
      recipientMasked,
      userId: params.userId ?? undefined,
      status: 'ISSUED',
      errorCode: null,
    });

    return {
      challenge,
      expiresAt,
      recipientMasked,
    };
  }

  private async verifyOtpChallenge(params: {
    email: string;
    purpose: OtpMailPurpose;
    code: string;
    expectedUserId?: string;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const emailHash = hashEmail(normalizedEmail);
    const recipientMasked = maskEmail(normalizedEmail);
    const cleanedCode = String(params.code ?? '').trim();

    const outcome = await this.runInTx(async tx => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        const expectedUserId = params.expectedUserId ?? null;
        await tx.$queryRaw`
          SELECT id FROM "OtpChallenge"
          WHERE "emailHash" = ${emailHash}
            AND purpose = ${params.purpose}
            AND (${expectedUserId}::uuid IS NULL OR "userId" = ${expectedUserId}::uuid)
          ORDER BY "createdAt" DESC
          LIMIT 1
          FOR UPDATE
        `;
      }

      const now = this.nowFn();
      const latest = await tx.otpChallenge.findFirst({
        where: {
          emailHash,
          purpose: params.purpose,
          ...(params.expectedUserId ? { userId: params.expectedUserId } : {}),
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!latest) {
        this.emitAuthLog({
          event: 'auth.otp.verify',
          purpose: params.purpose,
          recipientMasked,
          status: 'FAILED',
          errorCode: 'OTP_INVALID',
        });
        throw new ApiError('OTP_INVALID', 401);
      }

      if (latest.supersededAt) {
        this.emitAuthLog({
          event: 'auth.otp.verify',
          purpose: params.purpose,
          recipientMasked,
          status: 'FAILED',
          errorCode: 'OTP_SUPERSEDED',
        });
        throw new ApiError('OTP_SUPERSEDED', 401);
      }

      if (latest.consumedAt) {
        this.emitAuthLog({
          event: 'auth.otp.verify',
          purpose: params.purpose,
          recipientMasked,
          status: 'FAILED',
          errorCode: 'OTP_ALREADY_USED',
        });
        throw new ApiError('OTP_ALREADY_USED', 409);
      }

      if (latest.attempts >= latest.maxAttempts) {
        this.emitAuthLog({
          event: 'auth.otp.verify',
          purpose: params.purpose,
          recipientMasked,
          status: 'LOCKED',
          errorCode: 'OTP_MAX_ATTEMPTS',
        });
        throw new ApiError('OTP_MAX_ATTEMPTS', 423);
      }

      if (latest.expiresAt.getTime() <= now.getTime()) {
        this.emitAuthLog({
          event: 'auth.otp.verify',
          purpose: params.purpose,
          recipientMasked,
          status: 'EXPIRED',
          errorCode: 'OTP_EXPIRED',
        });
        throw new ApiError('OTP_EXPIRED', 410);
      }

      const valid = verifyOtpHmac(
        this.otpHmacSecret,
        latest.salt,
        params.purpose,
        emailHash,
        cleanedCode,
        latest.codeHmac,
      );

      if (!valid) {
        const history = await tx.otpChallenge.findMany({
          where: {
            emailHash,
            purpose: params.purpose,
            ...(params.expectedUserId ? { userId: params.expectedUserId } : {}),
          },
        });
        const matchedSuperseded = history.find(
          item =>
            item.id !== latest.id &&
            item.supersededAt !== null &&
            verifyOtpHmac(this.otpHmacSecret, item.salt, params.purpose, emailHash, cleanedCode, item.codeHmac),
        );
        if (matchedSuperseded) {
          this.emitAuthLog({
            event: 'auth.otp.verify',
            purpose: params.purpose,
            recipientMasked,
            status: 'FAILED',
            errorCode: 'OTP_SUPERSEDED',
          });
          throw new ApiError('OTP_SUPERSEDED', 401);
        }

        const nextAttempts = latest.attempts + 1;
        if (typeof (tx.otpChallenge as { updateMany?: unknown }).updateMany === 'function') {
          const updatedAttempt = await tx.otpChallenge.updateMany({
            where: {
              id: latest.id,
              consumedAt: null,
              attempts: latest.attempts,
            },
            data: { attempts: nextAttempts },
          });
          if (updatedAttempt.count !== 1) {
            const refreshed = await tx.otpChallenge.findFirst({ where: { id: latest.id } });
            if (refreshed?.consumedAt) {
              throw new ApiError('OTP_ALREADY_USED', 409);
            }
            if (refreshed && refreshed.attempts >= refreshed.maxAttempts) {
              throw new ApiError('OTP_MAX_ATTEMPTS', 423);
            }
            throw new ApiError('OTP_INVALID', 401);
          }
        } else {
          await tx.otpChallenge.update({
            where: { id: latest.id },
            data: { attempts: nextAttempts },
          });
        }

        if (nextAttempts >= latest.maxAttempts) {
          this.emitAuthLog({
            event: 'auth.otp.verify',
            purpose: params.purpose,
            recipientMasked,
            status: 'LOCKED',
            errorCode: 'OTP_MAX_ATTEMPTS',
          });
          return { ok: false as const, failedCode: 'OTP_MAX_ATTEMPTS', failedStatus: 423 };
        }
        this.emitAuthLog({
          event: 'auth.otp.verify',
          purpose: params.purpose,
          recipientMasked,
          status: 'FAILED',
          errorCode: 'OTP_INVALID',
        });
        return { ok: false as const, failedCode: 'OTP_INVALID', failedStatus: 401 };
      }

      if (typeof (tx.otpChallenge as { updateMany?: unknown }).updateMany === 'function') {
        const consumeRes = await tx.otpChallenge.updateMany({
          where: {
            id: latest.id,
            consumedAt: null,
            attempts: latest.attempts,
          },
          data: { consumedAt: now },
        });
        if (consumeRes.count !== 1) {
          this.emitAuthLog({
            event: 'auth.otp.verify',
            purpose: params.purpose,
            recipientMasked,
            status: 'FAILED',
            errorCode: 'OTP_ALREADY_USED',
          });
          throw new ApiError('OTP_ALREADY_USED', 409);
        }
      } else {
        await tx.otpChallenge.update({
          where: { id: latest.id },
          data: { consumedAt: now },
        });
      }

      this.emitAuthLog({
        event: 'auth.otp.verify',
        purpose: params.purpose,
        recipientMasked,
        status: 'VERIFIED',
        errorCode: null,
      });

      return { ok: true as const, challenge: { ...latest, consumedAt: now } };
    });

    if (!outcome.ok) {
      throw new ApiError(outcome.failedCode, outcome.failedStatus);
    }
    return outcome.challenge;
  }

  private async createSessionTokensWithClient(
    client: PrismaClient,
    user: { id: string; role: string; tokenVersion: number },
    deviceLabel: string,
  ) {
    const now = this.nowFn();
    const { token: refreshToken, tokenHash } = generateOpaqueToken();
    const familyId = randomUUID();
    const expiresAt = new Date(now.getTime() + 7 * 86_400_000);

    await client.refreshSession.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        deviceLabel,
        lastUsedAt: now,
        expiresAt,
        createdAt: now,
      },
    });

    const accessToken = issueAccessToken(user.id, this.jwtSecret, {
      role: user.role,
      tokenVersion: user.tokenVersion,
    });

    return { accessToken, refreshToken, familyId };
  }

  private async createSessionTokens(user: { id: string; role: string; tokenVersion: number }, deviceLabel: string) {
    return this.createSessionTokensWithClient(this.db, user, deviceLabel);
  }

  /**
   * Flow (a): Register with email + password -> PENDING_VERIFICATION + OTP REGISTER_VERIFY.
   * Implements anti-enumeration (f) when email already exists.
   */
  async registerWithOtp(email: string, password: string, ip = '127.0.0.1') {
    const normalizedEmail = z.string().email().max(254).parse(email.trim()).toLowerCase();
    validatePasswordStrength(password);

    const startedMs = Date.now();
    const passwordHash = hashPassword(password);
    const existing = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    const recipientMasked = maskEmail(normalizedEmail);

    if (existing && existing.status !== 'PENDING_VERIFICATION') {
      // Anti-enumeration (f): do not reveal existing account; equalize timing
      this.checkIpRateLimit(ip);
      verifyPassword(password, this.dummyPasswordHash);
      const elapsed = Date.now() - startedMs;
      if (elapsed < 15) {
        await new Promise(resolve => setTimeout(resolve, 15 - elapsed));
      }
      this.emitAuthLog({
        event: 'auth.register.duplicate_masked',
        recipientMasked,
        status: 'MASKED_OK',
        errorCode: null,
      });
      return {
        status: 'OTP_SENT' as const,
        message: 'Nếu địa chỉ email hợp lệ, mã xác thực gồm 6 chữ số đã được gửi và có hiệu lực trong 5 phút.',
        recipientMasked,
        expiresInSeconds: this.otpTtlSeconds,
      };
    }

    let user: Awaited<ReturnType<typeof this.db.user.create>>;
    if (existing) {
      user = await this.db.user.update({
        where: { id: existing.id },
        data: { passwordHash },
      });
    } else {
      try {
        user = await this.db.user.create({
          data: {
            email: normalizedEmail,
            passwordHash,
            role: 'PARENT',
            status: 'PENDING_VERIFICATION',
            emailVerifiedAt: null,
            emailOtpEnabled: false,
            createdAt: this.nowFn(),
          },
        });
      } catch (err) {
        const isUniqueRace =
          err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002';
        if (!isUniqueRace) throw err;
        const raced = await this.db.user.findUnique({ where: { email: normalizedEmail } });
        if (!raced || raced.status !== 'PENDING_VERIFICATION') {
          this.checkIpRateLimit(ip);
          this.emitAuthLog({
            event: 'auth.register.duplicate_masked',
            recipientMasked,
            status: 'MASKED_OK',
            errorCode: null,
          });
          return {
            status: 'OTP_SENT' as const,
            message: 'Nếu địa chỉ email hợp lệ, mã xác thực gồm 6 chữ số đã được gửi và có hiệu lực trong 5 phút.',
            recipientMasked,
            expiresInSeconds: this.otpTtlSeconds,
          };
        }
        user = await this.db.user.update({
          where: { id: raced.id },
          data: { passwordHash },
        });
      }
    }

    if (process.env.EMAIL_VERIFICATION_REQUIRED === 'false') {
      const now = this.nowFn();
      const activeUser = await this.db.user.update({
        where: { id: user.id },
        data: {
          status: 'ACTIVE',
          emailVerifiedAt: now,
          lastLoginAt: now,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      const { accessToken, refreshToken } = await this.createSessionTokens(activeUser, DEFAULT_DEVICE_LABEL);
      await this.db.systemAuditEvent.create({
        data: {
          actorId: activeUser.id,
          action: 'USER_EMAIL_VERIFIED',
          targetType: 'User',
          targetId: activeUser.id,
          createdAt: now,
        },
      });
      return {
        status: 'AUTHENTICATED' as const,
        userId: activeUser.id,
        role: activeUser.role,
        accessToken,
        refreshToken,
        emailVerifiedAt: now.toISOString(),
      };
    }

    await this.issueOtpChallenge({
      email: normalizedEmail,
      purpose: 'REGISTER_VERIFY',
      userId: user.id,
      ip,
    });

    await this.db.systemAuditEvent.create({
      data: {
        actorId: user.id,
        action: 'USER_REGISTER_OTP_SENT',
        targetType: 'User',
        targetId: user.id,
        createdAt: this.nowFn(),
      },
    });

    return {
      status: 'OTP_SENT' as const,
      message: 'Nếu địa chỉ email hợp lệ, mã xác thực gồm 6 chữ số đã được gửi và có hiệu lực trong 5 phút.',
      recipientMasked,
      expiresInSeconds: this.otpTtlSeconds,
    };
  }

  /**
   * Flow (a): Verify REGISTER_VERIFY OTP -> activate user, set emailVerifiedAt, issue tokens.
   */
  async verifyRegisterOtp(
    email: string,
    code: string,
    deviceLabel = DEFAULT_DEVICE_LABEL,
    ip?: string,
  ) {
    if (ip) {
      this.checkIpRateLimit(ip);
    }
    const normalizedEmail = z.string().email().max(254).parse(email.trim()).toLowerCase();
    await this.verifyOtpChallenge({
      email: normalizedEmail,
      purpose: 'REGISTER_VERIFY',
      code,
    });

    const user = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) throw new ApiError('INVALID_CREDENTIALS', 401);
    if (user.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);

    const now = this.nowFn();
    const updated = await this.db.user.update({
      where: { id: user.id },
      data: {
        status: 'ACTIVE',
        emailVerifiedAt: now,
        lastLoginAt: now,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });

    const { accessToken, refreshToken } = await this.createSessionTokens(updated, deviceLabel);

    await this.db.systemAuditEvent.create({
      data: {
        actorId: updated.id,
        action: 'USER_EMAIL_VERIFIED',
        targetType: 'User',
        targetId: updated.id,
        createdAt: now,
      },
    });

    return {
      status: 'AUTHENTICATED' as const,
      userId: updated.id,
      role: updated.role,
      accessToken,
      refreshToken,
      emailVerifiedAt: now.toISOString(),
    };
  }

  /**
   * Flow (b): Login with OTP policy.
   * - Wrong email/password -> generic INVALID_CREDENTIALS (401); locks after 5 failures for 15m (423 ACCOUNT_LOCKED).
   * - PENDING_VERIFICATION -> 403 EMAIL_VERIFICATION_REQUIRED.
   * - ADMIN or emailOtpEnabled -> issues LOGIN_2FA OTP and returns 5m mfa_pending token.
   */
  async loginWithOtpPolicy(
    email: string,
    password: string,
    ip = '127.0.0.1',
    deviceLabel = DEFAULT_DEVICE_LABEL,
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const now = this.nowFn();
    const user = await this.runInTx(async tx => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "User" WHERE email = ${normalizedEmail} FOR UPDATE`;
      }
      const lockedUser = await tx.user.findUnique({ where: { email: normalizedEmail } });
      if (lockedUser) {
        if (lockedUser.status === 'LOCKED') {
          verifyPassword(password, this.dummyPasswordHash);
          throw new ApiError('ACCOUNT_LOCKED', 423);
        }
        if (lockedUser.lockedUntil && lockedUser.lockedUntil.getTime() > now.getTime()) {
          verifyPassword(password, this.dummyPasswordHash);
          throw new ApiError('ACCOUNT_LOCKED', 423);
        }
      }

      const storedHash = lockedUser?.passwordHash ?? this.dummyPasswordHash;
      const passwordValid = Boolean(lockedUser && verifyPassword(password, storedHash));

      if (!passwordValid || !lockedUser) {
        if (lockedUser) {
          const baseFailures =
            lockedUser.lockedUntil && lockedUser.lockedUntil.getTime() <= now.getTime()
              ? 0
              : lockedUser.failedLoginCount;
          const nextFailures = baseFailures + 1;
          const shouldLock = nextFailures >= ACCOUNT_LOCK_MAX_FAILURES;
          const lockedUntil = shouldLock ? new Date(now.getTime() + ACCOUNT_LOCK_DURATION_MS) : null;

          await tx.user.update({
            where: { id: lockedUser.id },
            data: {
              failedLoginCount: nextFailures,
              lockedUntil,
            },
          });

          if (shouldLock) {
            await tx.systemAuditEvent.create({
              data: {
                actorId: lockedUser.id,
                action: 'ACCOUNT_TEMP_LOCKED',
                targetType: 'User',
                targetId: lockedUser.id,
                createdAt: now,
              },
            });
            return 'ACCOUNT_LOCKED' as const;
          }
        }
        return 'INVALID_CREDENTIALS' as const;
      }

      const adminForceOtp = process.env.ADMIN_FORCE_EMAIL_OTP !== 'false';
      const needsMfa =
        lockedUser.emailOtpEnabled === true ||
        (lockedUser.role === 'ADMIN' && adminForceOtp) ||
        Boolean(lockedUser.totpEnabled && lockedUser.totpSecretEnc);
      if (!needsMfa && (lockedUser.failedLoginCount > 0 || lockedUser.lockedUntil)) {
        await tx.user.update({
          where: { id: lockedUser.id },
          data: { failedLoginCount: 0, lockedUntil: null },
        });
      }
      return lockedUser;
    });

    if (user === 'ACCOUNT_LOCKED') {
      throw new ApiError('ACCOUNT_LOCKED', 423);
    }
    if (user === 'INVALID_CREDENTIALS') {
      throw new ApiError('INVALID_CREDENTIALS', 401);
    }

    if (user.status === 'PENDING_VERIFICATION') {
      throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
    }

    const adminForceOtp = process.env.ADMIN_FORCE_EMAIL_OTP !== 'false';
    const requiresEmailOtp =
      user.emailOtpEnabled === true || (user.role === 'ADMIN' && adminForceOtp);
    const requiresTotpOnly =
      !requiresEmailOtp && Boolean(user.totpEnabled && user.totpSecretEnc);
    if (requiresEmailOtp || requiresTotpOnly) {
      let challengeId: string | undefined;
      let expiresAt = new Date(now.getTime() + this.otpTtlSeconds * 1000);
      let recipientMasked = maskEmail(user.email);
      if (requiresEmailOtp) {
        try {
          const issued = await this.issueOtpChallenge({
            email: user.email,
            purpose: 'LOGIN_2FA',
            userId: user.id,
            ip,
            deviceLabel,
          });
          challengeId = issued.challenge!.id;
          expiresAt = issued.expiresAt;
          recipientMasked = issued.recipientMasked;
        } catch (err) {
          if (err instanceof ApiError && err.code === 'OTP_COOLDOWN') {
            const emailHash = hashEmail(normalizedEmail);
            const activeChallenge = await this.db.otpChallenge.findFirst({
              where: {
                emailHash,
                purpose: 'LOGIN_2FA',
                consumedAt: null,
                supersededAt: null,
                expiresAt: { gt: now },
              },
              orderBy: { createdAt: 'desc' },
            });
            if (activeChallenge && activeChallenge.attempts < activeChallenge.maxAttempts) {
              challengeId = activeChallenge.id;
              expiresAt = activeChallenge.expiresAt;
              recipientMasked = activeChallenge.recipientMasked || maskEmail(user.email);
            } else {
              throw err;
            }
          } else {
            throw err;
          }
        }
      }

      const iatSec = Math.floor(now.getTime() / 1000);
      const expSec = Math.max(iatSec + 30, Math.floor(expiresAt.getTime() / 1000));
      const mfaPendingToken = jwt.sign(
        {
          sub: user.id,
          jti: randomUUID(),
          email: user.email,
          role: user.role,
          scope: 'mfa_pending',
          mfaMethod: requiresTotpOnly ? 'TOTP' : 'EMAIL_OTP',
          ...(challengeId ? { challengeId } : {}),
          deviceLabel,
          ip,
          iat: iatSec,
          exp: expSec,
        },
        this.jwtSecret,
        {
          algorithm: 'HS256',
          issuer: 'speakup-local',
          audience: 'speakup-mfa',
        },
      );

      return {
        status: 'MFA_REQUIRED' as const,
        mfaPendingToken,
        expiresAt: expiresAt.toISOString(),
        recipientMasked,
      };
    }

    const seenDevice = await this.db.refreshSession.findFirst({
      where: { userId: user.id, deviceLabel },
    });
    const priorSessionsCount = await this.db.refreshSession.count({
      where: { userId: user.id },
    });
    const isNewDevice = !seenDevice && (priorSessionsCount > 0 || !isDefaultGenericDeviceLabel(deviceLabel));

    await this.db.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });

    const { accessToken, refreshToken } = await this.createSessionTokens(user, deviceLabel);

    if (isNewDevice) {
      await this.mailService.sendNewDeviceLoginMail({
        to: user.email,
        occurredAt: now,
        deviceLabel,
        ipAddress: ip,
      });
    }

    return {
      status: 'AUTHENTICATED' as const,
      userId: user.id,
      role: user.role,
      accessToken,
      refreshToken,
      isNewDevice,
    };
  }

  /**
   * Flow (b): Verify LOGIN_2FA OTP with mfa_pending token -> issue rotating tokens & send NEW_DEVICE_LOGIN alert if new device.
   */
  async verifyLoginOtp(
    mfaPendingToken: string,
    code: string,
    deviceLabel?: string,
    ip?: string,
  ) {
    if (ip) {
      this.checkIpRateLimit(ip);
    }
    const now = this.nowFn();
    const nowSec = Math.floor(now.getTime() / 1000);

    let decoded: jwt.JwtPayload;
    try {
      const verified = jwt.verify(mfaPendingToken, this.jwtSecret, {
        algorithms: ['HS256'],
        issuer: 'speakup-local',
        audience: 'speakup-mfa',
        clockTimestamp: nowSec,
      });
      if (typeof verified === 'string' || verified.scope !== 'mfa_pending' || typeof verified.sub !== 'string') {
        throw new Error('Invalid MFA token scope');
      }
      decoded = verified;
    } catch {
      throw new ApiError('MFA_TOKEN_INVALID_OR_EXPIRED', 401);
    }

    const mfaTokenKey =
      typeof decoded.jti === 'string' && decoded.jti.length > 0
        ? decoded.jti
        : hashOpaqueToken(mfaPendingToken);
    const tokenExpSec = typeof decoded.exp === 'number' ? decoded.exp : nowSec + this.otpTtlSeconds;
    const effectiveDevice =
      deviceLabel?.trim() ||
      (typeof decoded.deviceLabel === 'string' ? decoded.deviceLabel : DEFAULT_DEVICE_LABEL);
    const targetUserId = decoded.sub!;

    if (decoded.mfaMethod === 'TOTP') {
      const totpOutcome = await this.withMfaUserLock(targetUserId, () =>
        this.runInTx(async tx => {
          if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
            if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId)) {
              await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${targetUserId}::uuid FOR UPDATE`;
            } else {
              await tx.$queryRaw`SELECT id FROM "User" WHERE id::text = ${targetUserId} FOR UPDATE`;
            }
          }

          this.sweepExpiredConsumedMfaTokens(nowSec);
          if (this.consumedMfaTokens.has(mfaTokenKey)) {
            return {
              ok: false as const,
              errorCode: 'MFA_TOKEN_INVALID_OR_EXPIRED',
              status: 401,
            };
          }

          const user = await tx.user.findUnique({ where: { id: targetUserId } });
          if (!user) {
            return { ok: false as const, errorCode: 'UNAUTHENTICATED', status: 401 };
          }
          if (user.status === 'LOCKED' || (user.lockedUntil && user.lockedUntil > now)) {
            return { ok: false as const, errorCode: 'ACCOUNT_LOCKED', status: 423 };
          }
          if (!user.totpEnabled || !user.totpSecretEnc) {
            return {
              ok: false as const,
              errorCode: 'MFA_TOKEN_INVALID_OR_EXPIRED',
              status: 401,
            };
          }

          const totpSecret = decryptTotpSecret(user.totpSecretEnc, this.jwtSecret);
          if (!verifyTotpCode(totpSecret, code, now.getTime())) {
            const baseFailures =
              user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLoginCount;
            const nextFailures = baseFailures + 1;
            const shouldLock = nextFailures >= ACCOUNT_LOCK_MAX_FAILURES;
            const lockedUntil = shouldLock ? new Date(now.getTime() + ACCOUNT_LOCK_DURATION_MS) : null;
            await tx.user.update({
              where: { id: user.id },
              data: { failedLoginCount: nextFailures, lockedUntil },
            });
            if (shouldLock) {
              await tx.systemAuditEvent.create({
                data: {
                  actorId: user.id,
                  action: 'ACCOUNT_TEMP_LOCKED',
                  targetType: 'User',
                  targetId: user.id,
                  createdAt: now,
                },
              });
              return { ok: false as const, errorCode: 'ACCOUNT_LOCKED', status: 423 };
            }
            return { ok: false as const, errorCode: 'INVALID_TOTP', status: 401 };
          }

          this.recordConsumedMfaToken(mfaTokenKey, tokenExpSec + 60, nowSec);

          const seenDevice = await tx.refreshSession.findFirst({
            where: { userId: user.id, deviceLabel: effectiveDevice },
          });
          const priorSessionsCount = await tx.refreshSession.count({
            where: { userId: user.id },
          });
          const isNewDevice = !seenDevice && (priorSessionsCount > 0 || !isDefaultGenericDeviceLabel(effectiveDevice));

          await tx.user.update({
            where: { id: user.id },
            data: { lastLoginAt: now, failedLoginCount: 0, lockedUntil: null },
          });

          const { accessToken, refreshToken } = await this.createSessionTokensWithClient(
            tx,
            user,
            effectiveDevice,
          );

          await tx.systemAuditEvent.create({
            data: {
              actorId: user.id,
              action: 'AUTH_MFA_LOGIN_VERIFIED',
              targetType: 'User',
              targetId: user.id,
              createdAt: now,
            },
          });

          return {
            ok: true as const,
            user,
            accessToken,
            refreshToken,
            isNewDevice,
          };
        }),
      );

      if (!totpOutcome.ok) {
        throw new ApiError(totpOutcome.errorCode, totpOutcome.status);
      }

      if (totpOutcome.isNewDevice) {
        await this.mailService.sendNewDeviceLoginMail({
          to: totpOutcome.user.email,
          occurredAt: now,
          deviceLabel: effectiveDevice,
        });
      }

      return {
        status: 'AUTHENTICATED' as const,
        userId: totpOutcome.user.id,
        role: totpOutcome.user.role,
        accessToken: totpOutcome.accessToken,
        refreshToken: totpOutcome.refreshToken,
        isNewDevice: totpOutcome.isNewDevice,
      };
    }

    return this.withMfaUserLock(targetUserId, async () => {
      this.sweepExpiredConsumedMfaTokens(nowSec);
      if (this.consumedMfaTokens.has(mfaTokenKey)) {
        throw new ApiError('MFA_TOKEN_INVALID_OR_EXPIRED', 401);
      }

      const user = await this.db.user.findUnique({ where: { id: targetUserId } });
      if (!user) throw new ApiError('UNAUTHENTICATED', 401);
      if (user.status === 'LOCKED' || (user.lockedUntil && user.lockedUntil > now)) {
        throw new ApiError('ACCOUNT_LOCKED', 423);
      }

      await this.verifyOtpChallenge({
        email: user.email,
        purpose: 'LOGIN_2FA',
        code,
        expectedUserId: user.id,
      });

      this.recordConsumedMfaToken(mfaTokenKey, tokenExpSec + 60, nowSec);

      const seenDevice = await this.db.refreshSession.findFirst({
        where: { userId: user.id, deviceLabel: effectiveDevice },
      });
      const priorSessionsCount = await this.db.refreshSession.count({
        where: { userId: user.id },
      });
      const isNewDevice = !seenDevice && (priorSessionsCount > 0 || effectiveDevice !== 'Browser/Device');

      await this.db.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now, failedLoginCount: 0, lockedUntil: null },
      });

      const { accessToken, refreshToken } = await this.createSessionTokens(user, effectiveDevice);

      await this.db.systemAuditEvent.create({
        data: {
          actorId: user.id,
          action: 'AUTH_MFA_LOGIN_VERIFIED',
          targetType: 'User',
          targetId: user.id,
          createdAt: now,
        },
      });

      if (isNewDevice) {
        await this.mailService.sendNewDeviceLoginMail({
          to: user.email,
          occurredAt: now,
          deviceLabel: effectiveDevice,
        });
      }

      return {
        status: 'AUTHENTICATED' as const,
        userId: user.id,
        role: user.role,
        accessToken,
        refreshToken,
        isNewDevice,
      };
    });
  }

  /**
   * Flow (b): Toggle optional Email OTP 2FA for non-ADMIN users (ADMIN is always required).
   */
  async setEmailOtpEnabled(userId: string, enabled: boolean) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user || user.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);
    if (user.role === 'ADMIN' && !enabled) {
      throw new ApiError('ADMIN_MFA_REQUIRED', 403);
    }
    const updated = await this.db.user.update({
      where: { id: userId },
      data: { emailOtpEnabled: enabled },
    });
    await this.db.systemAuditEvent.create({
      data: {
        actorId: userId,
        action: enabled ? 'EMAIL_OTP_2FA_ENABLED' : 'EMAIL_OTP_2FA_DISABLED',
        targetType: 'User',
        targetId: userId,
        createdAt: this.nowFn(),
      },
    });
    return { userId: updated.id, emailOtpEnabled: updated.emailOtpEnabled };
  }

  /**
   * Flow (c) & (f): Request PASSWORD_RESET OTP with anti-enumeration.
   */
  async requestPasswordResetOtp(email: string, ip = '127.0.0.1') {
    const normalizedEmail = z.string().email().max(254).parse(email.trim()).toLowerCase();
    const recipientMasked = maskEmail(normalizedEmail);
    const startedMs = Date.now();

    this.checkIpRateLimit(ip);
    // Equalize baseline CPU timing
    verifyPassword('anti-enumeration-equalizer', this.dummyPasswordHash);

    const user = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (user && user.status !== 'LOCKED') {
      await this.issueOtpChallenge({
        email: user.email,
        purpose: 'PASSWORD_RESET',
        userId: user.id,
        ip,
      });
      await this.db.systemAuditEvent.create({
        data: {
          actorId: user.id,
          action: 'PASSWORD_RESET_OTP_REQUESTED',
          targetType: 'User',
          targetId: user.id,
          createdAt: this.nowFn(),
        },
      });
    } else {
      const elapsed = Date.now() - startedMs;
      if (elapsed < 15) {
        await new Promise(resolve => setTimeout(resolve, 15 - elapsed));
      }
      this.emitAuthLog({
        event: 'auth.password_reset.unknown_masked',
        recipientMasked,
        status: 'MASKED_OK',
        errorCode: null,
      });
    }

    return {
      status: 'OTP_SENT' as const,
      message: 'Nếu địa chỉ email tồn tại trong hệ thống, mã đặt lại mật khẩu đã được gửi và có hiệu lực trong 5 phút.',
      recipientMasked,
      expiresInSeconds: this.otpTtlSeconds,
    };
  }

  /**
   * Flow (c): Confirm PASSWORD_RESET OTP -> update password, increment tokenVersion, revoke all refresh sessions, send PASSWORD_CHANGED email.
   */
  async confirmPasswordResetOtp(
    email: string,
    code: string,
    newPassword: string,
    ip?: string,
  ) {
    if (ip) {
      this.checkIpRateLimit(ip);
    }
    const normalizedEmail = z.string().email().max(254).parse(email.trim()).toLowerCase();
    validatePasswordStrength(newPassword);

    const preCheckUser = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (preCheckUser?.status === 'LOCKED') {
      throw new ApiError('ACCOUNT_LOCKED', 423);
    }

    await this.verifyOtpChallenge({
      email: normalizedEmail,
      purpose: 'PASSWORD_RESET',
      code,
    });

    const user = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) throw new ApiError('INVALID_CREDENTIALS', 401);
    if (user.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);

    const now = this.nowFn();
    const updated = await this.db.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hashPassword(newPassword),
        tokenVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
        ...(user.status === 'PENDING_VERIFICATION'
          ? { status: 'ACTIVE', emailVerifiedAt: user.emailVerifiedAt ?? now }
          : {}),
      },
    });

    const revoked = await this.db.refreshSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });

    await this.db.systemAuditEvent.create({
      data: {
        actorId: user.id,
        action: 'PASSWORD_RESET_COMPLETED',
        targetType: 'User',
        targetId: user.id,
        createdAt: now,
      },
    });

    await this.mailService.sendPasswordChangedMail({
      to: user.email,
      occurredAt: now,
      deviceLabel: 'Khôi phục mật khẩu qua OTP',
    });

    return {
      status: 'PASSWORD_RESET_COMPLETED' as const,
      userId: updated.id,
      tokenVersion: updated.tokenVersion,
      revokedSessionsCount: revoked.count,
    };
  }

  /**
   * Flow (d): Change password while authenticated (verifies currentPassword, revokes other sessions, sends PASSWORD_CHANGED email, and rotates accessToken).
   */
  async changePasswordAuthenticated(
    userId: string,
    currentPassword: string,
    newPassword: string,
    keepSessionId?: string,
  ) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user || user.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      throw new ApiError('INVALID_CREDENTIALS', 401);
    }
    if (currentPassword === newPassword) {
      throw new ApiError('PASSWORD_UNCHANGED', 400);
    }
    validatePasswordStrength(newPassword);

    const now = this.nowFn();
    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        passwordHash: hashPassword(newPassword),
        tokenVersion: { increment: 1 },
      },
    });

    await this.db.refreshSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
      },
      data: { revokedAt: now },
    });

    await this.db.systemAuditEvent.create({
      data: {
        actorId: userId,
        action: 'PASSWORD_CHANGED',
        targetType: 'User',
        targetId: userId,
        createdAt: now,
      },
    });

    await this.mailService.sendPasswordChangedMail({
      to: user.email,
      occurredAt: now,
      deviceLabel: 'Tài khoản đã đăng nhập',
    });

    const accessToken = issueAccessToken(updated.id, this.jwtSecret, {
      role: updated.role,
      tokenVersion: updated.tokenVersion,
    });

    return {
      status: 'PASSWORD_CHANGED' as const,
      userId: updated.id,
      role: updated.role,
      accessToken,
      tokenVersion: updated.tokenVersion,
    };
  }

  /**
   * Flow (d): Request email change -> verifies currentPassword when supplied/required, sends EMAIL_CHANGE OTP to newEmail; does not change user.email until confirmed.
   */
  async requestEmailChangeOtp(
    userId: string,
    newEmail: string,
    ip = '127.0.0.1',
    currentPassword?: string,
    options?: { requireCurrentPassword?: boolean },
  ) {
    const normalizedNewEmail = z.string().email().max(254).parse(newEmail.trim()).toLowerCase();
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user || user.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);

    if (currentPassword !== undefined || (options?.requireCurrentPassword && Boolean(user.passwordHash))) {
      if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
        throw new ApiError('INVALID_CREDENTIALS', 401);
      }
    }

    if (user.email.toLowerCase() === normalizedNewEmail) {
      throw new ApiError('EMAIL_UNCHANGED', 400);
    }

    const existingOwner = await this.db.user.findUnique({ where: { email: normalizedNewEmail } });
    if (existingOwner && existingOwner.id !== userId) {
      throw new ApiError('EMAIL_ALREADY_IN_USE', 409);
    }

    await this.db.user.update({
      where: { id: userId },
      data: { pendingEmail: normalizedNewEmail },
    });

    const { expiresAt, recipientMasked } = await this.issueOtpChallenge({
      email: normalizedNewEmail,
      purpose: 'EMAIL_CHANGE',
      userId,
      ip,
      targetEmail: normalizedNewEmail,
    });

    await this.db.systemAuditEvent.create({
      data: {
        actorId: userId,
        action: 'EMAIL_CHANGE_OTP_REQUESTED',
        targetType: 'User',
        targetId: userId,
        createdAt: this.nowFn(),
      },
    });

    return {
      status: 'OTP_SENT' as const,
      pendingEmailMasked: recipientMasked,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Flow (d): Confirm EMAIL_CHANGE OTP -> updates user.email = pendingEmail, clears pendingEmail, bumps tokenVersion, and rotates accessToken.
   */
  async confirmEmailChangeOtp(userId: string, code: string, ip?: string) {
    if (ip) {
      this.checkIpRateLimit(ip);
    }
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user || user.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);
    if (!user.pendingEmail) throw new ApiError('NO_PENDING_EMAIL_CHANGE', 400);

    const targetEmail = user.pendingEmail.toLowerCase();
    await this.verifyOtpChallenge({
      email: targetEmail,
      purpose: 'EMAIL_CHANGE',
      code,
      expectedUserId: userId,
    });

    const existingOwner = await this.db.user.findUnique({ where: { email: targetEmail } });
    if (existingOwner && existingOwner.id !== userId) {
      throw new ApiError('EMAIL_ALREADY_IN_USE', 409);
    }

    const now = this.nowFn();
    let updated: Awaited<ReturnType<typeof this.db.user.update>>;
    try {
      updated = await this.db.user.update({
        where: { id: userId },
        data: {
          email: targetEmail,
          pendingEmail: null,
          emailVerifiedAt: now,
          tokenVersion: { increment: 1 },
        },
      });
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
        throw new ApiError('EMAIL_ALREADY_IN_USE', 409);
      }
      throw err;
    }

    if (this.db.refreshSession?.updateMany) {
      await this.db.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    await this.db.systemAuditEvent.create({
      data: {
        actorId: userId,
        action: 'USER_EMAIL_CHANGED',
        targetType: 'User',
        targetId: userId,
        createdAt: now,
      },
    });

    const accessToken = issueAccessToken(updated.id, this.jwtSecret, {
      role: updated.role,
      tokenVersion: updated.tokenVersion,
    });

    return {
      status: 'EMAIL_CHANGED' as const,
      userId: updated.id,
      role: updated.role,
      accessToken,
      tokenVersion: updated.tokenVersion,
      email: updated.email,
      emailMasked: maskEmail(updated.email),
    };
  }

  /**
   * Flow (e): Resend OTP (enforces 60s cooldown, 5/hour limit, supersedes old OTP, and prevents user enumeration / unsolicited OTP spam).
   */
  async resendOtp(email: string, purpose: OtpMailPurpose, ip = '127.0.0.1') {
    const normalizedEmail = z.string().email().max(254).parse(email.trim()).toLowerCase();
    const recipientMasked = maskEmail(normalizedEmail);
    const now = this.nowFn();
    const fallbackExpiresAt = new Date(now.getTime() + this.otpTtlSeconds * 1000).toISOString();

    const user =
      purpose === 'EMAIL_CHANGE'
        ? await this.db.user.findFirst({ where: { pendingEmail: normalizedEmail } })
        : await this.db.user.findUnique({ where: { email: normalizedEmail } });

    if (!user || user.status === 'LOCKED') {
      // Check rate limits even if user not found so attackers cannot probe via cooldown
      this.checkIpRateLimit(ip);
      return {
        status: 'OTP_SENT' as const,
        recipientMasked,
        expiresAt: fallbackExpiresAt,
        expiresInSeconds: this.otpTtlSeconds,
      };
    }

    const emailHash = hashEmail(normalizedEmail);
    const openWindowCutoff = new Date(
      now.getTime() - Math.max(this.otpTtlSeconds * 4, 3600) * 1000,
    );
    const existingOpenChallenge = await this.db.otpChallenge.findFirst({
      where: {
        emailHash,
        purpose,
        consumedAt: null,
        createdAt: { gt: openWindowCutoff },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!existingOpenChallenge) {
      this.checkIpRateLimit(ip);
      return {
        status: 'OTP_SENT' as const,
        recipientMasked,
        expiresAt: fallbackExpiresAt,
        expiresInSeconds: this.otpTtlSeconds,
      };
    }

    const { expiresAt } = await this.issueOtpChallenge({
      email: normalizedEmail,
      purpose,
      userId: user.id,
      ip,
      targetEmail: purpose === 'EMAIL_CHANGE' ? normalizedEmail : null,
    });

    return {
      status: 'OTP_SENT' as const,
      recipientMasked,
      expiresAt: expiresAt.toISOString(),
      expiresInSeconds: this.otpTtlSeconds,
    };
  }

  /**
   * Flow (e): Cancel active OTP challenges for (email, purpose) — internal/service helper.
   */
  async cancelOtp(email: string, purpose: OtpMailPurpose) {
    const normalizedEmail = z.string().email().max(254).parse(email.trim()).toLowerCase();
    const emailHash = hashEmail(normalizedEmail);
    const now = this.nowFn();

    const updated = await this.db.otpChallenge.updateMany({
      where: {
        emailHash,
        purpose,
        consumedAt: null,
        supersededAt: null,
      },
      data: {
        supersededAt: now,
      },
    });

    return {
      status: 'OTP_CANCELLED' as const,
      cancelledCount: updated.count,
    };
  }

  /**
   * HTTP-safe OTP cancellation (`POST /v1/auth/otp/cancel`):
   * - Never leaks `cancelledCount` (anti-enumeration).
   * - `EMAIL_CHANGE` requires valid `actorUserId`, supersedes pending `EMAIL_CHANGE` challenges, and clears `pendingEmail: null`.
   * - `LOGIN_2FA` only supersedes challenges when caller owns the account via `actorUserId` or a valid `mfa_pending` token (`mfaToken`), preventing unauthenticated 2FA DoS against ADMIN/users.
   * - `REGISTER_VERIFY` / `PASSWORD_RESET` only supersede when authenticated as the target user.
   */
  async cancelOtpFromHttp(
    input: { email: string; purpose: OtpMailPurpose; mfaToken?: string },
    actorUserId?: string,
  ) {
    const normalizedEmail = z.string().email().max(254).parse(input.email.trim()).toLowerCase();
    const emailHash = hashEmail(normalizedEmail);
    const now = this.nowFn();

    if (input.purpose === 'EMAIL_CHANGE') {
      if (!actorUserId) {
        throw new ApiError('UNAUTHENTICATED', 401);
      }
      const actor = await this.db.user.findUnique({ where: { id: actorUserId } });
      if (!actor || actor.status === 'LOCKED') {
        throw new ApiError('UNAUTHENTICATED', 401);
      }
      const targetHash = actor.pendingEmail
        ? hashEmail(actor.pendingEmail.toLowerCase())
        : emailHash;
      await this.db.otpChallenge.updateMany({
        where: {
          emailHash: targetHash,
          userId: actor.id,
          purpose: 'EMAIL_CHANGE',
          consumedAt: null,
          supersededAt: null,
        },
        data: { supersededAt: now },
      });
      if (actor.pendingEmail !== null) {
        await this.db.user.update({
          where: { id: actor.id },
          data: { pendingEmail: null },
        });
      }
      return { status: 'OTP_CANCELLED' as const };
    }

    if (input.purpose === 'LOGIN_2FA') {
      const targetUser = await this.db.user.findUnique({ where: { email: normalizedEmail } });
      let authorized = false;
      if (targetUser) {
        if (actorUserId && actorUserId === targetUser.id) {
          authorized = true;
        } else if (input.mfaToken) {
          try {
            const verified = jwt.verify(input.mfaToken, this.jwtSecret, {
              algorithms: ['HS256'],
              issuer: 'speakup-local',
              audience: 'speakup-mfa',
              clockTimestamp: Math.floor(now.getTime() / 1000),
            });
            if (
              typeof verified !== 'string' &&
              verified.scope === 'mfa_pending' &&
              verified.sub === targetUser.id
            ) {
              authorized = true;
            }
          } catch {
            authorized = false;
          }
        }
      }
      if (authorized) {
        await this.db.otpChallenge.updateMany({
          where: {
            emailHash,
            purpose: 'LOGIN_2FA',
            consumedAt: null,
            supersededAt: null,
          },
          data: { supersededAt: now },
        });
      }
      return { status: 'OTP_CANCELLED' as const };
    }

    const targetUser = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (targetUser && actorUserId && actorUserId === targetUser.id) {
      await this.db.otpChallenge.updateMany({
        where: {
          emailHash,
          purpose: input.purpose,
          consumedAt: null,
          supersededAt: null,
        },
        data: { supersededAt: now },
      });
    }
    return { status: 'OTP_CANCELLED' as const };
  }

  /**
   * Flow (e): Logout single device session.
   */
  async logoutSession(userId: string, refreshTokenOrSessionId: string) {
    const now = this.nowFn();
    const tokenHash = hashOpaqueToken(refreshTokenOrSessionId);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      refreshTokenOrSessionId,
    );

    const updated = await this.db.refreshSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        OR: isUuid ? [{ tokenHash }, { id: refreshTokenOrSessionId }] : [{ tokenHash }],
      },
      data: { revokedAt: now },
    });

    await this.db.systemAuditEvent.create({
      data: {
        actorId: userId,
        action: 'DEVICE_SESSION_LOGGED_OUT',
        targetType: 'User',
        targetId: userId,
        createdAt: now,
      },
    });

    return {
      loggedOut: true,
      revokedCount: updated.count,
    };
  }

  /**
   * Flow (e): Logout all devices for a user.
   */
  async logoutAllDevices(userId: string) {
    const now = this.nowFn();
    const updated = await this.db.refreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });

    await this.db.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });

    await this.db.systemAuditEvent.create({
      data: {
        actorId: userId,
        action: 'ALL_DEVICES_LOGGED_OUT',
        targetType: 'User',
        targetId: userId,
        createdAt: now,
      },
    });

    return {
      loggedOutAll: true,
      revokedCount: updated.count,
    };
  }

  /**
   * D-26: Admin / Security Auditor EmailDeliveryLog listing with RBAC, filtering, and cursor pagination.
   */
  async listEmailDeliveryLogs(actorId: string, filter: EmailDeliveryLogFilter = {}) {
    const actor = await this.db.user.findUnique({ where: { id: actorId } });
    if (!actor || actor.status === 'LOCKED') {
      throw new ApiError('UNAUTHENTICATED', 401);
    }
    if (!ALLOWED_EMAIL_LOG_ROLES.has(actor.role)) {
      throw new ApiError('FORBIDDEN', 403);
    }

    const rawLimit = filter.limit === undefined ? 25 : Number(filter.limit);
    if (!Number.isFinite(rawLimit)) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    const limit = Math.min(100, Math.max(1, Math.trunc(rawLimit)));
    const fromDate = filter.from ? new Date(filter.from) : undefined;
    const toDate = filter.to ? new Date(filter.to) : undefined;
    if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) {
      throw new ApiError('INVALID_INPUT', 400);
    }

    const where = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.purpose ? { purpose: filter.purpose } : {}),
      ...(fromDate || toDate
        ? {
          createdAt: {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: toDate } : {}),
          },
        }
        : {}),
    };

    let validCursor: string | undefined;
    if (filter.cursor !== undefined) {
      const cleanedCursor = filter.cursor.trim();
      if (cleanedCursor) {
        if (!z.string().uuid().safeParse(cleanedCursor).success) {
          throw new ApiError('INVALID_INPUT', 400);
        }
        if (typeof (this.db.emailDeliveryLog as { findFirst?: unknown }).findFirst === 'function') {
          const cursorRow = await (
            this.db.emailDeliveryLog as unknown as {
              findFirst: (args: { where: Record<string, unknown>; select: { id: true } }) => Promise<{ id: string } | null>;
            }
          ).findFirst({
            where: { ...where, id: cleanedCursor },
            select: { id: true },
          });
          if (cursorRow) {
            validCursor = cursorRow.id;
          }
        } else {
          validCursor = cleanedCursor;
        }
      }
    }

    const [totalCount, rows] = await Promise.all([
      this.db.emailDeliveryLog.count({ where }),
      this.db.emailDeliveryLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(validCursor ? { cursor: { id: validCursor }, skip: 1 } : {}),
        take: limit + 1,
      }),
    ]);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: pageRows.map(row => ({
        id: row.id,
        purpose: row.purpose,
        recipientMasked: row.recipientMasked,
        recipientHash: row.recipientHash,
        status: row.status,
        providerMessageId: row.providerMessageId ?? null,
        errorCode: row.errorCode ?? null,
        attempt: row.attempt,
        createdAt: row.createdAt.toISOString(),
        sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      })),
      nextCursor: hasMore ? pageRows.at(-1)!.id : null,
      totalCount,
    };
  }
}

/**
 * In-memory Prisma-compatible client for fast deterministic unit/integration tests when PostgreSQL is offline.
 */
export function createInMemoryOtpAuthDb(): PrismaClient {
  interface UserRecord {
    id: string;
    email: string;
    passwordHash: string;
    role: string;
    status: string;
    displayName: string | null;
    tokenVersion: number;
    lastLoginAt: Date | null;
    totpSecretEnc: string | null;
    totpEnabled: boolean;
    emailVerifiedAt: Date | null;
    emailOtpEnabled: boolean;
    pendingEmail: string | null;
    failedLoginCount: number;
    lockedUntil: Date | null;
    preferences: unknown;
    createdAt: Date;
  }

  interface OtpChallengeRecord {
    id: string;
    userId: string | null;
    emailHash: string;
    recipientMasked: string;
    purpose: string;
    codeHmac: string;
    salt: string;
    attempts: number;
    maxAttempts: number;
    expiresAt: Date;
    consumedAt: Date | null;
    supersededAt: Date | null;
    ipHash: string | null;
    targetEmail: string | null;
    createdAt: Date;
  }

  interface EmailDeliveryLogRecord {
    id: string;
    purpose: string;
    recipientMasked: string;
    recipientHash: string;
    status: string;
    providerMessageId: string | null;
    errorCode: string | null;
    attempt: number;
    createdAt: Date;
    sentAt: Date | null;
  }

  interface RefreshSessionRecord {
    id: string;
    userId: string;
    tokenHash: string;
    familyId: string;
    deviceLabel: string;
    lastUsedAt: Date;
    revokedAt: Date | null;
    expiresAt: Date;
    createdAt: Date;
  }

  interface SystemAuditEventRecord {
    id: string;
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    reason: string | null;
    createdAt: Date;
  }

  const users = new Map<string, UserRecord>();
  const otpChallenges = new Map<string, OtpChallengeRecord>();
  const emailLogs = new Map<string, EmailDeliveryLogRecord>();
  const refreshSessions = new Map<string, RefreshSessionRecord>();
  const auditEvents = new Map<string, SystemAuditEventRecord>();

  function matchesDateFilter(val: Date | null, filter: Record<string, unknown> | undefined): boolean {
    if (!filter) return true;
    if ('not' in filter && filter.not === null && val === null) return false;
    if (val === null) {
      if (
        filter.gt instanceof Date ||
        filter.gte instanceof Date ||
        filter.lt instanceof Date ||
        filter.lte instanceof Date
      ) {
        return false;
      }
      return true;
    }
    const t = val.getTime();
    if (filter.gt instanceof Date && !(t > filter.gt.getTime())) return false;
    if (filter.gte instanceof Date && !(t >= filter.gte.getTime())) return false;
    if (filter.lt instanceof Date && !(t < filter.lt.getTime())) return false;
    if (filter.lte instanceof Date && !(t <= filter.lte.getTime())) return false;
    return true;
  }

  function matchesIdFilter(id: string, whereId: unknown): boolean {
    if (whereId === undefined) return true;
    if (typeof whereId === 'string') return id === whereId;
    if (whereId && typeof whereId === 'object') {
      if ('not' in whereId && id === (whereId as { not: string }).not) return false;
      if ('in' in whereId && Array.isArray((whereId as { in: string[] }).in)) {
        if (!(whereId as { in: string[] }).in.includes(id)) return false;
      }
    }
    return true;
  }

  function sortByCreatedAtOrder<T extends { createdAt: Date; id: string }>(
    rows: T[],
    orderBy: unknown,
    defaultDirection: 'asc' | 'desc',
  ): T[] {
    let dir: 'asc' | 'desc' = defaultDirection;
    if (orderBy && typeof orderBy === 'object' && 'createdAt' in orderBy) {
      const rawDir = (orderBy as { createdAt?: string }).createdAt;
      if (rawDir === 'asc' || rawDir === 'desc') dir = rawDir;
    }
    rows.sort((a, b) => {
      const diff =
        dir === 'asc'
          ? a.createdAt.getTime() - b.createdAt.getTime()
          : b.createdAt.getTime() - a.createdAt.getTime();
      return diff !== 0
        ? diff
        : dir === 'asc'
          ? a.id.localeCompare(b.id)
          : b.id.localeCompare(a.id);
    });
    return rows;
  }

  function applyUserUpdate(target: UserRecord, data: Record<string, unknown>): UserRecord {
    const next = { ...target };
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (k === 'tokenVersion' && v && typeof v === 'object' && 'increment' in v) {
        next.tokenVersion += Number((v as { increment: number }).increment);
      } else {
        (next as Record<string, unknown>)[k] = v;
      }
    }
    users.set(next.id, next);
    return { ...next };
  }

  function matchOtpWhere(item: OtpChallengeRecord, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (!matchesIdFilter(item.id, where.id)) return false;
    if (where.emailHash !== undefined && item.emailHash !== where.emailHash) return false;
    if (where.purpose !== undefined && item.purpose !== where.purpose) return false;
    if (where.userId !== undefined && item.userId !== where.userId) return false;
    if (where.attempts !== undefined && item.attempts !== where.attempts) return false;
    if (where.consumedAt === null && item.consumedAt !== null) return false;
    if (
      where.consumedAt &&
      typeof where.consumedAt === 'object' &&
      !matchesDateFilter(item.consumedAt, where.consumedAt as Record<string, unknown>)
    ) {
      return false;
    }
    if (where.supersededAt === null && item.supersededAt !== null) return false;
    if (
      where.supersededAt &&
      typeof where.supersededAt === 'object' &&
      !matchesDateFilter(item.supersededAt, where.supersededAt as Record<string, unknown>)
    ) {
      return false;
    }
    if (where.expiresAt && !matchesDateFilter(item.expiresAt, where.expiresAt as Record<string, unknown>)) {
      return false;
    }
    if (where.createdAt && !matchesDateFilter(item.createdAt, where.createdAt as Record<string, unknown>)) {
      return false;
    }
    if (Array.isArray(where.OR)) {
      const anyMatch = (where.OR as Array<Record<string, unknown>>).some(sub => matchOtpWhere(item, sub));
      if (!anyMatch) return false;
    }
    return true;
  }

  function matchRefreshWhere(item: RefreshSessionRecord, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (!matchesIdFilter(item.id, where.id)) return false;
    if (where.userId !== undefined && item.userId !== where.userId) return false;
    if (where.tokenHash !== undefined && item.tokenHash !== where.tokenHash) return false;
    if (where.deviceLabel !== undefined && item.deviceLabel !== where.deviceLabel) return false;
    if (where.revokedAt === null && item.revokedAt !== null) return false;
    if (
      where.revokedAt &&
      typeof where.revokedAt === 'object' &&
      !matchesDateFilter(item.revokedAt, where.revokedAt as Record<string, unknown>)
    ) {
      return false;
    }
    if (where.expiresAt && !matchesDateFilter(item.expiresAt, where.expiresAt as Record<string, unknown>)) {
      return false;
    }
    if (where.createdAt && !matchesDateFilter(item.createdAt, where.createdAt as Record<string, unknown>)) {
      return false;
    }
    if (Array.isArray(where.OR)) {
      const anyMatch = (where.OR as Array<Record<string, unknown>>).some(sub => matchRefreshWhere(item, sub));
      if (!anyMatch) return false;
    }
    return true;
  }

  function matchEmailLogWhere(item: EmailDeliveryLogRecord, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (!matchesIdFilter(item.id, where.id)) return false;
    if (where.status !== undefined && item.status !== where.status) return false;
    if (where.purpose !== undefined && item.purpose !== where.purpose) return false;
    if (where.recipientHash !== undefined && item.recipientHash !== where.recipientHash) return false;
    if (where.createdAt && !matchesDateFilter(item.createdAt, where.createdAt as Record<string, unknown>)) {
      return false;
    }
    if (Array.isArray(where.OR)) {
      const anyMatch = (where.OR as Array<Record<string, unknown>>).some(sub => matchEmailLogWhere(item, sub));
      if (!anyMatch) return false;
    }
    return true;
  }

  let txQueue: Promise<unknown> = Promise.resolve();

  const client = {
    $connect: async () => { },
    $disconnect: async () => { },
    $queryRaw: async () => [{ ok: 1 }],
    $transaction: async <T>(arg: unknown): Promise<T> => {
      if (typeof arg === 'function') {
        const next = txQueue.then(() => (arg as (tx: unknown) => Promise<T>)(client));
        txQueue = next.then(
          () => undefined,
          () => undefined,
        );
        return next;
      }
      if (Array.isArray(arg)) {
        return (await Promise.all(arg)) as unknown as T;
      }
      throw new Error('Unsupported transaction argument');
    },
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) {
          const u = users.get(where.id);
          return u ? { ...u } : null;
        }
        if (where.email) {
          const emailLower = where.email.toLowerCase();
          for (const u of users.values()) {
            if (u.email.toLowerCase() === emailLower) return { ...u };
          }
        }
        return null;
      },
      findFirst: async ({ where }: { where?: { pendingEmail?: string; email?: string; id?: string } }) => {
        for (const u of users.values()) {
          if (where?.id && u.id !== where.id) continue;
          if (where?.email && u.email.toLowerCase() !== where.email.toLowerCase()) continue;
          if (where?.pendingEmail && u.pendingEmail?.toLowerCase() !== where.pendingEmail.toLowerCase()) continue;
          return { ...u };
        }
        return null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const emailLower = String(data.email).toLowerCase();
        for (const existing of users.values()) {
          if (existing.email.toLowerCase() === emailLower) {
            throw Object.assign(new Error('Unique constraint failed on the fields: (`email`)'), { code: 'P2002' });
          }
        }
        const record: UserRecord = {
          id: (data.id as string) ?? randomUUID(),
          email: emailLower,
          passwordHash: String(data.passwordHash),
          role: (data.role as string) ?? 'PARENT',
          status: (data.status as string) ?? 'ACTIVE',
          displayName: (data.displayName as string | null) ?? null,
          tokenVersion: Number(data.tokenVersion ?? 0),
          lastLoginAt: (data.lastLoginAt as Date | null) ?? null,
          totpSecretEnc: (data.totpSecretEnc as string | null) ?? null,
          totpEnabled: Boolean(data.totpEnabled ?? false),
          emailVerifiedAt: (data.emailVerifiedAt as Date | null) ?? null,
          emailOtpEnabled: Boolean(data.emailOtpEnabled ?? false),
          pendingEmail: (data.pendingEmail as string | null) ?? null,
          failedLoginCount: Number(data.failedLoginCount ?? 0),
          lockedUntil: (data.lockedUntil as Date | null) ?? null,
          preferences: data.preferences ?? null,
          createdAt: (data.createdAt as Date) ?? new Date(),
        };
        users.set(record.id, record);
        return { ...record };
      },
      update: async ({ where, data }: { where: { id?: string; email?: string }; data: Record<string, unknown> }) => {
        let target: UserRecord | undefined;
        if (where.id) target = users.get(where.id);
        else if (where.email) {
          for (const u of users.values()) {
            if (u.email.toLowerCase() === where.email.toLowerCase()) {
              target = u;
              break;
            }
          }
        }
        if (!target) throw new Error('User not found');
        let emailDup: UserRecord | undefined;
        if (data.email !== undefined) {
          const emailLower = String(data.email).toLowerCase();
          for (const existing of users.values()) {
            if (existing.id !== target.id && existing.email.toLowerCase() === emailLower) {
              emailDup = existing;
              break;
            }
          }
        }
        if (emailDup) {
          throw Object.assign(new Error('Unique constraint failed on the fields: (`email`)'), { code: 'P2002' });
        }
        return applyUserUpdate(target, data);
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { id?: string; email?: string };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const existing = await client.user.findUnique({ where });
        if (existing) {
          return client.user.update({ where: { id: existing.id }, data: update });
        }
        return client.user.create({ data: create });
      },
    },
    otpChallenge: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record: OtpChallengeRecord = {
          id: (data.id as string) ?? randomUUID(),
          userId: (data.userId as string | null) ?? null,
          emailHash: String(data.emailHash),
          recipientMasked: String(data.recipientMasked),
          purpose: String(data.purpose),
          codeHmac: String(data.codeHmac),
          salt: String(data.salt),
          attempts: Number(data.attempts ?? 0),
          maxAttempts: Number(data.maxAttempts ?? 5),
          expiresAt: data.expiresAt as Date,
          consumedAt: (data.consumedAt as Date | null) ?? null,
          supersededAt: (data.supersededAt as Date | null) ?? null,
          ipHash: (data.ipHash as string | null) ?? null,
          targetEmail: (data.targetEmail as string | null) ?? null,
          createdAt: (data.createdAt as Date) ?? new Date(),
        };
        otpChallenges.set(record.id, record);
        return { ...record };
      },
      findFirst: async ({ where }: { where?: Record<string, unknown>; orderBy?: unknown }) => {
        const matches = [...otpChallenges.values()].filter(item => matchOtpWhere(item, where));
        matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matches[0] ? { ...matches[0] } : null;
      },
      findMany: async ({
        where,
        orderBy,
        take,
      }: {
        where?: Record<string, unknown>;
        orderBy?: unknown;
        take?: number;
        select?: unknown;
      } = {}) => {
        let matches = [...otpChallenges.values()].filter(item => matchOtpWhere(item, where));
        sortByCreatedAtOrder(matches, orderBy, 'desc');
        if (take !== undefined) {
          matches = matches.slice(0, take);
        }
        return matches.map(m => ({ ...m }));
      },
      count: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        return [...otpChallenges.values()].filter(item => matchOtpWhere(item, where)).length;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = otpChallenges.get(where.id);
        if (!existing) throw new Error('OtpChallenge not found');
        const next = { ...existing, ...data } as OtpChallengeRecord;
        otpChallenges.set(next.id, next);
        return { ...next };
      },
      updateMany: async ({ where, data }: { where?: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const item of otpChallenges.values()) {
          if (matchOtpWhere(item, where)) {
            otpChallenges.set(item.id, { ...item, ...data } as OtpChallengeRecord);
            count += 1;
          }
        }
        return { count };
      },
      deleteMany: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        let count = 0;
        for (const item of [...otpChallenges.values()]) {
          if (matchOtpWhere(item, where)) {
            otpChallenges.delete(item.id);
            count += 1;
          }
        }
        return { count };
      },
    },
    emailDeliveryLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record: EmailDeliveryLogRecord = {
          id: (data.id as string) ?? randomUUID(),
          purpose: String(data.purpose),
          recipientMasked: String(data.recipientMasked),
          recipientHash: String(data.recipientHash),
          status: String(data.status ?? 'QUEUED'),
          providerMessageId: (data.providerMessageId as string | null) ?? null,
          errorCode: (data.errorCode as string | null) ?? null,
          attempt: Number(data.attempt ?? 1),
          createdAt: (data.createdAt as Date) ?? new Date(),
          sentAt: (data.sentAt as Date | null) ?? null,
        };
        emailLogs.set(record.id, record);
        return { ...record };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = emailLogs.get(where.id);
        if (!existing) throw new Error('EmailDeliveryLog not found');
        const next = { ...existing, ...data } as EmailDeliveryLogRecord;
        emailLogs.set(next.id, next);
        return { ...next };
      },
      count: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        return [...emailLogs.values()].filter(item => matchEmailLogWhere(item, where)).length;
      },
      findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        for (const item of emailLogs.values()) {
          if (matchEmailLogWhere(item, where)) {
            return { ...item };
          }
        }
        return null;
      },
      findMany: async ({
        where,
        orderBy,
        cursor,
        skip,
        take,
      }: {
        where?: Record<string, unknown>;
        orderBy?: unknown;
        cursor?: { id: string };
        skip?: number;
        take?: number;
        select?: unknown;
      } = {}) => {
        let rows = [...emailLogs.values()].filter(item => matchEmailLogWhere(item, where));
        sortByCreatedAtOrder(rows, orderBy, 'desc');
        if (cursor?.id) {
          const idx = rows.findIndex(r => r.id === cursor.id);
          if (idx >= 0) {
            rows = rows.slice(idx + (skip ?? 0));
          }
        } else if (skip) {
          rows = rows.slice(skip);
        }
        if (take !== undefined) {
          rows = rows.slice(0, take);
        }
        return rows.map(r => ({ ...r }));
      },
      deleteMany: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        let count = 0;
        for (const item of [...emailLogs.values()]) {
          if (matchEmailLogWhere(item, where)) {
            emailLogs.delete(item.id);
            count += 1;
          }
        }
        return { count };
      },
    },
    refreshSession: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record: RefreshSessionRecord = {
          id: (data.id as string) ?? randomUUID(),
          userId: String(data.userId),
          tokenHash: String(data.tokenHash),
          familyId: String(data.familyId ?? randomUUID()),
          deviceLabel: String(data.deviceLabel ?? DEFAULT_DEVICE_LABEL),
          lastUsedAt: (data.lastUsedAt as Date) ?? new Date(),
          revokedAt: (data.revokedAt as Date | null) ?? null,
          expiresAt: data.expiresAt as Date,
          createdAt: (data.createdAt as Date) ?? new Date(),
        };
        refreshSessions.set(record.id, record);
        return { ...record };
      },
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; tokenHash?: string };
        include?: { user?: boolean };
        select?: unknown;
      }) => {
        for (const s of refreshSessions.values()) {
          if (
            (where.id && s.id === where.id) ||
            (where.tokenHash && s.tokenHash === where.tokenHash)
          ) {
            if (include?.user) {
              const owner = users.get(s.userId);
              if (!owner) return null;
              return { ...s, user: { ...owner } };
            }
            return { ...s };
          }
        }
        return null;
      },
      findFirst: async ({ where }: { where?: Record<string, unknown> }) => {
        for (const s of refreshSessions.values()) {
          if (matchRefreshWhere(s, where)) return { ...s };
        }
        return null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const existing = refreshSessions.get(where.id);
        if (!existing) {
          throw Object.assign(new Error('Record to update not found'), { code: 'P2025' });
        }
        const updated = { ...existing, ...data } as RefreshSessionRecord;
        refreshSessions.set(where.id, updated);
        return { ...updated };
      },
      findMany: async ({
        where,
        orderBy,
        take,
      }: {
        where?: Record<string, unknown>;
        orderBy?: unknown;
        take?: number;
        select?: unknown;
      } = {}) => {
        let matches = [...refreshSessions.values()].filter(s => matchRefreshWhere(s, where));
        sortByCreatedAtOrder(matches, orderBy, 'desc');
        if (take !== undefined) {
          matches = matches.slice(0, take);
        }
        return matches.map(s => ({ ...s }));
      },
      count: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        return [...refreshSessions.values()].filter(s => matchRefreshWhere(s, where)).length;
      },
      updateMany: async ({ where, data }: { where?: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const s of refreshSessions.values()) {
          if (matchRefreshWhere(s, where)) {
            refreshSessions.set(s.id, { ...s, ...data } as RefreshSessionRecord);
            count += 1;
          }
        }
        return { count };
      },
      deleteMany: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        let count = 0;
        for (const s of [...refreshSessions.values()]) {
          if (matchRefreshWhere(s, where)) {
            refreshSessions.delete(s.id);
            count += 1;
          }
        }
        return { count };
      },
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record: SystemAuditEventRecord = {
          id: (data.id as string) ?? randomUUID(),
          actorId: String(data.actorId),
          action: String(data.action),
          targetType: String(data.targetType),
          targetId: String(data.targetId),
          reason: (data.reason as string | null) ?? null,
          createdAt: (data.createdAt as Date) ?? new Date(),
        };
        auditEvents.set(record.id, record);
        return { ...record };
      },
      findMany: async ({ where }: { where?: { actorId?: string; action?: string } } = {}) => {
        return [...auditEvents.values()]
          .filter(e => {
            if (where?.actorId && e.actorId !== where.actorId) return false;
            if (where?.action && e.action !== where.action) return false;
            return true;
          })
          .map(e => ({ ...e }));
      },
    },
  };

  return client as unknown as PrismaClient;
}
