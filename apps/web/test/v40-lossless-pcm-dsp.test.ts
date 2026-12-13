import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { scanTextForForbiddenUiTerms } from '@speakup/contracts';
import {
  attachWebAudioLosslessWavTap,
  encodeFloat32ChunksToWavBlob,
} from '../app/components/speech-games/voice-turn-recorder';

function synthesizeSineWave(
  sampleRate: number,
  durationSeconds: number,
  frequencyHz: number,
  amplitude = 0.8,
): Float32Array {
  const n = Math.round(sampleRate * durationSeconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequencyHz * i) / sampleRate);
  }
  return out;
}

async function decodeWavPcmFloat(blob: Blob): Promise<{
  view: DataView;
  samples: Float64Array;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}> {
  const ab = await blob.arrayBuffer();
  const view = new DataView(ab);
  const sampleRate = view.getUint32(24, true);
  const channels = view.getUint16(22, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataBytes = view.getUint32(40, true);
  const count = dataBytes / 2;
  const samples = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const s16 = view.getInt16(44 + i * 2, true);
    samples[i] = s16 < 0 ? s16 / 32768 : s16 / 32767;
  }
  return { view, samples, sampleRate, channels, bitsPerSample };
}

function measureSteadyStatePeakAndNormalizedGain(
  samples: Float64Array,
  inputAmplitude: number,
  guardSamples = 32,
): { peak: number; rms: number; gain: number } {
  const start = Math.min(guardSamples, Math.floor(samples.length / 4));
  const end = Math.max(start + 1, samples.length - guardSamples);
  let peak = 0;
  let sumSq = 0;
  for (let i = start; i < end; i++) {
    const v = Math.abs(samples[i] ?? 0);
    if (v > peak) peak = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / (end - start));
  // Sine RMS = A / sqrt(2) -> estimated amplitude = rms * sqrt(2)
  const estimatedAmp = rms * Math.SQRT2;
  return {
    peak,
    rms,
    gain: estimatedAmp / inputAmplitude,
  };
}

test('V40-01: 17-tap Hann-Windowed Sinc FIR (fc=7600Hz) preserves 5.5kHz Vietnamese sibilant energy (>0.72) while rejecting 11.5kHz Nyquist alias (<0.20)', async () => {
  const inputRate = 48000;
  const durationSec = 0.25;
  const inputAmp = 0.85;

  // 1) 5,500 Hz Vietnamese sibilant (s/x, tr/ch, r/d/gi) passband retention
  const sibilant5500 = synthesizeSineWave(inputRate, durationSec, 5500, inputAmp);
  const sibilantBlob = encodeFloat32ChunksToWavBlob([sibilant5500], inputRate);
  assert.equal(sibilantBlob.type, 'audio/wav');

  const dec5500 = await decodeWavPcmFloat(sibilantBlob);
  assert.equal(dec5500.sampleRate, 16000);
  assert.equal(dec5500.channels, 1);
  assert.equal(dec5500.bitsPerSample, 16);
  const m5500 = measureSteadyStatePeakAndNormalizedGain(dec5500.samples, inputAmp);
  assert.ok(
    m5500.gain > 0.72,
    `Expected 5,500 Hz sibilant normalized amplitude gain > 0.72, got ${m5500.gain.toFixed(4)}`,
  );

  // Also verify raw output peak on unit-amplitude 5,500 Hz sine exceeds 0.72 directly
  const unitSibilant5500 = synthesizeSineWave(inputRate, durationSec, 5500, 1.0);
  const decUnit5500 = await decodeWavPcmFloat(
    encodeFloat32ChunksToWavBlob([unitSibilant5500], inputRate),
  );
  const mUnit5500 = measureSteadyStatePeakAndNormalizedGain(decUnit5500.samples, 1.0);
  assert.ok(
    mUnit5500.peak > 0.72 && mUnit5500.gain > 0.72,
    `Expected unit 5,500 Hz sine amplitude > 0.72, got peak=${mUnit5500.peak.toFixed(4)}, gain=${mUnit5500.gain.toFixed(4)}`,
  );

  // 2) 11,500 Hz above-Nyquist (> 8,000 Hz) aliasing tone attenuation (< 0.20)
  // Note: legacy 3-sample boxcar averaging had |H(11.5kHz)| ≈ 0.376, folding energy into 4,500 Hz!
  const alias11500 = synthesizeSineWave(inputRate, durationSec, 11500, 1.0);
  const dec11500 = await decodeWavPcmFloat(encodeFloat32ChunksToWavBlob([alias11500], inputRate));
  const m11500 = measureSteadyStatePeakAndNormalizedGain(dec11500.samples, 1.0);
  assert.ok(
    m11500.peak < 0.2 && m11500.gain < 0.2,
    `Expected 11,500 Hz alias tone strongly attenuated (< 0.20), got peak=${m11500.peak.toFixed(4)}, gain=${m11500.gain.toFixed(4)}`,
  );

  // 3) Fractional sample-rate polyphase path (44,100 Hz -> 16,000 Hz) preserves 5.5 kHz and rejects 11.5 kHz
  const sibilant44k = synthesizeSineWave(44100, durationSec, 5500, 1.0);
  const dec44k5500 = await decodeWavPcmFloat(encodeFloat32ChunksToWavBlob([sibilant44k], 44100));
  const m44k5500 = measureSteadyStatePeakAndNormalizedGain(dec44k5500.samples, 1.0);
  assert.ok(
    m44k5500.gain > 0.72,
    `Expected 44.1k->16k polyphase 5,500 Hz gain > 0.72, got ${m44k5500.gain.toFixed(4)}`,
  );

  const alias44k = synthesizeSineWave(44100, durationSec, 11500, 1.0);
  const dec44k11500 = await decodeWavPcmFloat(encodeFloat32ChunksToWavBlob([alias44k], 44100));
  const m44k11500 = measureSteadyStatePeakAndNormalizedGain(dec44k11500.samples, 1.0);
  assert.ok(
    m44k11500.peak < 0.2 && m44k11500.gain < 0.2,
    `Expected 44.1k->16k polyphase 11,500 Hz alias < 0.20, got peak=${m44k11500.peak.toFixed(4)}`,
  );
});

