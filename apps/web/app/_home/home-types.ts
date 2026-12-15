import type {
  AttemptResponse,
  ChildResponse,
  CurriculumStageType,
  ProgressResponse,
  StickerAlbumResponse,
  UserResponse,
} from '@speakup/contracts';
import type { AdventureIslandId, TopicAccentTone } from '../_ui/vietnamese-voice-catalog';

export type HomeUser = (typeof UserResponse)['_output'];
export type HomeChild = (typeof ChildResponse)['_output'];
export type HomeAttempt = (typeof AttemptResponse)['_output'];
export type HomeProgress = (typeof ProgressResponse)['_output'];
export type HomeStickerAlbum = (typeof StickerAlbumResponse)['_output'];

export type ChildExperienceTab =
  | 'overview'
  | 'focus'
  | 'plan'
  | 'adventure'
  | 'catalog'
  | 'games'
  | 'stickers';

export type GuestQuickTryGroupId = 'ln' | 'sx' | 'trch' | 'hoinga' | 'nng';
export type GuestSamplePlaybackRate = 0.8 | 1;

export const GUEST_SLOW_PLAYBACK_RATE: GuestSamplePlaybackRate = 0.8;
export const GUEST_NORMAL_PLAYBACK_RATE: GuestSamplePlaybackRate = 1;

export function toggleGuestSamplePlaybackRate(currentRate: number): GuestSamplePlaybackRate {
  return currentRate === GUEST_SLOW_PLAYBACK_RATE
    ? GUEST_NORMAL_PLAYBACK_RATE
    : GUEST_SLOW_PLAYBACK_RATE;
}

export function formatGuestSlowToggleLabelVi(rate: number): string {
  return rate === GUEST_SLOW_PLAYBACK_RATE ? 'Nghe chậm 0,8×' : 'Chuẩn 1,0×';
}

export type PendingGateAction =
  | 'NAVIGATE'
  | 'GUARDIAN_PANEL'
  | 'ROUTINE_CONTINUE'
  | 'ROUTINE_DURATION'
  | null;

import { resolveApiBaseUrl } from '../_ui/api-url';

export interface GameLaunchContext {
  stage?: CurriculumStageType;
  pairFocus?: string | null;
  exerciseIds?: string[];
}

export const HOME_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export const TERMINAL_ATTEMPT_STATES = new Set([
  'COMPLETED',
  'REJECTED',
  'FAILED',
  'TIMED_OUT',
  'CANCELLED',
  'EXPIRED',
]);

export const CHILD_CATALOG_WORLDS: ReadonlyArray<{
  id: 'all' | AdventureIslandId;
  label: string;
  icon: 'compass' | 'sun' | 'bird' | 'home' | 'heart' | 'users';
  toneClass: TopicAccentTone;
}> = [
  { id: 'all', label: 'Mọi thế giới', icon: 'compass', toneClass: 'tone-neutral' },
  { id: 'nature', label: 'Thiên Nhiên', icon: 'sun', toneClass: 'tone-teal' },
  { id: 'animals', label: 'Vườn Thú', icon: 'bird', toneClass: 'tone-amber' },
  { id: 'home', label: 'Ngôi Nhà', icon: 'home', toneClass: 'tone-purple' },
  { id: 'feast', label: 'Bàn Tiệc', icon: 'heart', toneClass: 'tone-amber' },
  { id: 'social', label: 'Giao Tiếp', icon: 'users', toneClass: 'tone-teal' },
];

export function formatRoutineCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export async function callHomeApi<ResponseType>(
  path: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {},
  credential = '',
  externalSignal?: AbortSignal,
): Promise<ResponseType> {
  const binary = body instanceof Blob;
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), 15000);
  const onExternalAbort = () => timeoutController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('INTERRUPTED');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  let response: Response;
  try {
    response = await fetch(HOME_API_URL + path, {
      method,
      headers: {
        ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
        ...(!binary && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
      signal: timeoutController.signal,
    });
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.code === 'string' ? data.code : 'NETWORK_ERROR');
  return data as ResponseType;
}
