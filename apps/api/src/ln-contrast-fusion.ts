import { randomInt } from 'node:crypto';
import {
  ContrastSpeechResponse,
  SpeechResponse,
  analyzeVietnameseSyllable,
  analyzeVietnameseUtteranceAlignment,
  buildLnChildFeedbackCopy,
  buildLnParentDirectionalTip,
  canonicalizeVietnameseSyllableOrthography,
  canonicalizeVietnameseTextOrthography,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  isTrueVietnameseMinimalPair,
  normalizeVietnameseText,
  type AgeBandType,
  type ContrastSpeechResponseType,
  type DialectModeType,
  type FocusEvidenceType,
  type FocusVerdictType,
  type LnErrorDirectionType,
  type Transcription,
  type UtteranceAlignmentResult,
  type VietnameseTone,
} from '@speakup/contracts';

export const DEFAULT_CONTRAST_TARGET_MARGIN = 0.28;
export const DEFAULT_CONTRAST_FOIL_MARGIN = -0.22;
export const MIN_USABLE_ALIGN_LOGPROB = -8.0;

export const PER_PHONEME_CONTRAST_MARGINS: Readonly<
  Record<string, { targetMargin: number; foilMargin: number }>
> = {
  'l/n': { targetMargin: 0.28, foilMargin: -0.22 },
  'tr/ch': { targetMargin: 0.24, foilMargin: -0.20 },
  's/x': { targetMargin: 0.22, foilMargin: -0.18 },
  'r/d/gi': { targetMargin: 0.24, foilMargin: -0.20 },
  'hỏi/ngã': { targetMargin: 0.20, foilMargin: -0.18 },
  'n/ng': { targetMargin: 0.22, foilMargin: -0.18 },
  't/c': { targetMargin: 0.22, foilMargin: -0.18 },
  'm/p': { targetMargin: 0.22, foilMargin: -0.18 },
  'ng/ngh': { targetMargin: 0.26, foilMargin: -0.22 },
  'c/k/q': { targetMargin: 0.26, foilMargin: -0.22 },
};

const RHYME_PARTS_PATTERN = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/;

const NG_NGH_CONFUSION_SET: ReadonlySet<string> = new Set(['ng', 'ngh', 'nh', 'g', 'gh', '']);
const C_K_Q_CONFUSION_SET: ReadonlySet<string> = new Set(['c', 'k', 'qu', 't', 'kh']);

export const NORTH_HOME_REGIONAL_TIP =
  'Giọng gia đình miền Bắc ấm áp! Khi đọc chính tả ở lớp mình uốn nhẹ âm đầu thêm chút nhé!';
export const CENTRAL_HOME_REGIONAL_TIP =
  'Giọng gia đình miền Trung thân thương! Khi đọc chính tả ở lớp mình giữ nhẹ dấu thanh và âm cuối thêm chút nhé!';
export const SOUTH_HOME_REGIONAL_TIP =
  'Giọng gia đình miền Nam thân thương! Khi đọc chính tả ở lớp mình giữ nhẹ dấu thanh và âm cuối thêm chút nhé!';

const NORTH_HOME_SOFT_GROUPS: ReadonlySet<string> = new Set(['tr/ch', 's/x', 'r/d/gi']);
const CENTRAL_HOME_SOFT_GROUPS: ReadonlySet<string> = new Set([
  'hỏi/ngã',
  'r/d/gi',
  'n/ng',
  't/c',
]);
const SOUTH_HOME_SOFT_GROUPS: ReadonlySet<string> = new Set([
  'tr/ch',
  's/x',
  'hỏi/ngã',
  'r/d/gi',
  'n/ng',
  't/c',
]);

const SUBTLE_LM_AUTOCORRECT_GUARD_GROUPS: ReadonlySet<string> = new Set([
  's/x',
  'n/ng',
  't/c',
  'hỏi/ngã',
  'tr/ch',
]);

function normalizeCodaForContrastGroup(coda: string): string {
  if (coda === 'nh') return 'ng';
  if (coda === 'ch') return 'c';
  return coda;
}

function areVowelClustersCompatible(vcA: string, vcB: string): boolean {
  return (
    vcA === vcB ||
    (vcA === 'i' && vcB === 'y') ||
    (vcA === 'y' && vcB === 'i') ||
    (vcA === 'iê' && vcB === 'yê') ||
    (vcA === 'yê' && vcB === 'iê')
  );
}

function areRhymesCompatibleForInitialContrast(
  a: ReturnType<typeof analyzeVietnameseSyllable>,
  b: ReturnType<typeof analyzeVietnameseSyllable>,
): boolean {
  if (a.rhyme === b.rhyme) {
    return true;
  }
  if ((a.rhyme === 'i' && b.rhyme === 'y') || (a.rhyme === 'y' && b.rhyme === 'i')) {
    return true;
  }
  if (a.initial === 'qu' && b.initial !== 'qu' && b.rhyme === `u${a.rhyme}`) {
    return true;
  }
  if (b.initial === 'qu' && a.initial !== 'qu' && a.rhyme === `u${b.rhyme}`) {
    return true;
  }
  return false;
}

function areSyllablesCanonicallyEquivalent(
  a: ReturnType<typeof analyzeVietnameseSyllable>,
  b: ReturnType<typeof analyzeVietnameseSyllable>,
): boolean {
  if (a.normalized === b.normalized) {
    return true;
  }
  if (!a.valid || !b.valid || a.initial !== b.initial || a.tone !== b.tone) {
    return false;
  }
  return (
    a.rhyme === b.rhyme ||
    (a.initial !== '' &&
      ((a.rhyme === 'i' && b.rhyme === 'y') || (a.rhyme === 'y' && b.rhyme === 'i')))
  );
}