test('V40-02: RIFF/WAVE 44-byte header integrity, [-1, 1] clamping, empty-chunk safety, and NaN/Infinity sanitization', async () => {
  const dirtyChunk = new Float32Array(4800);
  for (let i = 0; i < dirtyChunk.length; i++) {
    dirtyChunk[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  dirtyChunk[0] = Number.NaN;
  dirtyChunk[17] = Number.POSITIVE_INFINITY;
  dirtyChunk[18] = Number.NEGATIVE_INFINITY;
  dirtyChunk[500] = 4.25; // > +1 -> clamped
  dirtyChunk[501] = 4.25;
  dirtyChunk[502] = 4.25;
  dirtyChunk[900] = -3.75; // < -1 -> clamped
  dirtyChunk[901] = -3.75;
  dirtyChunk[902] = -3.75;

  const wavBlob = encodeFloat32ChunksToWavBlob([dirtyChunk], 48000);
  const { view, samples } = await decodeWavPcmFloat(wavBlob);

  const ascii = (offset: number, len: number) =>
    Array.from({ length: len }, (_, k) => String.fromCharCode(view.getUint8(offset + k))).join('');

  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint32(16, true), 16, 'PCM fmt chunk length = 16');
  assert.equal(view.getUint16(20, true), 1, 'AudioFormat = 1 (PCM)');
  assert.equal(view.getUint16(22, true), 1, 'NumChannels = 1 (mono)');
  assert.equal(view.getUint32(24, true), 16000, 'SampleRate = 16000 Hz');
  assert.equal(view.getUint32(28, true), 32000, 'ByteRate = 32000 B/s');
  assert.equal(view.getUint16(32, true), 2, 'BlockAlign = 2 bytes');
  assert.equal(view.getUint16(34, true), 16, 'BitsPerSample = 16');
  assert.equal(samples.length, 1600, '4800 samples @48kHz -> 1600 samples @16kHz');
  assert.equal(view.getUint32(40, true), 3200, 'Subchunk2Size = 3200 bytes');
  assert.equal(view.getUint32(4, true), 36 + 3200, 'RIFF ChunkSize = 3236 bytes');

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    assert.equal(Number.isFinite(s), true, `Sample ${i} must be finite`);
    assert.ok(s >= -1 && s <= 1, `Sample ${i} out of [-1, 1]: ${s}`);
  }

  // Empty chunks still produce a valid minimal 46-byte 1-sample silent RIFF WAVE
  const emptyBlob = encodeFloat32ChunksToWavBlob([], 48000);
  assert.equal(emptyBlob.size, 46);
});

