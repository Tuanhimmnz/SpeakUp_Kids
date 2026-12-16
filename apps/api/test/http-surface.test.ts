import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { Body, Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { HealthResponse } from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { Platform } from '../src/platform.js';

@Controller()
class TransportProbe {
  @Post('auth/probe')
  echo(@Body() body: unknown) { return body; }
}

@Module({ controllers: [TransportProbe] })
class TransportProbeModule {}

test('HTTP rate-limit errors preserve the public correlation envelope', async () => {
  const app = await NestFactory.create(TransportProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const address = app.getHttpServer().address();
    const url = 'http://127.0.0.1:' + address.port + '/v1/auth/probe';
    for (let iteration = 0; iteration < 15; iteration++) {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(response.status, 201);
      await response.arrayBuffer();
    }
    const correlationId = randomUUID();
    const response = await fetch(url, { method: 'POST', headers: { 'X-Correlation-ID': correlationId } });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('x-correlation-id'), correlationId);
    assert.deepEqual(await response.json(), { code: 'RATE_LIMITED', message: 'RATE_LIMITED', correlationId });
  } finally { await app.close(); }
});

test('malformed JSON is a safe 400 error with a server correlation ID', async () => {
  const app = await NestFactory.create(TransportProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const address = app.getHttpServer().address();
    const response = await fetch('http://127.0.0.1:' + address.port + '/v1/auth/probe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Correlation-ID': 'untrusted-not-a-uuid' }, body: '{invalid-private-input' });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.deepEqual(body, { code: 'INVALID_INPUT', message: 'INVALID_INPUT', correlationId: response.headers.get('x-correlation-id') });
    assert.ok(body.correlationId);
    assert.match(body.correlationId, /^[0-9a-f-]{36}$/);
  } finally { await app.close(); }
});

test('V26: configureHttpSurface enforces Voice Lab consent/auth/MIME/size guards, SVG sandbox CSP, and RFC 9110 WAV Range handling', async () => {
  const app = await NestFactory.create(TransportProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const address = app.getHttpServer().address();
    const base = 'http://127.0.0.1:' + address.port;

    // 1. Voice Lab consent & media & empty-body & bad-auth guardrails
    const noConsent = await fetch(base + '/voice-lab/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: Buffer.from('RIFF0000WAVE'),
    });
    assert.equal(noConsent.status, 403);
    assert.equal((await noConsent.json()).code, 'CONSENT_REQUIRED');

    const staleGuestAuth = await fetch(base + '/voice-lab/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        Authorization: 'Bearer invalid.jwt.token',
      },
      body: Buffer.from('RIFF0000WAVE'),
    });
    assert.equal(staleGuestAuth.status, 422);
    assert.equal((await staleGuestAuth.json()).code, 'INVALID_AUDIO');

    const prevAppEnv = process.env.APP_ENV;
    const prevAllowPublic = process.env.ALLOW_PUBLIC_VOICE_LAB;
    process.env.APP_ENV = 'production';
    delete process.env.ALLOW_PUBLIC_VOICE_LAB;
    try {
      const badAuth = await fetch(base + '/voice-lab/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav',
          'X-Adult-Voice-Consent': 'confirmed',
          Authorization: 'Bearer invalid.jwt.token',
        },
        body: Buffer.from('RIFF0000WAVE'),
      });
      assert.equal(badAuth.status, 401);
      assert.equal((await badAuth.json()).code, 'UNAUTHENTICATED');
    } finally {
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevAllowPublic === undefined) delete process.env.ALLOW_PUBLIC_VOICE_LAB;
      else process.env.ALLOW_PUBLIC_VOICE_LAB = prevAllowPublic;
    }

    const badMime = await fetch(base + '/voice-lab/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'X-Adult-Voice-Consent': 'confirmed',
      },
      body: 'plain-text-not-audio',
    });
    assert.equal(badMime.status, 415);
    assert.equal((await badMime.json()).code, 'UNSUPPORTED_MEDIA');

    const emptyBody = await fetch(base + '/voice-lab/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
      },
      body: Buffer.alloc(0),
    });
    assert.equal(emptyBody.status, 400);
    assert.equal((await emptyBody.json()).code, 'INVALID_AUDIO');

    // 2. Allowlisted SVG security headers (CSP sandbox + X-Frame-Options: DENY + no Accept-Ranges)
    const svgHead = await fetch(base + '/cat.svg', { method: 'HEAD' });
    assert.equal(svgHead.status, 200);
    assert.match(String(svgHead.headers.get('content-security-policy')), /sandbox/);
    assert.equal(svgHead.headers.get('x-frame-options'), 'DENY');
    assert.equal(svgHead.headers.get('accept-ranges'), null);

    // 3. RFC 9110 WAV Range: 206 Partial Content, suffix range, 416 Unsatisfiable, and 200 fallback on malformed Range
    const wavHead = await fetch(base + '/audio/curated-vi/la.wav', { method: 'HEAD' });
    assert.equal(wavHead.status, 200);
    assert.equal(wavHead.headers.get('accept-ranges'), 'bytes');
    const totalBytes = Number(wavHead.headers.get('content-length'));
    assert.ok(totalBytes > 512);

    const wav206 = await fetch(base + '/audio/curated-vi/la.wav', {
      headers: { Range: 'bytes=0-63' },
    });
    assert.equal(wav206.status, 206);
    assert.equal((await wav206.arrayBuffer()).byteLength, 64);

    const wavSuffix = await fetch(base + '/audio/curated-vi/la.wav', {
      headers: { Range: 'bytes=-64' },
    });
    assert.equal(wavSuffix.status, 206);
    assert.equal((await wavSuffix.arrayBuffer()).byteLength, 64);

    const wav416 = await fetch(base + '/audio/curated-vi/la.wav', {
      headers: { Range: `bytes=${totalBytes + 100}-${totalBytes + 200}` },
    });
    assert.equal(wav416.status, 416);
    await wav416.arrayBuffer();

    const wavMalformed = await fetch(base + '/audio/curated-vi/la.wav', {
      headers: { Range: 'bytes=100-20' },
    });
    assert.equal(wavMalformed.status, 200);
    assert.equal((await wavMalformed.arrayBuffer()).byteLength, totalBytes);
  } finally {
    await app.close();
  }
});