function tokenizeCleanWords(raw: string): string[] {
  return normalizeVietnameseText(raw)
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function splitSyllableRhyme(rhyme: string): { vowelCluster: string; coda: string } {
  const m = RHYME_PARTS_PATTERN.exec(rhyme);
  if (!m) {
    return { vowelCluster: rhyme, coda: '' };
  }
  return { vowelCluster: m[1] ?? '', coda: m[2] ?? '' };
}

function classifySyllableContrastGroup(wordA: string, wordB: string): string | null {
  const a = analyzeVietnameseSyllable(wordA);
  const b = analyzeVietnameseSyllable(wordB);
  if (!a.valid || !b.valid || areSyllablesCanonicallyEquivalent(a, b)) {
    return null;
  }

  const ra = splitSyllableRhyme(a.rhyme);
  const rb = splitSyllableRhyme(b.rhyme);

  if (
    a.initial !== b.initial &&
    a.tone === b.tone &&
    areRhymesCompatibleForInitialContrast(a, b)
  ) {
    if ((a.initial === 'l' && b.initial === 'n') || (a.initial === 'n' && b.initial === 'l')) {
      return 'l/n';
    }
    if ((a.initial === 'tr' && b.initial === 'ch') || (a.initial === 'ch' && b.initial === 'tr')) {
      return 'tr/ch';
    }
    if ((a.initial === 's' && b.initial === 'x') || (a.initial === 'x' && b.initial === 's')) {
      return 's/x';
    }
    const rdg = new Set(['r', 'd', 'gi']);
    if (rdg.has(a.initial) && rdg.has(b.initial)) {
      return 'r/d/gi';
    }
    if (
      (a.initial === 'ng' || a.initial === 'ngh' || b.initial === 'ng' || b.initial === 'ngh') &&
      NG_NGH_CONFUSION_SET.has(a.initial) &&
      NG_NGH_CONFUSION_SET.has(b.initial)
    ) {
      return 'ng/ngh';
    }
    if (
      (a.initial === 'c' ||
        a.initial === 'k' ||
        a.initial === 'qu' ||
        b.initial === 'c' ||
        b.initial === 'k' ||
        b.initial === 'qu') &&
      C_K_Q_CONFUSION_SET.has(a.initial) &&
      C_K_Q_CONFUSION_SET.has(b.initial)
    ) {
      return 'c/k/q';
    }
  }

  if (
    a.initial === b.initial &&
    (a.rhyme === b.rhyme ||
      (a.initial !== '' &&
        ((a.rhyme === 'i' && b.rhyme === 'y') || (a.rhyme === 'y' && b.rhyme === 'i')))) &&
    a.tone !== b.tone
  ) {
    if (
      (a.tone === 'hỏi' && b.tone === 'ngã') ||
      (a.tone === 'ngã' && b.tone === 'hỏi')
    ) {
      return 'hỏi/ngã';
    }
  }

  const normCodaA = normalizeCodaForContrastGroup(ra.coda);
  const normCodaB = normalizeCodaForContrastGroup(rb.coda);
  if (
    a.initial === b.initial &&
    areVowelClustersCompatible(ra.vowelCluster, rb.vowelCluster) &&
    normCodaA !== normCodaB
  ) {
    if ((normCodaA === 'n' && normCodaB === 'ng') || (normCodaA === 'ng' && normCodaB === 'n')) {
      return 'n/ng';
    }
    if ((normCodaA === 't' && normCodaB === 'c') || (normCodaA === 'c' && normCodaB === 't')) {
      return 't/c';
    }
    if ((normCodaA === 'm' && normCodaB === 'p') || (normCodaA === 'p' && normCodaB === 'm')) {
      return 'm/p';
    }
  }

  return null;
}

export function isRegionalDialectSyllableVariant(
  wordA: string,
  wordB: string,
  group: string,
): boolean {
  if (group === 'l/n') {
    return false;
  }
  const a = analyzeVietnameseSyllable(wordA);
  const b = analyzeVietnameseSyllable(wordB);
  if (!a.valid || !b.valid || areSyllablesCanonicallyEquivalent(a, b)) {
    return false;
  }

  if (
    group === 'tr/ch' ||
    group === 's/x' ||
    group === 'r/d/gi' ||
    group === 'ng/ngh' ||
    group === 'c/k/q'
  ) {
    return (
      a.tone === b.tone &&
      areRhymesCompatibleForInitialContrast(a, b) &&
      classifySyllableContrastGroup(wordA, wordB) === group
    );
  }

  if (group === 'hỏi/ngã') {
    return (
      a.initial === b.initial &&
      (a.rhyme === b.rhyme ||
        (a.initial !== '' &&
          ((a.rhyme === 'i' && b.rhyme === 'y') || (a.rhyme === 'y' && b.rhyme === 'i')))) &&
      ((a.tone === 'hỏi' && b.tone === 'ngã') || (a.tone === 'ngã' && b.tone === 'hỏi'))
    );
  }

  if (group === 'n/ng' || group === 't/c' || group === 'm/p') {
    const ra = splitSyllableRhyme(a.rhyme);
    const rb = splitSyllableRhyme(b.rhyme);
    return (
      a.initial === b.initial &&
      a.tone === b.tone &&
      areVowelClustersCompatible(ra.vowelCluster, rb.vowelCluster) &&
      classifySyllableContrastGroup(wordA, wordB) === group
    );
  }

  return false;
}

export function resolveContrastGroupMargins(
  targetText: string,
  foilText?: string | null,
): { group: string; targetMargin: number; foilMargin: number } {
  const targetWords = tokenizeCleanWords(targetText);
  const foilWords = foilText ? tokenizeCleanWords(foilText) : [];

  let detectedGroup: string | null = null;
  if (targetWords.length > 0 && foilWords.length === targetWords.length) {
    for (let i = 0; i < targetWords.length; i += 1) {
      if (
        canonicalizeVietnameseSyllableOrthography(targetWords[i]!) ===
        canonicalizeVietnameseSyllableOrthography(foilWords[i]!)
      ) {
        continue;
      }
      const g = classifySyllableContrastGroup(targetWords[i]!, foilWords[i]!);
      if (g) {
        detectedGroup = g;
        if (g === 'l/n') {
          break;
        }
      }
    }
  }

  if (!detectedGroup && targetWords.length > 0 && foilWords.length > 0) {
    let fallbackCrossGroup: string | null = null;
    outerCross: for (const tw of targetWords) {
      const ta = analyzeVietnameseSyllable(tw);
      const tVowel = ta.valid ? splitSyllableRhyme(ta.rhyme).vowelCluster : '';
      for (const fw of foilWords) {
        if (tw === fw) continue;
        const g = classifySyllableContrastGroup(tw, fw);
        if (!g) continue;
        const fa = analyzeVietnameseSyllable(fw);
        const fVowel = fa.valid ? splitSyllableRhyme(fa.rhyme).vowelCluster : '';
        if (tVowel && tVowel === fVowel) {
          detectedGroup = g;
          if (g === 'l/n') {
            break outerCross;
          }
        } else if (!fallbackCrossGroup || g === 'l/n') {
          fallbackCrossGroup = g;
        }
      }
    }
    if (!detectedGroup && fallbackCrossGroup) {
      detectedGroup = fallbackCrossGroup;
    }
    if (!detectedGroup) {
      const codaFoil = deriveCodaMinimalFoil(targetText);
      if (codaFoil) {
        detectedGroup = codaFoil.codaPair;
      }
    }
  }

  if (!detectedGroup && targetWords.length > 0 && foilWords.length === 0) {
    const autoFoil = derivePhonologicalMinimalFoil10Group(targetText, null);
    if (autoFoil) {
      return resolveContrastGroupMargins(targetText, autoFoil);
    }
  }

  if (detectedGroup && PER_PHONEME_CONTRAST_MARGINS[detectedGroup]) {
    const entry = PER_PHONEME_CONTRAST_MARGINS[detectedGroup]!;
    return {
      group: detectedGroup,
      targetMargin: entry.targetMargin,
      foilMargin: entry.foilMargin,
    };
  }

  return {
    group: 'default',
    targetMargin: DEFAULT_CONTRAST_TARGET_MARGIN,
    foilMargin: DEFAULT_CONTRAST_FOIL_MARGIN,
  };
}

export const FAST_PARTIAL_WORD_LOGPROB_MIN = -2.85;
export const FAST_PARTIAL_DIVERGENT_WORD_MARGIN_MIN = 0.28;
export const FAST_PARTIAL_FULL_TARGET_LOGPROB_MIN = -2.45;
export const FAST_PARTIAL_FULL_CONTRAST_MARGIN_MIN = 0.65;

export interface ShuffledSpeechResult {
  speech: Transcription;
  contrast: ContrastSpeechResponseType | null;
  targetLogProb: number | null;
  foilLogProb: number | null;
  contrastMargin: number | null;
  targetWordLogProbs: number[] | null;
  foilWordLogProbs: number[] | null;
  targetMinTokenProb: number | null;
  foilMinTokenProb: number | null;
}

function normalizeCandidateKey(value: string): string {
  const clean = normalizeVietnameseText(value).toLocaleLowerCase('vi-VN');
  return canonicalizeVietnameseTextOrthography(clean) || clean;
}

export interface FocusedContrastMetrics {
  rawMeanMargin: number | null;
  focusWordMargin: number | null;
  effectiveMargin: number | null;
  focusTargetLp: number | null;
  focusFoilLp: number | null;
  diffIndices: number[];
  usedFocusedMargin: boolean;
}

export function computeFocusedContrastMetrics(params: {
  targetText: string;
  foilText: string;
  targetMeanLogProb: number | null;
  foilMeanLogProb: number | null;
  targetWordLogProbs?: readonly number[] | null;
  foilWordLogProbs?: readonly number[] | null;
}): FocusedContrastMetrics {
  const targetWords = tokenizeCleanWords(params.targetText);
  const foilWords = tokenizeCleanWords(params.foilText);
  const { targetMeanLogProb, foilMeanLogProb } = params;

  if (
    targetMeanLogProb === null ||
    foilMeanLogProb === null ||
    !Number.isFinite(targetMeanLogProb) ||
    !Number.isFinite(foilMeanLogProb)
  ) {
    return {
      rawMeanMargin: null,
      focusWordMargin: null,
      effectiveMargin: null,
      focusTargetLp: null,
      focusFoilLp: null,
      diffIndices: [],
      usedFocusedMargin: false,
    };
  }

  const rawMeanMargin = targetMeanLogProb - foilMeanLogProb;
  const roundedRawMargin = Math.round(rawMeanMargin * 10000) / 10000;

  if (
    targetMeanLogProb < MIN_USABLE_ALIGN_LOGPROB &&
    foilMeanLogProb < MIN_USABLE_ALIGN_LOGPROB
  ) {
    return {
      rawMeanMargin: roundedRawMargin,
      focusWordMargin: null,
      effectiveMargin: roundedRawMargin,
      focusTargetLp: null,
      focusFoilLp: null,
      diffIndices: [],
      usedFocusedMargin: false,
    };
  }

  const tWlp = params.targetWordLogProbs;
  const fWlp = params.foilWordLogProbs;
  const hasValidWordArrays =
    targetWords.length >= 2 &&
    targetWords.length === foilWords.length &&
    Array.isArray(tWlp) &&
    Array.isArray(fWlp) &&
    tWlp.length === targetWords.length &&
    fWlp.length === foilWords.length &&
    tWlp.every(v => typeof v === 'number' && Number.isFinite(v)) &&
    fWlp.every(v => typeof v === 'number' && Number.isFinite(v));

  if (hasValidWordArrays) {
    const diffIndices: number[] = [];
    for (let i = 0; i < targetWords.length; i += 1) {
      if (
        canonicalizeVietnameseSyllableOrthography(targetWords[i]!) !==
        canonicalizeVietnameseSyllableOrthography(foilWords[i]!)
      ) {
        diffIndices.push(i);
      }
    }

    if (diffIndices.length >= 1 && diffIndices.length < targetWords.length) {
      const focusTargetLp =
        diffIndices.reduce((sum, idx) => sum + tWlp[idx]!, 0) / diffIndices.length;
      const focusFoilLp =
        diffIndices.reduce((sum, idx) => sum + fWlp[idx]!, 0) / diffIndices.length;
      const focusWordMargin = focusTargetLp - focusFoilLp;
      const effectiveMargin =
        Math.round((0.75 * focusWordMargin + 0.25 * rawMeanMargin) * 10000) / 10000;
      return {
        rawMeanMargin: roundedRawMargin,
        focusWordMargin: Math.round(focusWordMargin * 10000) / 10000,
        effectiveMargin,
        focusTargetLp: Math.round(focusTargetLp * 10000) / 10000,
        focusFoilLp: Math.round(focusFoilLp * 10000) / 10000,
        diffIndices,
        usedFocusedMargin: true,
      };
    }
  }

  return {
    rawMeanMargin: roundedRawMargin,
    focusWordMargin: null,
    effectiveMargin: roundedRawMargin,
    focusTargetLp: null,
    focusFoilLp: null,
    diffIndices: [],
    usedFocusedMargin: false,
  };
}

export function shuffleCandidatesBlind(candidates: readonly string[]): string[] {
  const copy = [...candidates];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export async function callSpeechWithOptionalContrast(params: {
  speechBase: string;
  audioBytes: Buffer;
  mimeType: string;
  fileName: string;
  correlationId: string;
  timeoutMs: number;
  targetCandidate?: string | null;
  foilCandidate?: string | null;
  fastPartial?: boolean;
}): Promise<{
  status: number;
  busyReason?: 'MODEL_BUSY';
  result?: ShuffledSpeechResult;
}> {
  const { speechBase, audioBytes, mimeType, fileName, correlationId, timeoutMs } = params;
  const cleanTarget = params.targetCandidate ? normalizeVietnameseText(params.targetCandidate) : '';
  const cleanFoil = params.foilCandidate ? normalizeVietnameseText(params.foilCandidate) : '';
  const canRunContrast =
    cleanTarget.length > 0 &&
    cleanFoil.length > 0 &&
    cleanTarget.length <= 160 &&
    cleanFoil.length <= 160 &&
    normalizeCandidateKey(cleanTarget) !== normalizeCandidateKey(cleanFoil);

  if (canRunContrast) {
    // Shuffle candidates with CSPRNG so Python speech service NEVER knows which candidate is target vs foil.
    const shuffled = shuffleCandidatesBlind([cleanTarget, cleanFoil]);
    const contrastForm = new FormData();
    contrastForm.append(
      'file',
      new Blob([new Uint8Array(audioBytes)], { type: mimeType }),
      fileName,
    );
    contrastForm.append('candidates', JSON.stringify(shuffled));
    if (params.fastPartial) {
      contrastForm.append('fast_partial', '1');
    }

    const contrastRes = await fetch(`${speechBase}/v1/contrast-scores`, {
      method: 'POST',
      body: contrastForm,
      headers: { 'X-Correlation-ID': correlationId },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (contrastRes.status === 422) {
      return { status: 422 };
    }
    if (contrastRes.ok) {
      const rawJson = await contrastRes.json().catch(() => null);
      const parsedContrast = ContrastSpeechResponse.safeParse(rawJson);
      if (!parsedContrast.success) {
        return { status: 503 };
      }
      const cData = parsedContrast.data;
      const byNorm = new Map<
        string,
        {
          meanLogProb: number | null;
          minTokenProb: number | null;
          wordLogProbs: number[] | null;
        }
      >();
      for (const item of cData.candidates) {
        byNorm.set(normalizeCandidateKey(item.text), {
          meanLogProb: item.meanLogProb,
          minTokenProb:
            typeof item.minTokenProb === 'number' && Number.isFinite(item.minTokenProb)
              ? item.minTokenProb
              : null,
          wordLogProbs: Array.isArray(item.wordLogProbs) ? item.wordLogProbs : null,
        });
      }
      const targetEntry = byNorm.get(normalizeCandidateKey(cleanTarget));
      const foilEntry = byNorm.get(normalizeCandidateKey(cleanFoil));
      const targetLp = targetEntry?.meanLogProb ?? null;
      const foilLp = foilEntry?.meanLogProb ?? null;
      const targetMinTokenProb = targetEntry?.minTokenProb ?? null;
      const foilMinTokenProb = foilEntry?.minTokenProb ?? null;
      const targetWordLogProbs = targetEntry?.wordLogProbs ?? null;
      const foilWordLogProbs = foilEntry?.wordLogProbs ?? null;
      const focused = computeFocusedContrastMetrics({
        targetText: cleanTarget,
        foilText: cleanFoil,
        targetMeanLogProb: targetLp,
        foilMeanLogProb: foilLp,
        targetWordLogProbs,
        foilWordLogProbs,
      });
      const margin = focused.effectiveMargin;

      const syntheticSpeech: Transcription = {
        schemaVersion: 1,
        transcript: cData.transcript,
        recognitionConfidence: null,
        confidenceKind: null,
        quality: cData.quality,
        provenance: cData.provenance,
        ...(cData.asrOutcome ? { asrOutcome: cData.asrOutcome } : {}),
        latencyMs: cData.latencyMs,
        rawSignals: cData.rawSignals,
      };
      return {
        status: 200,
        result: {
          speech: syntheticSpeech,
          contrast: cData,
          targetLogProb: targetLp,
          foilLogProb: foilLp,
          contrastMargin: margin,
          targetWordLogProbs,
          foilWordLogProbs,
          targetMinTokenProb,
          foilMinTokenProb,
        },
      };
    }

    // Fall back to /v1/transcriptions ONLY when a mock/older speech server does not expose /v1/contrast-scores (404)
    if (contrastRes.status !== 404) {
      const errJson = (await contrastRes.json().catch(() => null)) as { code?: unknown } | null;
      return {
        status: 503,
        ...(errJson?.code === 'MODEL_BUSY' ? { busyReason: 'MODEL_BUSY' } : {}),
      };
    }
  }

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audioBytes)], { type: mimeType }), fileName);
  const upstream = await fetch(`${speechBase}/v1/transcriptions`, {
    method: 'POST',
    body: form,
    headers: { 'X-Correlation-ID': correlationId },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (upstream.status === 422) {
    return { status: 422 };
  }
  if (!upstream.ok) {
    const errJson = (await upstream.json().catch(() => null)) as { code?: unknown } | null;
    return {
      status: 503,
      ...(errJson?.code === 'MODEL_BUSY' ? { busyReason: 'MODEL_BUSY' } : {}),
    };
  }
  const parsedSpeech = SpeechResponse.safeParse(await upstream.json().catch(() => null));
  if (!parsedSpeech.success) {
    return { status: 503 };
  }
  return {
    status: 200,
    result: {
      speech: parsedSpeech.data,
      contrast: null,
      targetLogProb: null,
      foilLogProb: null,
      contrastMargin: null,
      targetWordLogProbs: null,
      foilWordLogProbs: null,
      targetMinTokenProb: null,
      foilMinTokenProb: null,
    },
  };
}

const VOWEL_TONE_TABLE: Readonly<Record<string, Readonly<Record<VietnameseTone, string>>>> = {
  a: { ngang: 'a', huyền: 'à', sắc: 'á', hỏi: 'ả', ngã: 'ã', nặng: 'ạ' },
  ă: { ngang: 'ă', huyền: 'ằ', sắc: 'ắ', hỏi: 'ẳ', ngã: 'ẵ', nặng: 'ặ' },
  â: { ngang: 'â', huyền: 'ầ', sắc: 'ấ', hỏi: 'ẩ', ngã: 'ẫ', nặng: 'ậ' },
  e: { ngang: 'e', huyền: 'è', sắc: 'é', hỏi: 'ẻ', ngã: 'ẽ', nặng: 'ẹ' },
  ê: { ngang: 'ê', huyền: 'ề', sắc: 'ế', hỏi: 'ể', ngã: 'ễ', nặng: 'ệ' },
  i: { ngang: 'i', huyền: 'ì', sắc: 'í', hỏi: 'ỉ', ngã: 'ĩ', nặng: 'ị' },
  o: { ngang: 'o', huyền: 'ò', sắc: 'ó', hỏi: 'ỏ', ngã: 'õ', nặng: 'ọ' },
  ô: { ngang: 'ô', huyền: 'ồ', sắc: 'ố', hỏi: 'ổ', ngã: 'ỗ', nặng: 'ộ' },
  ơ: { ngang: 'ơ', huyền: 'ờ', sắc: 'ớ', hỏi: 'ở', ngã: 'ỡ', nặng: 'ợ' },
  u: { ngang: 'u', huyền: 'ù', sắc: 'ú', hỏi: 'ủ', ngã: 'ũ', nặng: 'ụ' },
  ư: { ngang: 'ư', huyền: 'ừ', sắc: 'ứ', hỏi: 'ử', ngã: 'ữ', nặng: 'ự' },
  y: { ngang: 'y', huyền: 'ỳ', sắc: 'ý', hỏi: 'ỷ', ngã: 'ỹ', nặng: 'ỵ' },
};

const CHAR_TO_BASE_TONE = (() => {
  const map = new Map<string, { base: string; tone: VietnameseTone }>();
  for (const [base, tones] of Object.entries(VOWEL_TONE_TABLE)) {
    for (const [tone, ch] of Object.entries(tones) as Array<[VietnameseTone, string]>) {
      map.set(ch, { base, tone });
    }
  }
  return map;
})();

const TONE_SWAP_PREFERENCE: Readonly<Record<VietnameseTone, readonly VietnameseTone[]>> = {
  hỏi: ['ngã', 'huyền', 'sắc', 'ngang'],
  ngã: ['hỏi', 'sắc', 'huyền', 'ngang'],
  sắc: ['nặng', 'huyền', 'hỏi', 'ngang'],
  nặng: ['sắc', 'huyền', 'hỏi', 'ngang'],
  huyền: ['sắc', 'hỏi', 'ngang', 'nặng'],
  ngang: ['huyền', 'sắc', 'hỏi', 'nặng'],
};

function swapVietnameseSyllableTone(rawWord: string, _initialLen?: number): string | null {
  const word = canonicalizeVietnameseSyllableOrthography(rawWord);
  const syl = analyzeVietnameseSyllable(word);
  if (!syl.valid) {
    return null;
  }
  const initialLen = computeGiInitialPrefixLen(word, syl);
  const chars = Array.from(word);
  for (let idx = initialLen; idx < chars.length; idx += 1) {
    const info = CHAR_TO_BASE_TONE.get(chars[idx]!);
    if (info && info.tone !== 'ngang') {
      for (const nextTone of TONE_SWAP_PREFERENCE[info.tone]) {
        const candidateChars = [...chars];
        candidateChars[idx] = VOWEL_TONE_TABLE[info.base]![nextTone];
        const candidate = candidateChars.join('').normalize('NFC');
        if (candidate !== word && analyzeVietnameseSyllable(candidate).valid) {
          return candidate;
        }
      }
    }
  }

  // Tone is ngang: prioritize circumflex/breve/horn vowels first, then remaining rhyme vowels
  const vowelIndices: number[] = [];
  for (let idx = initialLen; idx < chars.length; idx += 1) {
    if (Object.prototype.hasOwnProperty.call(VOWEL_TONE_TABLE, chars[idx]!)) {
      vowelIndices.push(idx);
    }
  }
  const prioritized = [
    ...vowelIndices.filter(idx => 'ăâêôơư'.includes(chars[idx]!)),
    ...vowelIndices.filter(idx => !'ăâêôơư'.includes(chars[idx]!)),
  ];
  for (const idx of prioritized) {
    const base = chars[idx]!;
    for (const nextTone of TONE_SWAP_PREFERENCE.ngang) {
      const candidateChars = [...chars];
      candidateChars[idx] = VOWEL_TONE_TABLE[base]![nextTone];
      const candidate = candidateChars.join('').normalize('NFC');
      if (candidate !== word && analyzeVietnameseSyllable(candidate).valid) {
        return candidate;
      }
    }
  }
  return null;
}

const LEADING_CLASSIFIER_WORDS: ReadonlySet<string> = new Set([
  'con',
  'chiếc',
  'bông',
  'cơn',
  'đàn',
  'cái',
  'quả',
  'trái',
  'đôi',
  'cây',
  'củ',
  'ngọn',
  'viên',
  'hộp',
  'nồi',
  'bắp',
  'quyển',
  'bức',
  'tấm',
  'mái',
]);

function computeGiInitialPrefixLen(
  word: string,
  syl: ReturnType<typeof analyzeVietnameseSyllable>,
): number {
  if (syl.initial !== 'gi') {
    return syl.initial.length;
  }
  const restChars = Array.from(word).slice(2);
  const startsWithSeparateVowel = restChars.length > 0 && CHAR_TO_BASE_TONE.has(restChars[0]!);
  return startsWithSeparateVowel ? 2 : 1;
}

/**
 * Derives a true phonological minimal-contrast foil across the 10 Vietnamese contrast groups
 * (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`, coda `n/ng`, `t/c`, `m/p`, `ng/ngh`, `c/k/q`),
 * returning `null` when no phonological contrast group applies.
 */
export function derivePhonologicalMinimalFoil10Group(
  targetText: string,
  explicitFoilText?: string | null,
): string | null {
  const cleanTarget = normalizeVietnameseText(targetText);
  if (!cleanTarget || cleanTarget.length > 120) {
    return null;
  }

  if (explicitFoilText && explicitFoilText.trim().length > 0) {
    const cleanExplicit = normalizeVietnameseText(explicitFoilText);
    if (
      cleanExplicit.length > 0 &&
      cleanExplicit.length <= 120 &&
      normalizeCandidateKey(cleanExplicit) !== normalizeCandidateKey(cleanTarget)
    ) {
      return cleanExplicit;
    }
  }

  const words = tokenizeCleanWords(cleanTarget);
  if (words.length === 0) {
    return null;
  }

  const skipLeadingClassifier =
    words.length > 1 &&
    LEADING_CLASSIFIER_WORDS.has(canonicalizeVietnameseSyllableOrthography(words[0]!));
  const contentIndices: number[] = [];
  const classifierFallbackIndices: number[] = [];
  if (skipLeadingClassifier) {
    for (let i = 1; i < words.length; i += 1) {
      contentIndices.push(i);
    }
    classifierFallbackIndices.push(0);
  } else {
    for (let i = 0; i < words.length; i += 1) {
      contentIndices.push(i);
    }
  }
  const candidateOrder = [...contentIndices, ...classifierFallbackIndices];

  if (!skipLeadingClassifier) {
    const lnFoil = deriveLnMinimalFoil(cleanTarget, null);
    if (
      lnFoil?.foilText &&
      lnFoil.foilText.length <= 120 &&
      normalizeCandidateKey(lnFoil.foilText) !== normalizeCandidateKey(cleanTarget)
    ) {
      return lnFoil.foilText;
    }
  }

  const initialSwaps: Readonly<Record<string, readonly string[]>> = {
    l: ['n'],
    n: ['l'],
    tr: ['ch'],
    ch: ['tr'],
    s: ['x'],
    x: ['s'],
    r: ['d', 'gi'],
    d: ['r', 'gi'],
    gi: ['r', 'd'],
  };

  const velarInitialSwaps: Readonly<Record<string, readonly string[]>> = {
    ngh: ['nh'],
    ng: ['nh'],
    c: ['t'],
    k: ['t'],
    qu: ['t', 'c'],
  };

  const tryDeriveOnIndices = (indices: readonly number[]): string | null => {
    // 1) Priority L/N minimal contrast on these indices
    for (const i of indices) {
      const singleLn = deriveLnMinimalFoil(words[i]!, null);
      if (singleLn?.foilText && singleLn.foilText !== words[i]) {
        const foilWords = [...words];
        foilWords[i] = singleLn.foilText;
        const joined = foilWords.join(' ');
        if (
          joined.length <= 120 &&
          normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)
        ) {
          return joined;
        }
      }
    }

    // 2) Core initial consonant swaps (tr/ch, s/x, r/d/gi, l/n)
    for (const i of indices) {
      const cw = canonicalizeVietnameseSyllableOrthography(words[i]!);
      const syl = analyzeVietnameseSyllable(cw);
      if (!syl.valid) continue;
      const alts = initialSwaps[syl.initial];
      if (!alts) continue;
      const stems =
        syl.initial === 'gi'
          ? syl.rhyme.startsWith('iê')
            ? [cw.slice(1), cw.slice(2)]
            : [cw.slice(2), cw.slice(1)]
          : [cw.slice(syl.initial.length)];
      for (const alt of alts) {
        for (const stem of stems) {
          if (!stem) continue;
          const candidateWord = (alt + stem).normalize('NFC');
          if (candidateWord !== cw && analyzeVietnameseSyllable(candidateWord).valid) {
            const foilWords = [...words];
            foilWords[i] = candidateWord;
            const joined = foilWords.join(' ');
            if (
              joined.length <= 120 &&
              normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)
            ) {
              return joined;
            }
          }
        }
      }
    }

    // 3) Phonological hỏi <-> ngã minimal tone contrast
    for (const i of indices) {
      const cw = canonicalizeVietnameseSyllableOrthography(words[i]!);
      const syl = analyzeVietnameseSyllable(cw);
      if (!syl.valid || (syl.tone !== 'hỏi' && syl.tone !== 'ngã')) continue;
      const initialPrefixLen = computeGiInitialPrefixLen(cw, syl);
      const toneSwapped = swapVietnameseSyllableTone(cw, initialPrefixLen);
      if (toneSwapped) {
        const swappedSyl = analyzeVietnameseSyllable(toneSwapped);
        const isTrueHoiNga =
          swappedSyl.valid &&
          ((syl.tone === 'hỏi' && swappedSyl.tone === 'ngã') ||
            (syl.tone === 'ngã' && swappedSyl.tone === 'hỏi'));
        if (isTrueHoiNga) {
          const foilWords = [...words];
          foilWords[i] = toneSwapped;
          const joined = foilWords.join(' ');
          if (
            joined.length <= 120 &&
            normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)
          ) {
            return joined;
          }
        }
      }
    }

    // 4) Velar onset fronting swaps (ng/ngh -> nh, c/k/qu -> t)
    for (const i of indices) {
      const cw = canonicalizeVietnameseSyllableOrthography(words[i]!);
      const syl = analyzeVietnameseSyllable(cw);
      if (!syl.valid) continue;
      const alts = velarInitialSwaps[syl.initial];
      if (!alts) continue;
      const afterQuBase =
        syl.initial === 'qu' ? (CHAR_TO_BASE_TONE.get(Array.from(cw)[2] ?? '')?.base ?? '') : '';
      const stems =
        syl.initial === 'qu'
          ? 'êyâă'.includes(afterQuBase)
            ? [cw.slice(1), cw.slice(2)]
            : [cw.slice(2), cw.slice(1)]
          : [cw.slice(syl.initial.length)];
      for (const alt of alts) {
        for (const stem of stems) {
          if (!stem) continue;
          const candidateWord = (alt + stem).normalize('NFC');
          if (candidateWord !== cw && analyzeVietnameseSyllable(candidateWord).valid) {
            const foilWords = [...words];
            foilWords[i] = candidateWord;
            const joined = foilWords.join(' ');
            if (
              joined.length <= 120 &&
              normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)
            ) {
              return joined;
            }
          }
        }
      }
    }

    // 5) Final-consonant coda minimal contrast (-n/-nh <-> -ng/-n, -t/-ch <-> -c/-t, -m <-> -p)
    for (const i of indices) {
      const singleCoda = deriveCodaMinimalFoil(words[i]!);
      if (singleCoda?.foilText && singleCoda.foilText !== words[i]) {
        const foilWords = [...words];
        foilWords[i] = singleCoda.foilText;
        const joined = foilWords.join(' ');
        if (
          joined.length <= 120 &&
          normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)
        ) {
          return joined;
        }
      }
    }

    return null;
  };

  if (candidateOrder.length > 0) {
    const contentFoil = tryDeriveOnIndices(contentIndices);
    if (contentFoil) {
      return contentFoil;
    }
    if (classifierFallbackIndices.length > 0) {
      const fallbackFoil = tryDeriveOnIndices(classifierFallbackIndices);
      if (fallbackFoil) {
        return fallbackFoil;
      }
    }
  }

  return null;
}

