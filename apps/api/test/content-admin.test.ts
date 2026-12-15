import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  buildDeterministicWav16kMono,
  sniffMediaMime,
  validateExerciseMedia,
} from '../src/content-media.js';

test('sniffMediaMime identifies real magic bytes and rejects spoofed or unsafe SVG payloads', () => {
  const validWav = buildDeterministicWav16kMono(200, 440);
  assert.equal(sniffMediaMime(validWav), 'audio/wav');

  const truncatedWavStub = Buffer.from('524946462400000057415645666d7420', 'hex');
  assert.equal(sniffMediaMime(truncatedWavStub), null);

  const webmHeader = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  assert.equal(sniffMediaMime(webmHeader), 'audio/webm');

  const oggHeader = Buffer.from('OggS\x00\x02\x00\x00\x00\x00\x00\x00', 'binary');
  assert.equal(sniffMediaMime(oggHeader), 'audio/ogg');

  const mp4Header = Buffer.from('\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00', 'binary');
  assert.equal(sniffMediaMime(mp4Header), 'audio/mp4');

  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.equal(sniffMediaMime(pngHeader), 'image/png');

  const cleanSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>', 'utf8');
  assert.equal(sniffMediaMime(cleanSvg), 'image/svg+xml');

  const scriptSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
  assert.equal(sniffMediaMime(scriptSvg), null);

  const eventHandlerSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', 'utf8');
  assert.equal(sniffMediaMime(eventHandlerSvg), null);

  const fakeWav = Buffer.from('not a real wav file', 'utf8');
  assert.equal(sniffMediaMime(fakeWav), null);
});

test('validateExerciseMedia verifies real assets, never auto-generates /model-cat.wav at runtime, and blocks traversal or mode mismatch', async () => {
  const picture = await validateExerciseMedia('PICTURE_NAMING', null, '/cat.svg');
  assert.equal(picture.mediaMimeType, 'image/svg+xml');

  const scratchDir = resolve(`.scratch/content-admin-media-test-${process.pid}`);
  mkdirSync(scratchDir, { recursive: true });
  try {
    writeFileSync(resolve(scratchDir, 'human-sample.wav'), buildDeterministicWav16kMono());
    writeFileSync(
      resolve(scratchDir, 'cat.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
      'utf8',
    );
    const listen = await validateExerciseMedia('LISTEN_REPEAT', '/human-sample.wav', '/cat.svg', scratchDir);
    assert.equal(listen.mediaMimeType, 'audio/wav');

    // SP9-12: Runtime sniffing never writes /model-cat.wav on disk when absent
    await assert.rejects(
      () => validateExerciseMedia('LISTEN_REPEAT', '/model-cat.wav', '/cat.svg', scratchDir),
      /INVALID_MEDIA_ASSET/,
    );
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }

  await assert.rejects(() => validateExerciseMedia('PICTURE_NAMING', null, '/../package.json'), /INVALID_MEDIA_ASSET/);
  await assert.rejects(() => validateExerciseMedia('LISTEN_REPEAT', '/cat.svg', null), /UNSUPPORTED_MEDIA/);
});
