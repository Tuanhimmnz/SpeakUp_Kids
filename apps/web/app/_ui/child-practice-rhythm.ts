import type { ContentUnitType } from '@speakup/contracts';

export type PhraseRhythmBeatKey = 'open' | 'bridge' | 'sustain';

export interface PhraseRhythmBeat {
  readonly beatIndex: 0 | 1 | 2;
  readonly beatKey: PhraseRhythmBeatKey;
  readonly beatLabel: string;
  readonly syllableChunk: string;
}

export interface ThreeBeatPhraseRhythmPlan {
  readonly syllableCount: number;
  readonly beatIntervalMs: number;
  readonly beats: readonly [PhraseRhythmBeat, PhraseRhythmBeat, PhraseRhythmBeat];
}

export function splitVietnamesePhraseSyllables(rawText: string | null | undefined): readonly string[] {
  if (!rawText) return [];
  return rawText
    .replace(/[^\p{L}\p{M}\s-]+/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
}

export function buildThreeBeatPhraseRhythmPlan(params: {
  readonly targetText: string | null | undefined;
  readonly contentUnit?: ContentUnitType | null;
  readonly hideTargetText?: boolean;
  readonly playbackRate?: 0.8 | 1;
}): ThreeBeatPhraseRhythmPlan | null {
  if (params.hideTargetText) return null;
  const syllables = splitVietnamesePhraseSyllables(params.targetText);
  if (syllables.length < 2) {
    return null;
  }

  const beatIntervalMs = params.playbackRate === 0.8 ? 680 : 540;
  if (syllables.length === 2) {
    return {
      syllableCount: 2,
      beatIntervalMs,
      beats: [
        { beatIndex: 0, beatKey: 'open', beatLabel: 'Nhịp mở', syllableChunk: syllables[0]! },
        { beatIndex: 1, beatKey: 'bridge', beatLabel: 'Nhịp nối', syllableChunk: syllables[1]! },
        { beatIndex: 2, beatKey: 'sustain', beatLabel: 'Nhịp ngân', syllableChunk: 'ngân êm' },
      ],
    };
  }

  const total = syllables.length;
  const firstEnd = Math.ceil(total / 3);
  const secondEnd = firstEnd + Math.ceil((total - firstEnd) / 2);

  return {
    syllableCount: total,
    beatIntervalMs,
    beats: [
      {
        beatIndex: 0,
        beatKey: 'open',
        beatLabel: 'Nhịp mở',
        syllableChunk: syllables.slice(0, firstEnd).join(' '),
      },
      {
        beatIndex: 1,
        beatKey: 'bridge',
        beatLabel: 'Nhịp nối',
        syllableChunk: syllables.slice(firstEnd, secondEnd).join(' '),
      },
      {
        beatIndex: 2,
        beatKey: 'sustain',
        beatLabel: 'Nhịp ngân',
        syllableChunk: syllables.slice(secondEnd).join(' '),
      },
    ],
  };
}

export function resolveActivePhraseRhythmBeat(params: {
  readonly isPlayingOrRecording: boolean;
  readonly reducedMotion: boolean;
  readonly elapsedMs: number;
  readonly beatIntervalMs: number;
}): 0 | 1 | 2 | null {
  if (!params.isPlayingOrRecording) return null;
  if (params.reducedMotion) return 0;
  const safeInterval = Math.max(200, params.beatIntervalMs);
  const step = Math.floor(Math.max(0, params.elapsedMs) / safeInterval) % 3;
  return step as 0 | 1 | 2;
}
