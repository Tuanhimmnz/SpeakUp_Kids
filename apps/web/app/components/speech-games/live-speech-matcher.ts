'use client';

import {
  analyzeVietnameseSyllable,
  stripVietnameseDiacritics,
} from '@speakup/contracts';

export type LiveSpeechMatchAction = 'TARGET_MATCH' | 'FOIL_SWAP' | 'PARTIAL' | 'NONE';

export interface LiveWordDiffItem {
  readonly expected: string;
  readonly heard: string;
  readonly status: 'correct' | 'ln-swap' | 'missing' | 'extra' | 'different';
}

export interface LiveSpeechMatchResult {
  readonly action: LiveSpeechMatchAction;
  readonly spokenWordCount: number;
  readonly foilSpokenWordCount: number;
  readonly totalWordCount: number;
  readonly normalizedHeard: string;
  readonly words: readonly LiveWordDiffItem[];
}

export interface LiveTranscriptEvent {
  readonly text: string;
  readonly alternatives: readonly string[];
  readonly isFinal: boolean;
  readonly resultIndex: number;
  readonly atMs: number;
}

export function normalizeViSpeech(text: string): string {
  return (text ?? '')
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/\p{P}+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function extractViInitialToken(word: string): string {
  const clean = normalizeViSpeech(word);
  if (!clean) return '';
  const multi = clean.match(/^(ngh|ng|nh|tr|ch|gi|kh|ph|th|qu|gh)/u);
  if (multi?.[0]) return multi[0];
  return clean[0] ?? '';
}

export function extractViInitials(text: string): string[] {
  return normalizeViSpeech(text)
    .split(' ')
    .filter(Boolean)
    .map(extractViInitialToken)
    .filter(Boolean);
}

export function hasStandaloneLnInitial(text: string): boolean {
  return extractViInitials(text).some(ini => ini === 'l' || ini === 'n');
}

/**
 * Deterministically swaps standalone L <-> N initials while preserving nh / ng / ngh
 * and original capitalization (e.g. "Lươn nướng" -> "Nươn lướng", "Lá non" -> "Ná lon").
 */
export function invertLnInitials(text: string): string {
  const swap: Record<string, string> = { l: 'n', n: 'l', L: 'N', N: 'L' };
  return (text ?? '').replace(
    /(^|[\s\p{P}])([lL]|[nN](?![hHgG]))/gu,
    (_full, prefix: string, letter: string) => `${prefix}${swap[letter] ?? letter}`,
  );
}

function extractVowelCore(word: string): string {
  const ascii = stripVietnameseDiacritics(normalizeViSpeech(word)).replace(/[^a-z]/g, '');
  const withoutOnset = ascii.replace(/^(ngh|ng|nh|tr|ch|gi|kh|ph|th|qu|gh|[bcdfghklmnpqrstvwxz])/u, '');
  return withoutOnset.slice(0, 2);
}

function syllableMatchesArcadeFast(expectedWord: string, heardWord: string, strictTone: boolean): boolean {
  if (!expectedWord || !heardWord) return false;
  if (expectedWord === heardWord) return true;
  if (strictTone) {
    const expSyl = analyzeVietnameseSyllable(expectedWord);
    const hrdSyl = analyzeVietnameseSyllable(heardWord);
    if (expSyl.valid && hrdSyl.valid) {
      return (
        expSyl.initial === hrdSyl.initial &&
        expSyl.tone === hrdSyl.tone &&
        stripVietnameseDiacritics(expSyl.rhyme) === stripVietnameseDiacritics(hrdSyl.rhyme)
      );
    }
    return false;
  }

  const expIni = extractViInitialToken(expectedWord);
  const hrdIni = extractViInitialToken(heardWord);
  if (!expIni || expIni !== hrdIni) return false;

  const expAscii = stripVietnameseDiacritics(expectedWord);
  const hrdAscii = stripVietnameseDiacritics(heardWord);
  if (expAscii === hrdAscii) return true;

  // During mid-syllable interim streaming ("lươn nương" for "lươn nướng"), onset + primary vowel nucleus match
  const expCore = extractVowelCore(expectedWord);
  const hrdCore = extractVowelCore(heardWord);
  return Boolean(expCore && hrdCore && (expCore[0] === hrdCore[0]));
}

function countBestWindowPrefix(
  expectedWords: readonly string[],
  heardWords: readonly string[],
  strictTone: boolean,
): { maxPrefix: number; lastFullMatchStart: number } {
  if (expectedWords.length === 0 || heardWords.length === 0) {
    return { maxPrefix: 0, lastFullMatchStart: -1 };
  }
  let maxPrefix = 0;
  let lastFullMatchStart = -1;
  for (let start = 0; start < heardWords.length; start++) {
    let matchedLen = 0;
    while (
      matchedLen < expectedWords.length &&
      start + matchedLen < heardWords.length &&
      syllableMatchesArcadeFast(expectedWords[matchedLen]!, heardWords[start + matchedLen]!, strictTone)
    ) {
      matchedLen += 1;
    }
    if (matchedLen > maxPrefix) {
      maxPrefix = matchedLen;
    }
    if (matchedLen === expectedWords.length) {
      lastFullMatchStart = start;
    }
  }
  return { maxPrefix, lastFullMatchStart };
}

function isSingleWordLnSwap(expected: string, heard: string): boolean {
  const expIni = extractViInitialToken(expected);
  const hrdIni = extractViInitialToken(heard);
  if (!((expIni === 'l' && hrdIni === 'n') || (expIni === 'n' && hrdIni === 'l'))) {
    return false;
  }
  const expCore = extractVowelCore(expected);
  const hrdCore = extractVowelCore(heard);
  return Boolean(expCore && hrdCore && expCore[0] === hrdCore[0]);
}

export function compareLnWords(targetText: string, heardText: string): LiveWordDiffItem[] {
  const expectedWords = normalizeViSpeech(targetText).split(' ').filter(Boolean);
  const heardWords = normalizeViSpeech(heardText).split(' ').filter(Boolean);
  const m = expectedWords.length;
  const n = heardWords.length;
  const costs: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));

  for (let i = m; i >= 0; i--) {
    for (let j = n; j >= 0; j--) {
      if (i === m) {
        costs[i]![j] = n - j;
      } else if (j === n) {
        costs[i]![j] = m - i;
      } else {
        const subCost = expectedWords[i] === heardWords[j] ? 0 : 1;
        costs[i]![j] = Math.min(
          costs[i + 1]![j + 1]! + subCost,
          costs[i + 1]![j]! + 1,
          costs[i]![j + 1]! + 1,
        );
      }
    }
  }

  const out: LiveWordDiffItem[] = [];
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    const exp = expectedWords[i] ?? '';
    const act = heardWords[j] ?? '';
    if (i < m && j < n) {
      if (exp === act) {
        out.push({ expected: exp, heard: act, status: 'correct' });
        i += 1;
        j += 1;
        continue;
      }
      if (isSingleWordLnSwap(exp, act) && costs[i]![j] === costs[i + 1]![j + 1]! + 1) {
        out.push({ expected: exp, heard: act, status: 'ln-swap' });
        i += 1;
        j += 1;
        continue;
      }
    }
    if (i < m && costs[i]![j] === costs[i + 1]![j]! + 1) {
      out.push({ expected: exp, heard: '', status: 'missing' });
      i += 1;
    } else if (j < n && costs[i]![j] === costs[i]![j + 1]! + 1) {
      out.push({ expected: '', heard: act, status: 'extra' });
      j += 1;
    } else {
      out.push({ expected: exp, heard: act, status: 'different' });
      i += 1;
      j += 1;
    }
  }
  return out;
}