test('V40-03: attachWebAudioLosslessWavTap returns null in Node SSR, enforces >=100ms non-silent threshold & 16s memory cap, and disconnects cleanly', async () => {
  const prevWin = (globalThis as Record<string, unknown>).window;
  const fakeStream = { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream;

  try {
    // 1) Node SSR (window undefined) -> returns null gracefully
    delete (globalThis as Record<string, unknown>).window;
    assert.equal(attachWebAudioLosslessWavTap(fakeStream), null);

    // 2) Window without AudioContext -> returns null gracefully
    (globalThis as Record<string, unknown>).window = {};
    assert.equal(attachWebAudioLosslessWavTap(fakeStream), null);

    // 3) Full mock WebAudio graph testing silence fallback (<100ms / <=1e-4), active speech WAV encoding, and 16s cap
    type AudioProcHandler = (ev: {
      inputBuffer: { getChannelData: (ch: number) => Float32Array };
    }) => void;
    const procBox: { handler: AudioProcHandler | null } = { handler: null };
    let lastZeroGainValue = -1;
    let closedCount = 0;
    let disconnectedNodes = 0;

    (globalThis as Record<string, unknown>).window = {
      AudioContext: class MockTapAudioContext {
        state = 'running';
        sampleRate = 48000;
        destination = {};
        resume() {
          return Promise.resolve();
        }
        close() {
          this.state = 'closed';
          closedCount += 1;
          return Promise.resolve();
        }
        createMediaStreamSource() {
          return {
            connect: () => {},
            disconnect: () => {
              disconnectedNodes += 1;
            },
          };
        }
        createScriptProcessor() {
          const node = {
            connect: () => {},
            disconnect: () => {
              disconnectedNodes += 1;
            },
          };
          Object.defineProperty(node, 'onaudioprocess', {
            get: () => procBox.handler,
            set: (fn: AudioProcHandler | null) => {
              procBox.handler = fn;
            },
          });
          return node;
        }
        createGain() {
          const gainObj = { value: 1 };
          return {
            get gain() {
              return gainObj;
            },
            connect: () => {
              lastZeroGainValue = gainObj.value;
            },
            disconnect: () => {
              disconnectedNodes += 1;
            },
          };
        }
      },
    };

    // 3a) Silent stream (peak <= 1e-4) -> returns null so caller falls back to MediaRecorder
    const silentTap = attachWebAudioLosslessWavTap(fakeStream);
    assert.ok(silentTap !== null);
    assert.equal(lastZeroGainValue, 0, 'Tap must mute output through a 0-gain node');
    const quietFrame = new Float32Array(2048).fill(5e-5);
    for (let k = 0; k < 5; k++) {
      procBox.handler?.({ inputBuffer: { getChannelData: () => quietFrame } });
    }
    assert.equal(silentTap.stopAndEncodeWav(), null);
    assert.equal(closedCount, 1);
    assert.equal(disconnectedNodes, 3);

    // 3b) Too-short speech (< 100 ms: 1 frame of 2048 @ 48kHz = 42.7 ms = 682 samples @ 16kHz < 1600) -> returns null
    const shortTap = attachWebAudioLosslessWavTap(fakeStream);
    assert.ok(shortTap !== null);
    const voicedFrame = synthesizeSineWave(48000, 2048 / 48000, 5500, 0.8);
    procBox.handler?.({ inputBuffer: { getChannelData: () => voicedFrame } });
    assert.equal(shortTap.stopAndEncodeWav(), null);
    assert.equal(closedCount, 2);

    // 3c) Valid utterance (>= 100 ms: 6 frames of 2048 @ 48kHz = 256 ms = 4096 samples @ 16kHz >= 1600) -> encodes 16kHz WAV
    const speechTap = attachWebAudioLosslessWavTap(fakeStream);
    assert.ok(speechTap !== null);
    for (let k = 0; k < 6; k++) {
      procBox.handler?.({ inputBuffer: { getChannelData: () => voicedFrame } });
    }
    const wavOut = speechTap.stopAndEncodeWav();
    assert.ok(wavOut !== null && wavOut.type === 'audio/wav' && wavOut.size > 44);
    const decodedTap = await decodeWavPcmFloat(wavOut);
    assert.equal(decodedTap.sampleRate, 16000);
    assert.equal(decodedTap.samples.length, 4096);
    assert.equal(speechTap.stopAndEncodeWav(), null, 'Second stopAndEncodeWav call must be idempotent null');

    // 3d) 16-second memory bound: 20 seconds fed @ 48kHz caps strictly at 16s (256,000 samples @ 16kHz)
    const longTap = attachWebAudioLosslessWavTap(fakeStream);
    assert.ok(longTap !== null);
    const totalFrames20s = Math.ceil((48000 * 20) / 2048);
    for (let k = 0; k < totalFrames20s; k++) {
      procBox.handler?.({ inputBuffer: { getChannelData: () => voicedFrame } });
    }
    const cappedWav = longTap.stopAndEncodeWav();
    assert.ok(cappedWav !== null);
    assert.equal(cappedWav.size, 44 + 16 * 16000 * 2);
  } finally {
    if (prevWin === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  }
});

test('V40-04: Main Child Practice (page.tsx) and Voice Lab (non-la-voice-lab.tsx) wire lossless 16kHz WAV tap + 96kbps Opus fallback cleanly with zero forbidden UI terms', () => {
  const homeDir = path.resolve(process.cwd(), 'apps/web/app/_home');
  const pageSrc = [
    path.resolve(process.cwd(), 'apps/web/app/page.tsx'),
    ...(fs.existsSync(homeDir)
      ? fs.readdirSync(homeDir).filter(n => /\.(ts|tsx)$/.test(n)).map(n => path.join(homeDir, n))
      : []),
  ]
    .map(f => fs.readFileSync(f, 'utf8'))
    .join('\n');
  const labSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/_ui/non-la-voice-lab.tsx'),
    'utf8',
  );

  assert.deepEqual(scanTextForForbiddenUiTerms(pageSrc), []);
  for (const [label, src] of [
    ['page.tsx', pageSrc],
    ['non-la-voice-lab.tsx', labSrc],
  ] as const) {
    assert.equal(
      src.includes('attachWebAudioLosslessWavTap'),
      true,
      `${label} must attach WebAudio lossless WAV tap`,
    );
    assert.equal(
      src.includes('audioBitsPerSecond: 96000'),
      true,
      `${label} must configure 96kbps high-fidelity Opus fallback`,
    );
    assert.equal(
      src.includes('stopAndEncodeWav'),
      true,
      `${label} must prefer lossless 16kHz WAV blob on stop`,
    );
  }
});

test('V40-05: v40-pcm16k-vs-opus32k-ablation.json verifies N=210 Child-VTLN x 3 pipelines (630 live evals, 840 linked points), +5.67dB HF retention, and strict governance flags', () => {
  const reportPath = path.resolve(
    process.cwd(),
    'docs/overnight/20261208/v40-pcm16k-vs-opus32k-ablation.json',
  );
  assert.equal(fs.existsSync(reportPath), true, 'Expected V40 codec ablation report JSON');
  const doc = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as Record<string, unknown>;

  assert.equal(doc.schemaVersion, 40);
  assert.equal(doc.calibrated, false);
  assert.equal(doc.childDataUsed, false);
  assert.equal(doc.g501Status, 'NOT_VERIFIED');
  assert.equal(doc.g503Status, 'NOT_VERIFIED');
  assert.equal(doc.baseBenchmarkUtterances, 420);
  assert.equal(doc.childVtlnUtterances, 210);
  assert.equal(doc.liveChildPipelineEvaluations, 630);
  assert.equal(doc.totalLinkedEvaluationPoints, 840);
  assert.equal(doc.csprngBlindCandidateShuffle, true);
  assert.equal(doc.bootstrapResamples, 2000);

  const summary = doc.summary as {
    pipelines: Record<
      string,
      {
        spectralHf4000To7600Hz: { meanDeltaDbVsRawChildVtln: number };
        v40Contrastive2Afc: { overallAccuracy: number };
      }
    >;
    pairwiseComparisons: Record<
      string,
      {
        deltaHfRetentionDb_4000_7600Hz: number;
        deltaSignedExpectedLogProbMarginCi95: [number, number];
        exactMcNemarTwoSidedPValue: number;
      }
    >;
  };

  const hf32 = summary.pipelines.opus_32kbps_legacy!.spectralHf4000To7600Hz.meanDeltaDbVsRawChildVtln;
  const hf96 =
    summary.pipelines.opus_96kbps_fallback!.spectralHf4000To7600Hz.meanDeltaDbVsRawChildVtln;
  const hfFir =
    summary.pipelines.pcm_16khz_lossless_fir!.spectralHf4000To7600Hz.meanDeltaDbVsRawChildVtln;
  assert.ok(
    hfFir > hf96 && hf96 > hf32,
    `Expected monotonic 4-7.6kHz HF retention FIR (${hfFir} dB) > Opus96k (${hf96} dB) > Opus32k (${hf32} dB)`,
  );

  const mainCmp = summary.pairwiseComparisons.pcm16kFir_vs_opus32kLegacy!;
  assert.ok(mainCmp.deltaHfRetentionDb_4000_7600Hz > 4.5);
  assert.ok(mainCmp.deltaSignedExpectedLogProbMarginCi95[0] > 0);
  assert.ok(
    mainCmp.exactMcNemarTwoSidedPValue >= 0 && mainCmp.exactMcNemarTwoSidedPValue <= 1,
  );

  // Ensure zero .wav files were written inside docs/overnight/20261208/
  const overnightFiles = fs.readdirSync(path.dirname(reportPath));
  assert.equal(
    overnightFiles.some(f => f.toLowerCase().endsWith('.wav')),
    false,
    'Zero .wav files allowed inside docs/overnight/20261208/',
  );
});