@Module({
  controllers: [ApiController],
  providers: [{ provide: Platform, useValue: {} }],
})
class ApiControllerSurfaceModule {}

test('T1.2: live ApiController returns clean /v1/health without demo flags and 404 on /v1/auth/demo-login and /v1/auth/demo-sandbox-login', async () => {
  const app = await NestFactory.create(ApiControllerSurfaceModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const address = app.getHttpServer().address();
    const base = 'http://127.0.0.1:' + address.port;

    const healthRes = await fetch(base + '/v1/health');
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.deepEqual(healthJson, { status: 'ok', schemaVersion: 1 });
    assert.deepEqual(HealthResponse.parse(healthJson), { status: 'ok', schemaVersion: 1 });

    for (const removedRoute of ['/v1/auth/demo-login', '/v1/auth/demo-sandbox-login']) {
      const demoRes = await fetch(base + removedRoute, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'PARENT' }),
      });
      assert.equal(demoRes.status, 404);
      const errBody = await demoRes.json();
      assert.equal(errBody.code, 'NOT_FOUND');
    }
  } finally {
    await app.close();
  }
});

test('Wave A: /voice-lab/transcribe enriches with ONNX 3-part pronunciationScore, guards Whisper false-praise, rescues UNSURE via Child-VTLN, and degrades cleanly on 404/503', async () => {
  let pronMode: 'CALIBRATED_CONFUSED' | 'CALIBRATED_CORRECT' | 'UNCALIBRATED_CONFUSED' | 'HTTP_404' | 'HTTP_503' =
    'CALIBRATED_CONFUSED';
  let whisperMode: 'FALSE_PRAISE_TARGET' | 'UNSURE_CLOSE' = 'FALSE_PRAISE_TARGET';
  let lastPronBodyText = '';

  const mockSpeech = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', ch => chunks.push(ch as Buffer));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      if (req.url?.startsWith('/v1/contrast-scores')) {
        const m = /name="candidates"\r\n\r\n(\[[^\r\n]+\])/.exec(bodyStr);
        const cands = m ? (JSON.parse(m[1]!) as string[]) : ['nón lá', 'lón lá'];
        const candidatesPayload = cands.map(text => {
          const isTarget = text === 'nón lá';
          if (whisperMode === 'FALSE_PRAISE_TARGET') {
            return {
              text,
              meanLogProb: isTarget ? -0.22 : -1.35,
              minTokenProb: isTarget ? 0.82 : 0.21,
              tokenCount: 4,
              wordLogProbs: isTarget ? [-0.2, -0.24] : [-1.9, -0.8],
            };
          }
          // UNSURE_CLOSE: weak ambiguous margin between target and foil
          return {
            text,
            meanLogProb: isTarget ? -0.62 : -0.58,
            minTokenProb: 0.45,
            tokenCount: 4,
            wordLogProbs: isTarget ? [-0.64, -0.6] : [-0.56, -0.6],
          };
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            transcript: whisperMode === 'FALSE_PRAISE_TARGET' ? 'nón lá' : 'món lá',
            recognitionConfidence: null,
            confidenceKind: null,
            calibrated: false,
            candidates: candidatesPayload,
            quality: {
              durationSeconds: 1.1,
              rms: 0.09,
              clippingRatio: 0,
              speechDetected: true,
              code: 'OK',
            },
            provenance: {
              provider: 'local-faster-whisper',
              model: 'phowhisper-small',
              revision: '0123456789abcdef0123456789abcdef01234567',
              engine: 'faster-whisper-ct2',
              preprocessingVersion: 'vi-vad-v2',
              language: 'vi',
              promptUsed: false,
            },
            asrOutcome: 'TRANSCRIBED',
            latencyMs: 78.5,
            rawSignals: { decodePasses: 1 },
          }),
        );
        return;
      }

      if (req.url === '/pronunciation/score') {
        lastPronBodyText = bodyStr;
        if (pronMode === 'HTTP_404') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'NOT_FOUND' }));
          return;
        }
        if (pronMode === 'HTTP_503') {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 'MODEL_BUSY', message: 'MODEL_BUSY' }));
          return;
        }
        const isCorrect = pronMode === 'CALIBRATED_CORRECT';
        const isCalibrated = pronMode !== 'UNCALIBRATED_CONFUSED';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 2,
            targetText: 'nón lá',
            learnerProfile: 'NORTH_STANDARD',
            overallVerdict: isCorrect ? 'CORRECT' : 'CONFUSED',
            coachingHint: isCorrect
              ? 'Tuyệt vời! Con phát âm rõ cả âm đầu, vần và thanh điệu!'
              : 'Tiếng "nón" đang nghiêng sang âm đầu l-, mình ngân nhẹ mũi n- nhé!',
            syllables: [
              {
                text: 'nón',
                initial: {
                  expected: 'n',
                  heard: isCorrect ? 'n' : 'l',
                  gop: isCorrect ? -0.12 : -2.4,
                  margin: isCorrect ? 1.15 : -0.82,
                  ok: isCorrect,
                },
                rime: { expected: 'on', heard: 'on', gop: -0.1, margin: 1.2, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.08, margin: 1.3, ok: true },
                verdict: isCorrect ? 'CORRECT' : 'CONFUSED',
                hint: isCorrect ? 'Con đọc rõ tiếng "nón" rồi!' : 'Ngân nhẹ mũi n- ở tiếng "nón" nhé!',
                startMs: 30,
                endMs: 360,
              },
              {
                text: 'lá',
                initial: { expected: 'l', heard: 'l', gop: -0.11, margin: 1.1, ok: true },
                rime: { expected: 'a', heard: 'a', gop: -0.09, margin: 1.4, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.07, margin: 1.35, ok: true },
                verdict: 'CORRECT',
                hint: 'Con đọc rõ tiếng "lá" rồi!',
                startMs: 370,
                endMs: 680,
              },
            ],
            latencyMs: 28.4,
            modelId: 'wav2vec2-vi-north-pron-v2',
            calibrated: isCalibrated,
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>(resolveListen => mockSpeech.listen(0, '127.0.0.1', () => resolveListen()));
  const speechPort = (mockSpeech.address() as AddressInfo).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${speechPort}`;

  const app = await NestFactory.create(TransportProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  const apiPort = (app.getHttpServer().address() as AddressInfo).port;
  const wavBuf = buildDeterministicWav16kMono(600, 320);

  try {
    // 1. Calibrated ONNX CONFUSED blocks Whisper false-praise and returns 3-part syllables
    whisperMode = 'FALSE_PRAISE_TARGET';
    pronMode = 'CALIBRATED_CONFUSED';
    const confusedRes = await fetch(`http://127.0.0.1:${apiPort}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Contrast-Text': encodeURIComponent('lón lá'),
      },
      body: new Uint8Array(wavBuf),
    });
    assert.equal(confusedRes.status, 200);
    const confusedBody = (await confusedRes.json()) as Record<string, any>;
    assert.match(lastPronBodyText, /NORTH_STANDARD/);
    assert.equal(confusedBody.calibrated, true);
    assert.equal(confusedBody.pronunciationModel, 'wav2vec2-vi-north-pron-v2');
    assert.ok(confusedBody.pronunciationScore);
    assert.equal(confusedBody.pronunciationScore.overallVerdict, 'CONFUSED');
    assert.equal(confusedBody.pronunciationScore.syllables.length, 2);
    assert.equal(confusedBody.pronunciationScore.syllables[0].initial.expected, 'n');
    assert.equal(confusedBody.pronunciationScore.syllables[0].initial.heard, 'l');
    assert.equal(confusedBody.pronunciationScore.syllables[0].initial.ok, false);
    assert.equal(confusedBody.focusVerdict, 'FOIL_HEARD');
    assert.equal(confusedBody.matchedSide, 'CONTRAST');
    assert.equal(confusedBody.evaluation.targetMatched, false);
    assert.equal(confusedBody.evaluation.contrastMatched, true);

    // 2. Calibrated ONNX CORRECT rescues Whisper UNSURE via Child-VTLN rescue
    whisperMode = 'UNSURE_CLOSE';
    pronMode = 'CALIBRATED_CORRECT';
    const rescuedRes = await fetch(`http://127.0.0.1:${apiPort}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Contrast-Text': encodeURIComponent('lón lá'),
      },
      body: new Uint8Array(wavBuf),
    });
    assert.equal(rescuedRes.status, 200);
    const rescuedBody = (await rescuedRes.json()) as Record<string, any>;
    assert.equal(rescuedBody.calibrated, true);
    assert.equal(rescuedBody.pronunciationScore.overallVerdict, 'CORRECT');
    assert.equal(rescuedBody.focusVerdict, 'TARGET_HEARD');
    assert.equal(rescuedBody.matchedSide, 'PRIMARY');
    assert.equal(rescuedBody.evaluation.targetMatched, true);
    assert.equal(rescuedBody.evaluation.contrastMatched, false);

    // 3. Uncalibrated ONNX response keeps calibrated: false and does not override Whisper verdict
    whisperMode = 'FALSE_PRAISE_TARGET';
    pronMode = 'UNCALIBRATED_CONFUSED';
    const uncalRes = await fetch(`http://127.0.0.1:${apiPort}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Contrast-Text': encodeURIComponent('lón lá'),
      },
      body: new Uint8Array(wavBuf),
    });
    assert.equal(uncalRes.status, 200);
    const uncalBody = (await uncalRes.json()) as Record<string, any>;
    assert.equal(uncalBody.calibrated, false);
    assert.equal(uncalBody.focusVerdict, 'TARGET_HEARD');
    assert.equal(uncalBody.matchedSide, 'PRIMARY');

    // 4. Upstream 404 (and 503) on /pronunciation/score degrades cleanly with pronunciationScore: null & calibrated: false
    for (const fallbackMode of ['HTTP_404', 'HTTP_503'] as const) {
      pronMode = fallbackMode;
      const degRes = await fetch(`http://127.0.0.1:${apiPort}/voice-lab/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav',
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent('nón lá'),
          'X-Contrast-Text': encodeURIComponent('lón lá'),
        },
        body: new Uint8Array(wavBuf),
      });
      assert.equal(degRes.status, 200);
      const degBody = (await degRes.json()) as Record<string, any>;
      assert.equal(degBody.pronunciationScore, null);
      assert.equal(degBody.pronunciationModel, null);
      assert.equal(degBody.calibrated, false);
      assert.equal(degBody.focusVerdict, 'TARGET_HEARD');
      assert.equal(degBody.matchedSide, 'PRIMARY');
    }
  } finally {
    await app.close();
    if (prevSpeechUrl === undefined) {
      delete process.env.SPEECH_URL;
    } else {
      process.env.SPEECH_URL = prevSpeechUrl;
    }
    await new Promise<void>(resolveClose => mockSpeech.close(() => resolveClose()));
  }
});
