export const ROLLING_PITCH_WINDOW_FRAMES = 12;
export const VOICED_PITCH_MIN_HZ = 85;
export const VOICED_PITCH_MAX_HZ = 580;
export const HILL_SEMITONE_RANGE = 8;
export const HILL_Y_TOP = 16;
export const HILL_Y_BOTTOM = 96;
const HILL_Y_CENTER = (HILL_Y_TOP + HILL_Y_BOTTOM) / 2;
const HILL_Y_HALF_SPAN = (HILL_Y_BOTTOM - HILL_Y_TOP) / 2;

export function isValidVoicedPitchHz(pitchHz: number | null | undefined): pitchHz is number {
  return (
    typeof pitchHz === 'number' &&
    Number.isFinite(pitchHz) &&
    pitchHz >= VOICED_PITCH_MIN_HZ &&
    pitchHz <= VOICED_PITCH_MAX_HZ
  );
}

export function mapSemitonesToHillY(semitonesFromMedian: number): number {
  if (!Number.isFinite(semitonesFromMedian)) return HILL_Y_CENTER;
  const clamped = Math.max(-HILL_SEMITONE_RANGE, Math.min(HILL_SEMITONE_RANGE, semitonesFromMedian));
  const y = HILL_Y_CENTER - (clamped / HILL_SEMITONE_RANGE) * HILL_Y_HALF_SPAN;
  return Math.round(y * 10) / 10;
}

export class RollingSpeakerPitchNormalizer {
  private readonly maxFrames: number;
  private readonly samples: number[] = [];

  constructor(maxFrames = ROLLING_PITCH_WINDOW_FRAMES) {
    this.maxFrames = Math.max(3, Math.min(32, Math.trunc(maxFrames)));
  }

  reset(): void {
    this.samples.length = 0;
  }

  getSampleCount(): number {
    return this.samples.length;
  }

  getMedianHz(): number | null {
    const n = this.samples.length;
    if (n === 0) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const mid = Math.floor(n / 2);
    return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  }

  pushSample(pitchHz: number | null | undefined): number | null {
    if (isValidVoicedPitchHz(pitchHz)) {
      if (this.samples.length >= this.maxFrames) {
        this.samples.shift();
      }
      this.samples.push(pitchHz);
    }
    return this.getMedianHz();
  }

  normalizeHzToHillY(pitchHz: number | null | undefined, fallbackY: number): number {
    if (!isValidVoicedPitchHz(pitchHz)) return fallbackY;
    const medianHz = this.pushSample(pitchHz);
    if (!medianHz || medianHz <= 0) return fallbackY;
    const semitones = 12 * Math.log2(pitchHz / medianHz);
    return mapSemitonesToHillY(semitones);
  }
}

export function mapPitchHzToHillY(
  pitchHz: number | null,
  fallbackY: number,
  speakerMedianHz?: number | null,
): number {
  if (!isValidVoicedPitchHz(pitchHz)) {
    return fallbackY;
  }
  if (isValidVoicedPitchHz(speakerMedianHz ?? null)) {
    const semitones = 12 * Math.log2(pitchHz / speakerMedianHz!);
    return mapSemitonesToHillY(semitones);
  }
  const logNorm =
    Math.log2(pitchHz / VOICED_PITCH_MIN_HZ) /
    Math.log2(VOICED_PITCH_MAX_HZ / VOICED_PITCH_MIN_HZ);
  return Math.round((HILL_Y_BOTTOM - logNorm * (HILL_Y_BOTTOM - HILL_Y_TOP)) * 10) / 10;
}

export function sampleToneHillCurveY(progress: number): number {
  const u = Math.max(0, Math.min(1, progress));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  if (u < 0.35) return 68 - smooth(u / 0.35) * 40;
  if (u < 0.5) return 28 + smooth((u - 0.35) / 0.15) * 30;
  if (u < 0.68) return 58 + smooth((u - 0.5) / 0.18) * 22;
  if (u < 0.85) return 80 - smooth((u - 0.68) / 0.17) * 40;
  return 40 + smooth((u - 0.85) / 0.15) * 44;
}
