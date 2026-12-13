import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Body, Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { HealthResponse } from '@speakup/contracts';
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
