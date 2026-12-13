import {
  CURRICULUM_STAGES,
  type ContentTopic,
  type CurriculumStageType,
} from '@speakup/contracts';
import { isCanonicalTopic } from './vietnamese-voice-catalog';

export interface LibraryUrlState {
  page: number;
  topic: 'ALL' | ContentTopic;
  stage?: 'ALL' | CurriculumStageType;
}

const STAGE_SHORTHAND_MAP: Readonly<Record<string, CurriculumStageType>> = {
  STAGE_1: 'STAGE_1_ARTICULATION',
  STAGE_2: 'STAGE_2_SYLLABLE_TONE',
  STAGE_3: 'STAGE_3_WORD_POSITION',
  STAGE_4: 'STAGE_4_PHRASE_CARRIER',
  STAGE_5: 'STAGE_5_DIALOGUE_STORY',
  '1': 'STAGE_1_ARTICULATION',
  '2': 'STAGE_2_SYLLABLE_TONE',
  '3': 'STAGE_3_WORD_POSITION',
  '4': 'STAGE_4_PHRASE_CARRIER',
  '5': 'STAGE_5_DIALOGUE_STORY',
};

export function normalizeLibraryStageParam(
  raw: string | null | undefined,
): 'ALL' | CurriculumStageType {
  if (!raw) return 'ALL';
  const upper = raw.trim().toUpperCase();
  if ((CURRICULUM_STAGES as readonly string[]).includes(upper)) {
    return upper as CurriculumStageType;
  }
  return STAGE_SHORTHAND_MAP[upper] ?? 'ALL';
}

export function parseLibraryUrlState(search: string): LibraryUrlState {
  try {
    const params = new URLSearchParams(search);
    const rawTopic = params.get('topic');
    const topic: 'ALL' | ContentTopic =
      rawTopic && isCanonicalTopic(rawTopic) ? rawTopic : 'ALL';
    const resolvedStage = normalizeLibraryStageParam(params.get('stage'));
    const rawPage = params.get('page')?.trim() ?? '';
    let page = 1;
    if (/^\d+$/.test(rawPage)) {
      const parsed = Number(rawPage);
      if (Number.isSafeInteger(parsed) && parsed >= 1) {
        page = parsed;
      }
    }
    return resolvedStage !== 'ALL'
      ? { page, topic, stage: resolvedStage }
      : { page, topic };
  } catch {
    return { page: 1, topic: 'ALL' };
  }
}

export function clampLibraryPage(
  requestedPage: number,
  totalItems: number,
  pageSize: number,
  isDataReady: boolean,
): { totalPages: number; safePage: number } {
  const normalizedRequested =
    Number.isInteger(requestedPage) && requestedPage >= 1 ? requestedPage : 1;
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  if (!isDataReady) {
    return { totalPages, safePage: normalizedRequested };
  }
  return {
    totalPages,
    safePage: Math.min(normalizedRequested, totalPages),
  };
}

export function buildLibraryHrefWithUrlState(
  currentHref: string,
  state: LibraryUrlState,
): string {
  const url = new URL(currentHref, 'http://localhost');
  if (state.page > 1) {
    url.searchParams.set('page', String(state.page));
  } else {
    url.searchParams.delete('page');
  }
  if (state.topic !== 'ALL') {
    url.searchParams.set('topic', state.topic);
  } else {
    url.searchParams.delete('topic');
  }
  if (state.stage && state.stage !== 'ALL') {
    url.searchParams.set('stage', state.stage);
  } else {
    url.searchParams.delete('stage');
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