/**
 * Derives a valid minimal-contrast foil for ANY Vietnamese target word or multi-word phrase
 * (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`, coda `n/ng`, `t/c`, `m/p`, `ng/ngh`, `c/k/q`,
 * or 1-syllable tone contrast) so fast-partial forced alignment (`/v1/contrast-scores` with
 * `fast_partial=1`) works across all games and all phoneme pairs.
 */
export function deriveAnyFastPartialContrastFoil(
  targetText: string,
  explicitFoilText?: string | null,
): string | null {
  const cleanTarget = normalizeVietnameseText(targetText);
  if (!cleanTarget || cleanTarget.length > 120) {
    return null;
  }

  if (explicitFoilText && explicitFoilText.trim().length > 0) {
    const cleanExplicit = normalizeVietnameseText(explicitFoilText);
    if (
      cleanExplicit.length > 0 &&
      cleanExplicit.length <= 120 &&
      normalizeCandidateKey(cleanExplicit) !== normalizeCandidateKey(cleanTarget)
    ) {
      return cleanExplicit;
    }
  }

  const lnFoil = deriveLnMinimalFoil(cleanTarget, null);
  if (
    lnFoil?.foilText &&
    lnFoil.foilText.length <= 120 &&
    normalizeCandidateKey(lnFoil.foilText) !== normalizeCandidateKey(cleanTarget)
  ) {
    return lnFoil.foilText;
  }

  const words = tokenizeCleanWords(cleanTarget);
  if (words.length === 0) {
    return null;
  }

  const fastInitialSwaps: Readonly<Record<string, readonly string[]>> = {
    l: ['n'],
    n: ['l'],
    tr: ['ch'],
    ch: ['tr'],
    s: ['x'],
    x: ['s'],
    r: ['d', 'gi'],
    d: ['r', 'gi'],
    gi: ['r', 'd'],
  };

  for (let i = 0; i < words.length; i += 1) {
    const cw = canonicalizeVietnameseSyllableOrthography(words[i]!);
    const syl = analyzeVietnameseSyllable(cw);
    if (!syl.valid) continue;
    const alts = fastInitialSwaps[syl.initial];
    if (!alts) continue;
    const stems =
      syl.initial === 'gi'
        ? syl.rhyme.startsWith('iê')
          ? [cw.slice(1), cw.slice(2)]
          : [cw.slice(2), cw.slice(1)]
        : [cw.slice(syl.initial.length)];
    for (const alt of alts) {
      for (const stem of stems) {
        if (!stem) continue;
        const candidateWord = (alt + stem).normalize('NFC');
        if (candidateWord !== cw && analyzeVietnameseSyllable(candidateWord).valid) {
          const foilWords = [...words];
          foilWords[i] = candidateWord;
          const joined = foilWords.join(' ');
          if (
            joined.length <= 120 &&
            normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)
          ) {
            return joined;
          }
        }
      }
    }
  }

  const codaFoil = deriveCodaMinimalFoil(cleanTarget);
  if (
    codaFoil?.foilText &&
    codaFoil.foilText.length <= 120 &&
    normalizeCandidateKey(codaFoil.foilText) !== normalizeCandidateKey(cleanTarget)
  ) {
    return codaFoil.foilText;
  }

  for (let i = 0; i < words.length; i += 1) {
    const cw = canonicalizeVietnameseSyllableOrthography(words[i]!);
    const syl = analyzeVietnameseSyllable(cw);
    if (!syl.valid) continue;
    const initialPrefixLen = computeGiInitialPrefixLen(cw, syl);
    const toneSwapped = swapVietnameseSyllableTone(cw, initialPrefixLen);
    if (toneSwapped) {
      const foilWords = [...words];
      foilWords[i] = toneSwapped;
      const joined = foilWords.join(' ');
      if (joined.length <= 120 && normalizeCandidateKey(joined) !== normalizeCandidateKey(cleanTarget)) {
        return joined;
      }
    }
  }

  const phonologicalFoil = derivePhonologicalMinimalFoil10Group(cleanTarget, null);
  if (phonologicalFoil) {
    return phonologicalFoil;
  }

  const fallbackWords = [...words];
  fallbackWords[0] = words[0] === 'ba' ? 'má' : 'ba';
  const fallbackJoined = fallbackWords.join(' ').slice(0, 120).trim();
  return normalizeCandidateKey(fallbackJoined) !== normalizeCandidateKey(cleanTarget)
    ? fallbackJoined
    : null;
}

