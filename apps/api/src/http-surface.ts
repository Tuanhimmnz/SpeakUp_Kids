import type { INestApplication } from '@nestjs/common';
import { raw, type Request, type Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { z } from 'zod';
import {
  ErrorResponse,
  MAX_AUDIO_BYTES,
  SpeechResponse,
  analyzeVietnameseText,
  buildVietnamesePhonologicalCompanionHint,
  deriveLnMinimalFoil,
  detectPhonologicalPairGroup,
  evaluateTranscript,
  normalizeVietnameseText,
  selectCompanionDisplayTips,
  type PronunciationScoreResponseType,
} from '@speakup/contracts';
import { type ApiRequest, SafeErrorFilter } from './http.js';
import { speechTimeoutMs } from './lifecycle.js';
import {
  callSpeechWithOptionalContrast,
  deriveAnyFastPartialContrastFoil,
  derivePhonologicalMinimalFoil10Group,
  evaluateFastPartialAlignment,
  fuseHybridLnVerdict,
} from './ln-contrast-fusion.js';
import { Platform } from './platform.js';
import { authenticateClaims } from './security.js';
import {
  isRiffAudioPayload,
  mapCalibratedPronunciationToGameVoiceTurn,
  normalizeUpstreamPronunciationPayload,
  tryCallCalibratedPronunciationQuick,
  tryInspectWavDurationSeconds,
} from './voice-samples.js';

const ALLOWLISTED_MEDIA_SLUG = /^[a-z0-9-]+\.(svg|wav|png|jpg|jpeg|webp)$/;

const PUBLIC_MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.svg': 'image/svg+xml; charset=utf-8',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function sendPublicMediaNotFound(request: Request, response: Response): void {
  const correlationId = (request as ApiRequest).correlationId ?? randomUUID();
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.status(404).json(
    ErrorResponse.parse({
      code: 'NOT_FOUND',
      message: 'NOT_FOUND',
      correlationId,
    }),
  );
}

async function serveAllowlistedPublicAsset(
  request: Request,
  response: Response,
  publicRoot: string,
  subSegments: readonly string[],
  allowedExts: ReadonlySet<string>,
): Promise<void> {
  const fileName = subSegments[subSegments.length - 1] ?? '';
  if (!ALLOWLISTED_MEDIA_SLUG.test(fileName)) {
    sendPublicMediaNotFound(request, response);
    return;
  }
  const ext = extname(fileName).toLowerCase();
  const contentType = PUBLIC_MEDIA_MIME_BY_EXT[ext];
  if (!allowedExts.has(ext) || !contentType) {
    sendPublicMediaNotFound(request, response);
    return;
  }

  const rootResolved = resolve(publicRoot);
  const rootPrefix = rootResolved.endsWith(sep) ? rootResolved : rootResolved + sep;
  const candidatePath = resolve(rootResolved, ...subSegments);
  if (!candidatePath.startsWith(rootPrefix)) {
    sendPublicMediaNotFound(request, response);
    return;
  }

  try {
    const [realRoot, realCandidate] = await Promise.all([
      realpath(rootResolved),
      realpath(candidatePath),
    ]);
    const realRootPrefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
    if (!realCandidate.startsWith(realRootPrefix)) {
      sendPublicMediaNotFound(request, response);
      return;
    }
    response.setHeader('Content-Type', contentType);
    if (ext === '.wav') {
      response.setHeader('Accept-Ranges', 'bytes');
    }
    if (ext === '.svg') {
      response.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      );
      response.setHeader('X-Frame-Options', 'DENY');
    }
    response.setHeader('Cache-Control', 'public, max-age=3600');
    response.setHeader('X-Content-Type-Options', 'nosniff');

    const rangeHeader = request.headers.range;
    if (request.method === 'HEAD' && (ext !== '.wav' || typeof rangeHeader !== 'string')) {
      const fileStat = await stat(realCandidate);
      response.setHeader('Content-Length', String(fileStat.size));
      response.status(200).end();
      return;
    }

    const bytes = await readFile(realCandidate);
    if (ext === '.wav' && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const spec = rangeHeader.slice(6).trim();
      if (!spec.includes(',')) {
        const dashIdx = spec.indexOf('-');
        if (dashIdx >= 0) {
          const startPart = spec.slice(0, dashIdx).trim();
          const endPart = spec.slice(dashIdx + 1).trim();
          if (!startPart && /^\d+$/.test(endPart)) {
            const suffixLen = Number.parseInt(endPart, 10);
            if (suffixLen === 0 || bytes.byteLength === 0) {
              response.setHeader('Content-Range', `bytes */${bytes.byteLength}`);
              response.status(416).end();
              return;
            }
            const start = Math.max(0, bytes.byteLength - suffixLen);
            const end = bytes.byteLength - 1;
            const chunk = bytes.subarray(start, end + 1);
            response.setHeader('Content-Range', `bytes ${start}-${end}/${bytes.byteLength}`);
            response.setHeader('Content-Length', String(chunk.byteLength));
            if (request.method === 'HEAD') {
              response.status(206).end();
              return;
            }
            response.status(206).send(chunk);
            return;
          }
          if (/^\d+$/.test(startPart) && (!endPart || /^\d+$/.test(endPart))) {
            const rawStart = Number.parseInt(startPart, 10);
            const rawEnd = endPart ? Number.parseInt(endPart, 10) : bytes.byteLength - 1;
            if (!endPart || rawEnd >= rawStart) {
              if (rawStart >= bytes.byteLength || bytes.byteLength === 0) {
                response.setHeader('Content-Range', `bytes */${bytes.byteLength}`);
                response.status(416).end();
                return;
              }
              const start = rawStart;
              const end = Math.min(rawEnd, bytes.byteLength - 1);
              const chunk = bytes.subarray(start, end + 1);
              response.setHeader('Content-Range', `bytes ${start}-${end}/${bytes.byteLength}`);
              response.setHeader('Content-Length', String(chunk.byteLength));
              if (request.method === 'HEAD') {
                response.status(206).end();
                return;
              }
              response.status(206).send(chunk);
              return;
            }
          }
        }
      }
    }
    response.setHeader('Content-Length', String(bytes.byteLength));
    if (request.method === 'HEAD') {
      response.status(200).end();
      return;
    }
    response.status(200).send(bytes);
  } catch {
    sendPublicMediaNotFound(request, response);
  }
}

