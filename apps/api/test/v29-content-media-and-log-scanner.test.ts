import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  PUBLIC_ASSET_CACHE_MAX_ENTRIES,
  buildDeterministicWav16kMono,
  checkContentApprovalReadiness,
  clearPublicAssetInspectionCache,
  getPublicAssetInspectionCacheStats,
  isStructurallyValidWav,
  sniffMediaMime,
  validateContentReviewApproval,
  validateExerciseMedia,
} from '../src/content-media.js';
import { redactSensitiveLogText, scanLogTextForSensitiveData } from '../src/log-scanner.js';

const KSDATAFORMAT_GUID_TAIL_HEX = '00001000800000aa00389b71';

function buildExtensibleWavBuffer(opts: {
  subFormatCode?: number;
  subFormatReservedHi?: number;
  channels?: number;
  sampleRate?: number;
  bitsPerSample?: number;
  validBitsPerSample?: number;
  cbSize?: number;
  fmtChunkSize?: number;
  guidTailHex?: string;
  numFrames?: number;
}): Buffer {
  const subFormatCode = opts.subFormatCode ?? 1;
  const subFormatReservedHi = opts.subFormatReservedHi ?? 0;
  const channels = opts.channels ?? 1;
  const sampleRate = opts.sampleRate ?? 16_000;
  const bitsPerSample = opts.bitsPerSample ?? 16;
  const validBitsPerSample = opts.validBitsPerSample ?? bitsPerSample;
  const cbSize = opts.cbSize ?? 22;
  const fmtChunkSize = opts.fmtChunkSize ?? 40;
  const guidTail = Buffer.from(opts.guidTailHex ?? KSDATAFORMAT_GUID_TAIL_HEX, 'hex');
  const numFrames = opts.numFrames ?? 160;

  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const fmtBody = Buffer.alloc(fmtChunkSize);
  fmtBody.writeUInt16LE(0xfffe, 0);
  fmtBody.writeUInt16LE(channels, 2);
  fmtBody.writeUInt32LE(sampleRate, 4);
  fmtBody.writeUInt32LE(byteRate, 8);
  fmtBody.writeUInt16LE(blockAlign, 12);
  fmtBody.writeUInt16LE(bitsPerSample, 14);
  if (fmtChunkSize >= 18) {
    fmtBody.writeUInt16LE(cbSize, 16);
  }
  if (fmtChunkSize >= 40) {
    fmtBody.writeUInt16LE(validBitsPerSample, 18);
    fmtBody.writeUInt32LE(channels === 1 ? 0x4 : 0x3, 20);
    fmtBody.writeUInt16LE(subFormatCode, 24);
    fmtBody.writeUInt16LE(subFormatReservedHi, 26);
    guidTail.copy(fmtBody, 28, 0, Math.min(12, guidTail.length));
  }

  const riffPayloadSize = 4 + (8 + fmtChunkSize) + (8 + dataSize);
  const out = Buffer.alloc(8 + riffPayloadSize);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(riffPayloadSize, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(fmtChunkSize, 16);
  fmtBody.copy(out, 20);
  const dataOffset = 20 + fmtChunkSize;
  out.write('data', dataOffset, 'ascii');
  out.writeUInt32LE(dataSize, dataOffset + 4);
  return out;
}

test('V29-API-01: isStructurallyValidWav and sniffMediaMime accept valid WAVE_FORMAT_EXTENSIBLE (0xFFFE) PCM/Float and reject malformed GUIDs or sub-formats', () => {
  const extPcm16Mono = buildExtensibleWavBuffer({
    subFormatCode: 1,
    channels: 1,
    sampleRate: 16_000,
    bitsPerSample: 16,
  });
  assert.equal(isStructurallyValidWav(extPcm16Mono), true);
  assert.equal(sniffMediaMime(extPcm16Mono), 'audio/wav');

  const extPcm24Stereo48k = buildExtensibleWavBuffer({
    subFormatCode: 1,
    channels: 2,
    sampleRate: 48_000,
    bitsPerSample: 24,
    validBitsPerSample: 24,
  });
  assert.equal(isStructurallyValidWav(extPcm24Stereo48k), true);
  assert.equal(sniffMediaMime(extPcm24Stereo48k), 'audio/wav');

  const extPcm24In32Container = buildExtensibleWavBuffer({
    subFormatCode: 1,
    channels: 1,
    sampleRate: 48_000,
    bitsPerSample: 32,
    validBitsPerSample: 24,
  });
  assert.equal(isStructurallyValidWav(extPcm24In32Container), true);

  const extFloat32 = buildExtensibleWavBuffer({
    subFormatCode: 3,
    channels: 1,
    sampleRate: 48_000,
    bitsPerSample: 32,
  });
  assert.equal(isStructurallyValidWav(extFloat32), true);
  assert.equal(sniffMediaMime(extFloat32), 'audio/wav');

  const extFloat64 = buildExtensibleWavBuffer({
    subFormatCode: 3,
    channels: 2,
    sampleRate: 44_100,
    bitsPerSample: 64,
  });
  assert.equal(isStructurallyValidWav(extFloat64), true);

  // Malformed / spoofed WAVE_FORMAT_EXTENSIBLE payloads must be rejected
  assert.equal(
    isStructurallyValidWav(buildExtensibleWavBuffer({ fmtChunkSize: 16 })),
    false,
    '0xFFFE with 16-byte fmt chunk must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(buildExtensibleWavBuffer({ fmtChunkSize: 18 })),
    false,
    '0xFFFE with 18-byte fmt chunk must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(
      buildExtensibleWavBuffer({ guidTailHex: '00001000800000aa00389b72' }),
    ),
    false,
    '0xFFFE with non-KSDATAFORMAT GUID tail must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(buildExtensibleWavBuffer({ subFormatReservedHi: 1 })),
    false,
    '0xFFFE with non-zero Data1 high word must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(buildExtensibleWavBuffer({ subFormatCode: 2, bitsPerSample: 16 })),
    false,
    '0xFFFE ADPCM subFormatCode=2 must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(buildExtensibleWavBuffer({ subFormatCode: 3, bitsPerSample: 16 })),
    false,
    '0xFFFE IEEE Float with 16-bit sample width must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(
      buildExtensibleWavBuffer({ bitsPerSample: 16, validBitsPerSample: 24 }),
    ),
    false,
    '0xFFFE validBitsPerSample > bitsPerSample must be rejected',
  );
  assert.equal(
    isStructurallyValidWav(buildExtensibleWavBuffer({ cbSize: 99 })),
    false,
    '0xFFFE with bogus cbSize must be rejected',
  );
});