export interface FastPartialAlignmentEvaluation {
  isTargetHeard: boolean;
  isFoilHeard: boolean;
  prefixSpokenCount: number;
  foilPrefixSpokenCount: number;
  totalWordCount: number;
  partialTranscript: string;
  foilPartialTranscript: string;
}

export function evaluateFastPartialAlignment(params: {
  targetText: string;
  foilText?: string | null;
  speechDetected: boolean;
  targetLogProb: number | null;
  foilLogProb: number | null;
  contrastMargin: number | null;
  targetWordLogProbs?: readonly number[] | null;
  foilWordLogProbs?: readonly number[] | null;
}): FastPartialAlignmentEvaluation {
  const cleanTarget = normalizeVietnameseText(params.targetText);
  const targetWords = cleanTarget ? cleanTarget.split(/\s+/).filter(Boolean) : [];
  const cleanFoil = params.foilText ? normalizeVietnameseText(params.foilText) : '';
  const foilWords = cleanFoil ? cleanFoil.split(/\s+/).filter(Boolean) : [];
  const totalWordCount = targetWords.length;

  if (!params.speechDetected || totalWordCount === 0) {
    return {
      isTargetHeard: false,
      isFoilHeard: false,
      prefixSpokenCount: 0,
      foilPrefixSpokenCount: 0,
      totalWordCount,
      partialTranscript: '',
      foilPartialTranscript: '',
    };
  }

  const normWord = (w: string) =>
    canonicalizeVietnameseSyllableOrthography(
      w.replace(/[^\p{L}\p{N}\p{M}]+/gu, '').toLocaleLowerCase('vi-VN').normalize('NFC'),
    );
  const targetNorm = targetWords.map(normWord);
  const foilNorm = foilWords.map(normWord);
  const sameLengthPair = foilNorm.length === targetNorm.length;

  const hasTargetWordArray =
    Array.isArray(params.targetWordLogProbs) && params.targetWordLogProbs.length > 0;
  const hasFoilWordArray =
    Array.isArray(params.foilWordLogProbs) && params.foilWordLogProbs.length > 0;

  let rawTargetPrefix = 0;
  if (hasTargetWordArray) {
    const maxCheck = Math.min(totalWordCount, params.targetWordLogProbs!.length);
    for (let i = 0; i < maxCheck; i += 1) {
      const tLp = params.targetWordLogProbs![i]!;
      if (!Number.isFinite(tLp) || tLp < FAST_PARTIAL_WORD_LOGPROB_MIN) {
        break;
      }
      const isDivergent = sameLengthPair && foilNorm[i] !== targetNorm[i];
      if (isDivergent && hasFoilWordArray && i < params.foilWordLogProbs!.length) {
        const fLp = params.foilWordLogProbs![i]!;
        if (Number.isFinite(fLp) && tLp - fLp < FAST_PARTIAL_DIVERGENT_WORD_MARGIN_MIN) {
          break;
        }
      }
      rawTargetPrefix = i + 1;
    }
  } else if (
    params.targetLogProb !== null &&
    params.targetLogProb >= FAST_PARTIAL_FULL_TARGET_LOGPROB_MIN &&
    params.contrastMargin !== null &&
    params.contrastMargin >= FAST_PARTIAL_FULL_CONTRAST_MARGIN_MIN
  ) {
    rawTargetPrefix = totalWordCount;
  }

  let rawFoilPrefix = 0;
  if (foilWords.length > 0 && hasFoilWordArray) {
    const maxFoilCheck = Math.min(foilWords.length, params.foilWordLogProbs!.length);
    for (let i = 0; i < maxFoilCheck; i += 1) {
      const fLp = params.foilWordLogProbs![i]!;
      if (!Number.isFinite(fLp) || fLp < FAST_PARTIAL_WORD_LOGPROB_MIN) {
        break;
      }
      const isDivergent = sameLengthPair && foilNorm[i] !== targetNorm[i];
      if (isDivergent && hasTargetWordArray && i < params.targetWordLogProbs!.length) {
        const tLp = params.targetWordLogProbs![i]!;
        if (Number.isFinite(tLp) && fLp - tLp < FAST_PARTIAL_DIVERGENT_WORD_MARGIN_MIN) {
          break;
        }
      }
      rawFoilPrefix = i + 1;
    }
  }

  const fullTargetStrong =
    params.targetLogProb !== null &&
    Number.isFinite(params.targetLogProb) &&
    params.targetLogProb >= FAST_PARTIAL_FULL_TARGET_LOGPROB_MIN &&
    params.contrastMargin !== null &&
    Number.isFinite(params.contrastMargin) &&
    params.contrastMargin >= FAST_PARTIAL_FULL_CONTRAST_MARGIN_MIN;

  const isTargetHeard =
    fullTargetStrong &&
    (!hasTargetWordArray || rawTargetPrefix === totalWordCount);

  const fullFoilStrong =
    foilWords.length > 0 &&
    params.foilLogProb !== null &&
    Number.isFinite(params.foilLogProb) &&
    params.foilLogProb >= FAST_PARTIAL_FULL_TARGET_LOGPROB_MIN &&
    params.contrastMargin !== null &&
    Number.isFinite(params.contrastMargin) &&
    params.contrastMargin <= -FAST_PARTIAL_FULL_CONTRAST_MARGIN_MIN;

  const isFoilHeard =
    !isTargetHeard &&
    fullFoilStrong &&
    (!hasFoilWordArray || rawFoilPrefix === foilWords.length);

  const prefixSpokenCount = isTargetHeard
    ? totalWordCount
    : Math.min(rawTargetPrefix, Math.max(0, totalWordCount - 1));

  const foilPrefixSpokenCount = isFoilHeard
    ? foilWords.length
    : Math.min(rawFoilPrefix, Math.max(0, foilWords.length - 1));

  return {
    isTargetHeard,
    isFoilHeard,
    prefixSpokenCount,
    foilPrefixSpokenCount,
    totalWordCount,
    partialTranscript:
      prefixSpokenCount > 0 ? targetWords.slice(0, prefixSpokenCount).join(' ') : '',
    foilPartialTranscript:
      foilPrefixSpokenCount > 0 ? foilWords.slice(0, foilPrefixSpokenCount).join(' ') : '',
  };
}