export function computeLiveSpokenMatch(params: {
  targetText: string;
  heardText: string;
  alternatives?: readonly string[];
  foilText?: string | null;
  strictTone?: boolean;
}): LiveSpeechMatchResult {
  const { targetText, heardText, alternatives = [], foilText, strictTone = false } = params;
  const normTarget = normalizeViSpeech(targetText);
  const expectedWords = normTarget ? normTarget.split(' ') : [];
  const totalWordCount = expectedWords.length;
  const normalizedHeard = normalizeViSpeech(heardText);

  if (totalWordCount === 0) {
    return {
      action: 'NONE',
      spokenWordCount: 0,
      foilSpokenWordCount: 0,
      totalWordCount: 0,
      normalizedHeard,
      words: [],
    };
  }

  const derivedFoilRaw =
    foilText && foilText.trim().length > 0
      ? foilText
      : hasStandaloneLnInitial(targetText)
        ? invertLnInitials(targetText)
        : '';
  const normFoil = normalizeViSpeech(derivedFoilRaw);
  const foilWords = normFoil && normFoil !== normTarget ? normFoil.split(' ') : [];

  const candidatePool = [heardText, ...alternatives].map(normalizeViSpeech).filter(Boolean);
  let bestTargetPrefix = 0;
  let bestFoilPrefix = 0;
  let bestAction: LiveSpeechMatchAction = 'NONE';
  let chosenHeard = normalizedHeard;

  for (const cand of candidatePool) {
    const heardWords = cand.split(' ').filter(Boolean);
    const tWin = countBestWindowPrefix(expectedWords, heardWords, strictTone);
    const fWin =
      foilWords.length > 0
        ? countBestWindowPrefix(foilWords, heardWords, strictTone)
        : { maxPrefix: 0, lastFullMatchStart: -1 };

    if (tWin.maxPrefix > bestTargetPrefix) {
      bestTargetPrefix = tWin.maxPrefix;
      chosenHeard = cand;
    }
    if (fWin.maxPrefix > bestFoilPrefix) {
      bestFoilPrefix = fWin.maxPrefix;
    }

    const targetHit = tWin.lastFullMatchStart >= 0;
    const foilHit = fWin.lastFullMatchStart >= 0;

    if (targetHit && foilHit) {
      // Whichever phrase was spoken MOST RECENTLY in the rolling transcript wins (just like speechAction in phrases.mjs!)
      bestAction =
        fWin.lastFullMatchStart > tWin.lastFullMatchStart ? 'FOIL_SWAP' : 'TARGET_MATCH';
      chosenHeard = cand;
      break;
    }
    if (targetHit) {
      bestAction = 'TARGET_MATCH';
      chosenHeard = cand;
      break;
    }
    if (foilHit) {
      bestAction = 'FOIL_SWAP';
      chosenHeard = cand;
    }
  }

  if (bestAction === 'NONE' && bestTargetPrefix > 0) {
    bestAction = 'PARTIAL';
  }

  return {
    action: bestAction,
    spokenWordCount: bestTargetPrefix,
    foilSpokenWordCount: bestFoilPrefix,
    totalWordCount,
    normalizedHeard: chosenHeard,
    words: compareLnWords(targetText, chosenHeard),
  };
}