test('V29-API-02: sniffMediaMime rejects SVG XSS vectors (<iframe, <object, <embed, data:text/html) case-insensitively while allowing clean SVGs', () => {
  const cleanXmlSvg = Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g"/></defs><circle cx="32" cy="32" r="24" fill="url(#g)"/></svg>',
    'utf8',
  );
  assert.equal(sniffMediaMime(cleanXmlSvg), 'image/svg+xml');

  const unsafePayloads = [
    '<svg xmlns="http://www.w3.org/2000/svg"><iframe src="https://evil.example/frame"></iframe></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><IFRAME srcdoc="<p>xss</p>"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><object data="https://evil.example/p.swf"></object></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><EMBED src="https://evil.example/p.svg"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="data:text/html,<script>alert(1)</script>"><circle r="5"/></a></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image xlink:href="DATA: text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>',
  ];
  for (const svg of unsafePayloads) {
    assert.equal(sniffMediaMime(Buffer.from(svg, 'utf8')), null, `Expected null for unsafe SVG: ${svg}`);
  }
});

test('V29-API-03: bounded 512-entry (fullPath, size, mtimeMs) LRU cache deduplicates disk reads across batch approvals and invalidates on file change', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'speakup-v29-asset-lru-'));
  try {
    clearPublicAssetInspectionCache();
    const cleanSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#f59e0b"/></svg>';
    const svgPath = join(tempRoot, 'sun.svg');
    const wavPath = join(tempRoot, 'sun.wav');
    writeFileSync(svgPath, cleanSvg, 'utf8');
    writeFileSync(wavPath, buildDeterministicWav16kMono(400, 440));

    // First review validation reads sun.svg ONCE (shared by sniffPublicAsset + svgContainsTextLabel) and sun.wav ONCE
    const firstApproval = await validateContentReviewApproval(
      {
        interactionMode: 'PICTURE_NAMING',
        targetText: 'mặt trời',
        modelAudio: '/sun.wav',
        promptImage: '/sun.svg',
        mediaSource: 'HUMAN_RECORDED',
        mediaLicense: 'CC-BY-4.0',
      },
      tempRoot,
    );
    assert.equal(firstApproval.mediaMimeType, 'image/svg+xml');
    const afterFirst = getPublicAssetInspectionCacheStats();
    assert.equal(afterFirst.size, 2);
    assert.equal(afterFirst.diskReads, 2);
    assert.equal(afterFirst.hits, 1);

    // Simulate batch Content Studio readiness check across 20 exercises sharing /sun.svg & /sun.wav -> 0 extra disk reads
    for (let i = 0; i < 20; i += 1) {
      const readiness = await checkContentApprovalReadiness(
        {
          interactionMode: 'PICTURE_NAMING',
          targetText: 'mặt trời',
          modelAudio: '/sun.wav',
          promptImage: '/sun.svg',
          mediaSource: 'HUMAN_RECORDED',
          mediaLicense: 'CC-BY-4.0',
        },
        tempRoot,
      );
      assert.equal(readiness.approvable, true);
    }
    const afterBatch = getPublicAssetInspectionCacheStats();
    assert.equal(afterBatch.diskReads, 2, 'Batch checks on unchanged assets must perform 0 extra disk reads');
    assert.ok(afterBatch.hits >= 61);

    // Mutate sun.svg on disk to inject a <text> answer label -> (size, mtimeMs) changes -> immediate cache invalidation
    const leakedTextSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="16" cy="16" r="12"/><text x="4" y="20">mặt trời</text></svg>';
    writeFileSync(svgPath, leakedTextSvg, 'utf8');
    const bumpedTime = new Date(Date.now() + 2000);
    utimesSync(svgPath, bumpedTime, bumpedTime);

    const leakedReadiness = await checkContentApprovalReadiness(
      {
        interactionMode: 'PICTURE_NAMING',
        targetText: 'mặt trời',
        modelAudio: '/sun.wav',
        promptImage: '/sun.svg',
        mediaSource: 'HUMAN_RECORDED',
        mediaLicense: 'CC-BY-4.0',
      },
      tempRoot,
    );
    assert.equal(leakedReadiness.approvable, false);
    assert.equal(leakedReadiness.reasonCode, 'SVG_CONTAINS_TEXT_LABEL');
    assert.equal(getPublicAssetInspectionCacheStats().diskReads, 3);

    // Deleting sun.svg on disk must evict the cache entry and report MISSING_ASSET_ON_DISK
    unlinkSync(svgPath);
    const missingReadiness = await checkContentApprovalReadiness(
      {
        interactionMode: 'PICTURE_NAMING',
        targetText: 'mặt trời',
        modelAudio: '/sun.wav',
        promptImage: '/sun.svg',
        mediaSource: 'HUMAN_RECORDED',
        mediaLicense: 'CC-BY-4.0',
      },
      tempRoot,
    );
    assert.equal(missingReadiness.approvable, false);
    assert.equal(missingReadiness.reasonCode, 'MISSING_ASSET_ON_DISK');

    // Verify hard 512-entry LRU cap + true LRU promotion of recently accessed entry
    clearPublicAssetInspectionCache();
    const totalFiles = PUBLIC_ASSET_CACHE_MAX_ENTRIES + 8;
    for (let i = 0; i < totalFiles; i += 1) {
      writeFileSync(join(tempRoot, `icon-${i}.svg`), cleanSvg, 'utf8');
    }
    for (let i = 0; i < PUBLIC_ASSET_CACHE_MAX_ENTRIES; i += 1) {
      await validateExerciseMedia('PICTURE_NAMING', null, `/icon-${i}.svg`, tempRoot);
    }
    assert.equal(getPublicAssetInspectionCacheStats().size, PUBLIC_ASSET_CACHE_MAX_ENTRIES);

    // Promote icon-0.svg to MRU before inserting 8 overflow assets (icon-1..icon-8 should be evicted, icon-0 retained)
    await validateExerciseMedia('PICTURE_NAMING', null, '/icon-0.svg', tempRoot);
    for (let i = PUBLIC_ASSET_CACHE_MAX_ENTRIES; i < totalFiles; i += 1) {
      await validateExerciseMedia('PICTURE_NAMING', null, `/icon-${i}.svg`, tempRoot);
    }
    const afterOverflow = getPublicAssetInspectionCacheStats();
    assert.equal(afterOverflow.size, PUBLIC_ASSET_CACHE_MAX_ENTRIES);

    const readsBeforeMruProbe = afterOverflow.diskReads;
    await validateExerciseMedia('PICTURE_NAMING', null, '/icon-0.svg', tempRoot);
    assert.equal(
      getPublicAssetInspectionCacheStats().diskReads,
      readsBeforeMruProbe,
      'Promoted MRU entry icon-0.svg must remain cached after overflow eviction',
    );
    await validateExerciseMedia('PICTURE_NAMING', null, '/icon-1.svg', tempRoot);
    assert.equal(
      getPublicAssetInspectionCacheStats().diskReads,
      readsBeforeMruProbe + 1,
      'Evicted LRU entry icon-1.svg must re-read from disk',
    );
  } finally {
    clearPublicAssetInspectionCache();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('V29-API-04: log-scanner detects and redacts Cookie/Set-Cookie headers and SMTP_PASS/S3_SECRET_KEY/JWT_SECRET assignments with zero residual leaks', () => {
  const rawCookieLog =
    'GET /api/v1/guardian/overview HTTP/1.1\nCookie: speakup_refresh=opaqueRefresh998877665544; theme=warm\nSet-Cookie: speakup_refresh=rotatedToken112233445566; Path=/; HttpOnly; Secure; SameSite=Lax';
  assert.ok(scanLogTextForSensitiveData(rawCookieLog).includes('JWT_TOKEN_LEAK'));
  const redactedCookieLog = redactSensitiveLogText(rawCookieLog);
  assert.equal(redactedCookieLog.includes('opaqueRefresh998877665544'), false);
  assert.equal(redactedCookieLog.includes('rotatedToken112233445566'), false);
  assert.equal(redactedCookieLog.includes('Cookie: [REDACTED_COOKIE]'), true);
  assert.equal(redactedCookieLog.includes('Set-Cookie: [REDACTED_COOKIE]'), true);
  assert.deepEqual(scanLogTextForSensitiveData(redactedCookieLog), []);
  assert.equal(redactSensitiveLogText(redactedCookieLog), redactedCookieLog);

  const jsonHeadersAndSecrets = JSON.stringify({
    event: 'config.dump_attempt',
    headers: {
      cookie: 'speakup_refresh=jsonCookieToken123456; locale=vi',
      'set-cookie': ['speakup_refresh=arrayCookieToken654321; HttpOnly'],
      accept: 'application/json',
    },
    SMTP_PASS: 'gmail app pass 9988',
    S3_SECRET_KEY: 'minioSuperSecretKey2026!@#',
    JWT_SECRET: 'prod-jwt-signing-secret-key-v29',
  });
  assert.ok(scanLogTextForSensitiveData(jsonHeadersAndSecrets).includes('JWT_TOKEN_LEAK'));
  const redactedJson = redactSensitiveLogText(jsonHeadersAndSecrets);
  assert.equal(redactedJson.includes('jsonCookieToken123456'), false);
  assert.equal(redactedJson.includes('arrayCookieToken654321'), false);
  assert.equal(redactedJson.includes('gmail app pass 9988'), false);
  assert.equal(redactedJson.includes('minioSuperSecretKey2026'), false);
  assert.equal(redactedJson.includes('prod-jwt-signing-secret-key-v29'), false);
  const parsed = JSON.parse(redactedJson) as {
    headers: { cookie: string; 'set-cookie': string[]; accept: string };
    SMTP_PASS: string;
    S3_SECRET_KEY: string;
    JWT_SECRET: string;
  };
  assert.equal(parsed.headers.cookie, '[REDACTED_COOKIE]');
  assert.deepEqual(parsed.headers['set-cookie'], ['[REDACTED_COOKIE]']);
  assert.equal(parsed.headers.accept, 'application/json');
  assert.equal(parsed.SMTP_PASS, '[REDACTED_SECRET]');
  assert.equal(parsed.S3_SECRET_KEY, '[REDACTED_SECRET]');
  assert.equal(parsed.JWT_SECRET, '[REDACTED_SECRET]');
  assert.deepEqual(scanLogTextForSensitiveData(redactedJson), []);

  const envLineDump =
    'Boot env SMTP_PASS=smtpRawSecret88 S3_SECRET_KEY="s3QuotedSecret99" JWT_SECRET=\'jwtSingleQuoted77\'';
  for (const fragment of [
    'SMTP_PASS=smtpRawSecret88',
    'S3_SECRET_KEY="s3QuotedSecret99"',
    "JWT_SECRET='jwtSingleQuoted77'",
  ]) {
    assert.deepEqual(
      scanLogTextForSensitiveData(fragment),
      ['JWT_TOKEN_LEAK'],
      `Expected JWT_TOKEN_LEAK for ${fragment}`,
    );
  }
  const redactedEnv = redactSensitiveLogText(envLineDump);
  assert.equal(
    redactedEnv,
    'Boot env SMTP_PASS="[REDACTED_SECRET]" S3_SECRET_KEY="[REDACTED_SECRET]" JWT_SECRET="[REDACTED_SECRET]"',
  );
  assert.deepEqual(scanLogTextForSensitiveData(redactedEnv), []);
  assert.equal(redactSensitiveLogText(redactedEnv), redactedEnv);

  // Benign operational logs must produce 0 false positives
  const benignLog =
    'event=cookie_banner_dismissed is_smtp_pass_configured=true {"JWT_SECRET":null,"email":"h***e@gmail.com"}';
  assert.deepEqual(scanLogTextForSensitiveData(benignLog), []);
  assert.equal(redactSensitiveLogText(benignLog), benignLog);
});