export interface HybridLnEvaluation {
  alignment: UtteranceAlignmentResult;
  focusVerdict: FocusVerdictType;
  evidence: FocusEvidenceType | null;
  errorDirection: LnErrorDirectionType | null;
  foilText: string | null;
  isBothSidesMeaningful: boolean;
  contrastMargin: number | null;
  targetLogProb: number | null;
  foilLogProb: number | null;
  requiresAdultConfirm: boolean;
  starsDelta: number;
  outcome: 'BULLSEYE' | 'CLOSE_HIT' | 'EFFORT_RETRY' | 'NO_SPEECH';
  articulatoryTip: string;
  mouthAsset4d: string;
  childPrompt: string;
}

function evaluateSyllableFocusFeatureMatch(
  group: string,
  ts: ReturnType<typeof analyzeVietnameseSyllable>,
  fs: ReturnType<typeof analyzeVietnameseSyllable>,
  os: ReturnType<typeof analyzeVietnameseSyllable>,
): { matchesTarget: boolean; matchesFoil: boolean } {
  if (!os.valid) {
    return { matchesTarget: false, matchesFoil: false };
  }
  if (
    group === 'l/n' ||
    group === 'tr/ch' ||
    group === 's/x' ||
    group === 'r/d/gi' ||
    group === 'ng/ngh' ||
    group === 'c/k/q'
  ) {
    return {
      matchesTarget: os.initial === ts.initial && os.initial !== fs.initial,
      matchesFoil: os.initial === fs.initial && os.initial !== ts.initial,
    };
  }
  if (group === 'hỏi/ngã') {
    return {
      matchesTarget: os.tone === ts.tone && os.tone !== fs.tone,
      matchesFoil: os.tone === fs.tone && os.tone !== ts.tone,
    };
  }
  const tc = normalizeCodaForContrastGroup(splitSyllableRhyme(ts.rhyme).coda);
  const fc = normalizeCodaForContrastGroup(splitSyllableRhyme(fs.rhyme).coda);
  const oc = normalizeCodaForContrastGroup(splitSyllableRhyme(os.rhyme).coda);
  return {
    matchesTarget: oc === tc && oc !== fc,
    matchesFoil: oc === fc && oc !== tc,
  };
}