export function configureHttpSurface(
  app: INestApplication,
  options?: { webPublicDir?: string },
) {
  const expressApp = app.getHttpAdapter().getInstance();
  const trustProxy = process.env.TRUST_PROXY?.trim();
  if (trustProxy) {
    // Chỉ bật khi chạy sau reverse proxy (Caddy trên VPS); giá trị số = số hop proxy tin cậy.
    expressApp.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  }

  let resolvedPlatform: Platform | null = null;
  const modules = (
    app as unknown as {
      container?: {
        getModules?: () => Map<unknown, { providers?: Map<unknown, { instance?: unknown }> }>;
      };
    }
  ).container?.getModules?.();
  if (modules) {
    for (const mod of modules.values()) {
      const wrapper = mod.providers?.get(Platform);
      const inst = wrapper?.instance as Platform | undefined;
      if (inst) {
        resolvedPlatform = inst;
        break;
      }
    }
  }
  let resolvedPublicDir = options?.webPublicDir ?? process.env.WEB_PUBLIC_DIR?.trim();
  if (!resolvedPublicDir && resolvedPlatform && (resolvedPlatform as unknown as { webPublicDir?: string }).webPublicDir) {
    resolvedPublicDir = (resolvedPlatform as unknown as { webPublicDir?: string }).webPublicDir;
  }
  const publicRoot = resolve(resolvedPublicDir || 'apps/web/public');

  app.setGlobalPrefix('v1');
  const configuredOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
  const appEnvLower = (process.env.APP_ENV ?? '').trim().toLowerCase();
  const baseOrigins = configuredOrigin.includes(',')
    ? configuredOrigin.split(',').map(s => s.trim()).filter(Boolean)
    : [configuredOrigin.trim()].filter(Boolean);
  const hasOnlyHttpsOrigins = baseOrigins.length > 0 && baseOrigins.every(o => o.startsWith('https://'));
  if (appEnvLower !== 'production' && !(appEnvLower === 'demo' && hasOnlyHttpsOrigins)) {
    for (const extra of [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:3117',
      'http://127.0.0.1:3117',
    ]) {
      if (!baseOrigins.includes(extra)) baseOrigins.push(extra);
    }
  }
  const corsOrigin = baseOrigins.length === 1 ? baseOrigins[0]! : baseOrigins;
  app.enableCors({
    origin: corsOrigin,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Correlation-ID',
      'X-Target-Text',
      'X-Contrast-Text',
      'X-Adult-Voice-Consent',
      'X-Exercise-Id',
      'X-Minimal-Pair-Text',
      'X-Fast-Partial',
      'X-Candidates',
    ],
    exposedHeaders: ['X-Correlation-ID'],
  });
  app.use((request: ApiRequest, response: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    const header = request.headers['x-correlation-id'];
    request.correlationId = z.string().uuid().safeParse(header).success ? String(header) : randomUUID();
    response.setHeader('X-Correlation-ID', request.correlationId);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  expressApp.get('/cat.svg', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(req, res, publicRoot, ['cat.svg'], new Set(['.svg'])),
  );
  expressApp.get('/audio/curated-vi/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['audio', 'curated-vi', String(req.params.file ?? '')],
      new Set(['.wav']),
    ),
  );
  expressApp.get('/audio/curriculum-v30/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['audio', 'curriculum-v30', String(req.params.file ?? '')],
      new Set(['.wav']),
    ),
  );
  expressApp.get('/audio/ln-v1/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['audio', 'ln-v1', String(req.params.file ?? '')],
      new Set(['.wav']),
    ),
  );
  expressApp.get('/audio/v37-diverse/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['audio', 'v37-diverse', String(req.params.file ?? '')],
      new Set(['.wav']),
    ),
  );
  expressApp.get('/audio/v39-expanded/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['audio', 'v39-expanded', String(req.params.file ?? '')],
      new Set(['.wav']),
    ),
  );
  expressApp.get('/audio/v40-mega/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['audio', 'v40-mega', String(req.params.file ?? '')],
      new Set(['.wav']),
    ),
  );
  expressApp.get('/assets/4d/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['assets', '4d', String(req.params.file ?? '')],
      new Set(['.png', '.jpg', '.jpeg', '.webp']),
    ),
  );
  expressApp.get('/illustrations/items/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['illustrations', 'items', String(req.params.file ?? '')],
      new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp']),
    ),
  );
  expressApp.get('/illustrations/ln-v1/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['illustrations', 'ln-v1', String(req.params.file ?? '')],
      new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp']),
    ),
  );
  expressApp.get('/illustrations/v37-diverse/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['illustrations', 'v37-diverse', String(req.params.file ?? '')],
      new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp']),
    ),
  );
  expressApp.get('/illustrations/v39-expanded/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['illustrations', 'v39-expanded', String(req.params.file ?? '')],
      new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp']),
    ),
  );
  expressApp.get('/illustrations/v40-mega/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['illustrations', 'v40-mega', String(req.params.file ?? '')],
      new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp']),
    ),
  );
  expressApp.get('/illustrations/topics/:file', (req: Request, res: Response) =>
    serveAllowlistedPublicAsset(
      req,
      res,
      publicRoot,
      ['illustrations', 'topics', String(req.params.file ?? '')],
      new Set(['.svg']),
    ),
  );

  const handler = (request: Request, response: Response) => response.status(429).json(ErrorResponse.parse({ code: 'RATE_LIMITED', message: 'RATE_LIMITED', correlationId: (request as ApiRequest).correlationId ?? randomUUID() }));
  app.use('/voice-lab', rateLimit({ windowMs: 60_000, limit: 150, standardHeaders: 'draft-8', legacyHeaders: false, handler }));

  expressApp.get('/voice-lab/ready', async (req: Request, res: Response) => {
    const correlationId = (req as ApiRequest).correlationId ?? randomUUID();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const speechBase = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
    try {
      const upstream = await fetch(`${speechBase}/ready`, {
        headers: { 'X-Correlation-ID': correlationId },
        signal: AbortSignal.timeout(4000),
      });
      const body = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
      res.status(upstream.ok ? 200 : 503).json({
        ready: upstream.ok,
        status: typeof body.status === 'string' ? body.status : upstream.ok ? 'ready' : 'not_ready',
        code: typeof body.code === 'string' ? body.code : null,
        model: typeof body.model === 'string' ? body.model : null,
        revision: typeof body.revision === 'string' ? body.revision : null,
        warm: Boolean(body.warm),
        pronReady: typeof body.pronReady === 'boolean' ? body.pronReady : false,
        pronModel: typeof body.pronModel === 'string' ? body.pronModel : null,
        calibrated: Boolean(body.pronCalibrated),
      });
    } catch {
      res.status(503).json({
        ready: false,
        status: 'not_ready',
        code: 'SPEECH_UNAVAILABLE',
        model: null,
        revision: null,
        warm: false,
        pronReady: false,
        pronModel: null,
        calibrated: false,
      });
    }
  });

  const ALLOWED_VOICE_LAB_MIMES = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/x-m4a',
    'audio/m4a',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'application/octet-stream',
  ]);
  const MAX_CONCURRENT_VOICE_LAB = 4;
  let activeVoiceLabRequests = 0;

  expressApp.post(
    '/voice-lab/transcribe',
    async (req: Request, res: Response, next: (e?: unknown) => void) => {
      const correlationId = (req as ApiRequest).correlationId ?? randomUUID();
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const rejectPreBody = async (
        status: number,
        payload: Record<string, unknown>,
        drainSmall = true,
      ) => {
        const clNum = Number(req.headers['content-length']);
        if (drainSmall && Number.isFinite(clNum) && clNum > 0 && clNum <= 65_536 && !req.readableEnded) {
          await new Promise<void>(resolveDrain => {
            const done = () => resolveDrain();
            req.once('end', done);
            req.once('error', done);
            req.once('close', done);
            req.resume();
          });
        } else if (!Number.isFinite(clNum) || clNum > 65_536) {
          res.setHeader('Connection', 'close');
        }
        res.status(status).json(ErrorResponse.parse(payload));
      };

      if (req.headers['x-adult-voice-consent'] !== 'confirmed') {
        await rejectPreBody(403, {
          code: 'CONSENT_REQUIRED',
          message: 'CONSENT_REQUIRED',
          correlationId,
        });
        return;
      }

      const rawAppEnv = (process.env.APP_ENV ?? process.env.NODE_ENV ?? '').trim().toLowerCase();
      const envMode = rawAppEnv || (process.env.NODE_TEST_CONTEXT ? 'test' : 'development');
      const rawAuthHeader = req.headers.authorization;
      const requiresVoiceLabAuth =
        (envMode === 'production' && process.env.ALLOW_PUBLIC_VOICE_LAB !== 'true') ||
        (envMode !== 'development' &&
          envMode !== 'test' &&
          envMode !== 'demo' &&
          process.env.ALLOW_PUBLIC_VOICE_LAB !== 'true') ||
        (envMode === 'demo' && process.env.ALLOW_PUBLIC_VOICE_LAB === 'false');
      if (requiresVoiceLabAuth || typeof rawAuthHeader === 'string') {
        const platformInstance = resolvedPlatform;
        if (!platformInstance) {
          await rejectPreBody(401, {
            code: 'UNAUTHENTICATED',
            message: 'UNAUTHENTICATED',
            correlationId,
          });
          return;
        }
        try {
          const claims = authenticateClaims(rawAuthHeader, platformInstance.jwtSecret);
          await platformInstance.verifyAuthenticatedActor(claims.userId, claims.tokenVersion);
        } catch {
          await rejectPreBody(401, {
            code: 'UNAUTHENTICATED',
            message: 'UNAUTHENTICATED',
            correlationId,
          });
          return;
        }
      }

      const rawMime = String(req.headers['content-type'] ?? '');
      const baseMime = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
      if (!ALLOWED_VOICE_LAB_MIMES.has(baseMime)) {
        await rejectPreBody(415, {
          code: 'UNSUPPORTED_MEDIA',
          message: 'UNSUPPORTED_MEDIA',
          correlationId,
        });
        return;
      }

      const rawCl = req.headers['content-length'];
      if (typeof rawCl === 'string' && rawCl.trim() !== '') {
        const clVal = Number(rawCl);
        if (!Number.isInteger(clVal) || clVal < 0) {
          await rejectPreBody(
            400,
            {
              code: 'INVALID_INPUT',
              message: 'INVALID_INPUT',
              correlationId,
            },
            false,
          );
          return;
        }
        if (clVal > MAX_AUDIO_BYTES) {
          await rejectPreBody(
            413,
            {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'PAYLOAD_TOO_LARGE',
              correlationId,
            },
            false,
          );
          return;
        }
      }

      if (activeVoiceLabRequests >= MAX_CONCURRENT_VOICE_LAB) {
        await rejectPreBody(
          503,
          {
            code: 'SPEECH_UNAVAILABLE',
            message: 'SPEECH_UNAVAILABLE',
            reasonCode: 'MODEL_BUSY',
            correlationId,
          },
          false,
        );
        return;
      }

      next();
    },
    raw({ type: () => true, limit: '4mb' }),
    (err: unknown, req: Request, res: Response, next: (e?: unknown) => void) => {
      if (!err) {
        next();
        return;
      }
      const correlationId = (req as ApiRequest).correlationId ?? randomUUID();
      const isTooLarge =
        err instanceof Error && 'type' in err && (err as { type?: string }).type === 'entity.too.large';
      res.status(isTooLarge ? 413 : 400).json(
        ErrorResponse.parse({
          code: isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT',
          message: isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT',
          correlationId,
        }),
      );
    },
    async (req: Request, res: Response) => {
      const correlationId = (req as ApiRequest).correlationId ?? randomUUID();
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const rawMime = String(req.headers['content-type'] ?? '');
      const baseMime = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';

      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!buf.length) {
        res.status(400).json(
          ErrorResponse.parse({
            code: 'INVALID_AUDIO',
            message: 'INVALID_AUDIO',
            correlationId,
          }),
        );
        return;
      }
      if (buf.length > MAX_AUDIO_BYTES) {
        res.status(413).json(
          ErrorResponse.parse({
            code: 'PAYLOAD_TOO_LARGE',
            message: 'PAYLOAD_TOO_LARGE',
            correlationId,
          }),
        );
        return;
      }

      if (isRiffAudioPayload(buf) && tryInspectWavDurationSeconds(buf) === null) {
        res.status(422).json(
          ErrorResponse.parse({
            code: 'INVALID_AUDIO',
            message: 'INVALID_AUDIO',
            correlationId,
          }),
        );
        return;
      }

      if (activeVoiceLabRequests >= MAX_CONCURRENT_VOICE_LAB) {
        res.status(503).json(
          ErrorResponse.parse({
            code: 'SPEECH_UNAVAILABLE',
            message: 'SPEECH_UNAVAILABLE',
            reasonCode: 'MODEL_BUSY',
            correlationId,
          }),
        );
        return;
      }

      const decodeHeaderPhrase = (val: string | string[] | undefined): string => {
        const str = Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
        if (!str) return '';
        try {
          return decodeURIComponent(str).normalize('NFC').trim().slice(0, 160);
        } catch {
          return str.normalize('NFC').trim().slice(0, 160);
        }
      };

      const targetText = decodeHeaderPhrase(req.headers['x-target-text']);
      const contrastText = decodeHeaderPhrase(req.headers['x-contrast-text']);
      const rawFastHeader = req.headers['x-fast-partial'];
      const fastHeaderVal = Array.isArray(rawFastHeader) ? (rawFastHeader[0] ?? '') : (rawFastHeader ?? '');
      const rawPartialQuery = (req.query as Record<string, unknown> | undefined)?.partial;
      const fastPartial =
        fastHeaderVal === '1' ||
        fastHeaderVal === 'true' ||
        rawPartialQuery === '1' ||
        rawPartialQuery === 'true';

      const parseCandidatesHeader = (val: string | string[] | undefined): string[] => {
        const rawStr = Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
        if (!rawStr || !rawStr.trim()) return [];
        let decoded = rawStr.trim();
        if (!decoded.startsWith('[')) {
          try {
            decoded = decodeURIComponent(decoded).trim();
          } catch {
            // Keep raw header string
          }
        }
        try {
          const parsed = JSON.parse(decoded) as unknown;
          if (!Array.isArray(parsed)) return [];
          const seen = new Set<string>();
          const out: string[] = [];
          for (const item of parsed) {
            if (typeof item !== 'string') continue;
            const clean = normalizeVietnameseText(item).trim().slice(0, 160);
            if (!clean || !analyzeVietnameseText(clean).valid) continue;
            const key = clean.toLocaleLowerCase('vi-VN');
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(clean);
            if (out.length >= 6) break;
          }
          return out;
        } catch {
          return [];
        }
      };
      const xCandidates = parseCandidatesHeader(req.headers['x-candidates']);

      const speechBase = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
      const derivedFoil = targetText ? deriveLnMinimalFoil(targetText, contrastText || null) : null;
      const derived10GroupFoil =
        targetText && !contrastText && !derivedFoil
          ? derivePhonologicalMinimalFoil10Group(targetText, null)
          : null;
      const fallbackFastFoil =
        fastPartial && targetText && !contrastText && !derivedFoil && !derived10GroupFoil
          ? deriveAnyFastPartialContrastFoil(targetText, null)
          : null;
      const effectiveContrast =
        contrastText || derivedFoil?.foilText || derived10GroupFoil || fallbackFastFoil || '';
      activeVoiceLabRequests += 1;
      try {
        const cleanMime = baseMime === 'application/octet-stream' ? 'audio/webm' : baseMime;
        const timeoutMs = speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS);

        if (fastPartial || xCandidates.length > 0) {
          const isMultiCardPool = xCandidates.length > 1;
          const quickCandidates =
            xCandidates.length > 0
              ? xCandidates.length === 1 &&
                effectiveContrast &&
                analyzeVietnameseText(effectiveContrast).valid
                ? Array.from(
                    new Set([xCandidates[0]!, normalizeVietnameseText(effectiveContrast)]),
                  ).slice(0, 6)
                : xCandidates
              : targetText && analyzeVietnameseText(targetText).valid
                ? Array.from(
                    new Set([
                      normalizeVietnameseText(targetText),
                      ...(effectiveContrast && analyzeVietnameseText(effectiveContrast).valid
                        ? [normalizeVietnameseText(effectiveContrast)]
                        : []),
                    ]),
                  ).slice(0, 6)
                : [];

          if (quickCandidates.length > 0) {
            const quickProbe = await tryCallCalibratedPronunciationQuick({
              speechBase,
              audioBytes: buf,
              mimeType: cleanMime,
              candidates: quickCandidates,
              targetText: isMultiCardPool
                ? null
                : (targetText || quickCandidates[0] || null),
              learnerProfile: 'NORTH_STANDARD',
              correlationId,
              timeoutMs,
              maxDurationSeconds: 4.5,
            });
            if (quickProbe.kind === 'MODEL_BUSY') {
              res.status(503).json(
                ErrorResponse.parse({
                  code: 'SPEECH_UNAVAILABLE',
                  message: 'SPEECH_UNAVAILABLE',
                  reasonCode: 'MODEL_BUSY',
                  correlationId,
                }),
              );
              return;
            }
            if (quickProbe.kind === 'INVALID_AUDIO') {
              res.status(422).json(
                ErrorResponse.parse({
                  code: 'INVALID_AUDIO',
                  message: 'INVALID_AUDIO',
                  ...(quickProbe.reasonCode ? { reasonCode: quickProbe.reasonCode } : {}),
                  correlationId,
                }),
              );
              return;
            }
            if (quickProbe.kind === 'CALIBRATED') {
              const pronScore = quickProbe.score;
              const effectiveTargetForTurn = isMultiCardPool
                ? (pronScore.matchedTarget ?? pronScore.targetText ?? quickCandidates[0]!)
                : (targetText || quickCandidates[0]!);
              const effectiveFoilForTurn = isMultiCardPool ? null : (effectiveContrast || null);
              const turnDerivedLn = isMultiCardPool
                ? null
                : deriveLnMinimalFoil(effectiveTargetForTurn, effectiveFoilForTurn);
              const mappedTurn = mapCalibratedPronunciationToGameVoiceTurn({
                pronScore,
                targetText: effectiveTargetForTurn,
                acceptedAnswers: isMultiCardPool ? quickCandidates : [effectiveTargetForTurn],
                candidateFoil: effectiveFoilForTurn,
                derivedLnFoil: turnDerivedLn,
                ageBand: '7-8',
                dialectMode: 'STANDARD_SCHOOL',
                isFastPartial: fastPartial,
              });

              const speechDetected = mappedTurn.focusVerdict !== 'NO_SPEECH';
              const transcriptStr = mappedTurn.rawTranscript ?? '';
              const matchedSide: 'PRIMARY' | 'CONTRAST' | 'NEITHER' | 'NO_SPEECH' =
                mappedTurn.focusVerdict === 'TARGET_HEARD'
                  ? 'PRIMARY'
                  : mappedTurn.focusVerdict === 'FOIL_HEARD'
                    ? 'CONTRAST'
                    : speechDetected
                      ? 'NEITHER'
                      : 'NO_SPEECH';
              const lastSylEndSec =
                pronScore.syllables.length > 0 &&
                typeof pronScore.syllables[pronScore.syllables.length - 1]?.endMs === 'number'
                  ? Math.max(
                      0.1,
                      (pronScore.syllables[pronScore.syllables.length - 1]!.endMs ?? 500) / 1000,
                    )
                  : null;
              const durationSec = tryInspectWavDurationSeconds(buf) ?? lastSylEndSec ?? 0.5;
              const rmsVal = speechDetected ? 0.04 : 0.0005;
              const quality = {
                code: speechDetected ? ('OK' as const) : ('NO_SPEECH' as const),
                speechDetected,
                durationSeconds: durationSec,
                rms: rmsVal,
                clippingRatio: 0,
              };
              const syntheticSpeech = SpeechResponse.parse({
                schemaVersion: 1,
                transcript: speechDetected && transcriptStr ? transcriptStr : null,
                recognitionConfidence:
                  mappedTurn.focusVerdict === 'TARGET_HEARD'
                    ? 0.92
                    : speechDetected
                      ? 0.55
                      : null,
                confidenceKind: 'RECOGNITION_ONLY_NOT_PRONUNCIATION',
                quality,
                provenance: {
                  provider: 'local-onnx-pron',
                  model: pronScore.modelId,
                  revision: 'v2',
                  engine: 'onnxruntime',
                  preprocessingVersion: '16k-mono-pcm-v1',
                  language: 'vi',
                  promptUsed: false,
                },
                rawSignals: {},
                latencyMs: Math.max(1, Math.round(pronScore.latencyMs)),
              });

              const primaryEval =
                effectiveTargetForTurn && speechDetected && transcriptStr
                  ? evaluateTranscript({
                      transcript: transcriptStr,
                      acceptedAnswers: isMultiCardPool
                        ? [...quickCandidates]
                        : [effectiveTargetForTurn],
                      recognitionConfidence: syntheticSpeech.recognitionConfidence,
                    })
                  : null;
              const effectiveRef = effectiveTargetForTurn || transcriptStr;
              const hint = effectiveRef
                ? buildVietnamesePhonologicalCompanionHint({
                    targetText: effectiveRef,
                    observedTranscript: transcriptStr || undefined,
                    audience: 'ADULT_COMPANION_ONLY',
                  })
                : null;
              const displayTips = hint ? selectCompanionDisplayTips(hint, 4) : [];

              res.status(200).json({
                rawTranscript: transcriptStr,
                normalizedTranscript:
                  primaryEval?.normalizedTranscript ?? transcriptStr.normalize('NFC').trim(),
                speechDetected,
                durationSeconds: durationSec,
                rms: rmsVal,
                latencyMs: pronScore.latencyMs,
                modelName: pronScore.modelId,
                quality,
                speech: syntheticSpeech,
                targetText: (targetText || effectiveTargetForTurn) || null,
                contrastText: (effectiveContrast || contrastText) || null,
                matchedSide,
                focusVerdict: mappedTurn.focusVerdict,
                overallVerdict:
                  mappedTurn.focusVerdict === 'TARGET_HEARD'
                    ? 'CORRECT'
                    : mappedTurn.focusVerdict === 'FOIL_HEARD'
                      ? 'CONFUSED'
                      : pronScore.overallVerdict,
                matchedTarget:
                  mappedTurn.focusVerdict === 'TARGET_HEARD'
                    ? (isMultiCardPool
                        ? (pronScore.matchedTarget ?? effectiveTargetForTurn)
                        : effectiveTargetForTurn)
                    : isMultiCardPool && mappedTurn.focusVerdict === 'FOIL_HEARD'
                      ? (pronScore.matchedTarget ?? pronScore.targetText ?? null)
                      : (pronScore.matchedTarget ?? null),
                coachingHint: pronScore.coachingHint,
                candidateScores: pronScore.candidateScores ?? [],
                evidence: mappedTurn.evidence,
                errorDirection: mappedTurn.errorDirection,
                contrastMargin: mappedTurn.contrastMargin,
                targetLogProb: mappedTurn.targetLogProb,
                foilLogProb: mappedTurn.foilLogProb,
                prefixSpokenCount: mappedTurn.prefixSpokenCount ?? 0,
                foilPrefixSpokenCount: mappedTurn.foilPrefixSpokenCount ?? 0,
                ...(fastPartial ? { fastPartial: true } : {}),
                pairGroup: effectiveRef ? detectPhonologicalPairGroup(effectiveRef) : 'other',
                phonetics: effectiveRef ? analyzeVietnameseText(effectiveRef) : null,
                companionHint: hint
                  ? {
                      disclaimer: hint.disclaimer,
                      displayTips,
                      consonantFocuses: hint.consonantFocuses,
                      toneFocuses: hint.toneFocuses,
                      regionalDialectNotes: hint.regionalDialectNotes,
                    }
                  : null,
                evaluation: {
                  targetText: targetText || effectiveTargetForTurn || '',
                  contrastText: (effectiveContrast || contrastText) || null,
                  feedbackCode:
                    matchedSide === 'PRIMARY'
                      ? 'TARGET_MATCHED'
                      : speechDetected
                        ? 'NEEDS_REVIEW'
                        : 'RECORD_AGAIN',
                  targetMatched: matchedSide === 'PRIMARY',
                  contrastMatched: matchedSide === 'CONTRAST',
                  primary: primaryEval,
                  companionHint: hint
                    ? {
                        headline: hint.disclaimer,
                        displayTips,
                      }
                    : null,
                },
                pronunciationScore: pronScore,
                pronunciationModel: pronScore.modelId,
                calibrated: true,
                aiBadge: 'Do AI tạo',
                disclaimer: 'Có thể chưa chính xác',
              });
              return;
            }
          }
        }

        const speechCall = await callSpeechWithOptionalContrast({
          speechBase,
          audioBytes: buf,
          mimeType: baseMime === 'application/octet-stream' ? 'audio/webm' : baseMime,
          fileName: 'voice-lab-recording',
          correlationId,
          timeoutMs: speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS),
          targetCandidate: targetText || null,
          foilCandidate: effectiveContrast || null,
          fastPartial,
        });
        if (speechCall.status === 422) {
          res.status(422).json(
            ErrorResponse.parse({
              code: 'INVALID_AUDIO',
              message: 'INVALID_AUDIO',
              correlationId,
            }),
          );
          return;
        }
        if (speechCall.status !== 200 || !speechCall.result) {
          res.status(503).json(
            ErrorResponse.parse({
              code: 'SPEECH_UNAVAILABLE',
              message: 'SPEECH_UNAVAILABLE',
              ...(speechCall.busyReason ? { reasonCode: speechCall.busyReason } : {}),
              correlationId,
            }),
          );
          return;
        }

        let pronunciationScore: PronunciationScoreResponseType | null = null;
        if (!fastPartial && targetText && analyzeVietnameseText(targetText).valid) {
          const normalizedTargetForPron = normalizeVietnameseText(targetText);
          const pronTimeoutMs = Math.min(2500, speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS));
          try {
            const pronForm = new FormData();
            pronForm.append(
              'file',
              new Blob([new Uint8Array(buf)], {
                type: baseMime === 'application/octet-stream' ? 'audio/webm' : baseMime,
              }),
              'voice-lab-recording',
            );
            pronForm.append('target_text', normalizedTargetForPron);
            pronForm.append('learner_profile', 'NORTH_STANDARD');
            const pronRes = await fetch(`${speechBase}/pronunciation/score`, {
              method: 'POST',
              body: pronForm,
              headers: { 'X-Correlation-ID': correlationId },
              signal: AbortSignal.timeout(pronTimeoutMs),
            });
            if (pronRes.status === 200) {
              const rawPronJson = (await pronRes.json()) as unknown;
              if (
                rawPronJson &&
                typeof rawPronJson === 'object' &&
                Array.isArray((rawPronJson as Record<string, unknown>).syllables) &&
                (typeof (rawPronJson as Record<string, unknown>).overallVerdict === 'string' ||
                  typeof (rawPronJson as Record<string, unknown>).verdict === 'string')
              ) {
                pronunciationScore = normalizeUpstreamPronunciationPayload(
                  rawPronJson as Record<string, unknown>,
                  normalizedTargetForPron,
                  'NORTH_STANDARD',
                );
              }
            } else {
              await pronRes.arrayBuffer().catch(() => undefined);
            }
          } catch {
            pronunciationScore = null;
          }
        }

        const {
          speech,
          targetLogProb,
          foilLogProb,
          contrastMargin,
          targetWordLogProbs,
          foilWordLogProbs,
          targetMinTokenProb,
        } = speechCall.result;
        const fastEval =
          fastPartial && targetText
            ? evaluateFastPartialAlignment({
                targetText,
                foilText: effectiveContrast || null,
                speechDetected: speech.quality.code === 'OK' && speech.quality.speechDetected,
                targetLogProb,
                foilLogProb,
                contrastMargin,
                targetWordLogProbs,
                foilWordLogProbs,
              })
            : null;
        const transcriptStr =
          fastPartial && fastEval
            ? fastEval.isTargetHeard
              ? targetText
              : fastEval.partialTranscript
            : (speech.transcript ?? '');
        const speechUsable =
          speech.quality.code === 'OK' &&
          speech.quality.speechDetected &&
          Boolean(transcriptStr.trim());
        const primaryEval =
          targetText && speechUsable
            ? evaluateTranscript({
              transcript: transcriptStr,
              acceptedAnswers: [targetText],
              recognitionConfidence: speech.recognitionConfidence,
            })
            : null;
        const contrastEval =
          effectiveContrast && speechUsable
            ? evaluateTranscript({
              transcript: transcriptStr,
              acceptedAnswers: [effectiveContrast],
              recognitionConfidence: speech.recognitionConfidence,
            })
            : null;

        const fused =
          !fastPartial && targetText
            ? fuseHybridLnVerdict({
                targetText,
                acceptedAnswers: [targetText],
                explicitFoilText: effectiveContrast || null,
                rawTranscript: transcriptStr,
                speechDetected: speechUsable,
                ageBand: '7-8',
                targetLogProb,
                foilLogProb,
                contrastMargin,
                targetWordLogProbs,
                foilWordLogProbs,
                targetMinTokenProb,
              })
            : null;

        let resolvedFocusVerdict: 'TARGET_HEARD' | 'FOIL_HEARD' | 'UNSURE' | 'NO_SPEECH' | null =
          fastPartial && fastEval
            ? fastEval.isTargetHeard
              ? ('TARGET_HEARD' as const)
              : speech.quality.speechDetected
                ? ('UNSURE' as const)
                : ('NO_SPEECH' as const)
            : (fused?.focusVerdict ?? null);

        let matchedSide: 'PRIMARY' | 'CONTRAST' | 'NEITHER' | 'NO_SPEECH' = speechUsable
          ? 'NEITHER'
          : 'NO_SPEECH';
        if (fastPartial && fastEval) {
          matchedSide = fastEval.isTargetHeard
            ? 'PRIMARY'
            : speech.quality.speechDetected
              ? 'NEITHER'
              : 'NO_SPEECH';
        } else if (fused?.focusVerdict === 'FOIL_HEARD') {
          matchedSide = 'CONTRAST';
        } else if (
          fused?.focusVerdict === 'TARGET_HEARD' ||
          primaryEval?.feedbackCode === 'TARGET_MATCHED'
        ) {
          matchedSide = 'PRIMARY';
        } else if (contrastEval?.feedbackCode === 'TARGET_MATCHED') {
          matchedSide = 'CONTRAST';
        }

        if (pronunciationScore && speech.quality.speechDetected && pronunciationScore.calibrated) {
          if (
            pronunciationScore.overallVerdict === 'CONFUSED' &&
            resolvedFocusVerdict === 'TARGET_HEARD'
          ) {
            resolvedFocusVerdict = effectiveContrast ? 'FOIL_HEARD' : 'UNSURE';
            matchedSide = effectiveContrast ? 'CONTRAST' : 'NEITHER';
          } else if (
            pronunciationScore.overallVerdict === 'CORRECT' &&
            (resolvedFocusVerdict === 'UNSURE' || resolvedFocusVerdict === null) &&
            matchedSide === 'NEITHER'
          ) {
            resolvedFocusVerdict = 'TARGET_HEARD';
            matchedSide = 'PRIMARY';
          }
        }

        const effectiveRef = targetText || transcriptStr;
        const hint = effectiveRef
          ? buildVietnamesePhonologicalCompanionHint({
            targetText: effectiveRef,
            observedTranscript: transcriptStr || undefined,
            audience: 'ADULT_COMPANION_ONLY',
          })
          : null;

        const displayTips = hint ? selectCompanionDisplayTips(hint, 4) : [];
        const normalizedText =
          primaryEval?.normalizedTranscript ??
          contrastEval?.normalizedTranscript ??
          transcriptStr.normalize('NFC').trim();

        res.status(200).json({
          rawTranscript: transcriptStr,
          normalizedTranscript: normalizedText,
          speechDetected: speech.quality.speechDetected,
          durationSeconds: speech.quality.durationSeconds,
          rms: speech.quality.rms,
          latencyMs: speech.latencyMs,
          modelName: speech.provenance.model,
          quality: speech.quality,
          speech,
          targetText: targetText || null,
          contrastText: (effectiveContrast || contrastText) || null,
          matchedSide,
          focusVerdict: resolvedFocusVerdict,
          evidence: fused?.evidence ?? null,
          errorDirection: fused?.errorDirection ?? null,
          contrastMargin: fused?.contrastMargin ?? contrastMargin,
          targetLogProb,
          foilLogProb,
          ...(fastPartial
            ? {
                fastPartial: true,
                prefixSpokenCount: fastEval?.prefixSpokenCount ?? 0,
                foilPrefixSpokenCount: fastEval?.foilPrefixSpokenCount ?? 0,
              }
            : {}),
          pairGroup: effectiveRef ? detectPhonologicalPairGroup(effectiveRef) : 'other',
          phonetics: effectiveRef ? analyzeVietnameseText(effectiveRef) : null,
          companionHint: hint
            ? {
              disclaimer: hint.disclaimer,
              displayTips,
              consonantFocuses: hint.consonantFocuses,
              toneFocuses: hint.toneFocuses,
              regionalDialectNotes: hint.regionalDialectNotes,
            }
            : null,
          evaluation: {
            targetText: targetText || '',
            contrastText: (effectiveContrast || contrastText) || null,
            feedbackCode:
              primaryEval?.feedbackCode ?? (speechUsable ? 'NEEDS_REVIEW' : 'RECORD_AGAIN'),
            targetMatched: matchedSide === 'PRIMARY',
            contrastMatched: matchedSide === 'CONTRAST',
            primary: primaryEval,
            companionHint: hint
              ? {
                headline: hint.disclaimer,
                displayTips,
              }
              : null,
          },
          pronunciationScore: pronunciationScore ?? null,
          pronunciationModel: pronunciationScore?.modelId ?? null,
          calibrated: Boolean(pronunciationScore?.calibrated),
          aiBadge: 'Do AI tạo',
          disclaimer: 'Có thể chưa chính xác',
        });
      } catch {
        res.status(503).json(
          ErrorResponse.parse({
            code: 'SPEECH_UNAVAILABLE',
            message: 'SPEECH_UNAVAILABLE',
            correlationId,
          }),
        );
      } finally {
        activeVoiceLabRequests = Math.max(0, activeVoiceLabRequests - 1);
      }
    },
  );

  app.use('/v1/auth', rateLimit({ windowMs: 60_000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false, handler }));
  app.use('/v1/ai', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, handler }));
  app.use('/v1', rateLimit({ windowMs: 60_000, limit: 360, standardHeaders: 'draft-8', legacyHeaders: false, handler }));
  const gameVoiceTurnLimiter = rateLimit({
    windowMs: 60_000,
    limit: 150,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler,
  });
  const dailyTurnLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req: Request) => {
      if (
        resolvedPlatform?.jwtSecret &&
        typeof req.headers.authorization === 'string' &&
        req.headers.authorization.startsWith('Bearer ')
      ) {
        try {
          const claims = authenticateClaims(req.headers.authorization, resolvedPlatform.jwtSecret);
          return `user:${claims.userId}`;
        } catch {
          // Fall back to IP bucket when token validation fails
        }
      }
      return `ip:${ipKeyGenerator(req.ip ?? '127.0.0.1')}`;
    },
    handler,
  });
  const rawAudioParser = raw({ type: () => true, limit: '4mb' });
  app.use('/v1/children', (req: Request, res: Response, next: (e?: unknown) => void) => {
    if (req.method === 'POST' && /\/daily-turn(?:\?|$)/.test(req.url)) {
      dailyTurnLimiter(req, res, next);
      return;
    }
    if (
      req.method === 'POST' &&
      /\/(?:game-voice-turn|pronunciation-score|pronunciation-quick)(?:\?|$)/.test(req.url) &&
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      if (resolvedPlatform?.jwtSecret) {
        try {
          authenticateClaims(req.headers.authorization, resolvedPlatform.jwtSecret);
        } catch {
          next();
          return;
        }
      }
      if (resolvedPlatform?.isGameVoiceTurnBusy()) {
        const correlationId = (req as ApiRequest).correlationId ?? randomUUID();
        const clNum = Number(req.headers['content-length']);
        const sendBusy503 = () => {
          res.status(503).json(
            ErrorResponse.parse({
              code: 'SPEECH_UNAVAILABLE',
              message: 'SPEECH_UNAVAILABLE',
              reasonCode: 'MODEL_BUSY',
              correlationId,
            }),
          );
        };
        if (Number.isFinite(clNum) && clNum > 0 && clNum <= 65_536 && !req.readableEnded) {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            sendBusy503();
          };
          req.once('end', finish);
          req.once('error', finish);
          req.once('close', finish);
          req.resume();
          return;
        }
        if (!Number.isFinite(clNum) || clNum > 65_536) {
          res.setHeader('Connection', 'close');
          req.resume();
        }
        sendBusy503();
        return;
      }
      gameVoiceTurnLimiter(req, res, (limitErr?: unknown) => {
        if (limitErr) {
          next(limitErr);
          return;
        }
        rawAudioParser(req, res, next);
      });
      return;
    }
    next();
  });
  const attemptAudioUploadLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler,
  });
  const voiceSampleAudioUploadLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler,
  });
  const attemptAudioParser = raw({ type: 'audio/*', limit: '4mb' });
  app.use('/v1/attempts', (req: Request, res: Response, next: (e?: unknown) => void) => {
    if (
      req.method === 'PUT' &&
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      if (resolvedPlatform?.jwtSecret) {
        try {
          authenticateClaims(req.headers.authorization, resolvedPlatform.jwtSecret);
        } catch {
          next();
          return;
        }
      }
      attemptAudioUploadLimiter(req, res, (limitErr?: unknown) => {
        if (limitErr) {
          next(limitErr);
          return;
        }
        attemptAudioParser(req, res, next);
      });
      return;
    }
    next();
  });
  app.use('/v1/admin/voice-samples', (req: Request, res: Response, next: (e?: unknown) => void) => {
    if (
      req.method === 'PUT' &&
      /\/audio(?:\?|$)/.test(req.url) &&
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      if (resolvedPlatform?.jwtSecret) {
        try {
          authenticateClaims(req.headers.authorization, resolvedPlatform.jwtSecret);
        } catch {
          next();
          return;
        }
      }
      voiceSampleAudioUploadLimiter(req, res, (limitErr?: unknown) => {
        if (limitErr) {
          next(limitErr);
          return;
        }
        rawAudioParser(req, res, next);
      });
      return;
    }
    next();
  });
  app.useGlobalFilters(new SafeErrorFilter());
}