export interface RollingWaveDecodeJob {
  readonly chunks: Float32Array[];
  readonly sampleRate: number;
  readonly isFinal: boolean;
  readonly durationMs: number;
  readonly epoch: number;
}

export interface ZeroCloudRollingWaveQueue {
  acceptPcmFrame(samples: Float32Array, sampleRate: number, nowMs?: number): { rms: number; voiced: boolean };
  markNewTurn(): void;
  reset(): void;
  destroy(): void;
}

/**
 * 100% Zero-Cloud rolling PCM mid-speech scheduler (modeled on local-model.mjs Recognizer):
 * - Keeps a sliding 8-frame (~340ms) pre-roll ring so initial L/N consonants are never clipped across turns.
 * - Pads scheduled chunks shorter than 320ms with leading zero-samples so ASR never drops early probes as TOO_SHORT.
 * - Schedules partial decodes every `partialIntervalMs` (360ms default) WHILE the user is actively speaking.
 * - Schedules a final decode after `silenceHoldMs` (250ms default) of trailing silence.
 * - Uses a single-flight coalescing pump (`inFlight` + latest `pendingJob`) so concurrent requests
 *   never pile up or collide on the self-hosted PhoWhisper ASR engine.
 */
export function createZeroCloudRollingWaveQueue(options: {
  rmsThreshold?: number;
  partialIntervalMs?: number;
  minSpeechMsForPartial?: number;
  silenceHoldMs?: number;
  maxSegmentMs?: number;
  onDecodeJob: (job: RollingWaveDecodeJob) => Promise<void>;
}): ZeroCloudRollingWaveQueue {
  const rmsThreshold = options.rmsThreshold ?? 0.0085;
  const partialIntervalMs = options.partialIntervalMs ?? 360;
  const minSpeechMsForPartial = options.minSpeechMsForPartial ?? 210;
  const silenceHoldMs = options.silenceHoldMs ?? 250;
  const maxSegmentMs = options.maxSegmentMs ?? 4800;
  const maxPreRollFrames = 8;
  const minDecodeDurationSec = 0.32;

  let destroyed = false;
  let epoch = 1;
  let preRoll: Float32Array[] = [];
  let activeChunks: Float32Array[] | null = null;
  let activeSamplesCount = 0;
  let activeSampleRate = 16000;
  let speechStartMs = 0;
  let lastVoiceMs = 0;
  let lastPartialScheduledMs = 0;

  let inFlight = false;
  let pendingJob: RollingWaveDecodeJob | null = null;

  const pump = async (): Promise<void> => {
    if (inFlight || destroyed || !pendingJob) return;
    inFlight = true;
    while (!destroyed && pendingJob) {
      const nextJob = pendingJob;
      pendingJob = null;
      if (nextJob.epoch !== epoch) {
        continue;
      }
      try {
        await options.onDecodeJob(nextJob);
      } catch {
        // Ignore transient network/ASR errors during rolling partial streaming
      }
    }
    inFlight = false;
  };

  const schedule = (isFinal: boolean): void => {
    if (destroyed || !activeChunks || activeChunks.length === 0) return;
    const safeRate = Math.max(8000, activeSampleRate);
    const rawDurationMs = (activeSamplesCount / safeRate) * 1000;
    if (rawDurationMs < 140) return;

    const minSamples = Math.ceil(minDecodeDurationSec * safeRate);
    let chunksForJob: Float32Array[];
    let totalSamples = activeSamplesCount;
    if (activeSamplesCount < minSamples) {
      const padSamples = minSamples - activeSamplesCount;
      chunksForJob = [new Float32Array(padSamples), ...activeChunks];
      totalSamples = minSamples;
    } else {
      chunksForJob = [...activeChunks];
    }
    const durationMs = (totalSamples / safeRate) * 1000;

    pendingJob = {
      chunks: chunksForJob,
      sampleRate: safeRate,
      isFinal,
      durationMs,
      epoch,
    };
    void pump();
  };

  const clearSegment = (): void => {
    activeChunks = null;
    activeSamplesCount = 0;
    speechStartMs = 0;
    lastVoiceMs = 0;
    lastPartialScheduledMs = 0;
  };

  return {
    acceptPcmFrame(samples: Float32Array, sampleRate: number, nowMs?: number) {
      if (destroyed || samples.length === 0) {
        return { rms: 0, voiced: false };
      }
      const now =
        nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const safeRate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 16000;

      let sq = 0;
      const copy = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        const v = samples[i] ?? 0;
        const clean = Number.isFinite(v) ? v : 0;
        copy[i] = clean;
        sq += clean * clean;
      }
      const rms = Math.sqrt(sq / samples.length);
      const voiced = rms >= rmsThreshold;

      if (!voiced && activeChunks === null) {
        preRoll.push(copy);
        if (preRoll.length > maxPreRollFrames) {
          preRoll.shift();
        }
        return { rms, voiced: false };
      }

      if (voiced) {
        if (activeChunks === null) {
          activeChunks = [...preRoll, copy];
          activeSamplesCount = activeChunks.reduce((acc, c) => acc + c.length, 0);
          preRoll = [];
          activeSampleRate = safeRate;
          speechStartMs = now;
          lastPartialScheduledMs = 0;
        } else {
          activeChunks.push(copy);
          activeSamplesCount += copy.length;
        }
        lastVoiceMs = now;

        const voicedSpanMs = now - speechStartMs;
        if (
          voicedSpanMs >= minSpeechMsForPartial &&
          (lastPartialScheduledMs === 0 || now - lastPartialScheduledMs >= partialIntervalMs)
        ) {
          lastPartialScheduledMs = Math.max(1, now);
          schedule(false);
        }

        if (voicedSpanMs >= maxSegmentMs) {
          schedule(true);
          clearSegment();
        }
        return { rms, voiced: true };
      }

      // Trailing silence while an active voiced segment is open
      preRoll.push(copy);
      if (preRoll.length > maxPreRollFrames) {
        preRoll.shift();
      }
      if (activeChunks !== null) {
        activeChunks.push(copy);
        activeSamplesCount += copy.length;
        if (now - lastVoiceMs >= silenceHoldMs) {
          schedule(true);
          clearSegment();
        }
      }

      return { rms, voiced: false };
    },
    markNewTurn() {
      epoch += 1;
      pendingJob = null;
      clearSegment();
    },
    reset() {
      epoch += 1;
      pendingJob = null;
      preRoll = [];
      clearSegment();
    },
    destroy() {
      destroyed = true;
      epoch += 1;
      pendingJob = null;
      preRoll = [];
      clearSegment();
    },
  };
}