export function inspectObservedFocusFeature(params: {
  group: string;
  targetText: string;
  foilText: string;
  rawTranscript: string;
}): { focusMatchesTarget: boolean; focusMatchesFoil: boolean } {
  const tWords = tokenizeCleanWords(params.targetText).map(
    canonicalizeVietnameseSyllableOrthography,
  );
  const fWords = tokenizeCleanWords(params.foilText).map(
    canonicalizeVietnameseSyllableOrthography,
  );
  const oWords = tokenizeCleanWords(params.rawTranscript).map(
    canonicalizeVietnameseSyllableOrthography,
  );
  if (tWords.length === 0 || tWords.length !== fWords.length || oWords.length === 0) {
    return { focusMatchesTarget: false, focusMatchesFoil: false };
  }
  const diffIndices: number[] = [];
  const carrierWords = new Set<string>();
  for (let i = 0; i < tWords.length; i += 1) {
    if (tWords[i] !== fWords[i]) {
      diffIndices.push(i);
    } else {
      carrierWords.add(tWords[i]!);
    }
  }
  if (diffIndices.length === 0) {
    return { focusMatchesTarget: false, focusMatchesFoil: false };
  }
  if (
    diffIndices.length > 1 &&
    diffIndices.some(fi => classifySyllableContrastGroup(tWords[fi]!, fWords[fi]!) === null)
  ) {
    return { focusMatchesTarget: false, focusMatchesFoil: false };
  }

  let allMatchTarget = true;
  let anyMatchFoil = false;

  for (const fi of diffIndices) {
    const targetWord = tWords[fi]!;
    const foilWord = fWords[fi]!;
    const ts = analyzeVietnameseSyllable(targetWord);
    const fs = analyzeVietnameseSyllable(foilWord);
    if (!ts.valid || !fs.valid) {
      return { focusMatchesTarget: false, focusMatchesFoil: false };
    }
    const effectiveGroup = PER_PHONEME_CONTRAST_MARGINS[params.group]
      ? params.group
      : (classifySyllableContrastGroup(targetWord, foilWord) ?? params.group);

    let indexMatchedTarget = false;
    let indexMatchedFoil = false;
    let resolvedAtAlignedIndex = false;

    if (oWords.length === tWords.length) {
      const alignedWord = oWords[fi]!;
      if (alignedWord === targetWord && alignedWord !== foilWord) {
        indexMatchedTarget = true;
        resolvedAtAlignedIndex = true;
      } else if (alignedWord === foilWord && alignedWord !== targetWord) {
        indexMatchedFoil = true;
        resolvedAtAlignedIndex = true;
      } else if (!carrierWords.has(alignedWord)) {
        const alignedMatch = evaluateSyllableFocusFeatureMatch(
          effectiveGroup,
          ts,
          fs,
          analyzeVietnameseSyllable(alignedWord),
        );
        if (alignedMatch.matchesTarget || alignedMatch.matchesFoil) {
          indexMatchedTarget = alignedMatch.matchesTarget;
          indexMatchedFoil = alignedMatch.matchesFoil;
          resolvedAtAlignedIndex = true;
        }
      }
    }

    if (!resolvedAtAlignedIndex) {
      const hasExactTarget = !carrierWords.has(targetWord) && oWords.includes(targetWord);
      const hasExactFoil = !carrierWords.has(foilWord) && oWords.includes(foilWord);
      if (hasExactTarget || hasExactFoil) {
        indexMatchedTarget = hasExactTarget && !hasExactFoil;
        indexMatchedFoil = hasExactFoil && !hasExactTarget;
      } else {
        let sawTarget = false;
        let sawFoil = false;
        let sawAnyUnanchoredFoilFeature = false;
        const targetVowelCluster = splitSyllableRhyme(ts.rhyme).vowelCluster;
        for (const ow of oWords) {
          if (carrierWords.has(ow)) continue;
          const os = analyzeVietnameseSyllable(ow);
          if (!os.valid) continue;
          const featMatch = evaluateSyllableFocusFeatureMatch(effectiveGroup, ts, fs, os);
          if (featMatch.matchesFoil) {
            sawAnyUnanchoredFoilFeature = true;
          }
          const isInitialGroup =
            effectiveGroup === 'l/n' ||
            effectiveGroup === 'tr/ch' ||
            effectiveGroup === 's/x' ||
            effectiveGroup === 'r/d/gi' ||
            effectiveGroup === 'ng/ngh' ||
            effectiveGroup === 'c/k/q';
          const isExactFocusRhymeDropMatch =
            oWords.length < tWords.length && os.rhyme === ts.rhyme;
          const isStemAnchored =
            isExactFocusRhymeDropMatch ||
            (isInitialGroup
              ? os.rhyme === ts.rhyme || os.rhyme === fs.rhyme
              : effectiveGroup === 'hỏi/ngã'
                ? os.initial === ts.initial && os.rhyme === ts.rhyme
                : os.initial === ts.initial &&
                  areVowelClustersCompatible(
                    splitSyllableRhyme(os.rhyme).vowelCluster,
                    targetVowelCluster,
                  ));
          if (!isStemAnchored) continue;
          if (featMatch.matchesTarget) sawTarget = true;
          if (featMatch.matchesFoil) sawFoil = true;
        }
        indexMatchedTarget = sawTarget && !sawFoil && !sawAnyUnanchoredFoilFeature;
        indexMatchedFoil = sawFoil && !sawTarget;
      }
    }

    if (indexMatchedFoil) {
      anyMatchFoil = true;
    }
    if (!indexMatchedTarget) {
      allMatchTarget = false;
    }
  }

  return {
    focusMatchesTarget: allMatchTarget && !anyMatchFoil,
    focusMatchesFoil: anyMatchFoil,
  };
}

export function evaluateRegionalHomeSoftening(params: {
  dialectMode: DialectModeType;
  group: string;
  targetText: string;
  rawTranscript: string;
  alignment: UtteranceAlignmentResult;
  foilAlignment?: UtteranceAlignmentResult | null;
}): { soften: boolean; regionalTip: string } {
  const { dialectMode, group, targetText, rawTranscript, alignment, foilAlignment } = params;
  if (dialectMode === 'STANDARD_SCHOOL') {
    return { soften: false, regionalTip: '' };
  }
  // P0 invariant: L/N ALWAYS stays 100% strict across every dialect mode
  if (
    group === 'l/n' ||
    alignment.errorDirection !== null ||
    alignment.detectedConfusionPair === 'l/n'
  ) {
    return { soften: false, regionalTip: '' };
  }

  let regionalTip = '';
  if (dialectMode === 'NORTH_HOME') {
    if (!NORTH_HOME_SOFT_GROUPS.has(group)) {
      return { soften: false, regionalTip: '' };
    }
    regionalTip = NORTH_HOME_REGIONAL_TIP;
  } else if (dialectMode === 'CENTRAL_HOME') {
    if (!CENTRAL_HOME_SOFT_GROUPS.has(group)) {
      return { soften: false, regionalTip: '' };
    }
    regionalTip = CENTRAL_HOME_REGIONAL_TIP;
  } else if (dialectMode === 'SOUTH_HOME') {
    if (!SOUTH_HOME_SOFT_GROUPS.has(group)) {
      return { soften: false, regionalTip: '' };
    }
    regionalTip = SOUTH_HOME_REGIONAL_TIP;
  } else {
    return { soften: false, regionalTip: '' };
  }

  const targetWords = tokenizeCleanWords(targetText);
  const obsWords = tokenizeCleanWords(rawTranscript);
  if (targetWords.length === 0 || obsWords.length === 0) {
    return { soften: false, regionalTip: '' };
  }

  // Guard against any L<->N substitution anywhere in the spoken transcript
  if (targetWords.length === obsWords.length) {
    for (let i = 0; i < targetWords.length; i += 1) {
      if (classifySyllableContrastGroup(targetWords[i]!, obsWords[i]!) === 'l/n') {
        return { soften: false, regionalTip: '' };
      }
    }
  }

  const exactSyllableVariantMatch =
    targetWords.length === obsWords.length &&
    targetWords.every((tw, idx) => {
      const ow = obsWords[idx]!;
      if (tw === ow) return true;
      const ta = analyzeVietnameseSyllable(tw);
      const oa = analyzeVietnameseSyllable(ow);
      if (areSyllablesCanonicallyEquivalent(ta, oa)) return true;
      return isRegionalDialectSyllableVariant(tw, ow, group);
    });

  if (!exactSyllableVariantMatch) {
    return { soften: false, regionalTip: '' };
  }

  void foilAlignment;
  return { soften: true, regionalTip };
}

export function fuseHybridLnVerdict(params: {
  targetText: string;
  acceptedAnswers: readonly string[];
  explicitFoilText?: string | null;
  rawTranscript: string;
  speechDetected: boolean;
  ageBand: AgeBandType;
  targetLogProb: number | null;
  foilLogProb: number | null;
  contrastMargin: number | null;
  targetWordLogProbs?: readonly number[] | null;
  foilWordLogProbs?: readonly number[] | null;
  targetMinTokenProb?: number | null;
  targetMarginThreshold?: number;
  foilMarginThreshold?: number;
  dialectMode?: DialectModeType;
}): HybridLnEvaluation {
  const effectiveDialectMode: DialectModeType = params.dialectMode ?? 'STANDARD_SCHOOL';
  const cleanExplicitFoil =
    params.explicitFoilText &&
    params.explicitFoilText.trim().length > 0 &&
    normalizeCandidateKey(params.explicitFoilText) !== normalizeCandidateKey(params.targetText)
      ? normalizeVietnameseText(params.explicitFoilText)
      : null;
  const explicitIsLnPair = cleanExplicitFoil
    ? isTrueVietnameseMinimalPair(params.targetText, cleanExplicitFoil, 'l/n')
    : false;

  const foilInfo =
    cleanExplicitFoil && !explicitIsLnPair
      ? null
      : deriveLnMinimalFoil(params.targetText, cleanExplicitFoil);
  const resolvedFoil = foilInfo?.foilText ?? cleanExplicitFoil;
  const isBothMeaningful = foilInfo?.isBothSidesMeaningful ?? false;

  const groupMargins = resolveContrastGroupMargins(params.targetText, resolvedFoil);
  const envTargetMargin =
    process.env.SPEECH_CONTRAST_MARGIN !== undefined &&
    process.env.SPEECH_CONTRAST_MARGIN.trim() !== '' &&
    Number.isFinite(Number(process.env.SPEECH_CONTRAST_MARGIN))
      ? Number(process.env.SPEECH_CONTRAST_MARGIN)
      : null;
  const targetMargin =
    params.targetMarginThreshold ?? envTargetMargin ?? groupMargins.targetMargin;
  const foilMargin = params.foilMarginThreshold ?? groupMargins.foilMargin;

  const focusedMetrics = resolvedFoil
    ? computeFocusedContrastMetrics({
        targetText: params.targetText,
        foilText: resolvedFoil,
        targetMeanLogProb: params.targetLogProb,
        foilMeanLogProb: params.foilLogProb,
        targetWordLogProbs: params.targetWordLogProbs,
        foilWordLogProbs: params.foilWordLogProbs,
      })
    : {
        rawMeanMargin: null,
        focusWordMargin: null,
        effectiveMargin: null,
        focusTargetLp: null,
        focusFoilLp: null,
        diffIndices: [],
        usedFocusedMargin: false,
      };
  const hasSuppliedWordLogProbs =
    Array.isArray(params.targetWordLogProbs) && Array.isArray(params.foilWordLogProbs);
  const effectiveContrastMargin = focusedMetrics.usedFocusedMargin
    ? focusedMetrics.effectiveMargin
    : (params.contrastMargin ?? (hasSuppliedWordLogProbs ? focusedMetrics.effectiveMargin : null));

  if (!params.speechDetected || !params.rawTranscript.trim()) {
    const alignment = analyzeVietnameseUtteranceAlignment(
      params.targetText,
      '',
      params.ageBand,
      params.acceptedAnswers,
    );
    return {
      alignment,
      focusVerdict: 'NO_SPEECH',
      evidence: null,
      errorDirection: null,
      foilText: resolvedFoil,
      isBothSidesMeaningful: isBothMeaningful,
      contrastMargin: null,
      targetLogProb: null,
      foilLogProb: null,
      requiresAdultConfirm: false,
      starsDelta: 0,
      outcome: 'NO_SPEECH',
      articulatoryTip: 'Micro chưa nghe rõ tiếng bé — bé nói rõ hơn một chút nhé!',
      mouthAsset4d: alignment.mouthAsset4d,
      childPrompt: buildLnChildFeedbackCopy({
        verdict: 'NO_SPEECH',
        targetText: params.targetText,
        foilText: resolvedFoil,
        isBothSidesMeaningful: isBothMeaningful,
      }),
    };
  }

  const alignment = analyzeVietnameseUtteranceAlignment(
    params.targetText,
    params.rawTranscript,
    params.ageBand,
    params.acceptedAnswers,
    foilInfo ? { focusPair: 'l/n' } : undefined,
  );

  // Non-L/N target: use 2AFC contrast fusion when explicitFoilText + acoustic contrast scores exist; otherwise preserve standard alignment
  if (!foilInfo) {
    const normTarget = normalizeVietnameseText(params.targetText);
    const normResolvedFoil = resolvedFoil ? normalizeVietnameseText(resolvedFoil) : '';

    // P0 invariant: if target phrase also contains an L/N syllable and free-decode observed an L<->N error, stay 100% strict
    if (alignment.errorDirection !== null || alignment.focusVerdict === 'FOIL_HEARD') {
      const directional = buildLnParentDirectionalTip(alignment.errorDirection, null);
      return {
        alignment,
        focusVerdict: 'FOIL_HEARD',
        evidence: 'ASR_WEAK',
        errorDirection: alignment.errorDirection,
        foilText: resolvedFoil,
        isBothSidesMeaningful: false,
        contrastMargin: effectiveContrastMargin,
        targetLogProb: params.targetLogProb,
        foilLogProb: params.foilLogProb,
        requiresAdultConfirm: false,
        starsDelta: 0,
        outcome: 'EFFORT_RETRY',
        articulatoryTip: directional.tip,
        mouthAsset4d: directional.mouthAsset4d,
        childPrompt: buildLnChildFeedbackCopy({
          verdict: 'FOIL_HEARD',
          targetText: params.targetText,
          foilText: resolvedFoil,
          isBothSidesMeaningful: false,
        }),
      };
    }

    const hasExplicitNonLnContrast =
      Boolean(resolvedFoil) &&
      normResolvedFoil.length > 0 &&
      normalizeCandidateKey(normResolvedFoil) !== normalizeCandidateKey(normTarget) &&
      effectiveContrastMargin !== null &&
      params.targetLogProb !== null &&
      params.foilLogProb !== null;

    if (hasExplicitNonLnContrast && resolvedFoil) {
      const nonLnMargin = effectiveContrastMargin!;
      const nonLnTargetLp = params.targetLogProb!;
      const nonLnFoilLp = params.foilLogProb!;
      const explicitFoilAlignment = analyzeVietnameseUtteranceAlignment(
        resolvedFoil,
        params.rawTranscript,
        params.ageBand,
        [resolvedFoil],
        { strictTargetOnly: true },
      );

      const obsFocus = inspectObservedFocusFeature({
        group: groupMargins.group,
        targetText: params.targetText,
        foilText: resolvedFoil,
        rawTranscript: params.rawTranscript,
      });

      let nonLnVerdict: FocusVerdictType = alignment.focusVerdict;
      if (
        explicitFoilAlignment.overallOutcome === 'BULLSEYE' &&
        alignment.overallOutcome !== 'BULLSEYE'
      ) {
        nonLnVerdict = nonLnMargin > 0.85 && nonLnTargetLp > -0.6 ? 'UNSURE' : 'FOIL_HEARD';
      } else if (obsFocus.focusMatchesFoil) {
        if (nonLnTargetLp < MIN_USABLE_ALIGN_LOGPROB && nonLnFoilLp < MIN_USABLE_ALIGN_LOGPROB) {
          nonLnVerdict = 'UNSURE';
        } else if (
          nonLnMargin <= foilMargin ||
          (focusedMetrics.rawMeanMargin ?? nonLnMargin) < 2.2 ||
          (focusedMetrics.focusTargetLp ?? nonLnTargetLp) < -0.35
        ) {
          nonLnVerdict = 'FOIL_HEARD';
        } else {
          nonLnVerdict = 'UNSURE';
        }
      } else if (
        alignment.overallOutcome === 'BULLSEYE' ||
        (alignment.overallOutcome === 'CLOSE_HIT' &&
          obsFocus.focusMatchesTarget &&
          (focusedMetrics.focusTargetLp ?? nonLnTargetLp) > -4.5)
      ) {
        const focusTargetAcousticLp = focusedMetrics.focusTargetLp ?? nonLnTargetLp;
        const focusFoilAcousticLp = focusedMetrics.focusFoilLp ?? nonLnFoilLp;
        const hitSubtleBpeFalsePraiseGuard =
          SUBTLE_LM_AUTOCORRECT_GUARD_GROUPS.has(groupMargins.group) &&
          focusFoilAcousticLp < -3.2 &&
          (focusTargetAcousticLp < -0.45 ||
            (params.targetMinTokenProb !== undefined &&
              params.targetMinTokenProb !== null &&
              params.targetMinTokenProb < 0.52 &&
              focusTargetAcousticLp < -0.28));

        if (nonLnTargetLp < MIN_USABLE_ALIGN_LOGPROB && nonLnFoilLp < MIN_USABLE_ALIGN_LOGPROB) {
          nonLnVerdict = 'UNSURE';
        } else if (nonLnMargin <= foilMargin) {
          nonLnVerdict = 'FOIL_HEARD';
        } else if (nonLnMargin < targetMargin) {
          nonLnVerdict = 'UNSURE';
        } else if (hitSubtleBpeFalsePraiseGuard) {
          nonLnVerdict = 'UNSURE';
        } else {
          nonLnVerdict = 'TARGET_HEARD';
        }
      } else {
        const usableTargetLpForDrift =
          focusedMetrics.usedFocusedMargin && focusedMetrics.focusTargetLp !== null
            ? (focusedMetrics.focusTargetLp > -0.85 && nonLnTargetLp > -5.5) ||
              (focusedMetrics.focusTargetLp > -1.35 && nonLnTargetLp > -3.5)
            : nonLnTargetLp > -1.35;
        const usableTargetLpForFallback =
          focusedMetrics.usedFocusedMargin && focusedMetrics.focusTargetLp !== null
            ? focusedMetrics.focusTargetLp > -0.55 && nonLnTargetLp > -4.0
            : nonLnTargetLp > -0.65;
        if (nonLnTargetLp < MIN_USABLE_ALIGN_LOGPROB && nonLnFoilLp < MIN_USABLE_ALIGN_LOGPROB) {
          nonLnVerdict = 'UNSURE';
        } else if (nonLnMargin <= -0.35 && nonLnFoilLp > MIN_USABLE_ALIGN_LOGPROB) {
          nonLnVerdict = 'FOIL_HEARD';
        } else if (obsFocus.focusMatchesFoil && nonLnMargin < 1.8) {
          nonLnVerdict = 'FOIL_HEARD';
        } else if (
          (obsFocus.focusMatchesTarget && nonLnMargin >= 0.65 && usableTargetLpForDrift) ||
          (!obsFocus.focusMatchesFoil && nonLnMargin >= 1.25 && usableTargetLpForFallback)
        ) {
          nonLnVerdict = 'TARGET_HEARD';
        } else {
          nonLnVerdict = 'UNSURE';
        }
      }

      if (nonLnVerdict === 'FOIL_HEARD') {
        const regionalSoft = evaluateRegionalHomeSoftening({
          dialectMode: effectiveDialectMode,
          group: groupMargins.group,
          targetText: params.targetText,
          rawTranscript: params.rawTranscript,
          alignment,
          foilAlignment: explicitFoilAlignment,
        });
        if (regionalSoft.soften) {
          const nonLnEvidence: FocusEvidenceType =
            Math.abs(nonLnMargin) >= targetMargin ? 'ASR_CONTRAST' : 'ASR_WEAK';
          return {
            alignment,
            focusVerdict: 'TARGET_HEARD',
            evidence: nonLnEvidence,
            errorDirection: null,
            foilText: resolvedFoil,
            isBothSidesMeaningful: true,
            contrastMargin: nonLnMargin,
            targetLogProb: nonLnTargetLp,
            foilLogProb: nonLnFoilLp,
            requiresAdultConfirm: false,
            starsDelta: 1,
            outcome: 'CLOSE_HIT',
            articulatoryTip: regionalSoft.regionalTip,
            mouthAsset4d: alignment.mouthAsset4d,
            childPrompt: `Chích nghe rõ ${normTarget} rồi!`,
          };
        }
      }

      const nonLnOutcome: 'BULLSEYE' | 'CLOSE_HIT' | 'EFFORT_RETRY' =
        nonLnVerdict === 'TARGET_HEARD'
          ? alignment.overallOutcome === 'EFFORT_RETRY'
            ? 'CLOSE_HIT'
            : alignment.overallOutcome
          : 'EFFORT_RETRY';
      const nonLnStarsDelta =
        nonLnVerdict === 'TARGET_HEARD'
          ? nonLnOutcome === 'BULLSEYE'
            ? alignment.totalSyllableCount >= 3
              ? 3
              : 2
            : 1
          : 0;
      const nonLnEvidence: FocusEvidenceType =
        Math.abs(nonLnMargin) >= targetMargin ? 'ASR_CONTRAST' : 'ASR_WEAK';
      const nonLnTip =
        nonLnVerdict === 'TARGET_HEARD'
          ? 'Tuyệt vời! Âm đầu và dấu thanh của bé rất sáng rõ!'
          : nonLnVerdict === 'FOIL_HEARD'
            ? `Gần lắm rồi! Mình nghe chậm lại để tách rõ “${params.targetText.trim()}” với “${resolvedFoil}” nhé!`
            : alignment.articulatoryTip;

      return {
        alignment,
        focusVerdict: nonLnVerdict,
        evidence: nonLnEvidence,
        errorDirection: null,
        foilText: resolvedFoil,
        isBothSidesMeaningful: true,
        contrastMargin: nonLnMargin,
        targetLogProb: nonLnTargetLp,
        foilLogProb: nonLnFoilLp,
        requiresAdultConfirm: nonLnVerdict === 'UNSURE',
        starsDelta: nonLnStarsDelta,
        outcome: nonLnOutcome,
        articulatoryTip: nonLnTip,
        mouthAsset4d: alignment.mouthAsset4d,
        childPrompt:
          nonLnVerdict === 'TARGET_HEARD'
            ? `Chích nghe rõ ${normTarget} rồi!`
            : nonLnTip,
      };
    }

    if (alignment.overallOutcome !== 'BULLSEYE' && effectiveDialectMode !== 'STANDARD_SCHOOL') {
      const observedGroup =
        groupMargins.group !== 'default'
          ? groupMargins.group
          : resolveContrastGroupMargins(params.targetText, params.rawTranscript).group;
      const regionalSoft = evaluateRegionalHomeSoftening({
        dialectMode: effectiveDialectMode,
        group: observedGroup,
        targetText: params.targetText,
        rawTranscript: params.rawTranscript,
        alignment,
      });
      if (regionalSoft.soften) {
        return {
          alignment,
          focusVerdict: 'TARGET_HEARD',
          evidence: null,
          errorDirection: null,
          foilText: resolvedFoil,
          isBothSidesMeaningful: false,
          contrastMargin: effectiveContrastMargin,
          targetLogProb: params.targetLogProb,
          foilLogProb: params.foilLogProb,
          requiresAdultConfirm: false,
          starsDelta: 1,
          outcome: 'CLOSE_HIT',
          articulatoryTip: regionalSoft.regionalTip,
          mouthAsset4d: alignment.mouthAsset4d,
          childPrompt: `Chích nghe rõ ${normTarget} rồi!`,
        };
      }
    }

    const starsDelta =
      alignment.overallOutcome === 'BULLSEYE'
        ? alignment.totalSyllableCount >= 3
          ? 3
          : 2
        : alignment.overallOutcome === 'CLOSE_HIT'
          ? 1
          : 0;
    return {
      alignment,
      focusVerdict: alignment.focusVerdict,
      evidence: null,
      errorDirection: null,
      foilText: resolvedFoil,
      isBothSidesMeaningful: false,
      contrastMargin: effectiveContrastMargin,
      targetLogProb: params.targetLogProb,
      foilLogProb: params.foilLogProb,
      requiresAdultConfirm: false,
      starsDelta,
      outcome: alignment.overallOutcome,
      articulatoryTip: alignment.articulatoryTip,
      mouthAsset4d: alignment.mouthAsset4d,
      childPrompt:
        alignment.overallOutcome === 'BULLSEYE'
          ? `Chích nghe rõ ${normTarget} rồi!`
          : alignment.articulatoryTip,
    };
  }

  const foilAlignment = analyzeVietnameseUtteranceAlignment(
    foilInfo.foilText,
    params.rawTranscript,
    params.ageBand,
    [foilInfo.foilText],
    { strictTargetOnly: true },
  );

  const expectedErrorDir: LnErrorDirectionType =
    foilInfo.targetInitial === 'l' ? 'L_TO_N' : 'N_TO_L';
  let focusVerdict: FocusVerdictType = alignment.focusVerdict;
  let errorDirection: LnErrorDirectionType | null = alignment.errorDirection;
  const margin = effectiveContrastMargin;
  const hasContrast = margin !== null && params.targetLogProb !== null && params.foilLogProb !== null;

  const obsLnFocus = inspectObservedFocusFeature({
    group: 'l/n',
    targetText: params.targetText,
    foilText: foilInfo.foilText,
    rawTranscript: params.rawTranscript,
  });

  if (
    alignment.focusVerdict === 'FOIL_HEARD' ||
    foilAlignment.overallOutcome === 'BULLSEYE'
  ) {
    // Free-decode explicitly transcribed the l<->n swapped foil
    if (hasContrast && margin > 0.85 && (params.targetLogProb ?? -99) > -0.6) {
      // Overwhelming acoustic fit to target while free-decode hallucinated foil -> abstain to parent
      focusVerdict = 'UNSURE';
      errorDirection = null;
    } else {
      focusVerdict = 'FOIL_HEARD';
      errorDirection = errorDirection ?? expectedErrorDir;
    }
  } else if (obsLnFocus.focusMatchesFoil) {
    const lnTargetLpVal = params.targetLogProb ?? -99;
    const lnFoilLpVal = params.foilLogProb ?? -99;
    if (
      hasContrast &&
      lnTargetLpVal < MIN_USABLE_ALIGN_LOGPROB &&
      lnFoilLpVal < MIN_USABLE_ALIGN_LOGPROB
    ) {
      focusVerdict = 'UNSURE';
      errorDirection = null;
    } else if (
      !hasContrast ||
      margin <= foilMargin ||
      (focusedMetrics.rawMeanMargin ?? margin) < 2.2 ||
      (focusedMetrics.focusTargetLp ?? lnTargetLpVal) < -0.35
    ) {
      focusVerdict = 'FOIL_HEARD';
      errorDirection = errorDirection ?? expectedErrorDir;
    } else {
      focusVerdict = 'UNSURE';
      errorDirection = null;
    }
  } else if (alignment.focusVerdict === 'TARGET_HEARD') {
    // Free-decode matched target — check acoustic forced-alignment to catch LM autocorrect ("lón" -> "nón")!
    if (hasContrast) {
      if ((params.targetLogProb ?? -99) < MIN_USABLE_ALIGN_LOGPROB && (params.foilLogProb ?? -99) < MIN_USABLE_ALIGN_LOGPROB) {
        focusVerdict = 'UNSURE';
        errorDirection = null;
      } else if (margin <= foilMargin) {
        // Acoustic encoder strongly prefers the FOIL over the target -> LM autocorrect caught!
        focusVerdict = 'FOIL_HEARD';
        errorDirection = expectedErrorDir;
      } else if (margin < targetMargin) {
        // Inside uncertainty band (foilMargin, targetMargin) -> abstain to parent
        focusVerdict = 'UNSURE';
        errorDirection = null;
      } else {
        focusVerdict = 'TARGET_HEARD';
        errorDirection = null;
      }
    }
  } else {
    // Free-decode had coda/tone drift or missed carrier syllable:
    // Check if every focus syllable's observed initial (or unaligned focus token) still matches targetInitial AND acoustic alignment strongly prefers target
    const focusIndices = alignment.focusSyllableIndices;
    const focusInitialsMatchTarget =
      ((focusIndices.length > 0 &&
        focusIndices.every(idx => {
          const s = alignment.syllables[idx];
          return Boolean(s && s.observedInitial && s.observedInitial === s.targetInitial);
        })) ||
        obsLnFocus.focusMatchesTarget) &&
      !obsLnFocus.focusMatchesFoil;
    const lnTargetLpVal = params.targetLogProb ?? -99;
    const usableLnTargetLpForDrift =
      focusedMetrics.usedFocusedMargin && focusedMetrics.focusTargetLp !== null
        ? (focusedMetrics.focusTargetLp > -0.85 && lnTargetLpVal > -5.5) ||
          (focusedMetrics.focusTargetLp > -1.35 && lnTargetLpVal > -3.5)
        : lnTargetLpVal > -1.35;
    const usableLnTargetLpForFallback =
      focusedMetrics.usedFocusedMargin && focusedMetrics.focusTargetLp !== null
        ? focusedMetrics.focusTargetLp > -0.55 && lnTargetLpVal > -4.0
        : lnTargetLpVal > -0.65;

    if (
      hasContrast &&
      lnTargetLpVal < MIN_USABLE_ALIGN_LOGPROB &&
      (params.foilLogProb ?? -99) < MIN_USABLE_ALIGN_LOGPROB
    ) {
      focusVerdict = 'UNSURE';
      errorDirection = null;
    } else if (
      hasContrast &&
      margin <= -0.35 &&
      (params.foilLogProb ?? -99) > MIN_USABLE_ALIGN_LOGPROB
    ) {
      focusVerdict = 'FOIL_HEARD';
      errorDirection = expectedErrorDir;
    } else if (obsLnFocus.focusMatchesFoil && (!hasContrast || margin < 1.8)) {
      focusVerdict = 'FOIL_HEARD';
      errorDirection = expectedErrorDir;
    } else if (
      hasContrast &&
      ((focusInitialsMatchTarget && margin >= 0.65 && usableLnTargetLpForDrift) ||
        (!obsLnFocus.focusMatchesFoil && margin >= 1.25 && usableLnTargetLpForFallback))
    ) {
      focusVerdict = 'TARGET_HEARD';
      errorDirection = null;
    } else {
      focusVerdict = 'UNSURE';
      errorDirection = null;
    }
  }

  const evidence: FocusEvidenceType =
    hasContrast && isBothMeaningful && Math.abs(margin ?? 0) >= targetMargin
      ? 'ASR_CONTRAST'
      : 'ASR_WEAK';

  const directional = buildLnParentDirectionalTip(errorDirection, foilInfo.targetInitial);
  const requiresAdultConfirm = focusVerdict === 'UNSURE';

  let outcome: 'BULLSEYE' | 'CLOSE_HIT' | 'EFFORT_RETRY' = 'EFFORT_RETRY';
  let starsDelta = 0;
  if (focusVerdict === 'TARGET_HEARD') {
    outcome = alignment.overallOutcome === 'EFFORT_RETRY' ? 'CLOSE_HIT' : alignment.overallOutcome;
    starsDelta =
      outcome === 'BULLSEYE'
        ? alignment.totalSyllableCount >= 3
          ? 3
          : 2
        : 1;
  } else {
    // P0 invariant: FOIL_HEARD and UNSURE NEVER award stars or BULLSEYE/CLOSE_HIT
    outcome = 'EFFORT_RETRY';
    starsDelta = 0;
  }

  const childPrompt = buildLnChildFeedbackCopy({
    verdict: focusVerdict,
    targetText: params.targetText,
    foilText: foilInfo.foilText,
    isBothSidesMeaningful: isBothMeaningful,
  });

  return {
    alignment,
    focusVerdict,
    evidence,
    errorDirection,
    foilText: foilInfo.foilText,
    isBothSidesMeaningful: isBothMeaningful,
    contrastMargin: margin,
    targetLogProb: params.targetLogProb,
    foilLogProb: params.foilLogProb,
    requiresAdultConfirm,
    starsDelta,
    outcome,
    articulatoryTip:
      focusVerdict === 'TARGET_HEARD'
        ? 'Tuyệt vời! Âm đầu và nhịp hơi của bé rất sáng rõ!'
        : directional.tip,
    mouthAsset4d: directional.mouthAsset4d,
    childPrompt,
  };
}
