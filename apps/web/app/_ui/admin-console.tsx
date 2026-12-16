'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { z } from 'zod';
import {
  AdminChildCreateInput,
  AdminChildDetail360Response,
  AdminChildPlanInput,
  AdminChildSummary,
  AdminChildUpdateInput,
  AdminExerciseResponse,
  AdminOverviewResponse,
  AdminUserCreateInput,
  AdminUserSummary,
  type AiContentDraftResponse,
  assessContentMediaMetadata,
  CONTENT_TOPICS_30,
  ContentReviewQueueItem,
  ContentSampleBatchItem,
  CURRICULUM_STAGE_META,
  CURRICULUM_STAGES,
  type CurriculumStageType,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  detectPhonologicalPairGroup,
  EmailDeliveryLogItem,
  inferCurriculumStage,
  normalizeVietnameseText,
  OpsMetricsResponse,
  SystemAuditEventItem,
  UserRole,
} from '@speakup/contracts';
import type { ContentQueueFilters } from './app-shell';
import { ROLE_VIETNAMESE_LABELS } from './error-messages';
import { PopIcon, type PopIconName } from './icons';
import { resolveMediaHref } from './media-url';
import {
  createSamplePlaybackController,
  type SamplePlaybackController,
} from './sample-playback-guard';
import {
  formatApprovalTierVi,
  formatContentStatusVi,
  formatInteractionModeVi,
} from './vietnamese-voice-catalog';

type AdminExercise = z.infer<typeof AdminExerciseResponse>;
type AiContentDraftData = z.infer<typeof AiContentDraftResponse>;
type ContractEmailDeliveryLog = z.infer<typeof EmailDeliveryLogItem>;
type ContractContentQueueItem = z.infer<typeof ContentReviewQueueItem>;
type ContractSampleBatch = z.infer<typeof ContentSampleBatchItem>;
type ContractAdminUser = z.infer<typeof AdminUserSummary>;

export type AdminOverviewData = z.infer<typeof AdminOverviewResponse>;
export type AdminChildSummaryItem = z.infer<typeof AdminChildSummary>;
export type AdminChildDetail360Data = z.infer<typeof AdminChildDetail360Response>;
export type AdminChildCreatePayload = z.infer<typeof AdminChildCreateInput>;
export type AdminChildUpdatePayload = z.infer<typeof AdminChildUpdateInput>;
export type AdminChildPlanPayload = z.infer<typeof AdminChildPlanInput>;
export type AdminUserCreatePayload = z.infer<typeof AdminUserCreateInput>;

export interface AdminUserUpdatePayload {
  role?: string;
  status?: 'ACTIVE' | 'LOCKED';
  displayName?: string;
  newPassword?: string;
}

export interface AdminExerciseSavePayload {
  exerciseId?: string;
  title: string;
  targetText: string;
  accepted: string;
  mode: 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK';
  contentUnit?: 'WORD' | 'PHRASE' | 'SENTENCE';
  ageBands?: Array<'4-6' | '7-8'>;
  image: string;
  audio: string;
  license: string;
  source: string;
  topic?: string;
  curriculumStage?: CurriculumStageType;
  phonologicalPair?: string;
  minimalPairText?: string | null;
  dialoguePrompt?: string | null;
  dialoguePromptAudio?: string | null;
}

export type EmailLogItem = Omit<
  ContractEmailDeliveryLog,
  'recipientHash' | 'status' | 'providerMessageId' | 'attempt' | 'sentAt'
> & {
  status: ContractEmailDeliveryLog['status'] | string;
  recipientHash?: string;
  providerMessageId?: string | null;
  attempt?: number;
  sentAt?: string | null;
};

export type ContentQueueItem = Omit<
  ContractContentQueueItem,
  | 'slug'
  | 'topic'
  | 'contentUnit'
  | 'interactionMode'
  | 'ageBands'
  | 'approved'
  | 'enabled'
  | 'modelAudio'
  | 'promptImage'
  | 'sampleBatchKey'
  | 'reviewedAt'
> & {
  slug?: string | null;
  topic: string | null;
  contentUnit?: ContractContentQueueItem['contentUnit'] | string;
  interactionMode: ContractContentQueueItem['interactionMode'] | string;
  ageBands?: ContractContentQueueItem['ageBands'];
  approved?: boolean;
  enabled?: boolean;
  modelAudio?: string | null;
  promptImage?: string | null;
  sampleBatchKey?: string | null;
  reviewedAt?: string | null;
};

export type SampleBatchSummary = Omit<
  ContractSampleBatch,
  'id' | 'totalCount' | 'passCount' | 'failCount' | 'reviewedAt' | 'note'
> & {
  id?: string;
  totalCount?: number;
  passCount?: number;
  failCount?: number;
  reviewedAt?: string | null;
  note?: string | null;
};

export type AdminUserItem = Omit<ContractAdminUser, 'role'> & {
  role: ContractAdminUser['role'] | string;
};

export type OpsMetricsData = z.infer<typeof OpsMetricsResponse>;
export type SystemAuditItem = z.infer<typeof SystemAuditEventItem>;

export type AdminConsoleSection =
  | 'overview'
  | 'children'
  | 'accounts'
  | 'catalog'
  | 'editor'
  | 'content'
  | 'queue'
  | 'voice-lab'
  | 'ops'
  | 'email-logs'
  | 'audit';

type StudioSubtab = 'all' | 'queue' | 'batches' | 'catalog';
type ChildDossierTab = 'all' | 'profile' | 'attempts' | 'games' | 'plan';

const STUDIO_TOPICS: readonly string[] = CONTENT_TOPICS_30;
const PHONEME_PAIR_OPTIONS = [
  'l/n',
  'tr/ch',
  's/x',
  'r/d/gi',
  'ng/ngh',
  'c/k/q',
  'hỏi/ngã',
  'n/ng',
  't/c',
  'm/p',
] as const;

const CANONICAL_3_ROLES: ReadonlyArray<{
  value: 'PARENT' | 'CONTENT_EDITOR' | 'ADMIN';
  label: string;
}> = [
  { value: 'PARENT', label: 'Gia đình & Bé (Phụ huynh)' },
  { value: 'CONTENT_EDITOR', label: 'Biên tập Học liệu 5 Bậc' },
  { value: 'ADMIN', label: 'Quản trị Hệ thống & Học liệu' },
];

const PRESET_4D_ASSETS: ReadonlyArray<{
  path: string;
  label: string;
  stageHint?: CurriculumStageType;
}> = [
  {
    path: '/assets/4d/hero-archipelago-4d.png',
    label: 'Toàn cảnh · Quần đảo 5 Bậc',
  },
  {
    path: '/assets/4d/island-stage1-mouth-4d.png',
    label: 'Đảo Bậc 1 · Khẩu hình',
    stageHint: 'STAGE_1_ARTICULATION',
  },
  {
    path: '/assets/4d/island-stage2-tones-4d.png',
    label: 'Đảo Bậc 2 · Sáu Thanh',
    stageHint: 'STAGE_2_SYLLABLE_TONE',
  },
  {
    path: '/assets/4d/island-stage3-words-4d.png',
    label: 'Đảo Bậc 3 · Từ vựng',
    stageHint: 'STAGE_3_WORD_POSITION',
  },
  {
    path: '/assets/4d/island-stage4-phrases-4d.png',
    label: 'Đảo Bậc 4 · Cụm câu',
    stageHint: 'STAGE_4_PHRASE_CARRIER',
  },
  {
    path: '/assets/4d/island-stage5-story-4d.png',
    label: 'Đảo Bậc 5 · Hội thoại',
    stageHint: 'STAGE_5_DIALOGUE_STORY',
  },
  { path: '/assets/4d/mouth-l-alveolar-4d.png', label: 'Khẩu hình · Âm L' },
  { path: '/assets/4d/mouth-n-nasal-4d.png', label: 'Khẩu hình · Âm N' },
  { path: '/assets/4d/mouth-retroflex-tr-s-4d.png', label: 'Khẩu hình · Âm TR / S' },
  { path: '/assets/4d/mouth-dental-ch-x-4d.png', label: 'Khẩu hình · Âm CH / X' },
  { path: '/assets/4d/game-g1-sky-4d.png', label: 'Cảnh Trò chơi · Phi Đội Nón Lá' },
  { path: '/assets/4d/game-g2-crystal-garden-4d.png', label: 'Cảnh Trò chơi · Vườn Pha Lê' },
  { path: '/assets/4d/game-g3-story-stage-4d.png', label: 'Cảnh Trò chơi · Truyện Kể' },
  { path: '/assets/4d/mascot-chich-idle-4d.png', label: 'Chim Chích · Chào đón' },
  { path: '/assets/4d/mascot-chich-listen-4d.png', label: 'Chim Chích · Lắng nghe' },
  { path: '/assets/4d/mascot-chich-celebrate-4d.png', label: 'Chim Chích · Ăn mừng' },
];

const PRESET_CURATED_AUDIOS: ReadonlyArray<{ path: string; label: string }> = [
  { path: '/audio/curated-vi/la.wav', label: 'lá' },
  { path: '/audio/curated-vi/nu-cuoi.wav', label: 'nụ cười' },
  { path: '/audio/curated-vi/lang-nghe.wav', label: 'lắng nghe' },
  { path: '/audio/curated-vi/mat-troi.wav', label: 'mặt trời' },
  { path: '/audio/curated-vi/chia-se.wav', label: 'chia sẻ' },
  { path: '/audio/curated-vi/ngoi-sao.wav', label: 'ngôi sao' },
  { path: '/audio/curated-vi/vui-ve.wav', label: 'vui vẻ' },
  { path: '/audio/curated-vi/anh-nang-mat-troi.wav', label: 'ánh nắng mặt trời' },
];

const DEMO_PROTECTED_CHILD_ID = '22222222-2222-4222-8222-222222222222';

const TABLE_PAGE_SIZE = 15;
const CHILDREN_PAGE_SIZE = 12;
const EMAIL_LOGS_PAGE_SIZE = 10;
const OVERVIEW_PAGE_SIZE = 5;
const QUEUE_PAGE_SIZE = 3;

function isCrossOriginMediaUrl(href: string): boolean {
  if (typeof window === 'undefined') return false;
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    return new URL(href, window.location.origin).origin !== window.location.origin;
  } catch {
    return false;
  }
}

export const ROLES_LIST = UserRole.options;

function formatStageLabelShort(stage?: string | null): string {
  if (stage && Object.prototype.hasOwnProperty.call(CURRICULUM_STAGE_META, stage)) {
    return CURRICULUM_STAGE_META[stage as CurriculumStageType].shortLabel;
  }
  return CURRICULUM_STAGE_META.STAGE_1_ARTICULATION.shortLabel;
}

function formatGameTitleVi(gameType: string): { title: string; asset: string } {
  if (gameType === 'G1') {
    return { title: 'Phi Đội Nón Lá', asset: '/assets/4d/game-g1-sky-4d.png' };
  }
  if (gameType === 'G2') {
    return { title: 'Vườn Pha Lê 6 Thanh', asset: '/assets/4d/game-g2-crystal-garden-4d.png' };
  }
  return { title: 'Truyện Kể Tương Tác', asset: '/assets/4d/game-g3-story-stage-4d.png' };
}

function formatGameModeVi(mode: string): string {
  if (mode === 'VOICE_AI_LIVE') return 'Nhận diện giọng nói trực tiếp';
  if (mode === 'ADULT_CONFIRM') return 'Chơi cùng bố mẹ';
  if (mode === 'SOLO_EFFORT') return 'Cảm biến hơi nói';
  return mode;
}

export function formatContentTopicVi(topic?: string | null): string {
  const trimmed = (topic ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'general') return 'chung';
  if (trimmed.toLowerCase() === 'other') return 'khác';
  if (trimmed.toLowerCase() === 'multi-topic-stratified') return 'đa chủ đề phân tầng';
  return trimmed;
}

export function formatMediaSourceVi(source?: string | null): string {
  if (!source) return 'Chưa khai báo';
  if (source === 'HUMAN_RECORDED') return 'Thu âm người thật';
  if (source === 'STUDIO_RECORDED') return 'Phòng thu chuẩn';
  if (source === 'CURATED_CC0') return 'Kho giọng đọc mở';
  if (source === 'INTERNAL_SVG_FIXTURE') return 'Tranh minh họa nội bộ';
  if (source === 'SYNTHETIC_TTS') return 'Giọng đọc tổng hợp (chưa duyệt)';
  return source;
}

export function sanitizeMediaBlockReasonVi(reason?: string | null): string | null {
  if (!reason) return null;
  if (/SYNTHETIC_TTS/i.test(reason)) {
    return 'Nguồn tư liệu chưa được kiểm chứng (cần giọng đọc người thật hoặc kho học liệu dự án, không nhận nguồn tổng hợp hoặc để trống).';
  }
  return reason.replace(/\bmedia\b/gi, 'tư liệu');
}

const AUDIT_ACTION_VI_LABELS: Readonly<Record<string, string>> = {
  CONTENT_HUMAN_APPROVED: 'Phê duyệt học liệu',
  CONTENT_SAMPLE_APPROVED: 'Phê duyệt mẫu học liệu',
  CONTENT_SAMPLE_REJECTED: 'Trả về mẫu học liệu',
  CONTENT_BATCH_REVIEWED: 'Đối soát lô mẫu học liệu',
  ADMIN_CHILD_CREATE: 'Tạo hồ sơ bé',
  ADMIN_CHILD_UPDATE: 'Cập nhật hồ sơ bé',
  ADMIN_CHILD_DELETE: 'Xóa hồ sơ bé',
  ADMIN_CHILD_PLAN: 'Giao lộ trình cá nhân',
  ADMIN_CHILD_AUDIO_PLAY: 'Nghe lại bản thu của bé',
  ADMIN_USER_CREATE: 'Cấp tài khoản mới',
  ADMIN_USER_UPDATE: 'Cập nhật tài khoản',
  USER_ROLE_CHANGED: 'Thay đổi vai trò tài khoản',
  EXERCISE_CREATE: 'Tạo bài học mới',
  EXERCISE_UPDATE: 'Cập nhật bài học',
  EXERCISE_STATUS_CHANGED: 'Đổi trạng thái bài học',
  EXERCISE_BULK_STATUS: 'Đổi trạng thái hàng loạt',
};

const AUDIT_TARGET_VI_LABELS: Readonly<Record<string, string>> = {
  Exercise: 'Bài học',
  exercise: 'Bài học',
  ChildProfile: 'Hồ sơ bé',
  child: 'Hồ sơ bé',
  User: 'Tài khoản',
  user: 'Tài khoản',
  Attempt: 'Bản thu',
  ContentSampleBatch: 'Lô học liệu',
};

export function formatAuditActionVi(action?: string | null): string {
  const raw = (action ?? '').trim();
  if (!raw) return 'Thao tác hệ thống';
  return AUDIT_ACTION_VI_LABELS[raw] ?? raw.replace(/_/g, ' ').toLocaleLowerCase('vi-VN');
}

export function formatAuditTargetVi(targetType?: string | null): string {
  const raw = (targetType ?? '').trim();
  if (!raw) return 'Hệ thống';
  return AUDIT_TARGET_VI_LABELS[raw] ?? raw;
}

function formatRoleFriendlyLabel(role: string): string {
  if (role === 'PARENT') return 'Gia đình & Bé';
  if (role === 'CONTENT_EDITOR') return 'Biên tập Học liệu';
  if (role === 'ADMIN') return 'Quản trị Hệ thống & Học liệu';
  return ROLE_VIETNAMESE_LABELS[role] ?? role;
}

const EMAIL_PURPOSE_VI_LABELS: Readonly<Record<string, string>> = {
  REGISTER_VERIFY: 'Xác thực đăng ký tài khoản',
  LOGIN_2FA: 'Mã đăng nhập 2 lớp (2FA)',
  PASSWORD_RESET: 'Khôi phục mật khẩu',
  PASSWORD_CHANGED: 'Cảnh báo đổi mật khẩu',
  NEW_DEVICE_LOGIN: 'Cảnh báo thiết bị đăng nhập mới',
  EMAIL_CHANGE: 'Xác nhận đổi địa chỉ email',
};

function formatEmailPurposeVi(purpose: string): string {
  return EMAIL_PURPOSE_VI_LABELS[purpose] ?? purpose;
}

function formatEmailStatusVi(status: string): string {
  if (status === 'SENT') return 'Đã gửi';
  if (status === 'QUEUED' || status === 'PENDING') return 'Đang chờ gửi';
  if (status === 'FAILED') return 'Gửi thất bại';
  return status;
}

function pickSupportedMicMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const mime of list) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function TablePagination({
  infoText,
  hasPrev,
  hasNext,
  disabled = false,
  onPrev,
  onNext,
  barTestId,
  infoTestId,
  prevTestId,
  nextTestId,
}: {
  infoText: string;
  hasPrev: boolean;
  hasNext: boolean;
  disabled?: boolean;
  onPrev: () => void;
  onNext: () => void;
  barTestId?: string;
  infoTestId?: string;
  prevTestId?: string;
  nextTestId?: string;
}) {
  return (
    <div className="studio-pagination-bar adult-toolbar section-top-gap" data-testid={barTestId}>
      <span className="muted" data-testid={infoTestId}>
        {infoText}
      </span>
      <div className="actions no-margin">
        <button
          type="button"
          className="secondary"
          disabled={disabled || !hasPrev}
          onClick={onPrev}
          data-testid={prevTestId}
        >
          ‹ Trang trước
        </button>
        <button
          type="button"
          className="secondary"
          disabled={disabled || !hasNext}
          onClick={onNext}
          data-testid={nextTestId}
        >
          Trang sau · Tiếp theo ›
        </button>
      </div>
    </div>
  );
}

export function hasRealReviewableMedia(item: ContentQueueItem): {
  hasValidImage: boolean;
  hasValidAudio: boolean;
  canApprove: boolean;
  missingReason: string | null;
} {
  const assessment = assessContentMediaMetadata({
    interactionMode: item.interactionMode,
    targetText: item.targetText,
    promptImage: item.promptImage,
    modelAudio: item.modelAudio,
    mediaSource: item.mediaSource,
    mediaLicense: item.mediaLicense,
  });

  if (typeof item.approvable === 'boolean') {
    return {
      hasValidImage: assessment.hasValidImage,
      hasValidAudio: assessment.hasValidAudio,
      canApprove: item.approvable,
      missingReason: item.approvable
        ? null
        : sanitizeMediaBlockReasonVi(item.approvalBlockReason ?? assessment.reasonMessage),
    };
  }

  return {
    hasValidImage: assessment.hasValidImage,
    hasValidAudio: assessment.hasValidAudio,
    canApprove: assessment.canApprove,
    missingReason: sanitizeMediaBlockReasonVi(assessment.reasonMessage),
  };
}

export function filterQueueMissingMedia(
  items: readonly ContentQueueItem[],
  onlyMissingMedia: boolean,
): ContentQueueItem[] {
  if (!onlyMissingMedia) return [...items];
  return items.filter(item => {
    const mediaCheck = hasRealReviewableMedia(item);
    return !mediaCheck.hasValidImage || !mediaCheck.hasValidAudio || !mediaCheck.canApprove;
  });
}

export function clampQueueLocalPageIndex(
  localPageIndex: number,
  totalItems: number,
  sliceSize: number,
): number {
  const safeSlice = Math.max(1, Math.trunc(sliceSize));
  const totalSubpages = Math.max(1, Math.ceil(Math.max(0, totalItems) / safeSlice));
  return Math.min(Math.max(0, Math.trunc(localPageIndex)), totalSubpages - 1);
}

export function computeQueueEffectivePageIndex(params: {
  isServerPaginated: boolean;
  contentPageIndex?: number;
  safeLocalPageIndex: number;
  pageSize: number;
  queueSliceSize: number;
}): number {
  const localIdx = Math.max(0, Math.trunc(params.safeLocalPageIndex));
  if (!params.isServerPaginated) return localIdx;
  const serverBatchIdx = Math.max(0, Math.trunc(params.contentPageIndex ?? 0));
  const subpagesPerServerBatch = Math.max(
    1,
    Math.ceil(Math.max(1, params.pageSize) / Math.max(1, params.queueSliceSize)),
  );
  return serverBatchIdx * subpagesPerServerBatch + localIdx;
}

export function filterApprovableQueueIds(
  selectedIds: readonly string[],
  items: readonly ContentQueueItem[],
): string[] {
  const byId = new Map(items.map(it => [it.id, it]));
  return selectedIds.filter(id => {
    const found = byId.get(id);
    return found ? hasRealReviewableMedia(found).canApprove : false;
  });
}

export function formatQueueBadgeLabelVi(
  approvalTier?: string | null,
  status?: string | null,
): string {
  const tierLabel = formatApprovalTierVi(approvalTier);
  const statusLabel = formatContentStatusVi(status);
  if (!statusLabel) return tierLabel;
  const tierNorm = tierLabel.trim().toLocaleLowerCase('vi-VN');
  const statusNorm = statusLabel.trim().toLocaleLowerCase('vi-VN');
  if (tierNorm === statusNorm || tierNorm.startsWith(statusNorm)) {
    return tierLabel;
  }
  return `${tierLabel} · ${statusLabel}`;
}

export const UTF8_CSV_BOM = '\uFEFF';
const CSV_FORMULA_TRIGGER_RX = /^[\s]*[=+\-@\t\r]/;
const RAW_EMAIL_IN_TEXT_RX = /\b([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

export function escapeCsvFormulaSafeCell(rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined) return '""';
  const text = String(rawValue);
  const neutralized = CSV_FORMULA_TRIGGER_RX.test(text) ? `'${text}` : text;
  const escapedQuotes = neutralized.replace(/"/g, '""');
  return `"${escapedQuotes}"`;
}

function maskEmailValueForCsv(value: string): string {
  return value.replace(RAW_EMAIL_IN_TEXT_RX, (_full, localPart: string, domainPart: string) => {
    if (localPart.includes('*')) {
      return `${localPart}@${domainPart}`;
    }
    const prefix = localPart.slice(0, Math.min(2, localPart.length));
    return `${prefix}***@${domainPart}`;
  });
}

export function buildMaskedEmailLogsCsv(logs: readonly EmailLogItem[]): string {
  const header = [
    'id',
    'createdAt',
    'purpose',
    'purposeLabelVi',
    'recipientMasked',
    'status',
    'errorCode',
    'attempt',
    'sentAt',
  ]
    .map(escapeCsvFormulaSafeCell)
    .join(',');
  const rows = logs.map(log =>
    [
      log.id,
      log.createdAt,
      log.purpose,
      formatEmailPurposeVi(log.purpose),
      maskEmailValueForCsv(log.recipientMasked ?? ''),
      log.status,
      log.errorCode ?? '',
      String(log.attempt ?? 1),
      log.sentAt ?? '',
    ]
      .map(escapeCsvFormulaSafeCell)
      .join(','),
  );
  return `${UTF8_CSV_BOM}${[header, ...rows].join('\r\n')}`;
}

export function buildMaskedAuditEventsCsv(events: readonly SystemAuditItem[]): string {
  const header = ['id', 'createdAt', 'action', 'targetType', 'targetIdMasked', 'reason']
    .map(escapeCsvFormulaSafeCell)
    .join(',');
  const rows = events.map(ev =>
    [
      ev.id,
      ev.createdAt,
      ev.action,
      ev.targetType,
      ev.targetId ? `${ev.targetId.slice(0, 8)}...` : '',
      maskEmailValueForCsv(ev.reason ?? ''),
    ]
      .map(escapeCsvFormulaSafeCell)
      .join(','),
  );
  return `${UTF8_CSV_BOM}${[header, ...rows].join('\r\n')}`;
}

function triggerUtf8CsvDownload(filename: string, csvContent: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
}

export function pauseAndResetWorkspaceAudioElements(
  root?: { querySelectorAll?: (selector: string) => Iterable<unknown> } | null,
): number {
  const scope = root ?? (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
  let pausedCount = 0;
  for (const rawNode of scope.querySelectorAll('audio')) {
    const media = rawNode as {
      pause?: () => void;
      currentTime?: number;
    };
    if (typeof media.pause === 'function') {
      try {
        media.pause();
      } catch {
        // Ignore headless media pause race
      }
    }
    if (typeof media.currentTime === 'number') {
      try {
        media.currentTime = 0;
      } catch {
        // Ignore read-only currentTime before metadata loads
      }
    }
    pausedCount += 1;
  }
  return pausedCount;
}

export type StudioQueueShortcutAction =
  | 'NEXT_ITEM'
  | 'PREV_ITEM'
  | 'TOGGLE_PREVIEW_AUDIO'
  | 'TOGGLE_MISSING_MEDIA_FILTER';

export function isFormTypingShortcutTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  if (el.isContentEditable) return true;
  const contentEditableAttr = el.getAttribute?.('contenteditable');
  if (contentEditableAttr === '' || contentEditableAttr === 'true') return true;
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (
    typeof el.closest === 'function' &&
    el.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="combobox"]',
    )
  ) {
    return true;
  }
  return false;
}

function isNativeSpaceInteractiveTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    closest?: (selector: string) => unknown;
  };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || tag === 'AUDIO') {
    return true;
  }
  if (
    typeof el.closest === 'function' &&
    el.closest('button, a, summary, audio, [role="button"], [role="tab"]')
  ) {
    return true;
  }
  return false;
}

export function resolveStudioQueueTriageShortcut(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
}): StudioQueueShortcutAction | null {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (isFormTypingShortcutTarget(event.target)) {
    return null;
  }
  if (event.key === 'j' || event.key === 'J') return 'NEXT_ITEM';
  if (event.key === 'k' || event.key === 'K') return 'PREV_ITEM';
  if (event.key === 'x' || event.key === 'X') return 'TOGGLE_MISSING_MEDIA_FILTER';
  if (event.key === ' ' || event.key === 'Spacebar') {
    if (isNativeSpaceInteractiveTarget(event.target)) return null;
    return 'TOGGLE_PREVIEW_AUDIO';
  }
  return null;
}

function parseBatchNumberFromKey(batchKey: string): number {
  const match = /(\d+)/.exec(batchKey);
  if (!match) return 1;
  const parsed = Number.parseInt(match[1] ?? '1', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

interface CmsVoiceLabResult {
  rawTranscript: string;
  normalizedTranscript: string;
  speechDetected: boolean;
  durationSeconds: number;
  rms: number;
  latencyMs: number;
  modelName: string;
  evaluation?: {
    targetText: string;
    contrastText: string | null;
    feedbackCode: string;
    targetMatched: boolean;
    contrastMatched: boolean;
    companionHint?: {
      headline?: string;
      displayTips?: string[];
    } | null;
  } | null;
}

import { resolveApiBaseUrl } from './api-url';

export function AdminConsole({
  apiUrl = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL),
  authToken,
  userRole,
  busy,
  adminOverview = null,
  adminChildren = [],
  adminChildrenLoading = false,
  selectedChild360 = null,
  selectedChild360Loading = false,
  adminAttemptAudioUrls = {},
  adminAttemptAudioLoadingId = null,
  contentQueue,
  contentTotalCount,
  contentNextCursor = null,
  contentPageIndex,
  canPrevContentPage = false,
  contentQueueLoading = false,
  contentQueueError = '',
  onNextContentPage,
  onPrevContentPage,
  pageSize = 20,
  sampleBatches,
  adminExercises,
  emailLogs,
  adminUsers,
  opsMetrics,
  auditEvents,
  activeSection = 'overview',
  onSelectSection,
  onSectionChange,
  onFilterAdminChildren,
  onSelectAdminChild360,
  onCreateAdminChild,
  onUpdateAdminChild,
  onDeleteAdminChild,
  onSaveAdminChildPlan,
  onPlayAdminChildAttemptAudio,
  onFilterQueue,
  onDecideContentItem,
  onBulkDecideContentItems,
  onSubmitSampleBatch,
  onChangeExerciseStatus,
  onBulkChangeExerciseStatus,
  onCreateAdminExercise,
  onGenerateAiContentDraft,
  onCreateUser,
  onUpdateUser,
}: {
  apiUrl?: string;
  authToken?: string;
  userRole: string;
  busy: boolean;
  adminOverview?: AdminOverviewData | null;
  adminChildren?: AdminChildSummaryItem[];
  adminChildrenLoading?: boolean;
  selectedChild360?: AdminChildDetail360Data | null;
  selectedChild360Loading?: boolean;
  adminAttemptAudioUrls?: Record<string, string>;
  adminAttemptAudioLoadingId?: string | null;
  contentQueue: ContentQueueItem[];
  contentTotalCount: number;
  contentNextCursor?: string | null;
  contentPageIndex?: number;
  canPrevContentPage?: boolean;
  contentQueueLoading?: boolean;
  contentQueueError?: string;
  onNextContentPage?: () => void;
  onPrevContentPage?: () => void;
  pageSize?: number;
  sampleBatches: SampleBatchSummary[];
  adminExercises: AdminExercise[];
  emailLogs: EmailLogItem[];
  adminUsers: AdminUserItem[];
  opsMetrics: OpsMetricsData | null;
  auditEvents: SystemAuditItem[];
  activeSection?: AdminConsoleSection;
  onSelectSection?: (section: AdminConsoleSection) => void;
  onSectionChange?: (section: AdminConsoleSection) => void;
  onFilterAdminChildren?: (filters: {
    search?: string;
    ageBand?: string;
    stage?: string;
    guardianId?: string;
  }) => void;
  onSelectAdminChild360?: (childId: string | null) => void;
  onCreateAdminChild?: (payload: AdminChildCreatePayload) => Promise<boolean> | boolean | void;
  onUpdateAdminChild?: (
    childId: string,
    patch: AdminChildUpdatePayload,
  ) => Promise<boolean> | boolean | void;
  onDeleteAdminChild?: (childId: string) => Promise<boolean> | boolean | void;
  onSaveAdminChildPlan?: (
    childId: string,
    payload: AdminChildPlanPayload,
  ) => Promise<boolean> | boolean | void;
  onPlayAdminChildAttemptAudio?: (childId: string, attemptId: string) => void;
  onFilterQueue: (filters: ContentQueueFilters) => void;
  onDecideContentItem: (
    exerciseId: string,
    decision: 'APPROVE' | 'REJECT',
    note: string,
  ) => void;
  onBulkDecideContentItems: (
    exerciseIds: string[],
    decision: 'APPROVE' | 'REJECT',
    note: string,
  ) => void;
  onSubmitSampleBatch: (params: {
    batchKey?: string;
    batchNo: number;
    sampleSize?: number;
    natPass: number;
    pedPass: number;
    safPass: number;
    notes: string;
  }) => void;
  onChangeExerciseStatus: (id: string, status: 'DRAFT' | 'APPROVED' | 'DISABLED') => void;
  onBulkChangeExerciseStatus?: (
    exerciseIds: string[],
    status: 'DRAFT' | 'APPROVED' | 'DISABLED',
  ) => Promise<boolean> | boolean | void;
  onCreateAdminExercise: (payload: AdminExerciseSavePayload) => Promise<boolean> | boolean | void;
  onGenerateAiContentDraft?: (payload: {
    topic: string;
    ageBand: '4-6' | '7-8';
    contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE';
    interactionMode: 'LISTEN_REPEAT' | 'PICTURE_NAMING';
    seedWords: string[];
  }) => Promise<AiContentDraftData>;
  onCreateUser?: (payload: AdminUserCreatePayload) => Promise<boolean> | boolean | void;
  onUpdateUser?: (userId: string, patch: AdminUserUpdatePayload) => Promise<boolean> | boolean | void;
}) {
  const handleSectionChange = onSelectSection ?? onSectionChange;
  const isStandaloneOverview = activeSection === 'overview' && !handleSectionChange;
  const canReviewContent = userRole === 'ADMIN' || userRole === 'CONTENT_EDITOR';
  const canApproveContent = userRole === 'ADMIN';
  const canManageAllChildren = userRole === 'ADMIN';
  const canViewAuditAndEmailLogs = userRole === 'ADMIN' || userRole === 'AUDITOR';

  const [showFullFlow, setShowFullFlow] = useState(false);
  const [studioSubtab, setStudioSubtab] = useState<StudioSubtab>('all');
  const [packFilter, setPackFilter] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [tierFilter, setTierFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [localPageIndex, setLocalPageIndex] = useState(0);
  const [reviewNote, setReviewNote] = useState(
    'Đã kiểm duyệt nội dung, tranh minh họa và âm thanh mẫu.',
  );
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);
  const [previewAudioError, setPreviewAudioError] = useState('');
  const [focusedQueueIndex, setFocusedQueueIndex] = useState(0);
  const consoleRootRef = useRef<HTMLDivElement | null>(null);
  const previewControllerRef = useRef<SamplePlaybackController | null>(null);
  if (!previewControllerRef.current) {
    previewControllerRef.current = createSamplePlaybackController({
      errorMessage:
        'Không thể phát tệp âm thanh mẫu này. Vui lòng kiểm tra đường dẫn media hoặc thử lại.',
      onStateChange: snapshot => {
        setPlayingPreviewId(snapshot.isPlaying ? snapshot.playingItemKey : null);
      },
      onPlaybackError: message => {
        setPreviewAudioError(message);
      },
    });
  }

  function stopPreviewAudio(releaseElement = false) {
    previewControllerRef.current?.invalidate({ releaseElement });
    pauseAndResetWorkspaceAudioElements(consoleRootRef.current);
  }

  useEffect(() => {
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        previewControllerRef.current?.invalidate({ releaseElement: true });
        pauseAndResetWorkspaceAudioElements(consoleRootRef.current);
      }
    };
    const onPageHide = () => {
      previewControllerRef.current?.invalidate({ releaseElement: true });
      pauseAndResetWorkspaceAudioElements(consoleRootRef.current);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      previewControllerRef.current?.invalidate({ releaseElement: true, silent: true });
      pauseAndResetWorkspaceAudioElements(consoleRootRef.current);
    };
  }, []);

  useEffect(() => {
    stopPreviewAudio(true);
    setPreviewAudioError('');
    setShowFullFlow(false);
    setLocalPageIndex(0);
    setFocusedQueueIndex(0);
    setStudioSubtab('all');
  }, [activeSection]);

  useEffect(() => {
    stopPreviewAudio(true);
    setPreviewAudioError('');
    setFocusedQueueIndex(0);
  }, [studioSubtab]);

  // --- Module 2: Children Dossier States ---
  const [childSearchInput, setChildSearchInput] = useState('');
  const [childAgeFilter, setChildAgeFilter] = useState('');
  const [childStageFilter, setChildStageFilter] = useState('');
  const [childGuardianFilter, setChildGuardianFilter] = useState('');
  const [childrenPage, setChildrenPage] = useState(0);
  const [showCreateChildForm, setShowCreateChildForm] = useState(false);

  const parentUsers = useMemo(
    () => adminUsers.filter(u => u.role === 'PARENT' || u.role === 'CO_GUARDIAN'),
    [adminUsers],
  );
  const [createChildGuardianId, setCreateChildGuardianId] = useState('');
  const [createChildNickname, setCreateChildNickname] = useState('');
  const [createChildAgeBand, setCreateChildAgeBand] = useState<'4-6' | '7-8'>('4-6');
  const [createChildStage, setCreateChildStage] = useState<CurriculumStageType>(
    'STAGE_1_ARTICULATION',
  );
  const [createChildPairs, setCreateChildPairs] = useState<string[]>(['l/n', 'tr/ch']);
  const [createChildNotes, setCreateChildNotes] = useState('');
  const [createChildConsent, setCreateChildConsent] = useState(false);

  useEffect(() => {
    if (!createChildGuardianId && parentUsers.length > 0) {
      setCreateChildGuardianId(parentUsers[0]!.id);
    }
  }, [parentUsers, createChildGuardianId]);

  const [dossierTab, setDossierTab] = useState<ChildDossierTab>('profile');
  const [editChildNickname, setEditChildNickname] = useState('');
  const [editChildAgeBand, setEditChildAgeBand] = useState<'4-6' | '7-8'>('4-6');
  const [editChildStage, setEditChildStage] = useState<CurriculumStageType>(
    'STAGE_1_ARTICULATION',
  );
  const [editChildPairs, setEditChildPairs] = useState<string[]>([]);
  const [editChildNotes, setEditChildNotes] = useState('');
  const [editChildConsent, setEditChildConsent] = useState(true);
  const [editChildAssent, setEditChildAssent] = useState(false);
  const [confirmDeleteChildId, setConfirmDeleteChildId] = useState<string | null>(null);

  const [planExerciseIds, setPlanExerciseIds] = useState<string[]>([]);
  const [planPinnedId, setPlanPinnedId] = useState<string | null>(null);
  const [planSessionsPerWeek, setPlanSessionsPerWeek] = useState<number>(5);
  const [planReason, setPlanReason] = useState(
    'Thiết lập lộ trình cá nhân hóa theo bậc ngữ âm và cặp âm trọng tâm của bé.',
  );
  const [planStageFilter, setPlanStageFilter] = useState('');
  const [planSearch, setPlanSearch] = useState('');

  useEffect(() => {
    if (!selectedChild360) {
      setConfirmDeleteChildId(null);
      return;
    }
    const c = selectedChild360.child;
    setEditChildNickname(c.nickname);
    setEditChildAgeBand(c.ageBand);
    const validStage = (CURRICULUM_STAGES as readonly string[]).includes(c.currentStage)
      ? (c.currentStage as CurriculumStageType)
      : 'STAGE_1_ARTICULATION';
    setEditChildStage(validStage);
    setEditChildPairs(c.focusPhonemePairs.length > 0 ? [...c.focusPhonemePairs] : ['l/n']);
    setEditChildNotes(c.guardianNotes ?? '');
    setEditChildConsent(c.consentActive);
    setEditChildAssent(Boolean(c.assentGrantedAt));
    setConfirmDeleteChildId(null);
    setDossierTab('profile');

    if (selectedChild360.activePlan) {
      setPlanExerciseIds([...selectedChild360.activePlan.exerciseIds]);
      setPlanPinnedId(selectedChild360.activePlan.pinnedExerciseId);
      setPlanSessionsPerWeek(selectedChild360.activePlan.targetSessionsPerWeek ?? 5);
      setPlanReason(selectedChild360.activePlan.reason);
    } else {
      setPlanExerciseIds([]);
      setPlanPinnedId(null);
      setPlanSessionsPerWeek(5);
      setPlanReason('Thiết lập lộ trình cá nhân hóa theo bậc ngữ âm và cặp âm trọng tâm của bé.');
    }
  }, [selectedChild360]);

  const filteredChildren = useMemo(() => {
    const needle = childSearchInput.trim().toLowerCase();
    return adminChildren.filter(item => {
      if (childAgeFilter && item.ageBand !== childAgeFilter) return false;
      if (childStageFilter && item.currentStage !== childStageFilter) return false;
      if (childGuardianFilter && item.guardianId !== childGuardianFilter) return false;
      if (needle) {
        const hay = `${item.nickname} ${item.guardianMaskedEmail} ${item.guardianDisplayName ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [adminChildren, childSearchInput, childAgeFilter, childStageFilter, childGuardianFilter]);

  const childrenTotalPages = Math.max(1, Math.ceil(filteredChildren.length / CHILDREN_PAGE_SIZE));
  const safeChildrenPage = Math.min(childrenPage, childrenTotalPages - 1);
  const pagedChildren = filteredChildren.slice(
    safeChildrenPage * CHILDREN_PAGE_SIZE,
    (safeChildrenPage + 1) * CHILDREN_PAGE_SIZE,
  );

  const approvedExercisesForPlan = useMemo(() => {
    const q = planSearch.trim().toLowerCase();
    return adminExercises
      .filter(ex => ex.approved && ex.enabled && ex.status === 'APPROVED')
      .filter(ex => {
        const st = inferCurriculumStage({
          contentUnit: ex.contentUnit,
          targetText: ex.targetText,
          minimalPairText: ex.minimalPairText,
          dialoguePrompt: ex.dialoguePrompt,
          curriculumStage: ex.curriculumStage,
        });
        if (planStageFilter && st !== planStageFilter) return false;
        if (q) {
          const hay = `${ex.title} ${ex.targetText} ${ex.phonologicalPair ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [adminExercises, planStageFilter, planSearch]);

  function handleAutoSuggestChildPlan() {
    if (!selectedChild360) return;
    const targetStage = editChildStage;
    const focusSet = new Set(editChildPairs);
    const candidates = adminExercises.filter(
      ex => ex.approved && ex.enabled && ex.status === 'APPROVED',
    );
    const scored = candidates.map(ex => {
      const st = inferCurriculumStage({
        contentUnit: ex.contentUnit,
        targetText: ex.targetText,
        minimalPairText: ex.minimalPairText,
        dialoguePrompt: ex.dialoguePrompt,
        curriculumStage: ex.curriculumStage,
      });
      const pair = ex.phonologicalPair || detectPhonologicalPairGroup(ex.targetText);
      let score = 0;
      if (st === targetStage) score += 4;
      if (focusSet.has(pair)) score += 3;
      if (ex.ageBands.includes(editChildAgeBand)) score += 2;
      return { ex, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const picked = scored.slice(0, 8).map(s => s.ex.id);
    setPlanExerciseIds(picked);
    setPlanPinnedId(picked[0] ?? null);
  }

  function togglePlanExercise(exId: string) {
    setPlanExerciseIds(prev => {
      if (prev.includes(exId)) {
        const next = prev.filter(id => id !== exId);
        if (planPinnedId === exId) {
          setPlanPinnedId(next[0] ?? null);
        }
        return next;
      }
      if (prev.length >= 12) return prev;
      const next = [...prev, exId];
      if (!planPinnedId) setPlanPinnedId(exId);
      return next;
    });
  }

  // --- Module 3: Accounts Management States ---
  const [showCreateUserForm, setShowCreateUserForm] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserDisplayName, setNewUserDisplayName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [newUserRole, setNewUserRole] = useState<'PARENT' | 'CONTENT_EDITOR' | 'ADMIN'>('PARENT');

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [editingUserRowId, setEditingUserRowId] = useState<string | null>(null);
  const [editUserDisplayName, setEditUserDisplayName] = useState('');
  const [editUserResetPassword, setEditUserResetPassword] = useState('');

  // --- Module 4: Sample Batches & 5-Stage Catalog / Editor States ---
  const availableBatches = useMemo(
    () => sampleBatches.filter(b => typeof b.batchKey === 'string' && b.batchKey.trim().length > 0),
    [sampleBatches],
  );

  const [selectedBatchKey, setSelectedBatchKey] = useState<string>(
    () => sampleBatches[0]?.batchKey ?? '',
  );
  const [batchNatPass, setBatchNatPass] = useState(50);
  const [batchPedPass, setBatchPedPass] = useState(50);
  const [batchSafPass, setBatchSafPass] = useState(50);
  const [batchNotes, setBatchNotes] = useState('Đã kiểm duyệt thủ công lô mẫu.');

  useEffect(() => {
    if (availableBatches.length === 0) {
      if (selectedBatchKey !== '') {
        setSelectedBatchKey('');
      }
      return;
    }
    if (!availableBatches.some(b => b.batchKey === selectedBatchKey)) {
      const firstBatch = availableBatches[0];
      if (firstBatch) {
        setSelectedBatchKey(firstBatch.batchKey);
        const size = firstBatch.sampleSize > 0 ? firstBatch.sampleSize : 50;
        setBatchNatPass(size);
        setBatchPedPass(size);
        setBatchSafPass(size);
      }
    }
  }, [availableBatches, selectedBatchKey]);

  const activeSelectedBatch = useMemo(
    () => availableBatches.find(b => b.batchKey === selectedBatchKey) ?? availableBatches[0] ?? null,
    [availableBatches, selectedBatchKey],
  );
  const activeBatchSampleSize =
    activeSelectedBatch && activeSelectedBatch.sampleSize > 0 ? activeSelectedBatch.sampleSize : 50;

  const [editingExerciseId, setEditingExerciseId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newTargetText, setNewTargetText] = useState('');
  const [newAccepted, setNewAccepted] = useState('');
  const [newMode, setNewMode] = useState<'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK'>(
    'PICTURE_NAMING',
  );
  const [newImage, setNewImage] = useState('/assets/4d/island-stage3-words-4d.png');
  const [newAudio, setNewAudio] = useState('');
  const [newLicense, setNewLicense] = useState('PROJECT-OWNED-1.0');
  const [newSource, setNewSource] = useState('INTERNAL_SVG_FIXTURE');
  const [newContentUnit, setNewContentUnit] = useState<'WORD' | 'PHRASE' | 'SENTENCE'>('PHRASE');
  const [newAgeBands, setNewAgeBands] = useState<Array<'4-6' | '7-8'>>(['4-6', '7-8']);
  const [newTopic, setNewTopic] = useState<string>(CONTENT_TOPICS_30[0] ?? 'con vật');
  const [newCurriculumStage, setNewCurriculumStage] = useState<CurriculumStageType>(
    'STAGE_3_WORD_POSITION',
  );
  const [newPhonologicalPair, setNewPhonologicalPair] = useState<string>('l/n');
  const [newMinimalPairText, setNewMinimalPairText] = useState('');
  const [newDialoguePrompt, setNewDialoguePrompt] = useState('');

  const [catalogStageFilter, setCatalogStageFilter] = useState('');
  const [catalogPairFilter, setCatalogPairFilter] = useState('');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState('');
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<string[]>([]);

  const [aiDraftTopic, setAiDraftTopic] = useState<string>(CONTENT_TOPICS_30[0] ?? 'con vật');
  const [aiDraftAgeBand, setAiDraftAgeBand] = useState<'4-6' | '7-8'>('4-6');
  const [aiDraftUnit, setAiDraftUnit] = useState<'WORD' | 'PHRASE' | 'SENTENCE'>('WORD');
  const [aiDraftSeedWords, setAiDraftSeedWords] = useState('nón lá, mặt trời');
  const [aiDraftBusy, setAiDraftBusy] = useState(false);
  const [aiDraftError, setAiDraftError] = useState('');
  const [aiDraftResult, setAiDraftResult] = useState<AiContentDraftData | null>(null);
  const [aiAppliedNotice, setAiAppliedNotice] = useState('');
  const aiDraftGenRef = useRef(0);

  useEffect(() => {
    return () => {
      aiDraftGenRef.current += 1;
    };
  }, []);

  function resetExerciseEditorForm() {
    setEditingExerciseId(null);
    setNewTitle('');
    setNewTargetText('');
    setNewAccepted('');
    setNewMode('PICTURE_NAMING');
    setNewImage('/assets/4d/island-stage3-words-4d.png');
    setNewAudio('');
    setNewLicense('PROJECT-OWNED-1.0');
    setNewSource('INTERNAL_SVG_FIXTURE');
    setNewContentUnit('PHRASE');
    setNewAgeBands(['4-6', '7-8']);
    setNewCurriculumStage('STAGE_3_WORD_POSITION');
    setNewPhonologicalPair('l/n');
    setNewMinimalPairText('');
    setNewDialoguePrompt('');
  }

  function handleLoadExerciseIntoEditor(ex: AdminExercise) {
    setEditingExerciseId(ex.id);
    setNewTitle(ex.title);
    setNewTargetText(ex.targetText);
    setNewAccepted(ex.acceptedAnswers.join(', '));
    setNewMode(ex.interactionMode);
    setNewContentUnit(ex.contentUnit);
    setNewAgeBands(ex.ageBands.length > 0 ? [...ex.ageBands] : ['4-6', '7-8']);
    setNewImage(ex.promptImage ?? '');
    setNewAudio(ex.modelAudio ?? '');
    setNewLicense(ex.mediaLicense ?? 'PROJECT-OWNED-1.0');
    setNewSource(ex.mediaSource ?? 'HUMAN_RECORDED');
    if (ex.topic) setNewTopic(ex.topic);
    const stage = inferCurriculumStage({
      contentUnit: ex.contentUnit,
      targetText: ex.targetText,
      minimalPairText: ex.minimalPairText,
      dialoguePrompt: ex.dialoguePrompt,
      curriculumStage: ex.curriculumStage,
    });
    setNewCurriculumStage(stage);
    setNewPhonologicalPair(ex.phonologicalPair || detectPhonologicalPairGroup(ex.targetText));
    setNewMinimalPairText(ex.minimalPairText ?? '');
    setNewDialoguePrompt(ex.dialoguePrompt ?? '');
    handleSectionChange?.('editor');
  }

  async function handleRequestAiDraft() {
    if (!onGenerateAiContentDraft || aiDraftBusy) return;
    const seeds = aiDraftSeedWords
      .split(/[,;\n]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 12);
    const reqGen = ++aiDraftGenRef.current;
    setAiDraftBusy(true);
    setAiDraftError('');
    setAiAppliedNotice('');
    try {
      const result = await onGenerateAiContentDraft({
        topic: aiDraftTopic,
        ageBand: aiDraftAgeBand,
        contentUnit: aiDraftUnit,
        interactionMode: newMode === 'PICTURE_NAMING' ? 'PICTURE_NAMING' : 'LISTEN_REPEAT',
        seedWords: seeds.length > 0 ? seeds : [aiDraftTopic],
      });
      if (aiDraftGenRef.current !== reqGen) return;
      setAiDraftResult(result);
    } catch (cause) {
      if (aiDraftGenRef.current !== reqGen) return;
      const msg = cause instanceof Error ? cause.message : '';
      if (msg === 'AI_UNSAFE_PROMPT') {
        setAiDraftError(
          'Từ gợi ý không phù hợp với chính sách an toàn trẻ em, vui lòng chọn từ gần gũi khác.',
        );
      } else {
        setAiDraftError('Chưa thể tạo gợi ý soạn nháp lúc này, vui lòng thử lại.');
      }
    } finally {
      if (aiDraftGenRef.current === reqGen) {
        setAiDraftBusy(false);
      }
    }
  }

  function handleApplyAiDraftItem(item: AiContentDraftData['items'][number]) {
    setNewTitle(item.title);
    setNewTargetText(item.targetText);
    setNewAccepted(item.acceptedAnswers.join(', '));
    setNewContentUnit(item.contentUnit);
    setNewAgeBands(item.ageBands.length > 0 ? [...item.ageBands] : ['4-6', '7-8']);
    setNewTopic(item.topic);
    setNewPhonologicalPair(detectPhonologicalPairGroup(item.targetText));
    const nextMode = item.interactionMode === 'PICTURE_NAMING' ? 'PICTURE_NAMING' : 'LISTEN_REPEAT';
    handleSelectDraftMode(nextMode);
    if (item.illustrationRef && item.illustrationRef.startsWith('/')) {
      setNewImage(item.illustrationRef);
    } else if (nextMode === 'LISTEN_REPEAT') {
      setNewImage('/assets/4d/island-stage3-words-4d.png');
    }
    const unitLabel =
      item.contentUnit === 'WORD'
        ? 'Từ đơn'
        : item.contentUnit === 'PHRASE'
          ? 'Cụm từ'
          : 'Câu ngắn';
    setAiAppliedNotice(`Đã điền “${item.targetText}” (${unitLabel}) vào biểu mẫu biên tập 5 Bậc.`);
  }

  // --- Module 5: CMS Embedded PhoWhisper Voice Lab States ---
  const [labExerciseId, setLabExerciseId] = useState<string>('');
  const [labTargetText, setLabTargetText] = useState<string>('nón lá');
  const [labContrastText, setLabContrastText] = useState<string>('lá non');
  const [labSampleAudioPath, setLabSampleAudioPath] = useState<string>('/audio/curated-vi/la.wav');
  const [labIsRecording, setLabIsRecording] = useState(false);
  const [labIsTranscribing, setLabIsTranscribing] = useState(false);
  const [labError, setLabError] = useState('');
  const [labRecordedUrl, setLabRecordedUrl] = useState('');
  const [labResult, setLabResult] = useState<CmsVoiceLabResult | null>(null);
  const labRecorderRef = useRef<MediaRecorder | null>(null);
  const labStreamRef = useRef<MediaStream | null>(null);
  const labStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const labRecordedUrlRef = useRef<string>('');
  const labAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const labSessionEpochRef = useRef<number>(0);

  const cleanupVoiceLabResources = useCallback(() => {
    labSessionEpochRef.current += 1;
    if (labStopTimerRef.current) {
      clearTimeout(labStopTimerRef.current);
      labStopTimerRef.current = null;
    }
    const rec = labRecorderRef.current;
    labRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore recorder teardown race
      }
    }
    const stream = labStreamRef.current;
    labStreamRef.current = null;
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
    }
    labAbortRef.current?.abort();
    labAbortRef.current = null;
    if (isMountedRef.current) {
      setLabIsRecording(false);
      setLabIsTranscribing(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        cleanupVoiceLabResources();
      }
    };
    const onPageHide = () => {
      cleanupVoiceLabResources();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      isMountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      cleanupVoiceLabResources();
      if (labRecordedUrlRef.current) {
        URL.revokeObjectURL(labRecordedUrlRef.current);
        labRecordedUrlRef.current = '';
      }
    };
  }, [cleanupVoiceLabResources]);

  useEffect(() => {
    if (activeSection !== 'voice-lab' && !showFullFlow) {
      cleanupVoiceLabResources();
    }
  }, [activeSection, showFullFlow, cleanupVoiceLabResources]);

  async function submitVoiceLabAudioBlob(
    blob: Blob,
    mimeType: string,
    existingEpoch?: number,
    existingController?: AbortController,
  ) {
    const myEpoch = existingEpoch ?? ++labSessionEpochRef.current;
    const controller =
      existingController ??
      (() => {
        labAbortRef.current?.abort();
        const next = new AbortController();
        labAbortRef.current = next;
        return next;
      })();
    if (isMountedRef.current) {
      setLabIsTranscribing(true);
      setLabError('');
    }
    try {
      const baseUrl = apiUrl.replace(/\/v1\/?$/, '');
      const cleanTarget = normalizeVietnameseText(labTargetText.trim() || 'nón lá');
      const cleanContrast = labContrastText.trim()
        ? normalizeVietnameseText(labContrastText.trim())
        : '';
      const headers: Record<string, string> = {
        'Content-Type': mimeType || 'audio/webm',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent(cleanTarget),
      };
      if (cleanContrast) {
        headers['X-Contrast-Text'] = encodeURIComponent(cleanContrast);
      }
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(`${baseUrl}/voice-lab/transcribe`, {
        method: 'POST',
        headers,
        body: blob,
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as CmsVoiceLabResult & { code?: string };
      if (!isMountedRef.current || labSessionEpochRef.current !== myEpoch) return;
      if (!res.ok) {
        setLabError(
          body.code === 'SPEECH_UNAVAILABLE'
            ? 'Dịch vụ nhận dạng giọng nói đang khởi động. Vui lòng thử lại sau vài giây.'
            : 'Chưa thể phân tích tệp âm thanh lúc này. Hãy thử thu gọn trong 2 đến 5 giây.',
        );
        return;
      }
      setLabResult(body);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (isMountedRef.current && labSessionEpochRef.current === myEpoch) {
        setLabError('Không kết nối được tới dịch vụ nhận diện giọng nói nội bộ.');
      }
    } finally {
      if (labAbortRef.current === controller) {
        labAbortRef.current = null;
      }
      if (isMountedRef.current && labSessionEpochRef.current === myEpoch) {
        setLabIsTranscribing(false);
      }
    }
  }

  async function handleStartLabMic() {
    if (labIsRecording || labIsTranscribing) return;
    setLabError('');
    setLabResult(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setLabError(
        'Trình duyệt hiện tại chưa cấp quyền micro. Bạn có thể bấm nút Kiểm định bằng tệp Audio Mẫu bên cạnh.',
      );
      return;
    }
    const myEpoch = ++labSessionEpochRef.current;
    let openedStream: MediaStream | null = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      openedStream = stream;
      if (
        !isMountedRef.current ||
        labSessionEpochRef.current !== myEpoch ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      labStreamRef.current = stream;
      const mimeType = pickSupportedMicMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      labRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (labStreamRef.current === stream) labStreamRef.current = null;
        if (labStopTimerRef.current) {
          clearTimeout(labStopTimerRef.current);
          labStopTimerRef.current = null;
        }
        if (!isMountedRef.current) return;
        setLabIsRecording(false);
        if (labSessionEpochRef.current !== myEpoch) return;
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const recorded = new Blob(chunks, { type: finalMime });
        if (recorded.size < 256) {
          setLabError('Bản thu quá ngắn. Hãy đọc rõ ràng trong khoảng 1 đến 4 giây.');
          return;
        }
        if (labRecordedUrlRef.current) {
          URL.revokeObjectURL(labRecordedUrlRef.current);
        }
        const nextUrl = URL.createObjectURL(recorded);
        labRecordedUrlRef.current = nextUrl;
        setLabRecordedUrl(nextUrl);
        void submitVoiceLabAudioBlob(recorded, finalMime, myEpoch);
      };
      recorder.start(150);
      setLabIsRecording(true);
      labStopTimerRef.current = setTimeout(() => {
        if (labRecorderRef.current === recorder && recorder.state === 'recording') {
          recorder.stop();
        }
      }, 7500);
    } catch {
      if (openedStream) {
        openedStream.getTracks().forEach(t => t.stop());
      }
      if (labStreamRef.current === openedStream) {
        labStreamRef.current = null;
      }
      if (isMountedRef.current && labSessionEpochRef.current === myEpoch) {
        setLabIsRecording(false);
        setLabError(
          'Không mở được micro trên trình duyệt. Hãy bật quyền micro hoặc kiểm định bằng tệp Audio Mẫu.',
        );
      }
    }
  }

  function handleStopLabMic() {
    if (labStopTimerRef.current) {
      clearTimeout(labStopTimerRef.current);
      labStopTimerRef.current = null;
    }
    const rec = labRecorderRef.current;
    if (rec && rec.state === 'recording') {
      rec.stop();
    }
  }

  async function handleTestLabWithSampleAudio() {
    if (labIsTranscribing || labIsRecording) return;
    setLabError('');
    setLabResult(null);
    const resolved = resolveMediaHref(apiUrl, labSampleAudioPath);
    if (!resolved) {
      setLabError('Đường dẫn tệp âm thanh mẫu chưa hợp lệ.');
      return;
    }
    labAbortRef.current?.abort();
    const controller = new AbortController();
    labAbortRef.current = controller;
    const myEpoch = ++labSessionEpochRef.current;
    setLabIsTranscribing(true);
    try {
      const res = await fetch(resolved, { signal: controller.signal });
      if (!res.ok) throw new Error('FETCH_SAMPLE_FAILED');
      const wavBlob = await res.blob();
      if (!isMountedRef.current || labSessionEpochRef.current !== myEpoch) return;
      if (labRecordedUrlRef.current) {
        URL.revokeObjectURL(labRecordedUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(wavBlob);
      labRecordedUrlRef.current = nextUrl;
      setLabRecordedUrl(nextUrl);
      await submitVoiceLabAudioBlob(wavBlob, 'audio/wav', myEpoch, controller);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (isMountedRef.current && labSessionEpochRef.current === myEpoch) {
        setLabIsTranscribing(false);
        setLabError('Không tải được tệp âm thanh mẫu để kiểm tra nhận diện.');
      }
    }
  }

  const [emailPurposeFilter, setEmailPurposeFilter] = useState('ALL');
  const [auditFilterQuery, setAuditFilterQuery] = useState('');
  const [onlyMissingMedia, setOnlyMissingMedia] = useState(false);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});

  const [catalogPage, setCatalogPage] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [usersPage, setUsersPage] = useState(0);
  const [emailLogsPage, setEmailLogsPage] = useState(1);
  const [auditPage, setAuditPage] = useState(0);

  function handleSelectDraftMode(
    nextMode: 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK',
  ) {
    setNewMode(nextMode);
    if (nextMode === 'LISTEN_REPEAT' && newSource === 'INTERNAL_SVG_FIXTURE') {
      setNewSource('HUMAN_RECORDED');
      if (!newAudio.trim()) {
        setNewAudio('/audio/curated-vi/mat-troi.wav');
      }
    } else if (
      (nextMode === 'PICTURE_NAMING' || nextMode === 'CHOICE_SPEAK') &&
      !newImage.trim()
    ) {
      setNewImage('/assets/4d/island-stage3-words-4d.png');
    }
  }

  const showAll = showFullFlow;
  const showFullSections = showAll || isStandaloneOverview;
  const queueSliceSize = isStandaloneOverview ? pageSize : QUEUE_PAGE_SIZE;
  const isServerPaginated = Boolean(onNextContentPage || onPrevContentPage);

  const missingMediaQueueCount = useMemo(
    () => filterQueueMissingMedia(contentQueue, true).length,
    [contentQueue],
  );

  const prioritizedQueue = useMemo(() => {
    const sourceItems = filterQueueMissingMedia(contentQueue, onlyMissingMedia);
    const withAudio: ContentQueueItem[] = [];
    const withoutAudio: ContentQueueItem[] = [];
    for (const item of sourceItems) {
      if (hasRealReviewableMedia(item).hasValidAudio) {
        withAudio.push(item);
      } else {
        withoutAudio.push(item);
      }
    }
    return [...withAudio, ...withoutAudio];
  }, [contentQueue, onlyMissingMedia]);

  const safeLocalPageIndex = clampQueueLocalPageIndex(
    localPageIndex,
    prioritizedQueue.length,
    queueSliceSize,
  );
  const effectivePageIndex = computeQueueEffectivePageIndex({
    isServerPaginated,
    contentPageIndex,
    safeLocalPageIndex,
    pageSize,
    queueSliceSize,
  });

  const visibleQueue = useMemo(() => {
    const start = safeLocalPageIndex * queueSliceSize;
    return prioritizedQueue.slice(start, start + queueSliceSize);
  }, [prioritizedQueue, safeLocalPageIndex, queueSliceSize]);

  const approvableSelectedIds = useMemo(
    () => filterApprovableQueueIds(selectedIds, contentQueue),
    [selectedIds, contentQueue],
  );

  const selectedLabExercise = useMemo(
    () => adminExercises.find(ex => ex.id === labExerciseId) ?? null,
    [adminExercises, labExerciseId],
  );
  const selectedLabMediaCheck = useMemo(
    () =>
      selectedLabExercise
        ? assessContentMediaMetadata({
            interactionMode: selectedLabExercise.interactionMode,
            targetText: selectedLabExercise.targetText,
            promptImage: selectedLabExercise.promptImage,
            modelAudio: selectedLabExercise.modelAudio,
            mediaSource: selectedLabExercise.mediaSource,
            mediaLicense: selectedLabExercise.mediaLicense,
          })
        : null,
    [selectedLabExercise],
  );

  const safeFocusedQueueIndex =
    visibleQueue.length > 0 ? Math.min(focusedQueueIndex, visibleQueue.length - 1) : 0;
  const activeTriageItem = visibleQueue[safeFocusedQueueIndex] ?? null;

  const hasNextPage =
    (safeLocalPageIndex + 1) * queueSliceSize < prioritizedQueue.length ||
    Boolean(contentNextCursor);
  const hasPrevPage = safeLocalPageIndex > 0 || Boolean(canPrevContentPage);

  function handleNextPage() {
    stopPreviewAudio(true);
    setPreviewAudioError('');
    setSelectedIds([]);
    setFocusedQueueIndex(0);
    if ((safeLocalPageIndex + 1) * queueSliceSize < prioritizedQueue.length) {
      setLocalPageIndex(safeLocalPageIndex + 1);
      return;
    }
    if (onNextContentPage) {
      setLocalPageIndex(0);
      onNextContentPage();
    }
  }

  function handlePrevPage() {
    stopPreviewAudio(true);
    setPreviewAudioError('');
    setSelectedIds([]);
    setFocusedQueueIndex(0);
    if (safeLocalPageIndex > 0) {
      setLocalPageIndex(Math.max(0, safeLocalPageIndex - 1));
      return;
    }
    if (onPrevContentPage) {
      setLocalPageIndex(0);
      onPrevContentPage();
    }
  }

  function applyStudioFilters(next?: ContentQueueFilters) {
    stopPreviewAudio(true);
    setPreviewAudioError('');
    setSelectedIds([]);
    setLocalPageIndex(0);
    setFocusedQueueIndex(0);
    onFilterQueue({
      pack: next?.pack !== undefined ? next.pack : packFilter,
      topic: next?.topic !== undefined ? next.topic : topicFilter,
      interactionMode: next?.interactionMode !== undefined ? next.interactionMode : modeFilter,
      approvalTier: next?.approvalTier !== undefined ? next.approvalTier : tierFilter,
      search: next?.search !== undefined ? next.search : searchQuery,
    });
  }

  function toggleSelectItem(id: string) {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    if (selectedIds.length === visibleQueue.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleQueue.map(i => i.id));
    }
  }

  function previewAudio(item: ContentQueueItem) {
    setPreviewAudioError('');
    if (playingPreviewId === item.id) {
      stopPreviewAudio(true);
      return;
    }
    const mediaState = hasRealReviewableMedia(item);
    if (!mediaState.hasValidAudio || !item.modelAudio) {
      return;
    }
    const resolvedAudioUrl = resolveMediaHref(apiUrl, item.modelAudio);
    if (!resolvedAudioUrl) {
      setPreviewAudioError('Đường dẫn âm thanh mẫu không hợp lệ.');
      return;
    }
    const audio = new Audio();
    previewControllerRef.current?.startPlayback({
      itemKey: item.id,
      audio,
      src: resolvedAudioUrl,
      configureAudio: targetAudio => {
        if (isCrossOriginMediaUrl(resolvedAudioUrl)) {
          targetAudio.crossOrigin = 'anonymous';
        } else {
          targetAudio.crossOrigin = null;
        }
      },
    });
  }

  const filteredEmailLogs = useMemo(() => {
    if (emailPurposeFilter === 'ALL') return emailLogs;
    return emailLogs.filter(l => l.purpose === emailPurposeFilter);
  }, [emailLogs, emailPurposeFilter]);

  const approvedBatchesCount = availableBatches.filter(
    b => b.status === 'APPROVED' || b.status === 'PASSED',
  ).length;

  const CATALOG_PAGE_SIZE = 20;
  const filteredAdminExercises = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return adminExercises.filter(ex => {
      const stage = inferCurriculumStage({
        contentUnit: ex.contentUnit,
        targetText: ex.targetText,
        minimalPairText: ex.minimalPairText,
        dialoguePrompt: ex.dialoguePrompt,
        curriculumStage: ex.curriculumStage,
      });
      const pair = ex.phonologicalPair || detectPhonologicalPairGroup(ex.targetText);
      if (catalogStageFilter && stage !== catalogStageFilter) return false;
      if (catalogPairFilter && pair !== catalogPairFilter) return false;
      if (catalogStatusFilter && ex.status !== catalogStatusFilter) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.targetText.toLowerCase().includes(q) ||
        ex.interactionMode.toLowerCase().includes(q) ||
        pair.toLowerCase().includes(q)
      );
    });
  }, [adminExercises, catalogSearch, catalogStageFilter, catalogPairFilter, catalogStatusFilter]);

  const catalogEffectivePageSize =
    activeSection === 'catalog' || activeSection === 'editor' || isStandaloneOverview
      ? CATALOG_PAGE_SIZE
      : OVERVIEW_PAGE_SIZE;
  const catalogTotalPages = Math.max(
    1,
    Math.ceil(filteredAdminExercises.length / catalogEffectivePageSize),
  );
  const safeCatalogPage = Math.min(catalogPage, catalogTotalPages - 1);
  const pagedAdminExercises = filteredAdminExercises.slice(
    safeCatalogPage * catalogEffectivePageSize,
    (safeCatalogPage + 1) * catalogEffectivePageSize,
  );

  function toggleSelectCatalogExercise(id: string) {
    setSelectedCatalogIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id],
    );
  }

  function toggleSelectAllCatalogPage() {
    const pageIds = pagedAdminExercises.map(item => item.id);
    const allSelected = pageIds.length > 0 && pageIds.every(id => selectedCatalogIds.includes(id));
    if (allSelected) {
      setSelectedCatalogIds(prev => prev.filter(id => !pageIds.includes(id)));
    } else {
      setSelectedCatalogIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  }

  const filteredAdminUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return adminUsers.filter(u => {
      if (userRoleFilter === 'LOCKED') {
        if (u.status !== 'LOCKED') return false;
      } else if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${u.maskedEmail} ${u.displayName ?? ''} ${u.role}`.toLowerCase();
      return hay.includes(q);
    });
  }, [adminUsers, userSearch, userRoleFilter]);

  const usersEffectivePageSize =
    activeSection === 'accounts' || isStandaloneOverview ? TABLE_PAGE_SIZE : OVERVIEW_PAGE_SIZE;
  const usersTotalPages = Math.max(1, Math.ceil(filteredAdminUsers.length / usersEffectivePageSize));
  const safeUsersPage = Math.min(usersPage, usersTotalPages - 1);
  const pagedAdminUsers = filteredAdminUsers.slice(
    safeUsersPage * usersEffectivePageSize,
    (safeUsersPage + 1) * usersEffectivePageSize,
  );

  const emailLogsEffectivePageSize =
    activeSection === 'email-logs' || isStandaloneOverview
      ? EMAIL_LOGS_PAGE_SIZE
      : OVERVIEW_PAGE_SIZE;
  const emailLogsTotalPages = Math.max(
    1,
    Math.ceil(filteredEmailLogs.length / emailLogsEffectivePageSize),
  );
  const safeEmailLogsPage = Math.min(Math.max(1, emailLogsPage), emailLogsTotalPages);
  const pagedEmailLogs = filteredEmailLogs.slice(
    (safeEmailLogsPage - 1) * emailLogsEffectivePageSize,
    safeEmailLogsPage * emailLogsEffectivePageSize,
  );

  const filteredAuditEvents = useMemo(() => {
    const q = auditFilterQuery.trim().toLowerCase();
    if (!q) return auditEvents;
    return auditEvents.filter(ev =>
      `${ev.action} ${ev.targetType} ${ev.targetId} ${ev.reason ?? ''}`.toLowerCase().includes(q),
    );
  }, [auditEvents, auditFilterQuery]);

  const auditEffectivePageSize =
    activeSection === 'audit' || activeSection === 'ops' || isStandaloneOverview
      ? TABLE_PAGE_SIZE
      : OVERVIEW_PAGE_SIZE;
  const auditTotalPages = Math.max(
    1,
    Math.ceil(filteredAuditEvents.length / auditEffectivePageSize),
  );
  const safeAuditPage = Math.min(auditPage, auditTotalPages - 1);
  const pagedAuditEvents = filteredAuditEvents.slice(
    safeAuditPage * auditEffectivePageSize,
    (safeAuditPage + 1) * auditEffectivePageSize,
  );

  const stageDistributionRows = useMemo(() => {
    let maxExercises = 1;
    let maxChildren = 1;
    const rows = CURRICULUM_STAGES.map(stageKey => {
      const meta = CURRICULUM_STAGE_META[stageKey];
      const fallbackExercises = adminExercises.filter(
        ex =>
          ex.approved &&
          inferCurriculumStage({
            contentUnit: ex.contentUnit,
            targetText: ex.targetText,
            minimalPairText: ex.minimalPairText,
            dialoguePrompt: ex.dialoguePrompt,
            curriculumStage: ex.curriculumStage,
          }) === stageKey,
      ).length;
      const fallbackChildren = adminChildren.filter(c => c.currentStage === stageKey).length;
      const exerciseCount = adminOverview
        ? (adminOverview.curriculum.byStage[stageKey] ?? 0)
        : fallbackExercises;
      const childCount = adminOverview
        ? (adminOverview.children.byStage[stageKey] ?? 0)
        : fallbackChildren;
      if (exerciseCount > maxExercises) maxExercises = exerciseCount;
      if (childCount > maxChildren) maxChildren = childCount;
      return { stageKey, meta, exerciseCount, childCount };
    });
    return rows.map(r => ({
      ...r,
      exerciseBarRatio: Math.max(0.04, r.exerciseCount / maxExercises),
      childBarRatio: r.childCount > 0 ? Math.max(0.08, r.childCount / maxChildren) : 0,
    }));
  }, [adminOverview, adminExercises, adminChildren]);

  const moduleTabs = useMemo(() => {
    const tabs: Array<{
      id: AdminConsoleSection;
      icon: PopIconName;
      label: string;
      badge?: number;
    }> = [{ id: 'overview', icon: 'chart', label: 'Tổng quan' }];
    if (canManageAllChildren) {
      tabs.push({
        id: 'children',
        icon: 'heart',
        label: 'Hồ sơ bé',
        badge: adminOverview?.children.totalChildren ?? adminChildren.length,
      });
      tabs.push({
        id: 'accounts',
        icon: 'users',
        label: 'Tài khoản',
        badge: adminOverview?.accounts.totalUsers ?? adminUsers.length,
      });
    }
    if (canReviewContent) {
      tabs.push({
        id: 'catalog',
        icon: 'book',
        label: 'Kho 5 Bậc',
        badge:
          adminOverview?.curriculum.approvedExercises ??
          adminOverview?.curriculum.totalExercises ??
          adminExercises.length,
      });
      tabs.push({
        id: 'queue',
        icon: 'clipboard',
        label: 'Kiểm duyệt',
        badge: contentTotalCount || contentQueue.length,
      });
      tabs.push({
        id: 'voice-lab',
        icon: 'mic',
        label: 'Thử nhận dạng giọng',
      });
    }
    if (canViewAuditAndEmailLogs) {
      tabs.push({
        id: 'ops',
        icon: 'sliders',
        label: 'Vận hành',
      });
    }
    return tabs;
  }, [
    canManageAllChildren,
    canReviewContent,
    canViewAuditAndEmailLogs,
    adminOverview,
    adminChildren.length,
    adminUsers.length,
    adminExercises.length,
    contentTotalCount,
    contentQueue.length,
  ]);

  const queueBusy = busy || contentQueueLoading;
  const showChildren = (showAll || activeSection === 'children') && canManageAllChildren;
  const showOps = (showFullSections || activeSection === 'ops') && canViewAuditAndEmailLogs;
  const showContent =
    (showFullSections || activeSection === 'content' || activeSection === 'queue') &&
    canReviewContent;
  const showCatalog =
    ((showFullSections && (studioSubtab === 'all' || studioSubtab === 'catalog')) ||
      activeSection === 'catalog' ||
      activeSection === 'editor' ||
      (activeSection === 'content' && studioSubtab === 'catalog')) &&
    canReviewContent;
  const showVoiceLab = (showAll || activeSection === 'voice-lab') && canReviewContent;
  const showAccounts = (showFullSections || activeSection === 'accounts') && userRole === 'ADMIN';
  const showEmailLogs =
    (showFullSections || activeSection === 'email-logs' || activeSection === 'ops') &&
    canViewAuditAndEmailLogs;
  const showAudit =
    (showFullSections || activeSection === 'ops' || activeSection === 'audit') &&
    canViewAuditAndEmailLogs;
  const showStudioQueue = studioSubtab === 'all' || studioSubtab === 'queue';
  const showStudioBatches = studioSubtab === 'all' || studioSubtab === 'batches';

  useEffect(() => {
    if (typeof window === 'undefined' || !showContent || !showStudioQueue || queueBusy) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = resolveStudioQueueTriageShortcut(event);
      if (!action) return;
      if (action === 'NEXT_ITEM') {
        if (visibleQueue.length === 0) return;
        event.preventDefault();
        setFocusedQueueIndex(prev => Math.min(visibleQueue.length - 1, prev + 1));
        return;
      }
      if (action === 'PREV_ITEM') {
        if (visibleQueue.length === 0) return;
        event.preventDefault();
        setFocusedQueueIndex(prev => Math.max(0, prev - 1));
        return;
      }
      if (action === 'TOGGLE_MISSING_MEDIA_FILTER') {
        event.preventDefault();
        stopPreviewAudio(true);
        setPreviewAudioError('');
        setSelectedIds([]);
        setLocalPageIndex(0);
        setFocusedQueueIndex(0);
        setOnlyMissingMedia(prev => !prev);
        return;
      }
      if (action === 'TOGGLE_PREVIEW_AUDIO') {
        if (!activeTriageItem) return;
        event.preventDefault();
        previewAudio(activeTriageItem);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showContent, showStudioQueue, queueBusy, visibleQueue, activeTriageItem, playingPreviewId]);

  useEffect(() => {
    pauseAndResetWorkspaceAudioElements(consoleRootRef.current);
  }, [dossierTab, selectedChild360?.child.id]);

  const selectedStageMeta = CURRICULUM_STAGE_META[newCurriculumStage];
  const selectedPairCue =
    DEFAULT_ARTICULATORY_CUES_BY_PAIR[newPhonologicalPair] ??
    DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
  const resolvedDraftAudioPreview = newAudio.trim() ? resolveMediaHref(apiUrl, newAudio) : '';
  const resolvedDraftImagePreview = newImage.trim() ? resolveMediaHref(apiUrl, newImage) : '';

  return (
    <div className="admin-console-stack" data-testid="admin.console.root" ref={consoleRootRef}>
      {/* Top Admin Command Bar */}
      {handleSectionChange && (
        <section
          className="panel cms-command-header cms-master-header"
          aria-label="Thanh điều hành quản trị"
        >
          <div className="cms-command-top">
            <div className="cms-command-brand">
              <PopIcon
                name={
                  userRole === 'ADMIN'
                    ? 'sliders'
                    : userRole === 'CONTENT_EDITOR'
                      ? 'book'
                      : 'shield'
                }
                size={16}
              />
              <h2 className="cms-command-title">
                {userRole === 'ADMIN'
                  ? 'Quản trị Hệ thống & Học liệu'
                  : userRole === 'CONTENT_EDITOR'
                    ? 'Biên tập Học liệu Ngữ âm 5 Bậc'
                    : 'Giám sát Vận hành Hệ thống'}
              </h2>
            </div>

            <div className="cms-service-pills" data-testid="admin.services.telemetry">
              <div
                className={
                  adminOverview?.services.speechReady
                    ? 'cms-service-pill cms-service-online'
                    : 'cms-service-pill cms-service-standby'
                }
              >
                <span
                  className={
                    adminOverview?.services.speechReady
                      ? 'cms-status-dot cms-dot-online'
                      : 'cms-status-dot cms-dot-standby'
                  }
                  aria-hidden="true"
                />
                <span>Nhận dạng giọng nói:</span>
                <strong>{adminOverview?.services.speechReady ? 'Sẵn sàng' : 'Đang chờ'}</strong>
              </div>
              <div
                className={
                  adminOverview?.services.aiReady || onGenerateAiContentDraft
                    ? 'cms-service-pill cms-service-online'
                    : 'cms-service-pill cms-service-standby'
                }
              >
                <span
                  className={
                    adminOverview?.services.aiReady || onGenerateAiContentDraft
                      ? 'cms-status-dot cms-dot-online'
                      : 'cms-status-dot cms-dot-standby'
                  }
                  aria-hidden="true"
                />
                <span>Trợ lý biên tập:</span>
                <strong>
                  {adminOverview?.services.aiReady || onGenerateAiContentDraft
                    ? 'Sẵn sàng'
                    : 'Đang chờ'}
                </strong>
              </div>
            </div>
          </div>

          <div
            className="cms-module-tabs"
            role="navigation"
            aria-label="Phân hệ quản trị CMS"
            data-testid="admin.cms.module-tabs"
          >
            {moduleTabs.map(tab => {
              const isTabActive =
                activeSection === tab.id ||
                (tab.id === 'catalog' && activeSection === 'editor') ||
                (tab.id === 'queue' && activeSection === 'content') ||
                (tab.id === 'ops' && (activeSection === 'audit' || activeSection === 'email-logs'));
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={isTabActive ? 'cms-module-tab active' : 'cms-module-tab'}
                  aria-current={isTabActive ? 'page' : undefined}
                  onClick={() => handleSectionChange(tab.id)}
                  data-testid={`admin.cms.tab.${tab.id}`}
                >
                  <PopIcon name={tab.icon} size={14} />
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && (
                    <span className="cms-tab-count">{tab.badge}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 1 — OVERVIEW (BẢNG ĐIỀU KHIỂN TỔNG HỆ THỐNG)
         ===================================================================== */}
      {activeSection === 'overview' && !showAll && (
        <section
          className="panel admin-overview-summary"
          aria-label="Bảng điều khiển tổng hệ thống"
          data-testid="admin.overview.summary"
          id="admin-overview-section"
        >
          <div className="adult-toolbar">
            <h2>Số liệu vận hành &amp; Học liệu trực tuyến</h2>
          </div>

          {/* 4 Thẻ KPI Thời Gian Thực (Phân tách chặt theo RBAC: ADMIN thấy toàn hệ thống, CONTENT_EDITOR chỉ thấy học liệu 5 Bậc — 0 lộ số lượng tài khoản / hồ sơ trẻ) */}
          <div className="adult-metrics cms-kpi-grid">
            {canManageAllChildren ? (
              <>
                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Tổng tài khoản hệ thống</span>
                    <PopIcon name="users" size={18} />
                  </div>
                  <strong>
                    {(adminOverview ? adminOverview.accounts.totalUsers : adminUsers.length)
                      .toString()
                      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {adminOverview
                      ? (() => {
                          const fmt = (n: number) =>
                            Math.trunc(n)
                              .toString()
                              .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
                          const otherRoleCount = Math.max(
                            0,
                            adminOverview.accounts.totalUsers -
                              adminOverview.accounts.parentCount -
                              adminOverview.accounts.editorCount -
                              adminOverview.accounts.adminCount,
                          );
                          return `${fmt(adminOverview.accounts.parentCount)} Phụ huynh · ${fmt(adminOverview.accounts.editorCount)} Biên tập · ${fmt(adminOverview.accounts.adminCount)} Quản trị${otherRoleCount > 0 ? ` · ${fmt(otherRoleCount)} Nội bộ/Khác` : ''}`;
                        })()
                      : `${(opsMetrics ? opsMetrics.library.totalApproved : contentTotalCount || contentQueue.length).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} bài trong kho`}
                  </span>
                </div>

                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Hồ sơ bé đang theo học</span>
                    <PopIcon name="heart" size={18} />
                  </div>
                  <strong>
                    {(adminOverview
                      ? adminOverview.children.totalChildren
                      : opsMetrics
                        ? opsMetrics.library.reviewedCount
                        : adminChildren.length || prioritizedQueue.length
                    )
                      .toString()
                      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {adminOverview
                      ? `${adminOverview.children.consentActiveCount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} bật thu âm · 4–6t: ${adminOverview.children.age4to6Count.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} · 7–8t: ${adminOverview.children.age7to8Count.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
                      : 'Hồ sơ trẻ & mục kiểm duyệt hiện hành'}
                  </span>
                </div>

                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Kho học liệu 5 Bậc đã duyệt</span>
                    <PopIcon name="book" size={18} />
                  </div>
                  <strong>
                    {(adminOverview
                      ? adminOverview.curriculum.approvedExercises
                      : opsMetrics
                        ? opsMetrics.library.totalApproved
                        : availableBatches.length
                    )
                      .toString()
                      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {adminOverview
                      ? `Trên tổng ${adminOverview.curriculum.totalExercises.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} bài (${adminOverview.curriculum.draftOrPendingExercises.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} nháp / chờ duyệt)`
                      : `Lô mẫu đối soát (${approvedBatchesCount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} lô đã duyệt)`}
                  </span>
                </div>

                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Lượt luyện &amp; Sao thưởng (7 ngày)</span>
                    <PopIcon name="star" size={18} />
                  </div>
                  <strong>
                    {adminOverview
                      ? `${adminOverview.activity7d.practiceAttempts.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} lượt · ${adminOverview.activity7d.totalStarsEarned.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} Sao`
                      : (opsMetrics
                          ? opsMetrics.queue.completedLast24h
                          : auditEvents.length + emailLogs.length
                        )
                          .toString()
                          .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {adminOverview
                      ? `${adminOverview.activity7d.matchedAttempts.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} lượt khớp · ${adminOverview.activity7d.gameSessions.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} phiên trò chơi`
                      : 'Sự kiện vận hành & nhận diện hoàn tất'}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Kho học liệu 5 Bậc đã duyệt</span>
                    <PopIcon name="book" size={18} />
                  </div>
                  <strong>
                    {(adminOverview
                      ? adminOverview.curriculum.approvedExercises
                      : opsMetrics
                        ? opsMetrics.library.totalApproved
                        : adminExercises.filter(ex => ex.status === 'APPROVED').length
                    )
                      .toString()
                      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {adminOverview
                      ? `Trên tổng ${adminOverview.curriculum.totalExercises.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} bài trong khung học liệu`
                      : `${(adminExercises.length || contentTotalCount || contentQueue.length).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} bài trong danh mục biên tập`}
                  </span>
                </div>

                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Học liệu nháp &amp; Chờ kiểm duyệt</span>
                    <PopIcon name="clipboard" size={18} />
                  </div>
                  <strong>
                    {(adminOverview
                      ? adminOverview.curriculum.draftOrPendingExercises
                      : contentTotalCount || prioritizedQueue.length || contentQueue.length
                    )
                      .toString()
                      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {`${prioritizedQueue.length.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} mục ưu tiên kiểm duyệt · Chuẩn chính tả tiếng Việt`}
                  </span>
                </div>

                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Lô mẫu đối soát chất lượng</span>
                    <PopIcon name="sparkles" size={18} />
                  </div>
                  <strong>
                    {availableBatches.length.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  </strong>
                  <span>
                    {`${approvedBatchesCount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} lô đã duyệt · Đối chiếu âm thanh giọng mẫu`}
                  </span>
                </div>

                <div className="adult-metric-card admin-ops-card cms-kpi-card">
                  <div className="cms-kpi-head">
                    <span className="cms-kpi-label">Độ phủ Tháp Ngữ âm 5 Bậc</span>
                    <PopIcon name="layers" size={18} />
                  </div>
                  <strong>5 / 5 Bậc</strong>
                  <span>10 nhóm đối âm · 30 chủ đề · Song giọng Bắc–Nam</span>
                </div>
              </>
            )}
          </div>

          {/* Lối tắt 1 chạm điều hành nhanh */}
          {handleSectionChange && (
            <div className="cms-quick-actions" data-testid="admin.overview.quick-actions">
              {canManageAllChildren && (
                <button
                  type="button"
                  className="cms-quick-action-btn"
                  onClick={() => handleSectionChange('children')}
                  data-testid="admin.quick.children"
                >
                  <PopIcon name="heart" size={18} />
                  <div>
                    <strong>Quản lý Hồ sơ Các Bé</strong>
                    <small>Chuyển bậc học, nghe bản thu &amp; gán lộ trình riêng</small>
                  </div>
                </button>
              )}
              {canManageAllChildren && (
                <button
                  type="button"
                  className="cms-quick-action-btn"
                  onClick={() => {
                    setShowCreateUserForm(true);
                    handleSectionChange('accounts');
                  }}
                  data-testid="admin.quick.accounts"
                >
                  <PopIcon name="users" size={18} />
                  <div>
                    <strong>Tạo &amp; Phân quyền Tài khoản</strong>
                    <small>Cấp tài khoản Phụ huynh, Biên tập viên, Quản trị</small>
                  </div>
                </button>
              )}
              {canReviewContent && (
                <button
                  type="button"
                  className="cms-quick-action-btn"
                  onClick={() => handleSectionChange('editor')}
                  data-testid="admin.quick.editor"
                >
                  <PopIcon name="sparkles" size={18} />
                  <div>
                    <strong>Soạn Bài học 5 Bậc &amp; Minh họa</strong>
                    <small>Tạo bài mới, gắn cặp âm vị &amp; duyệt hàng loạt</small>
                  </div>
                </button>
              )}
              {canReviewContent && (
                <button
                  type="button"
                  className="cms-quick-action-btn"
                  onClick={() => handleSectionChange('voice-lab')}
                  data-testid="admin.quick.voice-lab"
                >
                  <PopIcon name="mic" size={18} />
                  <div>
                    <strong>Phòng Kiểm định Giọng nói</strong>
                    <small>Đọc thử micro và kiểm tra nhận diện âm vị trực tiếp</small>
                  </div>
                </button>
              )}
            </div>
          )}

          <details
            className="cms-overview-more-details"
            open={isStandaloneOverview}
          >
            <summary>
              <PopIcon name="chart" size={16} />
              <strong>
                Chi tiết Tháp Ngữ âm 5 Bậc, Hàng đợi ưu tiên &amp; Chỉ số vận hành (
                {prioritizedQueue.length} mục chờ duyệt)
              </strong>
            </summary>

            <div className="cms-overview-details-body">
              {!showFullSections && (
                <div className="adult-metrics" data-testid="admin.ops-metrics.section">
                  <div className="adult-metric-card admin-ops-card">
                    <strong>
                      {opsMetrics
                        ? opsMetrics.library.totalApproved
                        : adminOverview?.curriculum.approvedExercises ?? 0}
                    </strong>
                    <span>Bài học đã duyệt &amp; đang mở cho bé</span>
                  </div>
                  <div className="adult-metric-card admin-ops-card">
                    <strong>
                      {opsMetrics ? opsMetrics.queue.completedLast24h : 0}
                    </strong>
                    <span>Lượt nhận dạng hoàn tất 24 giờ qua</span>
                  </div>
                  <div className="adult-metric-card admin-ops-card">
                    <strong>
                      {opsMetrics?.speechFunnel?.e2eLatencyMsP50 != null
                        ? `${(opsMetrics.speechFunnel.e2eLatencyMsP50 / 1000).toFixed(1).replace('.', ',')} giây`
                        : '—'}
                    </strong>
                    <span>Thời gian phản hồi nhận dạng trung bình</span>
                  </div>
                  <div className="adult-metric-card admin-ops-card">
                    <strong>{approvedBatchesCount}</strong>
                    <span>Lô mẫu học liệu đã duyệt</span>
                  </div>
                </div>
              )}

              {/* Biểu đồ Thanh Ngang 5 Bậc Khoa Học */}
              <div className="cms-stage-chart-card" data-testid="admin.overview.stage-chart">
                <div className="adult-toolbar">
                  <div>
                    <p className="eyebrow">THÁP NGỮ ÂM TIẾNG VIỆT 5 BẬC KHOA HỌC</p>
                    <h3>
                      {canManageAllChildren
                        ? 'Phân bố Bài học Đã duyệt & Số lượng Bé theo từng Bậc (Bậc 1 → Bậc 5)'
                        : 'Phân bố Bài học Đã duyệt theo từng Bậc (Bậc 1 → Bậc 5)'}
                    </h3>
                  </div>
                  <div className="cms-chart-legend">
                    <span className="cms-legend-item">
                      <span className="cms-legend-swatch cms-swatch-teal" aria-hidden="true" />
                      Bài học đã duyệt
                    </span>
                    {canManageAllChildren && (
                      <span className="cms-legend-item">
                        <span className="cms-legend-swatch cms-swatch-amber" aria-hidden="true" />
                        Hồ sơ bé đang theo học
                      </span>
                    )}
                  </div>
                </div>

                <div className="cms-stage-bars-list">
                  {stageDistributionRows.map(row => (
                    <div key={row.stageKey} className="cms-stage-bar-row">
                      <div className="cms-stage-bar-meta">
                        <img
                          src={row.meta.islandAsset4d}
                          alt={row.meta.shortLabel}
                          width={42}
                          height={42}
                          className="cms-stage-island-thumb"
                        />
                        <div>
                          <strong>{row.meta.shortLabel}</strong>
                          <small className="muted">{row.meta.targetSyllableRange}</small>
                        </div>
                      </div>

                      <div className="cms-stage-bar-tracks">
                        <div className="cms-bar-track" aria-label={`Số bài ${row.meta.shortLabel}`}>
                          <div
                            className="cms-bar-fill cms-fill-teal"
                            style={{ width: `${Math.round(row.exerciseBarRatio * 100)}%` }}
                          />
                        </div>
                        {canManageAllChildren && (
                          <div className="cms-bar-track" aria-label={`Số bé ${row.meta.shortLabel}`}>
                            <div
                              className="cms-bar-fill cms-fill-amber"
                              style={{ width: `${Math.round(row.childBarRatio * 100)}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="cms-stage-bar-counts">
                        <span className="badge badge-done">{row.exerciseCount} bài</span>
                        {canManageAllChildren && (
                          <span className="badge badge-info">{row.childCount} bé</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tóm tắt Hàng đợi Ưu tiên */}
              <div className="admin-overview-queue-preview">
                <div className="adult-toolbar">
                  <div>
                    <p className="eyebrow">HÀNG ĐỢI CẦN XỬ LÝ GẦN NHẤT</p>
                    <h3>
                      {canReviewContent
                        ? `Mục học liệu chờ kiểm duyệt (${Math.min(prioritizedQueue.length, 2)} / ${contentTotalCount || prioritizedQueue.length})`
                        : `Bản ghi kiểm toán & nhật ký gần nhất (${Math.min(auditEvents.length || emailLogs.length, 2)})`}
                    </h3>
                  </div>
                  {handleSectionChange && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => handleSectionChange(canReviewContent ? 'queue' : 'audit')}
                    >
                      {canReviewContent ? 'Mở Hàng đợi Kiểm duyệt →' : 'Xem toàn bộ Nhật ký →'}
                    </button>
                  )}
                </div>
                {canReviewContent ? (
                  prioritizedQueue.length === 0 ? (
                    <p className="muted">Hiện không có bài luyện nào chờ kiểm duyệt trong hàng đợi.</p>
                  ) : (
                    <div className="admin-overview-queue-grid">
                      {prioritizedQueue.slice(0, 2).map(item => (
                        <article
                          className="studio-item-card studio-queue-item adult-history-row"
                          key={item.id}
                        >
                          <div>
                            <strong>
                              {item.title} ({formatInteractionModeVi(item.interactionMode)})
                            </strong>
                            <p>
                              Mục tiêu: <strong>{item.targetText}</strong> · Chủ đề:{' '}
                              <strong>{formatContentTopicVi(item.topic)}</strong> ·{' '}
                              {formatApprovalTierVi(item.approvalTier)}
                            </p>
                          </div>
                          {handleSectionChange && (
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => handleSectionChange('queue')}
                            >
                              Xử lý mục này →
                            </button>
                          )}
                        </article>
                      ))}
                    </div>
                  )
                ) : auditEvents.length === 0 && emailLogs.length === 0 ? (
                  <p className="muted">Chưa ghi nhận sự kiện kiểm toán hoặc nhật ký email mới.</p>
                ) : (
                  <div className="admin-overview-queue-grid">
                    {(auditEvents.length > 0 ? auditEvents.slice(0, 2) : []).map(ev => (
                      <article className="adult-history-row" key={ev.id}>
                        <div>
                          <strong>
                            <span>{formatAuditActionVi(ev.action)}</span> ·{' '}
                            <span>{formatAuditTargetVi(ev.targetType)}</span>
                          </strong>
                          <p>
                            {new Date(ev.createdAt).toLocaleString('vi-VN')} · {ev.reason ?? '—'}
                          </p>
                        </div>
                      </article>
                    ))}
                    {auditEvents.length === 0 &&
                      emailLogs.slice(0, 2).map(log => (
                        <article className="adult-history-row" key={log.id}>
                          <div>
                            <strong>
                              <span>{formatEmailPurposeVi(log.purpose)}</span> ·{' '}
                              <code data-tech-code="true">{log.recipientMasked}</code>
                            </strong>
                            <p>
                              {new Date(log.createdAt).toLocaleString('vi-VN')} ·{' '}
                              {formatEmailStatusVi(log.status)}
                            </p>
                          </div>
                        </article>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </details>
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 2 — QUẢN LÝ CHI TIẾT HỒ SƠ CÁC BÉ
         ===================================================================== */}
      {showChildren && (
        <section
          className="panel cms-children-section"
          aria-label="Quản lý chi tiết hồ sơ các bé"
          data-testid="admin.children.section"
          id="admin-children-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">QUẢN LÝ HỒ SƠ CÁC BÉ · TIẾN TRÌNH 5 BẬC &amp; NHẬT KÝ ĐỒNG Ý</p>
              <h2>Quản lý Chi tiết Hồ sơ Bé ({filteredChildren.length} hồ sơ)</h2>
            </div>
            <div className="actions no-margin">
              <button
                type="button"
                className={showCreateChildForm ? 'secondary' : ''}
                disabled={busy}
                onClick={() => setShowCreateChildForm(prev => !prev)}
                data-testid="admin.children.toggle-create"
              >
                <PopIcon name={showCreateChildForm ? 'close' : 'sparkles'} size={16} />
                <span>{showCreateChildForm ? 'Đóng biểu mẫu tạo mới' : '+ Tạo Hồ Sơ Bé Mới'}</span>
              </button>
            </div>
          </div>

          {/* Form Tạo Hồ Sơ Bé Mới trực tiếp từ Admin */}
          {showCreateChildForm && (
            <form
              className="cms-create-card"
              data-testid="admin.children.create-form"
              onSubmit={e => {
                e.preventDefault();
                if (!onCreateAdminChild || !createChildGuardianId || !createChildNickname.trim()) {
                  return;
                }
                void (async () => {
                  const ok = await onCreateAdminChild({
                    guardianId: createChildGuardianId,
                    nickname: createChildNickname.trim(),
                    ageBand: createChildAgeBand,
                    currentStage: createChildStage,
                    focusPhonemePairs:
                      createChildPairs.length > 0 ? createChildPairs : ['l/n', 'tr/ch'],
                    guardianNotes: createChildNotes.trim() || null,
                    consentActive: createChildConsent,
                  });
                  if (ok !== false) {
                    setCreateChildNickname('');
                    setCreateChildNotes('');
                    setCreateChildConsent(false);
                    setShowCreateChildForm(false);
                  }
                })();
              }}
            >
              <div className="adult-toolbar">
                <strong>Khởi tạo Hồ sơ Bé mới &amp; Liên kết Phụ huynh Chủ quản</strong>
                <span className="badge badge-info">Đồng bộ ngay sang Gia đình &amp; Bé</span>
              </div>

              <div className="cms-form-grid-4">
                <label>
                  Tài khoản Phụ huynh chủ quản
                  <select
                    required
                    value={createChildGuardianId}
                    disabled={busy}
                    onChange={e => setCreateChildGuardianId(e.target.value)}
                    data-testid="admin.children.create-guardian"
                  >
                    {parentUsers.length === 0 && (
                      <option value="">Chưa có tài khoản Phụ huynh — hãy tạo ở tab Tài khoản</option>
                    )}
                    {parentUsers.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.displayName ? `${u.displayName} · ` : ''}
                        {u.maskedEmail} ({u.childrenCount ?? 0} bé)
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Biệt danh của bé
                  <input
                    required
                    maxLength={40}
                    value={createChildNickname}
                    disabled={busy}
                    onChange={e => setCreateChildNickname(e.target.value)}
                    placeholder="Ví dụ: Bé Bông, Bé Khoai…"
                    data-testid="admin.children.create-nickname"
                  />
                </label>

                <label>
                  Nhóm tuổi
                  <select
                    value={createChildAgeBand}
                    disabled={busy}
                    onChange={e => setCreateChildAgeBand(e.target.value as '4-6' | '7-8')}
                    data-testid="admin.children.create-age"
                  >
                    <option value="4-6">4–6 tuổi (Mầm non lớn)</option>
                    <option value="7-8">7–8 tuổi (Tiểu học đầu cấp)</option>
                  </select>
                </label>

                <label>
                  Bậc học khởi đầu (5 Bậc)
                  <select
                    value={createChildStage}
                    disabled={busy}
                    onChange={e => setCreateChildStage(e.target.value as CurriculumStageType)}
                    data-testid="admin.children.create-stage"
                  >
                    {CURRICULUM_STAGES.map(st => (
                      <option key={st} value={st}>
                        {CURRICULUM_STAGE_META[st].shortLabel}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <span className="cms-field-caption">Chọn cặp âm vị ưu tiên đồng hành (tối đa 8):</span>
                <div className="cms-chip-group">
                  {PHONEME_PAIR_OPTIONS.map(pair => {
                    const active = createChildPairs.includes(pair);
                    return (
                      <button
                        key={pair}
                        type="button"
                        className={active ? 'chip-btn active' : 'chip-btn'}
                        aria-pressed={active}
                        disabled={busy}
                        onClick={() =>
                          setCreateChildPairs(prev =>
                            prev.includes(pair)
                              ? prev.filter(p => p !== pair)
                              : prev.length < 8
                                ? [...prev, pair]
                                : prev,
                          )
                        }
                      >
                        <span>Cặp {pair.toUpperCase()}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="cms-form-grid-2">
                <label>
                  Ghi chú đồng hành ban đầu
                  <input
                    maxLength={1000}
                    value={createChildNotes}
                    disabled={busy}
                    onChange={e => setCreateChildNotes(e.target.value)}
                    placeholder="Ví dụ: Bé hào hứng với chủ đề con vật, cần nghe mẫu chậm 0,8× ở âm L/N…"
                  />
                </label>
                <label className="plan-choice">
                  <input
                    type="checkbox"
                    checked={createChildConsent}
                    disabled={busy}
                    onChange={e => setCreateChildConsent(e.target.checked)}
                  />
                  <span>Bật đồng ý thu âm luyện nói ngay khi tạo hồ sơ (đồng thuận của phụ huynh)</span>
                </label>
              </div>

              <div className="actions no-margin">
                <button
                  type="submit"
                  disabled={busy || !createChildGuardianId || !createChildNickname.trim()}
                  title={
                    !createChildGuardianId
                      ? 'Vui lòng chọn tài khoản phụ huynh chủ quản'
                      : !createChildNickname.trim()
                        ? 'Vui lòng nhập biệt danh của bé'
                        : undefined
                  }
                  data-testid="admin.children.create-submit"
                >
                  <PopIcon name="check" size={16} />
                  <span>Tạo Hồ sơ Bé &amp; Mở Chi tiết</span>
                </button>
              </div>
            </form>
          )}

          {/* Thanh Công cụ Tìm kiếm & Bộ lọc Hồ sơ Bé */}
          <form
            className="studio-filter-grid cms-children-filter-bar"
            data-testid="admin.children.filters"
            onSubmit={e => {
              e.preventDefault();
              setChildrenPage(0);
              onFilterAdminChildren?.({
                search: childSearchInput.trim() || undefined,
                ageBand: childAgeFilter || undefined,
                stage: childStageFilter || undefined,
                guardianId: childGuardianFilter || undefined,
              });
            }}
          >
            <label>
              Tìm biệt danh bé / email phụ huynh
              <input
                type="search"
                value={childSearchInput}
                disabled={busy || adminChildrenLoading}
                onChange={e => {
                  setChildSearchInput(e.target.value);
                  setChildrenPage(0);
                }}
                placeholder="Nhập tên bé hoặc email…"
                data-testid="admin.children.search"
              />
            </label>

            <label>
              Nhóm tuổi
              <select
                value={childAgeFilter}
                disabled={busy || adminChildrenLoading}
                onChange={e => {
                  setChildAgeFilter(e.target.value);
                  setChildrenPage(0);
                  onFilterAdminChildren?.({
                    search: childSearchInput.trim() || undefined,
                    ageBand: e.target.value || undefined,
                    stage: childStageFilter || undefined,
                    guardianId: childGuardianFilter || undefined,
                  });
                }}
                data-testid="admin.children.filter-age"
              >
                <option value="">Tất cả nhóm tuổi</option>
                <option value="4-6">Nhóm 4–6 tuổi</option>
                <option value="7-8">Nhóm 7–8 tuổi</option>
              </select>
            </label>

            <label>
              Bậc học hiện tại
              <select
                value={childStageFilter}
                disabled={busy || adminChildrenLoading}
                onChange={e => {
                  setChildStageFilter(e.target.value);
                  setChildrenPage(0);
                  onFilterAdminChildren?.({
                    search: childSearchInput.trim() || undefined,
                    ageBand: childAgeFilter || undefined,
                    stage: e.target.value || undefined,
                    guardianId: childGuardianFilter || undefined,
                  });
                }}
                data-testid="admin.children.filter-stage"
              >
                <option value="">Tất cả 5 Bậc khoa học</option>
                {CURRICULUM_STAGES.map(st => (
                  <option key={st} value={st}>
                    {CURRICULUM_STAGE_META[st].shortLabel}
                  </option>
                ))}
              </select>
            </label>

            <div className="actions no-margin">
              <button type="submit" className="secondary" disabled={busy || adminChildrenLoading}>
                <PopIcon name="search" size={15} />
                <span>{adminChildrenLoading ? 'Đang tải…' : 'Lọc hồ sơ'}</span>
              </button>
              {(childSearchInput || childAgeFilter || childStageFilter || childGuardianFilter) && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setChildSearchInput('');
                    setChildAgeFilter('');
                    setChildStageFilter('');
                    setChildGuardianFilter('');
                    setChildrenPage(0);
                    onFilterAdminChildren?.({});
                  }}
                >
                  Đặt lại
                </button>
              )}
            </div>
          </form>

          {/* Bảng Danh sách Hồ sơ Các Bé */}
          {pagedChildren.length === 0 ? (
            <div className="empty-state-box section-top-gap" data-testid="admin.children.empty">
              <strong>
                {adminChildrenLoading
                  ? 'Đang đồng bộ danh sách hồ sơ các bé…'
                  : 'Chưa có hồ sơ bé nào khớp điều kiện lọc hiện tại.'}
              </strong>
              <p className="muted">
                Bạn có thể bấm nút “+ Tạo Hồ Sơ Bé Mới” ở góc phải để thêm hồ sơ trực tiếp cho bất kỳ tài khoản Phụ huynh nào.
              </p>
            </div>
          ) : (
            <>
              <div className="admin-table-wrap">
                <table className="admin-table" data-testid="admin.children.table">
                  <thead>
                    <tr>
                      <th>Biệt danh &amp; Tuổi</th>
                      <th>Phụ huynh chủ quản</th>
                      <th>Bậc học hiện tại</th>
                      <th>Cặp âm ưu tiên</th>
                      <th>Phiên &amp; Lượt khớp</th>
                      <th>Sao Trò chơi</th>
                      <th>Thu âm</th>
                      <th>Chi tiết Hồ sơ Bé</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedChildren.map(child => {
                      const isSelected = selectedChild360?.child.id === child.id;
                      return (
                        <tr
                          key={child.id}
                          className={isSelected ? 'cms-row-selected' : undefined}
                          data-testid={`admin.children.row.${child.id}`}
                        >
                          <td>
                            <div className="cms-cell-stack">
                              <strong>{child.nickname}</strong>
                              <small className="muted">{child.ageBand} tuổi</small>
                            </div>
                          </td>
                          <td>
                            <div className="cms-cell-stack">
                              {child.guardianDisplayName && (
                                <span>{child.guardianDisplayName}</span>
                              )}
                              <code data-tech-code="true">{child.guardianMaskedEmail}</code>
                            </div>
                          </td>
                          <td>
                            <span className="badge badge-info">
                              {formatStageLabelShort(child.currentStage)}
                            </span>
                          </td>
                          <td>
                            <div className="cms-inline-tags">
                              {child.focusPhonemePairs.length > 0 ? (
                                child.focusPhonemePairs.map(pair => (
                                  <span key={pair} className="cms-pair-tag">
                                    {pair}
                                  </span>
                                ))
                              ) : (
                                <span className="muted">Tổng hợp</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <strong>{child.sessionsCount} phiên</strong>
                            <div className="muted">
                              {child.matchedCount}/{child.attemptsCount} lượt khớp
                            </div>
                          </td>
                          <td>
                            <span className="cms-star-pill">
                              <PopIcon name="star" size={14} />
                              <span>
                                {child.totalStars} Sao ({child.gameSessionsCount} ván)
                              </span>
                            </span>
                          </td>
                          <td>
                            <span
                              className={
                                child.consentActive ? 'badge badge-done' : 'badge badge-tech'
                              }
                            >
                              {child.consentActive ? 'Đang bật' : 'Tạm tắt'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={isSelected ? '' : 'secondary'}
                              disabled={busy || selectedChild360Loading}
                              onClick={() =>
                                onSelectAdminChild360?.(isSelected ? null : child.id)
                              }
                              data-testid={`admin.children.open-360.${child.id}`}
                            >
                              <PopIcon name={isSelected ? 'chevron-down' : 'compass'} size={15} />
                              <span>{isSelected ? 'Đang mở hồ sơ' : 'Mở Hồ sơ Bé'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filteredChildren.length > CHILDREN_PAGE_SIZE && (
                <TablePagination
                  infoText={`Trang ${safeChildrenPage + 1}/${childrenTotalPages} · Hiển thị ${pagedChildren.length}/${filteredChildren.length} hồ sơ bé`}
                  hasPrev={safeChildrenPage > 0}
                  hasNext={safeChildrenPage + 1 < childrenTotalPages}
                  disabled={busy}
                  onPrev={() => setChildrenPage(p => Math.max(0, p - 1))}
                  onNext={() => setChildrenPage(p => Math.min(childrenTotalPages - 1, p + 1))}
                  barTestId="admin.children.pagination"
                />
              )}
            </>
          )}

          {/* KHUNG CHI TIẾT HỒ SƠ BÉ */}
          {selectedChild360Loading && !selectedChild360 && (
            <div className="cms-dossier-card section-top-gap">
              <strong>Đang tải Chi tiết Hồ sơ Bé…</strong>
              <p className="muted">
                Đang tổng hợp tiến độ 5 Bậc, thống kê 7 cặp âm vị, nhật ký bản thu và lịch sử trò chơi giọng nói.
              </p>
            </div>
          )}

          {selectedChild360 && (
            <div
              className="cms-dossier-card section-top-gap"
              data-testid="admin.children.detail-360"
            >
              <div className="cms-dossier-header">
                <div className="cms-dossier-identity">
                  <img
                    src={
                      CURRICULUM_STAGE_META[editChildStage]?.islandAsset4d ??
                      '/assets/4d/island-stage1-mouth-4d.png'
                    }
                    alt={selectedChild360.child.nickname}
                    width={64}
                    height={64}
                    className="cms-dossier-avatar"
                  />
                  <div>
                    <p className="eyebrow">Chi tiết Hồ sơ Bé</p>
                    <h3>
                      {selectedChild360.child.nickname} ({selectedChild360.child.ageBand} tuổi) ·{' '}
                      {formatStageLabelShort(selectedChild360.child.currentStage)}
                    </h3>
                    <p className="muted">
                      Phụ huynh:{' '}
                      <strong>
                        {selectedChild360.child.guardianDisplayName ?? 'Người giám hộ'}
                      </strong>{' '}
                      (<code data-tech-code="true">{selectedChild360.child.guardianMaskedEmail}</code>)
                      · Phiên đồng ý: #{selectedChild360.child.dataEpoch} · Hoạt động gần nhất:{' '}
                      {selectedChild360.child.lastActiveAt
                        ? new Date(selectedChild360.child.lastActiveAt).toLocaleString('vi-VN')
                        : 'Chưa có lượt luyện'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => onSelectAdminChild360?.(null)}
                  data-testid="admin.child360.close"
                >
                  <PopIcon name="close" size={15} />
                  <span>Đóng Hồ sơ Bé</span>
                </button>
              </div>

              {/* Thanh chuyển tab nội khu chi tiết hồ sơ */}
              <div className="workspace-subtabs" role="tablist" aria-label="Phân mục chi tiết hồ sơ bé">
                {(
                  [
                    ['profile', 'Chỉnh sửa & Chuyển Bậc'],
                    ['attempts', `Bản thu & Phản hồi (${selectedChild360.recentAttempts.length})`],
                    ['games', `Lịch sử Trò chơi (${selectedChild360.recentGames.length})`],
                    ['plan', 'Lộ trình Cá nhân hóa'],
                    ['all', 'Toàn cảnh hồ sơ'],
                  ] as const
                ).map(([tabKey, tabLabel]) => (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={dossierTab === tabKey}
                    className={
                      dossierTab === tabKey ? 'workspace-subtab-btn active' : 'workspace-subtab-btn'
                    }
                    onClick={() => setDossierTab(tabKey)}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>

              {/* 1. Chỉnh sửa trực tiếp Hồ sơ & Chuyển Bậc học */}
              {(dossierTab === 'all' || dossierTab === 'profile') && (
                <form
                  className="cms-dossier-block"
                  data-testid="admin.child360.profile-form"
                  onSubmit={e => {
                    e.preventDefault();
                    if (!onUpdateAdminChild) return;
                    void onUpdateAdminChild(selectedChild360.child.id, {
                      nickname: editChildNickname.trim(),
                      ageBand: editChildAgeBand,
                      currentStage: editChildStage,
                      focusPhonemePairs: editChildPairs,
                      guardianNotes: editChildNotes.trim() || null,
                      consentActive: editChildConsent,
                      ...(editChildAgeBand === '7-8' ? { assentGranted: editChildAssent } : {}),
                    });
                  }}
                >
                  <div className="adult-toolbar">
                    <strong>1. Thông tin Hồ sơ, Chuyển Bậc Học (Bậc 1 → Bậc 5) &amp; Quyền Thu Âm</strong>
                    <span
                      className={editChildConsent ? 'badge badge-done' : 'badge badge-tech'}
                    >
                      {editChildConsent ? 'Cho phép thu âm & nghe lại' : 'Đã khóa thu âm'}
                    </span>
                  </div>

                  <div className="cms-form-grid-3">
                    <label>
                      Biệt danh của bé
                      <input
                        required
                        maxLength={40}
                        value={editChildNickname}
                        disabled={busy}
                        onChange={e => setEditChildNickname(e.target.value)}
                        data-testid="admin.child360.nickname"
                      />
                    </label>

                    <label>
                      Nhóm tuổi
                      <select
                        value={editChildAgeBand}
                        disabled={busy}
                        onChange={e => setEditChildAgeBand(e.target.value as '4-6' | '7-8')}
                        data-testid="admin.child360.age"
                      >
                        <option value="4-6">4–6 tuổi</option>
                        <option value="7-8">7–8 tuổi</option>
                      </select>
                    </label>

                    <label>
                      Chuyển Bậc học hiện tại
                      <select
                        value={editChildStage}
                        disabled={busy}
                        onChange={e => setEditChildStage(e.target.value as CurriculumStageType)}
                        data-testid="admin.child360.stage"
                      >
                        {CURRICULUM_STAGES.map(st => (
                          <option key={st} value={st}>
                            {CURRICULUM_STAGE_META[st].shortLabel}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div>
                    <span className="cms-field-caption">Cặp âm vị trọng tâm cần rèn luyện:</span>
                    <div className="cms-chip-group">
                      {PHONEME_PAIR_OPTIONS.map(pair => {
                        const active = editChildPairs.includes(pair);
                        return (
                          <button
                            key={pair}
                            type="button"
                            className={active ? 'chip-btn active' : 'chip-btn'}
                            aria-pressed={active}
                            disabled={busy}
                            onClick={() =>
                              setEditChildPairs(prev =>
                                prev.includes(pair)
                                  ? prev.filter(p => p !== pair)
                                  : prev.length < 8
                                    ? [...prev, pair]
                                    : prev,
                              )
                            }
                          >
                            <span>{pair.toUpperCase()}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label>
                    Ghi chú theo dõi của Quản trị &amp; Gia đình
                    <textarea
                      rows={2}
                      maxLength={1000}
                      className="cms-textarea"
                      value={editChildNotes}
                      disabled={busy}
                      onChange={e => setEditChildNotes(e.target.value)}
                      placeholder="Ghi nhận thói quen phát âm, tốc độ nghe mẫu phù hợp và lưu ý đồng hành cùng gia đình…"
                      data-testid="admin.child360.notes"
                    />
                  </label>

                  <div className="cms-consent-toggles">
                    <label className="plan-choice">
                      <input
                        type="checkbox"
                        checked={editChildConsent}
                        disabled={busy}
                        onChange={e => setEditChildConsent(e.target.checked)}
                        data-testid="admin.child360.consent"
                      />
                      <span>Kích hoạt đồng ý thu âm của Phụ huynh</span>
                    </label>
                    {editChildAgeBand === '7-8' && (
                      <label className="plan-choice">
                        <input
                          type="checkbox"
                          checked={editChildAssent}
                          disabled={busy || !editChildConsent}
                          onChange={e => setEditChildAssent(e.target.checked)}
                        />
                        <span>Trẻ 7–8 tuổi đã xác nhận đồng thuận tham gia</span>
                      </label>
                    )}
                  </div>

                  <div className="adult-toolbar">
                    <button
                      type="submit"
                      disabled={busy || !editChildNickname.trim()}
                      title={
                        !editChildNickname.trim()
                          ? 'Vui lòng nhập biệt danh của bé trước khi lưu'
                          : undefined
                      }
                      data-testid="admin.child360.save-profile"
                    >
                      <PopIcon name="check" size={16} />
                      <span>Lưu cập nhật Hồ sơ Bé</span>
                    </button>

                    {onDeleteAdminChild &&
                      selectedChild360.child.id !== DEMO_PROTECTED_CHILD_ID && (
                        <div className="actions no-margin">
                          {confirmDeleteChildId !== selectedChild360.child.id ? (
                            <button
                              type="button"
                              className="secondary danger-outline-btn"
                              disabled={busy}
                              onClick={() => setConfirmDeleteChildId(selectedChild360.child.id)}
                              data-testid="admin.child360.delete-trigger"
                            >
                              Xóa hồ sơ bé…
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="danger-btn"
                                disabled={busy}
                                onClick={() => void onDeleteAdminChild(selectedChild360.child.id)}
                                data-testid="admin.child360.delete-confirm"
                              >
                                Xác nhận xóa &amp; thu hồi dữ liệu
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                disabled={busy}
                                onClick={() => setConfirmDeleteChildId(null)}
                              >
                                Hủy
                              </button>
                            </>
                          )}
                        </div>
                      )}
                  </div>
                </form>
              )}

              {/* 2. Tiến độ 5 Bậc Khoa học & 7 Cặp Âm Vị của riêng bé */}
              {dossierTab === 'all' && (
                <div
                  className="cms-dossier-two-col"
                  data-testid="admin.child360.progress-grid"
                >
                  <div className="cms-dossier-block">
                    <strong>2A. Tiến độ Chinh phục 5 Bậc Ngữ âm của {selectedChild360.child.nickname}</strong>
                    <div className="cms-mini-progress-list">
                      {selectedChild360.stageProgress.map(sp => {
                        const denom = Math.max(1, sp.approvedTotal);
                        const ratio = Math.min(1, sp.matchedCount / denom);
                        return (
                          <div key={sp.stage} className="cms-mini-progress-item">
                            <div className="adult-toolbar">
                              <strong>{sp.label}</strong>
                              <span className="muted">
                                Đã tập {sp.practicedCount}/{sp.approvedTotal} bài · Khớp{' '}
                                <strong>{sp.matchedCount}</strong> bài
                              </span>
                            </div>
                            <div className="cms-bar-track">
                              <div
                                className="cms-bar-fill cms-fill-teal"
                                style={{ width: `${Math.max(4, Math.round(ratio * 100))}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="cms-dossier-block">
                    <strong>2B. Thống kê 7 Cặp Âm vị Tiếng Việt của Bé</strong>
                    <div className="cms-pair-stats-grid">
                      {selectedChild360.pairProgress.map(pp => {
                        const cue = DEFAULT_ARTICULATORY_CUES_BY_PAIR[pp.pair];
                        return (
                          <div key={pp.pair} className="cms-pair-stat-card">
                            <div className="adult-toolbar">
                              <span className="cms-pair-tag">{pp.pair.toUpperCase()}</span>
                              <strong>
                                {pp.matchedCount}/{pp.observedCount} lượt khớp
                              </strong>
                            </div>
                            <small className="muted">
                              {cue ? cue.title : 'Cặp đối chiếu ngữ âm'}
                            </small>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Nhật ký Bản Thu Âm & Phản hồi Khích lệ + Nghe Giọng Bé */}
              {(dossierTab === 'all' || dossierTab === 'attempts') && (
                <div className="cms-dossier-block" data-testid="admin.child360.attempts-section">
                  <div className="adult-toolbar">
                    <div>
                      <strong>
                        3. Nhật ký Bản Thu Âm &amp; Phản hồi Khích lệ (
                        {selectedChild360.recentAttempts.length} lượt gần nhất)
                      </strong>
                      <p className="muted">
                        Bấm “Nghe giọng bé” để phát lại bản thu bảo mật trực tiếp (mọi lượt nghe đều được lưu vào nhật ký vận hành).
                      </p>
                    </div>
                  </div>

                  {selectedChild360.recentAttempts.length === 0 ? (
                    <p className="muted">Bé chưa có bản thu âm luyện nói nào ở chu kỳ dữ liệu hiện tại.</p>
                  ) : (
                    <div className="admin-table-wrap">
                      <table className="admin-table" data-testid="admin.child360.attempts-table">
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Bài học &amp; Câu mục tiêu</th>
                            <th>Bậc học</th>
                            <th>Lời nói ghi nhận</th>
                            <th>Mức khích lệ</th>
                            <th>Nghe giọng bé</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedChild360.recentAttempts.map(att => {
                            const loadedAudioUrl = adminAttemptAudioUrls[att.attemptId];
                            const isLoadingThisAudio =
                              adminAttemptAudioLoadingId === att.attemptId;
                            return (
                              <tr key={att.attemptId}>
                                <td>{new Date(att.createdAt).toLocaleString('vi-VN')}</td>
                                <td>
                                  <div className="cms-cell-stack">
                                    <strong>{att.targetText}</strong>
                                    <small className="muted">{att.exerciseTitle}</small>
                                  </div>
                                </td>
                                <td>
                                  <span className="badge badge-info">
                                    {formatStageLabelShort(att.curriculumStage)}
                                  </span>
                                </td>
                                <td>
                                  {att.transcript ? (
                                    <strong>“{att.transcript}”</strong>
                                  ) : (
                                    <span className="muted">Chưa tách rõ tiếng nói</span>
                                  )}
                                  {att.durationSeconds !== null && (
                                    <div className="muted">{att.durationSeconds.toFixed(1)}s</div>
                                  )}
                                </td>
                                <td>
                                  <div className="cms-cell-stack">
                                    <span
                                      className={
                                        att.feedbackCode === 'TARGET_MATCHED'
                                          ? 'badge badge-done'
                                          : 'badge badge-review'
                                      }
                                    >
                                      {att.pointsOutOf10}/10 · {att.starsOutOf5} Sao
                                    </span>
                                    <small className="muted">{att.scoreLabel}</small>
                                  </div>
                                </td>
                                <td>
                                  {att.hasAudio ? (
                                    <div className="cms-audio-cell">
                                      {loadedAudioUrl ? (
                                        <audio
                                          controls
                                          autoPlay
                                          src={loadedAudioUrl}
                                          className="cms-inline-audio"
                                          aria-label={`Bản thu của bé cho câu ${att.targetText}`}
                                          data-testid={`admin.child360.audio-player.${att.attemptId}`}
                                        />
                                      ) : (
                                        <button
                                          type="button"
                                          className="secondary"
                                          disabled={isLoadingThisAudio}
                                          onClick={() =>
                                            onPlayAdminChildAttemptAudio?.(
                                              selectedChild360.child.id,
                                              att.attemptId,
                                            )
                                          }
                                          data-testid={`admin.child360.play-audio.${att.attemptId}`}
                                        >
                                          <PopIcon name="volume-wave" size={15} />
                                          <span>
                                            {isLoadingThisAudio
                                              ? 'Đang tải âm thanh…'
                                              : 'Nghe giọng bé'}
                                          </span>
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="muted">Không lưu tệp thu</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 4. Lịch sử Chơi 5 Trò Chơi Giọng Nói */}
              {(dossierTab === 'all' || dossierTab === 'games') && (
                <div className="cms-dossier-block" data-testid="admin.child360.games-section">
                  <strong>
                    4. Lịch sử Chơi 5 Trò Chơi Giọng Nói ({selectedChild360.recentGames.length} ván gần nhất)
                  </strong>
                  {selectedChild360.recentGames.length === 0 ? (
                    <p className="muted">Bé chưa tham gia ván trò chơi giọng nói nào.</p>
                  ) : (
                    <div className="admin-table-wrap">
                      <table className="admin-table" data-testid="admin.child360.games-table">
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Trò chơi</th>
                            <th>Chế độ điều khiển</th>
                            <th>Mục tiêu vượt qua</th>
                            <th>Mức độ khớp âm</th>
                            <th>Sao đạt được</th>
                            <th>Thời lượng</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedChild360.recentGames.map(g => {
                            const gameMeta = formatGameTitleVi(g.gameType);
                            return (
                              <tr key={g.id}>
                                <td>{new Date(g.startedAt).toLocaleString('vi-VN')}</td>
                                <td>
                                  <div className="cms-game-cell">
                                    <img
                                      src={gameMeta.asset}
                                      alt={gameMeta.title}
                                      width={34}
                                      height={34}
                                      className="cms-game-thumb"
                                    />
                                    <strong>{gameMeta.title}</strong>
                                  </div>
                                </td>
                                <td>
                                  <span className="badge badge-info">{formatGameModeVi(g.mode)}</span>
                                </td>
                                <td>
                                  <strong>
                                    {g.targetsCompleted}/{g.targetsSeen}
                                  </strong>{' '}
                                  thử thách
                                </td>
                                <td>
                                  {g.aiExactCount} trúng đích · {g.aiCloseCount} gần trúng
                                </td>
                                <td>
                                  <span className="cms-star-pill">
                                    <PopIcon name="star" size={14} />
                                    <span>{g.starsEarned} Sao</span>
                                  </span>
                                </td>
                                <td>
                                  {g.durationSec}s · {g.completed ? 'Hoàn tất' : 'Tạm nghỉ'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 5. Thiết lập Lộ trình Bài học Cá nhân hóa */}
              {(dossierTab === 'all' || dossierTab === 'plan') && (
                <form
                  className="cms-dossier-block"
                  data-testid="admin.child360.plan-builder"
                  onSubmit={e => {
                    e.preventDefault();
                    if (!onSaveAdminChildPlan || planExerciseIds.length === 0) return;
                    const validPinned =
                      planPinnedId && planExerciseIds.includes(planPinnedId)
                        ? planPinnedId
                        : (planExerciseIds[0] ?? null);
                    void onSaveAdminChildPlan(selectedChild360.child.id, {
                      exerciseIds: planExerciseIds,
                      pinnedExerciseId: validPinned,
                      targetSessionsPerWeek: planSessionsPerWeek,
                      reason: planReason.trim(),
                    });
                  }}
                >
                  <div className="adult-toolbar">
                    <div>
                      <strong>
                        5. Thiết lập Lộ trình Bài học Cá nhân hóa cho {selectedChild360.child.nickname} (Tối đa 12 bài)
                      </strong>
                      <p className="muted">
                        {selectedChild360.activePlan
                          ? `Đang áp dụng lần cập nhật #${selectedChild360.activePlan.revision} (${selectedChild360.activePlan.exerciseIds.length} bài · mục tiêu ${selectedChild360.activePlan.targetSessionsPerWeek ?? 5} buổi/tuần).`
                          : 'Chưa có lộ trình riêng — hệ thống đang gợi ý tự động. Hãy chọn 1–12 bài bên dưới để giao lộ trình riêng cho bé.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={handleAutoSuggestChildPlan}
                      data-testid="admin.child360.auto-plan"
                    >
                      <PopIcon name="sparkles" size={15} />
                      <span>Gợi ý 8 bài khớp Bậc &amp; Cặp âm của bé</span>
                    </button>
                  </div>

                  <div className="cms-form-grid-3">
                    <label>
                      Lọc bài theo Bậc học
                      <select
                        value={planStageFilter}
                        onChange={e => setPlanStageFilter(e.target.value)}
                      >
                        <option value="">Tất cả 5 Bậc đã duyệt</option>
                        {CURRICULUM_STAGES.map(st => (
                          <option key={st} value={st}>
                            {CURRICULUM_STAGE_META[st].shortLabel}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Tìm nhanh từ mục tiêu
                      <input
                        type="search"
                        value={planSearch}
                        onChange={e => setPlanSearch(e.target.value)}
                        placeholder="Ví dụ: nón lá, mặt trời…"
                      />
                    </label>
                    <label>
                      Số buổi luyện mục tiêu / tuần (1–21)
                      <input
                        type="number"
                        min={1}
                        max={21}
                        value={planSessionsPerWeek}
                        onChange={e =>
                          setPlanSessionsPerWeek(
                            Math.max(1, Math.min(21, Number(e.target.value) || 5)),
                          )
                        }
                      />
                    </label>
                  </div>

                  <div className="cms-plan-picker-grid">
                    {approvedExercisesForPlan.slice(0, 36).map(ex => {
                      const checked = planExerciseIds.includes(ex.id);
                      const isPinned = planPinnedId === ex.id;
                      const st = inferCurriculumStage({
                        contentUnit: ex.contentUnit,
                        targetText: ex.targetText,
                        minimalPairText: ex.minimalPairText,
                        dialoguePrompt: ex.dialoguePrompt,
                        curriculumStage: ex.curriculumStage,
                      });
                      return (
                        <div
                          key={ex.id}
                          className={
                            checked ? 'cms-plan-item cms-plan-item-checked' : 'cms-plan-item'
                          }
                        >
                          <label className="plan-choice no-margin">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!checked && planExerciseIds.length >= 12}
                              onChange={() => togglePlanExercise(ex.id)}
                            />
                            <div className="cms-cell-stack">
                              <strong>{ex.targetText}</strong>
                              <small className="muted">
                                {CURRICULUM_STAGE_META[st].shortLabel} ·{' '}
                                {ex.phonologicalPair || detectPhonologicalPairGroup(ex.targetText)}
                              </small>
                            </div>
                          </label>
                          {checked && (
                            <button
                              type="button"
                              className={isPinned ? 'cms-pin-btn active' : 'cms-pin-btn'}
                              onClick={() => setPlanPinnedId(ex.id)}
                              title="Chọn làm bài ghim ưu tiên đầu tiên cho bé"
                            >
                              <PopIcon name="star" size={14} />
                              <span>{isPinned ? 'Đã ghim đầu' : 'Ghim ưu tiên'}</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <label>
                    Ghi chú mục tiêu lộ trình gửi Gia đình (tối thiểu 5 ký tự)
                    <input
                      required
                      minLength={5}
                      maxLength={500}
                      value={planReason}
                      onChange={e => setPlanReason(e.target.value)}
                      data-testid="admin.child360.plan-reason"
                    />
                  </label>

                  <div className="adult-toolbar">
                    <span className="muted">
                      Đã chọn <strong>{planExerciseIds.length}/12</strong> bài học
                      {planPinnedId ? ' · Có 1 bài ghim ưu tiên lên đầu màn hình của bé' : ''}
                      {planExerciseIds.length === 0
                        ? ' · Hãy chọn ít nhất 1 bài để mở khóa nút lưu'
                        : planReason.trim().length < 5
                          ? ' · Cần nhập ghi chú tối thiểu 5 ký tự'
                          : ''}
                    </span>
                    <button
                      type="submit"
                      disabled={
                        busy || planExerciseIds.length === 0 || planReason.trim().length < 5
                      }
                      title={
                        planExerciseIds.length === 0
                          ? 'Vui lòng chọn ít nhất 1 bài học (tối đa 12 bài)'
                          : planReason.trim().length < 5
                            ? 'Vui lòng nhập ghi chú mục tiêu tối thiểu 5 ký tự'
                            : undefined
                      }
                      data-testid="admin.child360.save-plan"
                    >
                      <PopIcon name="check" size={16} />
                      <span>Lưu Lộ trình Cá nhân hóa cho Bé</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 6A — OPS METRICS & SPEECH FUNNEL (VẬN HÀNH HỆ THỐNG)
         ===================================================================== */}
      {showOps && (
        <section
          className="panel admin-kpi-strip"
          aria-label="Tổng quan vận hành hệ thống"
          data-testid="admin.ops-metrics.section"
          id="admin-ops-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">GIÁM SÁT VẬN HÀNH &amp; PHỄU TÍN HIỆU ÂM THANH</p>
              <h2>Trạng thái hàng đợi xử lý giọng nói &amp; kho học liệu</h2>
            </div>
            <span className={opsMetrics ? 'badge badge-done' : 'badge badge-info'}>
              {opsMetrics
                ? 'Đang hoạt động ổn định'
                : busy
                  ? 'Đang đồng bộ chỉ số…'
                  : 'Chưa có mẫu chỉ số'}
            </span>
          </div>
          {opsMetrics ? (
            <>
              <div className="adult-metrics">
                <div className="adult-metric-card admin-ops-card">
                  <strong>{opsMetrics.library.totalApproved}</strong>
                  <span>Bài học đã duyệt &amp; đang mở cho bé</span>
                </div>
                <div className="adult-metric-card admin-ops-card">
                  <strong>{opsMetrics.library.reviewedCount}</strong>
                  <span>Bài duyệt trực tiếp</span>
                </div>
                <div className="adult-metric-card admin-ops-card">
                  <strong>{opsMetrics.library.sampledCount}</strong>
                  <span>Bài duyệt theo lô mẫu</span>
                </div>
                <div className="adult-metric-card admin-ops-card">
                  <strong>{opsMetrics.queue.completedLast24h}</strong>
                  <span>
                    Lượt nhận dạng hoàn tất 24h qua (chờ: {opsMetrics.queue.queuedAttempts})
                  </span>
                </div>
              </div>

              {opsMetrics.speechFunnel && (
                <div
                  className="speech-funnel-panel section-top-gap"
                  data-testid="admin.speech-funnel"
                >
                  <div className="adult-toolbar">
                    <strong>Phễu tín hiệu âm thanh &amp; độ trễ đầu-cuối (24 giờ qua)</strong>
                    <span className="muted">
                      Độ trễ trung vị P50:{' '}
                      <strong>
                        {opsMetrics.speechFunnel.e2eLatencyMsP50 !== null
                          ? `${Math.round(opsMetrics.speechFunnel.e2eLatencyMsP50)} ms`
                          : 'Chưa đủ mẫu'}
                      </strong>{' '}
                      · P95:{' '}
                      <strong>
                        {opsMetrics.speechFunnel.e2eLatencyMsP95 !== null
                          ? `${Math.round(opsMetrics.speechFunnel.e2eLatencyMsP95)} ms`
                          : 'Chưa đủ mẫu'}
                      </strong>
                    </span>
                  </div>
                  <div className="speech-funnel-grid">
                    <div className="speech-funnel-step">
                      <strong>{opsMetrics.speechFunnel.noSpeechLast24h}</strong>
                      <span>Chưa phát hiện giọng nói</span>
                    </div>
                    <div className="speech-funnel-step">
                      <strong>{opsMetrics.speechFunnel.qualityRejectedLast24h}</strong>
                      <span>Âm thanh thu chưa rõ</span>
                    </div>
                    <div className="speech-funnel-step">
                      <strong>{opsMetrics.speechFunnel.asrEmptyLast24h}</strong>
                      <span>Chưa tách được từ ngữ</span>
                    </div>
                    <div className="speech-funnel-step">
                      <strong>{opsMetrics.speechFunnel.needsReviewLast24h}</strong>
                      <span>Cần người lớn nghe lại</span>
                    </div>
                    <div className="speech-funnel-step">
                      <strong>{opsMetrics.speechFunnel.targetMatchedLast24h}</strong>
                      <span>Khớp mục tiêu tự động</span>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="empty-state-box section-top-gap">
              <strong>
                {busy
                  ? 'Đang tải chỉ số vận hành hệ thống…'
                  : 'Chưa đủ dữ liệu chỉ số vận hành từ máy chủ'}
              </strong>
              <p className="muted">
                Các chỉ số hàng đợi xử lý, kho học liệu đã duyệt và phễu tín hiệu âm thanh 24 giờ
                qua sẽ hiển thị ngay khi máy chủ phản hồi.
              </p>
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 4A — CONTENT STUDIO QUEUE & BATCHES (KIỂM DUYỆT & LÔ MẪU)
         ===================================================================== */}
      {showContent && (
        <section
          className="panel content-studio-panel"
          aria-label="Hàng đợi kiểm duyệt mẫu 10k bài luyện"
          data-testid="admin.content-review.section"
          id="admin-content-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">BÀN BIÊN TẬP · KIỂM DUYỆT HỌC LIỆU TIẾNG VIỆT</p>
              <h2>Hàng đợi Kiểm duyệt Nhân sự &amp; Đánh giá Lô mẫu</h2>
            </div>
            <span className="badge badge-info">
              Tổng kết quả khớp bộ lọc: {contentTotalCount || contentQueue.length} bài
            </span>
          </div>
          <p className="muted">
            Đối chiếu tranh minh họa, nghe tệp âm thanh mẫu và phê duyệt từng bài hoặc duyệt hàng loạt theo lô.
          </p>

          {!canApproveContent && (
            <div
              className="guardian-focus-banner"
              role="note"
              data-testid="admin.editor-readonly-banner"
            >
              <strong>Chế độ Biên tập Học liệu:</strong> Bạn có thể tra cứu, nghe thử âm thanh mẫu,
              lọc bài thiếu tư liệu và soạn nháp học liệu 5 Bậc; thao tác phê duyệt xuất bản dành
              cho Quản trị viên.
            </div>
          )}

          {showFullSections && (
            <div
              className="workspace-subtabs"
              role="tablist"
              aria-label="Chọn quy trình trong Bàn kiểm duyệt học liệu"
              onKeyDown={event => {
                const subtabKeys: readonly StudioSubtab[] = ['all', 'queue', 'batches', 'catalog'];
                const currentIndex = subtabKeys.indexOf(studioSubtab);
                let nextIndex = -1;
                if (event.key === 'ArrowRight') {
                  nextIndex = (currentIndex + 1) % subtabKeys.length;
                } else if (event.key === 'ArrowLeft') {
                  nextIndex = (currentIndex - 1 + subtabKeys.length) % subtabKeys.length;
                } else if (event.key === 'Home') {
                  nextIndex = 0;
                } else if (event.key === 'End') {
                  nextIndex = subtabKeys.length - 1;
                }
                if (nextIndex >= 0) {
                  event.preventDefault();
                  stopPreviewAudio(true);
                  setPreviewAudioError('');
                  setStudioSubtab(subtabKeys[nextIndex]!);
                  const tabs =
                    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                  tabs[nextIndex]?.focus();
                }
              }}
            >
              {(
                [
                  ['all', 'Tất cả quy trình'],
                  ['queue', 'Hàng đợi duyệt'],
                  ['batches', 'Lô nhập liệu'],
                  ['catalog', 'Danh mục & Tạo mới'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  id={`admin-studio-subtab-${key}`}
                  type="button"
                  role="tab"
                  aria-selected={studioSubtab === key}
                  aria-controls="admin-studio-tabpanel"
                  tabIndex={studioSubtab === key ? 0 : -1}
                  className={
                    studioSubtab === key ? 'workspace-subtab-btn active' : 'workspace-subtab-btn'
                  }
                  onClick={() => {
                    stopPreviewAudio(true);
                    setPreviewAudioError('');
                    setStudioSubtab(key);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div
            id="admin-studio-tabpanel"
            role={showFullSections ? 'tabpanel' : undefined}
            aria-labelledby={showFullSections ? `admin-studio-subtab-${studioSubtab}` : undefined}
          >
            {contentQueueError && (
              <p className="error" role="alert" data-testid="studio.queue.error">
                {contentQueueError}
              </p>
            )}
            {previewAudioError && (
              <p className="error" role="alert" data-testid="studio.preview-audio.error">
                {previewAudioError}
              </p>
            )}

            {studioSubtab === 'catalog' && (
              <p className="muted">
                Đang hiển thị phân khu Danh mục 5 Bậc &amp; Biểu mẫu biên tập bên dưới.
              </p>
            )}

            {showStudioQueue && (
              <>
                <div className="actions no-margin section-top-gap">
                  <button
                    type="button"
                    className={onlyMissingMedia ? 'secondary active' : 'secondary'}
                    aria-pressed={onlyMissingMedia}
                    disabled={queueBusy}
                    onClick={() => {
                      stopPreviewAudio(true);
                      setPreviewAudioError('');
                      setSelectedIds([]);
                      setLocalPageIndex(0);
                      setFocusedQueueIndex(0);
                      setOnlyMissingMedia(prev => !prev);
                    }}
                    data-testid="admin.filter-missing-media"
                  >
                    <PopIcon name="filter" size={14} />
                    <span>
                      Chỉ bài thiếu tranh / âm thanh
                      {missingMediaQueueCount > 0 ? ` (${missingMediaQueueCount})` : ''}
                    </span>
                  </button>
                  <span className="badge badge-info" data-testid="admin.queue-keyboard-hint">
                    Phím tắt: J/K chuyển bài · Space nghe/dừng · X lọc thiếu tư liệu
                  </span>
                  {onlyMissingMedia && (
                    <span className="badge badge-review">
                      Đang lọc {prioritizedQueue.length} bài cần bổ sung tranh hoặc âm thanh
                    </span>
                  )}
                </div>

                <details
                  className="studio-advanced-filters-drawer"
                  open={
                    isStandaloneOverview ||
                    Boolean(
                      packFilter ||
                        topicFilter ||
                        modeFilter ||
                        tierFilter ||
                        searchQuery ||
                        onlyMissingMedia,
                    )
                  }
                >
                  <summary>
                    <PopIcon name="filter" size={14} />
                    <span>Bộ lọc &amp; Tìm kiếm Hàng đợi Kiểm duyệt</span>
                  </summary>
                  <div className="studio-filter-grid" data-testid="admin.content-studio.filters">
                  <label>
                    Gói / Lô học liệu
                    <select
                      name="packFilter"
                      value={packFilter}
                      disabled={queueBusy}
                      onChange={e => {
                        setPackFilter(e.target.value);
                        applyStudioFilters({ pack: e.target.value });
                      }}
                      data-testid="studio.filter.pack"
                    >
                      <option value="">Tất cả gói học liệu</option>
                      <option value="core-priority-1000">Gói ưu tiên 1.000 bài cốt lõi</option>
                      {availableBatches.map(batch => (
                        <option key={batch.batchKey} value={batch.batchKey}>
                          Lô {batch.batchKey}
                          {batch.topic ? ` · ${formatContentTopicVi(batch.topic)}` : ''} (
                          {batch.totalCount ?? batch.sampleSize} bài)
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Chủ đề
                    <select
                      name="topicFilter"
                      value={topicFilter}
                      disabled={queueBusy}
                      onChange={e => {
                        setTopicFilter(e.target.value);
                        applyStudioFilters({ topic: e.target.value });
                      }}
                      data-testid="studio.filter.topic"
                    >
                      <option value="">Tất cả chủ đề</option>
                      {STUDIO_TOPICS.map(t => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Chế độ tương tác
                    <select
                      name="modeFilter"
                      value={modeFilter}
                      disabled={queueBusy}
                      onChange={e => {
                        setModeFilter(e.target.value);
                        applyStudioFilters({ interactionMode: e.target.value });
                      }}
                      data-testid="studio.filter.mode"
                    >
                      <option value="">Tất cả chế độ</option>
                      <option value="PICTURE_NAMING">
                        {formatInteractionModeVi('PICTURE_NAMING')}
                      </option>
                      <option value="LISTEN_REPEAT">
                        {formatInteractionModeVi('LISTEN_REPEAT')}
                      </option>
                      <option value="CHOICE_SPEAK">
                        {formatInteractionModeVi('CHOICE_SPEAK')}
                      </option>
                    </select>
                  </label>

                  <label>
                    Bậc duyệt
                    <select
                      name="tierFilter"
                      value={tierFilter}
                      disabled={queueBusy}
                      onChange={e => {
                        setTierFilter(e.target.value);
                        applyStudioFilters({ approvalTier: e.target.value });
                      }}
                      data-testid="studio.filter.tier"
                    >
                      <option value="">Tất cả bậc duyệt</option>
                      <option value="VALIDATED">{formatApprovalTierVi('VALIDATED')}</option>
                      <option value="REVIEWED">{formatApprovalTierVi('REVIEWED')}</option>
                      <option value="SAMPLED">{formatApprovalTierVi('SAMPLED')}</option>
                      <option value="HUMAN_APPROVED">
                        {formatApprovalTierVi('HUMAN_APPROVED')}
                      </option>
                      <option value="DRAFT">{formatApprovalTierVi('DRAFT')}</option>
                    </select>
                  </label>

                  <form
                    role="search"
                    className="studio-search-label"
                    onSubmit={e => {
                      e.preventDefault();
                      applyStudioFilters({ search: searchQuery });
                    }}
                  >
                    <label htmlFor="studio-filter-search-input">Tìm từ / tiêu đề</label>
                    <div className="studio-search-row">
                      <input
                        id="studio-filter-search-input"
                        name="searchQuery"
                        type="search"
                        value={searchQuery}
                        disabled={queueBusy}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Ví dụ: con mèo, quả cam…"
                        data-testid="studio.filter.search"
                      />
                      <button
                        type="submit"
                        className="secondary"
                        disabled={queueBusy}
                        data-testid="studio.filter.apply"
                      >
                        {contentQueueLoading ? 'Đang lọc…' : 'Lọc danh sách'}
                      </button>
                      {(packFilter ||
                        topicFilter ||
                        modeFilter ||
                        tierFilter ||
                        searchQuery ||
                        onlyMissingMedia) && (
                        <button
                          type="button"
                          className="text-button"
                          disabled={queueBusy}
                          onClick={() => {
                            setPackFilter('');
                            setTopicFilter('');
                            setModeFilter('');
                            setTierFilter('');
                            setSearchQuery('');
                            setOnlyMissingMedia(false);
                            applyStudioFilters({
                              pack: '',
                              topic: '',
                              interactionMode: '',
                              approvalTier: '',
                              search: '',
                            });
                          }}
                          data-testid="studio.filter.reset"
                        >
                          Đặt lại
                        </button>
                      )}
                    </div>
                  </form>
                  </div>
                </details>

                {canApproveContent && (
                  <div className="studio-bulk-bar" data-testid="admin.content-studio.bulk-bar">
                    <div className="studio-bulk-left">
                      <label className="plan-choice no-margin">
                        <input
                          name="selectAllOnPage"
                          type="checkbox"
                          checked={
                            visibleQueue.length > 0 && selectedIds.length === visibleQueue.length
                          }
                          onChange={toggleSelectAll}
                          data-testid="studio.bulk.select-all"
                        />
                        <span>
                          Chọn tất cả trên trang ({selectedIds.length}/{visibleQueue.length} đã chọn)
                        </span>
                      </label>
                    </div>
                    <div className="studio-bulk-right">
                      <input
                        name="reviewNote"
                        value={reviewNote}
                        onChange={e => setReviewNote(e.target.value)}
                        aria-label="Ghi chú kiểm duyệt hoặc lý do trả về"
                        placeholder="Ghi chú kiểm duyệt hoặc lý do trả về…"
                        className="studio-note-input"
                        data-testid="studio.bulk.note"
                      />
                      <button
                        type="button"
                        className={approvableSelectedIds.length > 0 ? '' : 'secondary'}
                        disabled={
                          queueBusy || !canApproveContent || approvableSelectedIds.length === 0
                        }
                        title={
                          selectedIds.length === 0
                            ? 'Đánh dấu chọn ít nhất 1 bài đủ tranh và âm thanh mẫu bên dưới để duyệt theo lô'
                            : approvableSelectedIds.length === 0
                              ? 'Các bài đang đánh dấu chưa đủ tranh minh họa, âm thanh mẫu hoặc bản quyền để phê duyệt'
                              : 'Phê duyệt các bài đã chọn đủ điều kiện tư liệu'
                        }
                        onClick={() => {
                          if (approvableSelectedIds.length === 0) return;
                          const submitted = new Set(approvableSelectedIds);
                          onBulkDecideContentItems(approvableSelectedIds, 'APPROVE', reviewNote);
                          setSelectedIds(prev => prev.filter(id => !submitted.has(id)));
                        }}
                        data-testid="studio.bulk.approve-btn"
                      >
                        <PopIcon name="check" size={16} />
                        <span>Duyệt cả lô đã chọn ({approvableSelectedIds.length})</span>
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={queueBusy || !canApproveContent || selectedIds.length === 0}
                        title={
                          selectedIds.length === 0
                            ? 'Đánh dấu chọn ít nhất 1 bài bên dưới để trả về theo lô'
                            : 'Trả về các bài đang đánh dấu trong hàng đợi'
                        }
                        onClick={() => {
                          onBulkDecideContentItems(selectedIds, 'REJECT', reviewNote);
                          setSelectedIds([]);
                        }}
                        data-testid="studio.bulk.reject-btn"
                      >
                        <PopIcon name="arrow-left" size={16} />
                        <span>Trả về đã chọn ({selectedIds.length})</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="studio-items-list">
                  {visibleQueue.length === 0 ? (
                    <p className="muted" data-testid="studio.queue.empty">
                      {queueBusy
                        ? 'Đang tải danh sách học liệu kiểm duyệt…'
                        : contentQueueError
                          ? 'Không tải được hàng đợi kiểm duyệt. Vui lòng thử lại.'
                          : 'Không có bài luyện nào khớp bộ lọc hiện tại.'}
                    </p>
                  ) : (
                    visibleQueue.map((item, itemIdx) => {
                      const isChecked = selectedIds.includes(item.id);
                      const isTriageActive = itemIdx === safeFocusedQueueIndex;
                      const mediaCheck = hasRealReviewableMedia(item);
                      const resolvedImg = resolveMediaHref(apiUrl, item.promptImage);
                      return (
                        <article
                          className="studio-item-card studio-queue-item adult-history-row"
                          key={item.id}
                          data-testid={`admin.content-review.item.${item.id}`}
                          data-triage-active={isTriageActive ? 'true' : undefined}
                          onClick={() => setFocusedQueueIndex(itemIdx)}
                        >
                          <div className="studio-item-main">
                            {canApproveContent && (
                              <label className="studio-checkbox-wrap">
                                <input
                                  name={`selectItem-${item.id}`}
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelectItem(item.id)}
                                  aria-label={`Chọn bài ${item.title}`}
                                />
                              </label>
                            )}
                            {mediaCheck.hasValidImage && resolvedImg ? (
                              <img
                                src={resolvedImg}
                                alt={item.title}
                                width={56}
                                height={46}
                                className="studio-item-thumb"
                              />
                            ) : (
                              <span
                                className="badge badge-tech"
                                data-testid={`studio.item.missing-image.${item.id}`}
                              >
                                Thiếu tranh minh họa
                              </span>
                            )}
                            <div>
                              <div className="studio-item-title-row">
                                <strong>
                                  {item.title} ({formatInteractionModeVi(item.interactionMode)})
                                </strong>
                                <span
                                  className={
                                    item.status === 'APPROVED'
                                      ? 'badge badge-done'
                                      : item.status === 'DISABLED'
                                        ? 'badge badge-tech'
                                        : 'badge badge-review'
                                  }
                                >
                                  {formatQueueBadgeLabelVi(item.approvalTier, item.status)}
                                </span>
                              </div>
                              <p>
                                Mục tiêu: <strong>{item.targetText}</strong> · Chủ đề:{' '}
                                <strong>{formatContentTopicVi(item.topic)}</strong>
                                {item.sampleBatchKey ? ` · Gói: ${item.sampleBatchKey}` : ''}
                                {item.reviewedById ? ' · Đã qua người duyệt' : ''}
                              </p>
                              {mediaCheck.missingReason && (
                                <small
                                  className="error studio-missing-reason"
                                  data-testid={`studio.item.missing-reason.${item.id}`}
                                >
                                  <PopIcon name="alert" size={14} /> {mediaCheck.missingReason}
                                </small>
                              )}
                            </div>
                          </div>
                          <div className="actions">
                            {mediaCheck.hasValidAudio ? (
                              <button
                                type="button"
                                className="secondary"
                                disabled={queueBusy}
                                aria-pressed={playingPreviewId === item.id}
                                onClick={() => previewAudio(item)}
                                data-testid={`studio.item.preview-audio.${item.id}`}
                              >
                                <PopIcon
                                  name={playingPreviewId === item.id ? 'volume-wave' : 'volume'}
                                  size={16}
                                />
                                <span>{playingPreviewId === item.id ? 'Đang phát…' : 'Nghe mẫu'}</span>
                              </button>
                            ) : (
                              <span
                                className="badge badge-tech"
                                data-testid={`studio.item.missing-audio.${item.id}`}
                              >
                                {item.interactionMode === 'LISTEN_REPEAT'
                                  ? 'Thiếu âm thanh mẫu'
                                  : 'Chưa có âm thanh mẫu'}
                              </span>
                            )}
                            {canApproveContent && (
                              <>
                                <button
                                  type="button"
                                  className={
                                    isTriageActive &&
                                    mediaCheck.canApprove &&
                                    approvableSelectedIds.length === 0
                                      ? ''
                                      : 'secondary'
                                  }
                                  disabled={queueBusy || !mediaCheck.canApprove}
                                  title={
                                    mediaCheck.missingReason ?? 'Duyệt mở khóa bài học này'
                                  }
                                  onClick={() => onDecideContentItem(item.id, 'APPROVE', reviewNote)}
                                  data-testid={`studio.item.approve.${item.id}`}
                                >
                                  Duyệt bài này
                                </button>
                                <button
                                  type="button"
                                  className="secondary"
                                  disabled={queueBusy}
                                  onClick={() => onDecideContentItem(item.id, 'REJECT', reviewNote)}
                                  data-testid={`studio.item.reject.${item.id}`}
                                >
                                  Từ chối mẫu
                                </button>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                {showAll && contentQueue.length > 4 && (
                  <div className="actions no-margin section-top-gap">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => handleSectionChange?.('content')}
                      data-testid="admin.overview.open-content-btn"
                    >
                      Mở toàn bộ Bàn kiểm duyệt học liệu →
                    </button>
                  </div>
                )}
                <TablePagination
                  infoText={`Trang ${effectivePageIndex + 1} · Hiển thị ${visibleQueue.length} / ${
                    contentTotalCount || contentQueue.length
                  } bài khớp bộ lọc`}
                  hasPrev={hasPrevPage}
                  hasNext={hasNextPage}
                  disabled={queueBusy}
                  onPrev={handlePrevPage}
                  onNext={handleNextPage}
                  barTestId="studio.pagination"
                  infoTestId="studio.pagination.info"
                  prevTestId="studio.pagination.prev"
                  nextTestId="studio.pagination.next"
                />
              </>
            )}

            {showStudioBatches && (
              <details
                className="section-top-gap admin-batch-drawer"
                data-testid="admin.content-review.batches"
                open={studioSubtab === 'batches'}
              >
                <summary>
                  <strong>
                    Đánh giá lô mẫu ({approvedBatchesCount}/{availableBatches.length} lô đã duyệt)
                  </strong>
                </summary>
                {availableBatches.length === 0 ? (
                  <p
                    className="muted section-top-gap"
                    data-testid="admin.content-review.batches.empty"
                  >
                    Chưa có lô mẫu nào được tạo trên máy chủ để duyệt lô mẫu.
                  </p>
                ) : (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      const effectiveKey = activeSelectedBatch?.batchKey ?? selectedBatchKey;
                      if (!effectiveKey) return;
                      onSubmitSampleBatch({
                        batchKey: effectiveKey,
                        batchNo: parseBatchNumberFromKey(effectiveKey),
                        sampleSize: activeBatchSampleSize,
                        natPass: batchNatPass,
                        pedPass: batchPedPass,
                        safPass: batchSafPass,
                        notes: batchNotes,
                      });
                    }}
                    className="studio-batch-form"
                  >
                    <label>
                      Chọn lô mẫu từ máy chủ
                      <select
                        name="selectedBatchKey"
                        value={activeSelectedBatch?.batchKey ?? selectedBatchKey}
                        onChange={e => {
                          const nextKey = e.target.value;
                          setSelectedBatchKey(nextKey);
                          const nextBatch = availableBatches.find(b => b.batchKey === nextKey);
                          if (nextBatch && nextBatch.sampleSize > 0) {
                            setBatchNatPass(nextBatch.sampleSize);
                            setBatchPedPass(nextBatch.sampleSize);
                            setBatchSafPass(nextBatch.sampleSize);
                          }
                        }}
                        data-testid="admin.content-review.batch-select"
                      >
                        {availableBatches.map(b => (
                          <option key={b.batchKey} value={b.batchKey}>
                            {b.batchKey}
                            {b.topic ? ` · ${formatContentTopicVi(b.topic)}` : ''} ({b.sampleSize} bài mẫu ·{' '}
                            {formatContentStatusVi(b.status)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Số câu đạt tự nhiên ngôn ngữ (trên {activeBatchSampleSize})
                      <input
                        name="batchNatPass"
                        type="number"
                        min={0}
                        max={activeBatchSampleSize}
                        value={batchNatPass}
                        onChange={e => setBatchNatPass(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Số câu đạt phù hợp sư phạm lứa tuổi (trên {activeBatchSampleSize})
                      <input
                        name="batchPedPass"
                        type="number"
                        min={0}
                        max={activeBatchSampleSize}
                        value={batchPedPass}
                        onChange={e => setBatchPedPass(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Số câu đạt an toàn đạo đức (trên {activeBatchSampleSize})
                      <input
                        name="batchSafPass"
                        type="number"
                        min={0}
                        max={activeBatchSampleSize}
                        value={batchSafPass}
                        onChange={e => setBatchSafPass(Number(e.target.value))}
                      />
                    </label>
                    {activeSelectedBatch &&
                      (typeof activeSelectedBatch.approvedItemsCount === 'number' ||
                        typeof activeSelectedBatch.skippedInvalidCount === 'number') && (
                        <p
                          className="muted full-span"
                          data-testid="admin.content-review.batch-provenance-summary"
                        >
                          Kết quả đối soát lô{' '}
                          <code data-tech-code="true">{activeSelectedBatch.batchKey}</code>: mở khóa{' '}
                          <strong>{activeSelectedBatch.approvedItemsCount ?? 0}</strong> bài hợp lệ
                          · bỏ qua <strong>{activeSelectedBatch.skippedInvalidCount ?? 0}</strong>{' '}
                          bài thiếu tư liệu hoặc nguồn gốc bản quyền.
                        </p>
                      )}
                    <label className="full-span">
                      Ghi chú kiểm duyệt lô
                      <input
                        name="batchNotes"
                        value={batchNotes}
                        onChange={e => setBatchNotes(e.target.value)}
                      />
                    </label>
                    {canApproveContent && (
                      <div className="full-span">
                        <button
                          type="submit"
                          className="secondary"
                          disabled={busy || !activeSelectedBatch}
                          title={
                            !activeSelectedBatch
                              ? 'Vui lòng chọn một lô mẫu từ danh sách để lưu kết quả'
                              : undefined
                          }
                          data-testid="admin.content-review.batch-submit"
                        >
                          Lưu kết quả chấm lô {activeSelectedBatch?.batchKey ?? ''}
                        </button>
                      </div>
                    )}
                  </form>
                )}
              </details>
            )}
          </div>
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 4B — CMS HỌC LIỆU 5 BẬC, KHO ẢNH 4D & SOẠN BÀI (ADMIN & EDITOR)
         ===================================================================== */}
      {showCatalog && (
        <section
          className="panel"
          aria-label="Quản trị kho học liệu 5 bậc"
          data-testid="admin.catalog.section"
          id="admin-catalog-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">HỌC LIỆU NGỮ ÂM 5 BẬC · MINH HỌA TRỰC QUAN &amp; CẤU HÌNH TRÒ CHƠI</p>
              <h2>Danh mục Bài học 5 Bậc &amp; Công cụ Soạn thảo Học liệu</h2>
            </div>
            <span className="badge badge-done">
              {filteredAdminExercises.length}/{adminExercises.length} bài trong danh mục
            </span>
          </div>
          <p className="muted">
            Quản lý trọn vẹn học liệu từ Bậc 1 (Khẩu hình) đến Bậc 5 (Hội thoại truyện kể), lọc theo cặp âm vị, duyệt xuất bản hàng loạt và gắn tranh minh họa.
          </p>

          {/* Bộ lọc Kho 5 Bậc */}
          <div className="studio-filter-grid">
            <label>
              Bậc học Khoa học (Bậc 1 → Bậc 5)
              <select
                value={catalogStageFilter}
                onChange={e => {
                  setCatalogStageFilter(e.target.value);
                  setCatalogPage(0);
                }}
                data-testid="admin.catalog.filter-stage"
              >
                <option value="">Tất cả 5 Bậc</option>
                {CURRICULUM_STAGES.map(st => (
                  <option key={st} value={st}>
                    {CURRICULUM_STAGE_META[st].shortLabel}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Nhóm cặp âm vị
              <select
                value={catalogPairFilter}
                onChange={e => {
                  setCatalogPairFilter(e.target.value);
                  setCatalogPage(0);
                }}
                data-testid="admin.catalog.filter-pair"
              >
                <option value="">Tất cả cặp âm vị</option>
                {PHONEME_PAIR_OPTIONS.map(p => (
                  <option key={p} value={p}>
                    Cặp {p.toUpperCase()}
                  </option>
                ))}
                <option value="other">Từ vựng mở rộng khác</option>
              </select>
            </label>

            <label>
              Trạng thái xuất bản
              <select
                value={catalogStatusFilter}
                onChange={e => {
                  setCatalogStatusFilter(e.target.value);
                  setCatalogPage(0);
                }}
                data-testid="admin.catalog.filter-status"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="APPROVED">{formatContentStatusVi('APPROVED')}</option>
                <option value="DRAFT">{formatContentStatusVi('DRAFT')}</option>
                <option value="DISABLED">{formatContentStatusVi('DISABLED')}</option>
              </select>
            </label>

            <label>
              Tìm kiếm nhanh
              <input
                type="search"
                name="catalogSearch"
                value={catalogSearch}
                onChange={event => {
                  setCatalogSearch(event.target.value);
                  setCatalogPage(0);
                }}
                placeholder="Từ mục tiêu, tiêu đề…"
                aria-label="Tìm bài trong danh mục"
                data-testid="admin.catalog.search"
              />
            </label>
          </div>

          {/* Thanh Duyệt Xuất Bản Hàng Loạt */}
          {onBulkChangeExerciseStatus && pagedAdminExercises.length > 0 && (
            <div className="studio-bulk-bar" data-testid="admin.catalog.bulk-bar">
              <div className="studio-bulk-left">
                <label className="plan-choice no-margin">
                  <input
                    type="checkbox"
                    checked={
                      pagedAdminExercises.length > 0 &&
                      pagedAdminExercises.every(item => selectedCatalogIds.includes(item.id))
                    }
                    onChange={toggleSelectAllCatalogPage}
                    data-testid="admin.catalog.bulk-select-all"
                  />
                  <span>
                    Chọn trang hiện tại ({selectedCatalogIds.length} bài đang đánh dấu)
                  </span>
                </label>
              </div>
              <div className="studio-bulk-right">
                {userRole === 'ADMIN' && (
                  <button
                    type="button"
                    className={selectedCatalogIds.length > 0 ? '' : 'secondary'}
                    disabled={busy || selectedCatalogIds.length === 0}
                    title={
                      selectedCatalogIds.length === 0
                        ? 'Đánh dấu chọn ít nhất 1 bài trong danh mục bên dưới để duyệt hàng loạt'
                        : undefined
                    }
                    onClick={() => {
                      void onBulkChangeExerciseStatus(selectedCatalogIds, 'APPROVED');
                      setSelectedCatalogIds([]);
                    }}
                    data-testid="admin.catalog.bulk-approve"
                  >
                    <PopIcon name="check" size={16} />
                    <span>Duyệt xuất bản hàng loạt ({selectedCatalogIds.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || selectedCatalogIds.length === 0}
                  title={
                    selectedCatalogIds.length === 0
                      ? 'Đánh dấu chọn ít nhất 1 bài trong danh mục bên dưới để chuyển về Nháp'
                      : undefined
                  }
                  onClick={() => {
                    void onBulkChangeExerciseStatus(selectedCatalogIds, 'DRAFT');
                    setSelectedCatalogIds([]);
                  }}
                  data-testid="admin.catalog.bulk-draft"
                >
                  <span>Chuyển về Nháp ({selectedCatalogIds.length})</span>
                </button>
                {userRole === 'ADMIN' && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || selectedCatalogIds.length === 0}
                    title={
                      selectedCatalogIds.length === 0
                        ? 'Đánh dấu chọn ít nhất 1 bài trong danh mục bên dưới để tắt hiển thị'
                        : undefined
                    }
                    onClick={() => {
                      void onBulkChangeExerciseStatus(selectedCatalogIds, 'DISABLED');
                      setSelectedCatalogIds([]);
                    }}
                    data-testid="admin.catalog.bulk-disable"
                  >
                    <span>Tắt hiển thị ({selectedCatalogIds.length})</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {pagedAdminExercises.map(item => {
            const mediaState = assessContentMediaMetadata({
              interactionMode: item.interactionMode,
              targetText: item.targetText,
              promptImage: item.promptImage,
              modelAudio: item.modelAudio,
              mediaSource: item.mediaSource,
              mediaLicense: item.mediaLicense,
            });
            const resolvedCatalogImg = resolveMediaHref(apiUrl, item.promptImage);
            const resolvedCatalogAudio = resolveMediaHref(apiUrl, item.modelAudio);
            const stage = inferCurriculumStage({
              contentUnit: item.contentUnit,
              targetText: item.targetText,
              minimalPairText: item.minimalPairText,
              dialoguePrompt: item.dialoguePrompt,
              curriculumStage: item.curriculumStage,
            });
            const pair = item.phonologicalPair || detectPhonologicalPairGroup(item.targetText);
            const isChecked = selectedCatalogIds.includes(item.id);
            return (
              <article
                className="adult-history-row"
                key={item.id}
                data-testid={`admin.catalog.item.${item.id}`}
              >
                <div className="studio-item-main">
                  {onBulkChangeExerciseStatus && (
                    <label className="studio-checkbox-wrap">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectCatalogExercise(item.id)}
                        aria-label={`Chọn bài ${item.title}`}
                      />
                    </label>
                  )}
                  {mediaState.hasValidImage && resolvedCatalogImg ? (
                    <img
                      src={resolvedCatalogImg}
                      alt={item.title}
                      width={48}
                      height={40}
                      className="studio-item-thumb"
                    />
                  ) : (
                    <span className="badge badge-tech">Thiếu tranh</span>
                  )}
                  <div>
                    <div className="studio-item-title-row">
                      <strong>
                        {item.title} ({formatInteractionModeVi(item.interactionMode)})
                      </strong>
                      <span className="badge badge-info">
                        {CURRICULUM_STAGE_META[stage].shortLabel}
                      </span>
                      <span className="cms-pair-tag">{pair === 'other' ? 'mở rộng' : pair}</span>
                      <span
                        className={
                          item.status === 'APPROVED'
                            ? 'badge badge-done'
                            : item.status === 'DISABLED'
                              ? 'badge badge-tech'
                              : 'badge badge-review'
                        }
                      >
                        {formatContentStatusVi(item.status)}
                      </span>
                    </div>
                    <p>
                      Mục tiêu: <strong>{item.targetText}</strong> · Lứa tuổi:{' '}
                      <code data-tech-code="true">{item.ageBands.join(', ')}</code>
                      {item.minimalPairText ? ` · Đối lập tối thiểu: “${item.minimalPairText}”` : ''}
                      {item.dialoguePrompt ? ` · Hỏi-đáp Bậc 5: “${item.dialoguePrompt}”` : ''}
                    </p>
                    <small>
                      Đáp án chấp nhận: {item.acceptedAnswers.join(', ')} · Nguồn:{' '}
                      <strong>{formatMediaSourceVi(item.mediaSource)}</strong> · Bản
                      quyền: {item.mediaLicense ?? 'Chưa khai báo'}
                    </small>
                    {resolvedCatalogAudio && (
                      <div className="mt-8">
                        <audio
                          controls
                          preload="none"
                          src={resolvedCatalogAudio}
                          aria-label={`Nghe mẫu ${item.targetText}`}
                          data-testid={`admin.catalog.audio.${item.id}`}
                        />
                      </div>
                    )}
                    {mediaState.reasonMessage && (
                      <small className="error studio-missing-reason">
                        <PopIcon name="alert" size={14} />{' '}
                        {sanitizeMediaBlockReasonVi(mediaState.reasonMessage)}
                      </small>
                    )}
                  </div>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => handleLoadExerciseIntoEditor(item)}
                    data-testid={`admin.catalog.edit.${item.id}`}
                  >
                    <PopIcon name="sliders" size={15} />
                    <span>Sửa 5 Bậc</span>
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setLabExerciseId(item.id);
                      setLabTargetText(item.targetText);
                      setLabContrastText(item.minimalPairText ?? '');
                      if (item.modelAudio) setLabSampleAudioPath(item.modelAudio);
                      handleSectionChange?.('voice-lab');
                    }}
                  >
                    <PopIcon name="mic" size={15} />
                    <span>Đọc thử</span>
                  </button>
                  {userRole === 'ADMIN' && (
                    <>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy || !mediaState.canApprove}
                        title={
                          sanitizeMediaBlockReasonVi(mediaState.reasonMessage) ??
                          'Duyệt & bật bài luyện'
                        }
                        onClick={() => onChangeExerciseStatus(item.id, 'APPROVED')}
                      >
                        Duyệt &amp; Bật
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => onChangeExerciseStatus(item.id, 'DISABLED')}
                      >
                        Tắt hiển thị
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => onChangeExerciseStatus(item.id, 'DRAFT')}
                      >
                        Chuyển về Nháp
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}

          {showAll && filteredAdminExercises.length > 4 && (
            <div className="actions no-margin section-top-gap">
              <button
                type="button"
                className="secondary"
                onClick={() => handleSectionChange?.('catalog')}
                data-testid="admin.overview.open-catalog-btn"
              >
                Mở toàn bộ Danh mục 5 Bậc →
              </button>
            </div>
          )}
          {filteredAdminExercises.length > catalogEffectivePageSize && (
            <TablePagination
              infoText={`Trang ${safeCatalogPage + 1} / ${catalogTotalPages} · Hiển thị ${pagedAdminExercises.length}/${filteredAdminExercises.length} bài danh mục`}
              hasPrev={safeCatalogPage > 0}
              hasNext={safeCatalogPage + 1 < catalogTotalPages}
              disabled={busy}
              onPrev={() => setCatalogPage(p => Math.max(0, p - 1))}
              onNext={() => setCatalogPage(p => Math.min(catalogTotalPages - 1, p + 1))}
              barTestId="admin.catalog.pagination"
              infoTestId="admin.catalog.pagination.info"
              prevTestId="admin.catalog.pagination.prev"
              nextTestId="admin.catalog.pagination.next"
            />
          )}

          {/* Biểu mẫu Soạn / Chỉnh sửa Học liệu 5 Bậc + Kho Ảnh 4D */}
          <details
            className="section-top-gap cms-editor-drawer"
            data-testid="admin.catalog.create-details"
            open={activeSection === 'editor' || Boolean(editingExerciseId)}
          >
            <summary>
              <strong>
                {editingExerciseId
                  ? `Đang chỉnh sửa bài học 5 Bậc: ${newTitle || newTargetText}`
                  : '+ Soạn Bài Học 5 Bậc Mới & Gắn Tranh Minh Họa'}
              </strong>
            </summary>

            <form
              onSubmit={event => {
                event.preventDefault();
                void (async () => {
                  const ok = await onCreateAdminExercise({
                    ...(editingExerciseId ? { exerciseId: editingExerciseId } : {}),
                    title: newTitle,
                    targetText: newTargetText,
                    accepted: newAccepted,
                    mode: newMode,
                    contentUnit: newContentUnit,
                    ageBands: newAgeBands,
                    image: newImage,
                    audio: newAudio,
                    license: newLicense,
                    source: newSource,
                    topic: newTopic,
                    curriculumStage: newCurriculumStage,
                    phonologicalPair: newPhonologicalPair,
                    minimalPairText: newMinimalPairText.trim() || null,
                    dialoguePrompt: newDialoguePrompt.trim() || null,
                  });
                  if (ok === true) {
                    resetExerciseEditorForm();
                  }
                })();
              }}
              className="studio-batch-form"
              data-testid="admin.catalog.create-form"
            >
              {editingExerciseId && (
                <div className="full-span guardian-focus-banner">
                  <span>
                    Chế độ cập nhật bài học đang chọn. Khi lưu, bài sẽ chuyển sang trạng thái Nháp để kiểm định lại.
                  </span>
                  <button
                    type="button"
                    className="secondary"
                    onClick={resetExerciseEditorForm}
                  >
                    Hủy sửa · Chuyển sang tạo bài mới
                  </button>
                </div>
              )}

              <div className="full-span">
                <span className="eyebrow">1. Chọn chế độ tương tác &amp; Bậc ngữ âm khoa học</span>
                <div
                  className="lesson-mode-chips mt-8"
                  role="group"
                  aria-label="Chế độ tương tác bài mới"
                >
                  <button
                    type="button"
                    className={newMode === 'PICTURE_NAMING' ? 'chip-btn active' : 'chip-btn'}
                    aria-pressed={newMode === 'PICTURE_NAMING'}
                    disabled={busy}
                    onClick={() => handleSelectDraftMode('PICTURE_NAMING')}
                    data-testid="admin.catalog.mode-picture"
                  >
                    <PopIcon name="image" size={16} />
                    <span>{formatInteractionModeVi('PICTURE_NAMING')}</span>
                  </button>
                  <button
                    type="button"
                    className={newMode === 'LISTEN_REPEAT' ? 'chip-btn active' : 'chip-btn'}
                    aria-pressed={newMode === 'LISTEN_REPEAT'}
                    disabled={busy}
                    onClick={() => handleSelectDraftMode('LISTEN_REPEAT')}
                    data-testid="admin.catalog.mode-listen"
                  >
                    <PopIcon name="volume-wave" size={16} />
                    <span>{formatInteractionModeVi('LISTEN_REPEAT')}</span>
                  </button>
                  <button
                    type="button"
                    className={newMode === 'CHOICE_SPEAK' ? 'chip-btn active' : 'chip-btn'}
                    aria-pressed={newMode === 'CHOICE_SPEAK'}
                    disabled={busy}
                    onClick={() => handleSelectDraftMode('CHOICE_SPEAK')}
                    data-testid="admin.catalog.mode-choice"
                  >
                    <PopIcon name="layers" size={16} />
                    <span>{formatInteractionModeVi('CHOICE_SPEAK')}</span>
                  </button>
                </div>
              </div>

              <label>
                Bậc học Khoa học (Bậc 1 → Bậc 5)
                <select
                  value={newCurriculumStage}
                  disabled={busy}
                  onChange={e => {
                    const st = e.target.value as CurriculumStageType;
                    setNewCurriculumStage(st);
                    if (newImage.startsWith('/assets/4d/island-stage')) {
                      setNewImage(CURRICULUM_STAGE_META[st].islandAsset4d);
                    }
                  }}
                  data-testid="admin.catalog.new-stage"
                >
                  {CURRICULUM_STAGES.map(st => (
                    <option key={st} value={st}>
                      {CURRICULUM_STAGE_META[st].shortLabel}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Cặp âm vị trọng tâm
                <select
                  value={newPhonologicalPair}
                  disabled={busy}
                  onChange={e => setNewPhonologicalPair(e.target.value)}
                  data-testid="admin.catalog.new-pair"
                >
                  {PHONEME_PAIR_OPTIONS.map(p => (
                    <option key={p} value={p}>
                      Cặp {p.toUpperCase()}
                    </option>
                  ))}
                  <option value="other">Từ vựng mở rộng khác</option>
                </select>
              </label>

              <label>
                Đơn vị ngôn ngữ
                <select
                  value={newContentUnit}
                  disabled={busy}
                  onChange={e =>
                    setNewContentUnit(e.target.value as 'WORD' | 'PHRASE' | 'SENTENCE')
                  }
                >
                  <option value="WORD">Từ đơn (1–2 âm tiết)</option>
                  <option value="PHRASE">Cụm từ (2–4 âm tiết)</option>
                  <option value="SENTENCE">Câu giao tiếp / Hội thoại</option>
                </select>
              </label>

              <label>
                Chủ đề (30 chủ đề)
                <select
                  value={newTopic}
                  disabled={busy}
                  onChange={e => setNewTopic(e.target.value)}
                >
                  {STUDIO_TOPICS.map(t => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <div className="full-span cms-stage-guidance-banner">
                <div>
                  <strong>{selectedStageMeta.title}</strong> ·{' '}
                  <span className="badge badge-info">
                    Trò chơi tương ứng: {formatGameTitleVi(selectedStageMeta.recommendedGame).title}
                  </span>
                  <p className="muted">
                    {selectedStageMeta.scientificBasis} · Mẹo khẩu hình (
                    {selectedPairCue.pairKey === 'other'
                      ? 'nhóm âm mở rộng'
                      : selectedPairCue.pairKey}
                    ): {selectedPairCue.tonguePlacement}
                  </p>
                </div>
              </div>

              <label>
                Tiêu đề bài luyện
                <input
                  name="newTitle"
                  required
                  value={newTitle}
                  disabled={busy}
                  onChange={event => setNewTitle(event.target.value)}
                  placeholder="Ví dụ: Bậc 2 · Đối lập Nón lá & Lá non"
                  data-testid="admin.catalog.new-title"
                />
              </label>

              <label>
                Từ / câu mục tiêu (tiếng Việt có dấu)
                <input
                  name="newTargetText"
                  required
                  value={newTargetText}
                  disabled={busy}
                  onChange={event => setNewTargetText(event.target.value)}
                  placeholder="Ví dụ: nón lá"
                  data-testid="admin.catalog.new-target"
                />
              </label>

              <label>
                Các đáp án chấp nhận (phân cách bằng dấu phẩy)
                <input
                  name="newAccepted"
                  value={newAccepted}
                  disabled={busy}
                  onChange={event => setNewAccepted(event.target.value)}
                  placeholder="nón lá, chiếc nón lá"
                />
              </label>

              <label>
                Từ đối lập tối thiểu (dành cho Bậc 2 · Cặp tối thiểu)
                <input
                  value={newMinimalPairText}
                  disabled={busy}
                  onChange={e => setNewMinimalPairText(e.target.value)}
                  placeholder="Ví dụ: lá non (đối chiếu với nón lá)"
                  data-testid="admin.catalog.new-minimal-pair"
                />
              </label>

              <label className="full-span">
                Lời thoại câu hỏi tình huống của Chim Chích (dành cho Bậc 5 · Hội thoại &amp; Truyện kể)
                <input
                  maxLength={240}
                  value={newDialoguePrompt}
                  disabled={busy}
                  onChange={e => setNewDialoguePrompt(e.target.value)}
                  placeholder="Ví dụ: Khi nhận quà từ ông bà, con sẽ nói lời cảm ơn thế nào nhỉ?"
                  data-testid="admin.catalog.new-dialogue-prompt"
                />
              </label>

              {/* Kho Thiết Kế Ảnh 4D Có Sẵn */}
              <div className="full-span cms-asset-picker-box">
                <div className="adult-toolbar">
                  <span className="cms-field-caption">
                    Chọn nhanh Tranh minh họa có sẵn trong kho (16 mẫu):
                  </span>
                  {resolvedDraftImagePreview && (
                    <img
                      src={resolvedDraftImagePreview}
                      alt="Xem trước ảnh bài học"
                      width={44}
                      height={44}
                      className="cms-stage-island-thumb"
                    />
                  )}
                </div>
                <div className="cms-4d-gallery">
                  {PRESET_4D_ASSETS.map(asset => {
                    const isPicked = newImage === asset.path;
                    return (
                      <button
                        key={asset.path}
                        type="button"
                        className={isPicked ? 'cms-4d-card active' : 'cms-4d-card'}
                        onClick={() => {
                          setNewImage(asset.path);
                          if (newSource === 'INTERNAL_SVG_FIXTURE') {
                            setNewSource('CURATED_CC0');
                          }
                        }}
                      >
                        <img src={asset.path} alt={asset.label} width={38} height={38} />
                        <span>{asset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label>
                Đường dẫn tranh minh họa
                {newMode === 'PICTURE_NAMING' || newMode === 'CHOICE_SPEAK'
                  ? ' (bắt buộc)'
                  : ' (khuyến nghị)'}
                <input
                  name="newImage"
                  required={newMode === 'PICTURE_NAMING' || newMode === 'CHOICE_SPEAK'}
                  value={newImage}
                  disabled={busy}
                  onChange={event => setNewImage(event.target.value)}
                  placeholder="/assets/4d/island-stage3-words-4d.png"
                />
              </label>

              <label>
                Đường dẫn âm thanh mẫu
                {newMode === 'LISTEN_REPEAT' ? ' (bắt buộc)' : ' (khuyến nghị cho Trò chơi)'}
                <input
                  name="newAudio"
                  required={newMode === 'LISTEN_REPEAT'}
                  value={newAudio}
                  disabled={busy}
                  onChange={event => setNewAudio(event.target.value)}
                  placeholder="/audio/curated-vi/la.wav"
                  data-testid="admin.catalog.new-audio"
                />
              </label>

              <div className="full-span cms-audio-presets-bar">
                <span className="cms-field-caption">Gán nhanh giọng đọc người thật:</span>
                <div className="cms-chip-group">
                  {PRESET_CURATED_AUDIOS.map(aud => (
                    <button
                      key={aud.path}
                      type="button"
                      className={newAudio === aud.path ? 'chip-btn active' : 'chip-btn'}
                      onClick={() => {
                        setNewAudio(aud.path);
                        setNewSource('CURATED_CC0');
                      }}
                    >
                      <PopIcon name="volume" size={14} />
                      <span>{aud.label}</span>
                    </button>
                  ))}
                </div>
                {resolvedDraftAudioPreview && (
                  <div className="mt-8">
                    <audio
                      controls
                      preload="none"
                      src={resolvedDraftAudioPreview}
                      className="cms-inline-audio"
                      aria-label="Nghe thử giọng mẫu đang chọn"
                    />
                  </div>
                )}
              </div>

              <label>
                Giấy phép bản quyền tư liệu
                <input
                  name="newLicense"
                  required
                  value={newLicense}
                  disabled={busy}
                  onChange={event => setNewLicense(event.target.value)}
                />
              </label>

              <label>
                Nguồn gốc tư liệu
                <select
                  name="newSource"
                  value={newSource}
                  disabled={busy}
                  onChange={event => setNewSource(event.target.value)}
                  data-testid="admin.catalog.new-source"
                >
                  <option value="HUMAN_RECORDED">Thu âm người thật</option>
                  <option value="STUDIO_RECORDED">Phòng thu chuẩn</option>
                  <option value="CURATED_CC0">Kho giọng đọc mở</option>
                  <option value="INTERNAL_SVG_FIXTURE">Tranh minh họa nội bộ</option>
                </select>
              </label>

              <div className="full-span adult-toolbar">
                <div className="cms-chip-group">
                  {(['4-6', '7-8'] as const).map(band => {
                    const active = newAgeBands.includes(band);
                    return (
                      <button
                        key={band}
                        type="button"
                        className={active ? 'chip-btn active' : 'chip-btn'}
                        onClick={() =>
                          setNewAgeBands(prev => {
                            if (prev.includes(band)) {
                              return prev.length > 1 ? prev.filter(b => b !== band) : prev;
                            }
                            return [...prev, band];
                          })
                        }
                      >
                        <span>Nhóm {band} tuổi</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="submit"
                  disabled={
                    busy ||
                    !newTitle.trim() ||
                    !newTargetText.trim() ||
                    (newMode === 'LISTEN_REPEAT' && !newAudio.trim()) ||
                    ((newMode === 'PICTURE_NAMING' || newMode === 'CHOICE_SPEAK') &&
                      !newImage.trim())
                  }
                  title={
                    !newTitle.trim()
                      ? 'Vui lòng nhập tiêu đề bài luyện'
                      : !newTargetText.trim()
                        ? 'Vui lòng nhập từ hoặc câu mục tiêu'
                        : newMode === 'LISTEN_REPEAT' && !newAudio.trim()
                          ? 'Chế độ Nghe và nhắc lại bắt buộc có đường dẫn âm thanh mẫu'
                          : (newMode === 'PICTURE_NAMING' || newMode === 'CHOICE_SPEAK') &&
                              !newImage.trim()
                            ? 'Chế độ này bắt buộc có đường dẫn tranh minh họa'
                            : undefined
                  }
                  data-testid="admin.catalog.create-submit"
                >
                  <PopIcon name="check" size={16} />
                  <span>{editingExerciseId ? 'Lưu cập nhật bài học 5 Bậc' : 'Lưu bài học 5 Bậc mới'}</span>
                </button>
              </div>
            </form>

            {onGenerateAiContentDraft && (
              <div className="studio-ai-draft-box" data-testid="admin.catalog.ai-draft-box">
                <div>
                  <p className="eyebrow">CÔNG CỤ GỢI Ý SOẠN NHÁP HỌC LIỆU</p>
                  <p className="muted">
                    Tạo nhanh khung bài học nháp theo chủ đề và nhóm tuổi để Biên tập viên kiểm tra và điền 1 chạm vào biểu mẫu 5 Bậc ở trên.
                  </p>
                </div>
                <div className="studio-ai-draft-grid">
                  <label>
                    Chủ đề (30 chủ đề)
                    <select
                      value={aiDraftTopic}
                      disabled={busy || aiDraftBusy}
                      onChange={event => setAiDraftTopic(event.target.value)}
                      data-testid="admin.catalog.ai-draft-topic"
                    >
                      {STUDIO_TOPICS.map(t => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Nhóm tuổi
                    <select
                      value={aiDraftAgeBand}
                      disabled={busy || aiDraftBusy}
                      onChange={event => setAiDraftAgeBand(event.target.value as '4-6' | '7-8')}
                      data-testid="admin.catalog.ai-draft-age"
                    >
                      <option value="4-6">4–6 tuổi</option>
                      <option value="7-8">7–8 tuổi</option>
                    </select>
                  </label>
                  <label>
                    Đơn vị ngôn ngữ
                    <select
                      value={aiDraftUnit}
                      disabled={busy || aiDraftBusy}
                      onChange={event =>
                        setAiDraftUnit(event.target.value as 'WORD' | 'PHRASE' | 'SENTENCE')
                      }
                      data-testid="admin.catalog.ai-draft-unit"
                    >
                      <option value="WORD">Từ đơn</option>
                      <option value="PHRASE">Cụm từ</option>
                      <option value="SENTENCE">Câu ngắn</option>
                    </select>
                  </label>
                  <label>
                    Từ gợi ý (cách bằng dấu phẩy)
                    <input
                      value={aiDraftSeedWords}
                      disabled={busy || aiDraftBusy}
                      onChange={event => setAiDraftSeedWords(event.target.value)}
                      placeholder="nón lá, mặt trời"
                      data-testid="admin.catalog.ai-draft-seeds"
                    />
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || aiDraftBusy}
                    aria-busy={aiDraftBusy}
                    onClick={() => void handleRequestAiDraft()}
                    data-testid="admin.catalog.ai-draft-btn"
                  >
                    <PopIcon name="sparkles" size={15} />
                    <span>{aiDraftBusy ? 'Đang tạo gợi ý…' : 'Tạo gợi ý bài nháp'}</span>
                  </button>
                </div>

                {aiDraftError && (
                  <p className="error" role="alert" data-testid="admin.catalog.ai-draft-error">
                    {aiDraftError}
                  </p>
                )}

                {aiAppliedNotice && (
                  <p role="status" className="muted" data-testid="admin.catalog.ai-draft-applied">
                    {aiAppliedNotice}
                  </p>
                )}

                {aiDraftResult && aiDraftResult.items.length > 0 && (
                  <div className="studio-ai-draft-list" data-testid="admin.catalog.ai-draft-results">
                    <div>
                      <span className="badge badge-info">Bản nháp gợi ý</span>{' '}
                      <small className="muted">
                        {aiDraftResult.disclaimer} · Đã qua bước kiểm tra nội dung · Hiển thị{' '}
                        {Math.min(5, aiDraftResult.items.length)}/{aiDraftResult.totalItems} gợi ý
                      </small>
                    </div>
                    {aiDraftResult.items.slice(0, 5).map((draft, idx) => (
                      <div key={draft.slug + idx} className="studio-ai-draft-item">
                        <div>
                          <strong>{draft.targetText}</strong> · <span>{draft.title}</span>
                          <div>
                            <small className="muted">
                              {draft.topic} · {draft.illustrationRef}
                              {draft.flagged ? ' · Có cờ kiểm tra an toàn' : ''}
                            </small>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => handleApplyAiDraftItem(draft)}
                          data-testid={`admin.catalog.ai-draft-apply-${idx}`}
                        >
                          Điền vào biểu mẫu
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </details>
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 5 — VOICE-LAB (PHÒNG KIỂM ĐỊNH NHẬN DIỆN GIỌNG NÓI)
         ===================================================================== */}
      {showVoiceLab && (
        <section
          className="panel cms-voice-lab-section"
          aria-label="Phòng kiểm định nhận diện giọng nói"
          data-testid="admin.voice-lab.section"
          id="admin-voice-lab-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">KIỂM ĐỊNH GIỌNG ĐỌC MẪU &amp; MICRO</p>
              <h2>Đọc thử micro và kiểm tra nhận dạng trước khi duyệt bài</h2>
            </div>
            <span
              className={
                adminOverview?.services.speechReady ? 'badge badge-done' : 'badge badge-info'
              }
            >
              {adminOverview?.services.speechReady ? 'Nhận dạng giọng: Sẵn sàng' : 'Nhận dạng giọng: Đang chờ'}
            </span>
          </div>
          <p className="muted">
            Chọn bất kỳ bài học nào trong kho 5 Bậc (hoặc nhập từ/câu mục tiêu bất kỳ), thu âm trực tiếp qua micro hoặc gửi tệp âm thanh mẫu để kiểm tra độ rõ của âm vị trước khi xuất bản cho bé.
          </p>

          <div className="cms-form-grid-3">
            <label>
              Chọn bài học từ Kho 5 Bậc để kiểm định
              <select
                value={labExerciseId}
                onChange={e => {
                  const id = e.target.value;
                  setLabExerciseId(id);
                  const found = adminExercises.find(ex => ex.id === id);
                  if (found) {
                    setLabTargetText(found.targetText);
                    setLabContrastText(found.minimalPairText ?? '');
                    if (found.modelAudio) setLabSampleAudioPath(found.modelAudio);
                  }
                }}
                data-testid="admin.voice-lab.select-exercise"
              >
                <option value="">-- Nhập câu tự do hoặc chọn bài học --</option>
                {adminExercises.slice(0, 80).map(ex => (
                  <option key={ex.id} value={ex.id}>
                    [{formatContentStatusVi(ex.status)}] {ex.targetText} — {ex.title}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Câu / Từ mục tiêu kiểm định
              <input
                value={labTargetText}
                onChange={e => setLabTargetText(e.target.value)}
                placeholder="Ví dụ: nón lá"
                data-testid="admin.voice-lab.target-input"
              />
            </label>

            <label>
              Từ đối chiếu cặp tối thiểu
              <input
                value={labContrastText}
                onChange={e => setLabContrastText(e.target.value)}
                placeholder="Ví dụ: lá non"
                data-testid="admin.voice-lab.contrast-input"
              />
            </label>
          </div>

          <div className="cms-voice-lab-controls">
            <div className="actions no-margin">
              {!labIsRecording ? (
                <button
                  type="button"
                  disabled={labIsTranscribing}
                  onClick={() => void handleStartLabMic()}
                  data-testid="admin.voice-lab.record-btn"
                >
                  <PopIcon name="mic" size={17} />
                  <span>Thu âm Micro đọc thử</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="danger-btn"
                  onClick={handleStopLabMic}
                  data-testid="admin.voice-lab.stop-btn"
                >
                  <PopIcon name="stop" size={17} />
                  <span>Dừng thu &amp; Phân tích giọng nói</span>
                </button>
              )}

              <button
                type="button"
                className="secondary"
                disabled={labIsRecording || labIsTranscribing}
                onClick={() => void handleTestLabWithSampleAudio()}
                data-testid="admin.voice-lab.sample-btn"
              >
                <PopIcon name="volume-wave" size={16} />
                <span>
                  {labIsTranscribing
                    ? 'Đang phân tích giọng nói…'
                    : `Kiểm tra bằng tệp giọng mẫu (${labSampleAudioPath.split('/').pop() ?? 'mẫu'})`}
                </span>
              </button>
            </div>

            {labRecordedUrl && (
              <audio
                controls
                src={labRecordedUrl}
                className="cms-inline-audio"
                aria-label="Nghe lại bản thu vừa kiểm định"
              />
            )}
          </div>

          {labError && (
            <p className="error" role="alert" data-testid="admin.voice-lab.error">
              {labError}
            </p>
          )}

          {labResult && (
            <div className="cms-voice-lab-result" data-testid="admin.voice-lab.result">
              <div className="adult-toolbar">
                <div>
                  <span
                    className={
                      labResult.evaluation?.targetMatched ? 'badge badge-done' : 'badge badge-review'
                    }
                  >
                    {labResult.evaluation?.targetMatched
                      ? 'KHỚP TRỌN VẸN MỤC TIÊU'
                      : labResult.evaluation?.contrastMatched
                        ? 'NHẬN DIỆN SANG TỪ ĐỐI LẬP TỐI THIỂU'
                        : 'CẦN ĐIỀU CHỈNH KHẨU HÌNH / ĐỘ RÕ'}
                  </span>
                </div>
                <span className="muted">
                  Phản hồi:{' '}
                  <strong>{(labResult.latencyMs / 1000).toFixed(2).replace('.', ',')} giây</strong> · Thời
                  lượng:{' '}
                  <strong>{labResult.durationSeconds.toFixed(1).replace('.', ',')} giây</strong>
                </span>
              </div>

              <div className="cms-form-grid-2">
                <div className="cms-transcript-box">
                  <span className="cms-field-caption">Câu mục tiêu mong đợi:</span>
                  <strong>“{labTargetText}”</strong>
                </div>
                <div className="cms-transcript-box">
                  <span className="cms-field-caption">Nhận diện được:</span>
                  <strong>
                    {labResult.normalizedTranscript
                      ? `“${labResult.normalizedTranscript}”`
                      : 'Chưa tách được tiếng nói rõ'}
                  </strong>
                </div>
              </div>

              {labResult.evaluation?.companionHint?.displayTips &&
                labResult.evaluation.companionHint.displayTips.length > 0 && (
                  <div className="cms-hint-list">
                    {labResult.evaluation.companionHint.displayTips.map((tip, idx) => (
                      <p key={idx} className="muted">
                        <PopIcon name="sparkles" size={14} /> {tip}
                      </p>
                    ))}
                  </div>
                )}

              {userRole === 'ADMIN' && labExerciseId && (
                <div className="actions no-margin">
                  <button
                    type="button"
                    disabled={
                      busy || (selectedLabMediaCheck !== null && !selectedLabMediaCheck.canApprove)
                    }
                    title={
                      sanitizeMediaBlockReasonVi(selectedLabMediaCheck?.reasonMessage) ??
                      'Phê duyệt và xuất bản bài học đang kiểm định này'
                    }
                    onClick={() => onChangeExerciseStatus(labExerciseId, 'APPROVED')}
                    data-testid="admin.voice-lab.approve-exercise"
                  >
                    <PopIcon name="check" size={16} />
                    <span>Phê duyệt &amp; Xuất bản bài học đang kiểm định này</span>
                  </button>
                  {selectedLabMediaCheck &&
                    !selectedLabMediaCheck.canApprove &&
                    selectedLabMediaCheck.reasonMessage && (
                      <small className="error">
                        {sanitizeMediaBlockReasonVi(selectedLabMediaCheck.reasonMessage)}
                      </small>
                    )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 3 — ACCOUNTS (QUẢN LÝ TOÀN BỘ TÀI KHOẢN)
         ===================================================================== */}
      {showAccounts && (
        <section
          className="panel"
          aria-label="Quản trị tài khoản và phân quyền"
          data-testid="admin.users.section"
          id="admin-accounts-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">QUẢN LÝ TÀI KHOẢN &amp; PHÂN QUYỀN 3 VAI TRÒ TRỌNG TÂM</p>
              <h2>Tài khoản Gia đình, Biên tập Học liệu &amp; Quản trị Hệ thống ({adminUsers.length})</h2>
            </div>
            <div className="actions no-margin">
              {onCreateUser && (
                <button
                  type="button"
                  className={showCreateUserForm ? 'secondary' : ''}
                  disabled={busy}
                  onClick={() => setShowCreateUserForm(prev => !prev)}
                  data-testid="admin.users.toggle-create"
                >
                  <PopIcon name={showCreateUserForm ? 'close' : 'users'} size={16} />
                  <span>{showCreateUserForm ? 'Đóng biểu mẫu' : '+ Tạo Tài Khoản Mới'}</span>
                </button>
              )}
            </div>
          </div>

          {onCreateUser && showCreateUserForm && (
            <form
              className="cms-create-card"
              data-testid="admin.users.create-form"
              onSubmit={e => {
                e.preventDefault();
                if (!newUserEmail.trim() || newUserPassword.length < 12) return;
                void (async () => {
                  const ok = await onCreateUser({
                    email: newUserEmail.trim(),
                    password: newUserPassword,
                    role: newUserRole,
                    ...(newUserDisplayName.trim()
                      ? { displayName: newUserDisplayName.trim() }
                      : {}),
                  });
                  if (ok !== false) {
                    setNewUserEmail('');
                    setNewUserDisplayName('');
                    setNewUserPassword('');
                    setShowCreateUserForm(false);
                  }
                })();
              }}
            >
              <div className="adult-toolbar">
                <strong>Cấp mới Tài khoản Hệ thống (Kích hoạt ngay, không cần chờ OTP)</strong>
                <span className="badge badge-done">Tự động lưu nhật ký hệ thống</span>
              </div>

              <div className="cms-form-grid-4">
                <label>
                  Địa chỉ Email đăng nhập
                  <input
                    type="email"
                    required
                    value={newUserEmail}
                    disabled={busy}
                    onChange={e => setNewUserEmail(e.target.value)}
                    placeholder="phuhuynh.moi@example.com"
                    data-testid="admin.users.create-email"
                  />
                </label>

                <label>
                  Họ tên hiển thị
                  <input
                    maxLength={80}
                    value={newUserDisplayName}
                    disabled={busy}
                    onChange={e => setNewUserDisplayName(e.target.value)}
                    placeholder="Ví dụ: Mẹ Bé Bông / Cô Lan Biên tập"
                    data-testid="admin.users.create-name"
                  />
                </label>

                <label>
                  Mật khẩu khởi tạo (từ 12 ký tự, chữ &amp; số)
                  <div className="password-input-wrap">
                    <input
                      type={showNewUserPassword ? 'text' : 'password'}
                      required
                      minLength={12}
                      value={newUserPassword}
                      disabled={busy}
                      onChange={e => setNewUserPassword(e.target.value)}
                      placeholder="Tối thiểu 12 ký tự"
                      data-testid="admin.users.create-password"
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowNewUserPassword(prev => !prev)}
                    >
                      {showNewUserPassword ? 'Ẩn' : 'Hiện'}
                    </button>
                  </div>
                </label>

                <label>
                  Vai trò hệ thống
                  <select
                    value={newUserRole}
                    disabled={busy}
                    onChange={e =>
                      setNewUserRole(e.target.value as 'PARENT' | 'CONTENT_EDITOR' | 'ADMIN')
                    }
                    data-testid="admin.users.create-role"
                  >
                    {CANONICAL_3_ROLES.map(r => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="actions no-margin">
                <button
                  type="submit"
                  disabled={busy || !newUserEmail.trim() || newUserPassword.length < 12}
                  title={
                    !newUserEmail.trim()
                      ? 'Vui lòng nhập địa chỉ email đăng nhập'
                      : newUserPassword.length < 12
                        ? 'Mật khẩu khởi tạo cần tối thiểu 12 ký tự'
                        : undefined
                  }
                  data-testid="admin.users.create-submit"
                >
                  <PopIcon name="check" size={16} />
                  <span>Tạo Tài khoản Ngay</span>
                </button>
              </div>
            </form>
          )}

          <div className="studio-filter-grid">
            <label>
              Tìm theo tên hiển thị hoặc email
              <input
                type="search"
                value={userSearch}
                onChange={e => {
                  setUserSearch(e.target.value);
                  setUsersPage(0);
                }}
                placeholder="Tìm email hoặc họ tên…"
                data-testid="admin.users.search"
              />
            </label>
            <label>
              Lọc theo nhóm vai trò
              <select
                value={userRoleFilter}
                onChange={e => {
                  setUserRoleFilter(e.target.value);
                  setUsersPage(0);
                }}
                data-testid="admin.users.filter-role"
              >
                <option value="ALL">Tất cả tài khoản ({adminUsers.length})</option>
                <option value="PARENT">Gia đình &amp; Bé</option>
                <option value="CONTENT_EDITOR">Biên tập Học liệu</option>
                <option value="ADMIN">Quản trị Hệ thống &amp; Học liệu</option>
                <option value="LOCKED">Tài khoản đang khóa</option>
              </select>
            </label>
          </div>

          {filteredAdminUsers.length === 0 ? (
            <p className="muted">
              {busy ? 'Đang tải danh sách tài khoản…' : 'Chưa có tài khoản nào khớp bộ lọc.'}
            </p>
          ) : (
            <>
              <div className="admin-table-wrap">
                <table className="admin-table" data-testid="admin.users.table">
                  <thead>
                    <tr>
                      <th>Người dùng &amp; Email (đã che)</th>
                      <th>Hồ sơ bé sở hữu</th>
                      <th>Vai trò hệ thống</th>
                      <th>Trạng thái</th>
                      <th>Đăng nhập gần nhất</th>
                      <th>Thao tác quản trị</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAdminUsers.map(u => {
                      const selectedRole = roleDrafts[u.id] ?? u.role;
                      const isEditingRow = editingUserRowId === u.id;
                      const roleOptionsForRow = CANONICAL_3_ROLES.some(r => r.value === u.role)
                        ? CANONICAL_3_ROLES
                        : [
                            ...CANONICAL_3_ROLES,
                            {
                              value: u.role as 'PARENT',
                              label: formatRoleFriendlyLabel(u.role),
                            },
                          ];
                      return (
                        <React.Fragment key={u.id}>
                          <tr data-testid={`admin.users.row.${u.id}`}>
                            <td>
                              <div className="cms-cell-stack">
                                <strong>{u.displayName || u.maskedEmail}</strong>
                                <div>
                                  <code className="account-code" data-tech-code="true">
                                    {u.maskedEmail}
                                  </code>
                                </div>
                              </div>
                            </td>
                            <td>
                              {typeof u.childrenCount === 'number' && u.childrenCount > 0 ? (
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => {
                                    setChildGuardianFilter(u.id);
                                    handleSectionChange?.('children');
                                    onFilterAdminChildren?.({ guardianId: u.id });
                                  }}
                                >
                                  <PopIcon name="heart" size={14} />
                                  <span>{u.childrenCount} hồ sơ bé →</span>
                                </button>
                              ) : (
                                <span className="muted">{u.childrenCount ?? 0} hồ sơ</span>
                              )}
                            </td>
                            <td>
                              <select
                                name={`role-${u.id}`}
                                aria-label={`Vai trò của ${u.maskedEmail}`}
                                value={selectedRole}
                                disabled={busy}
                                onChange={e =>
                                  setRoleDrafts(prev => ({ ...prev, [u.id]: e.target.value }))
                                }
                                className="compact-select"
                              >
                                {roleOptionsForRow.map(r => (
                                  <option key={r.value} value={r.value}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <span
                                className={
                                  u.status === 'ACTIVE' ? 'badge badge-done' : 'badge badge-tech'
                                }
                              >
                                {u.status === 'ACTIVE' ? 'Đang hoạt động' : 'Đang khóa'}
                              </span>
                            </td>
                            <td>
                              {u.lastLoginAt
                                ? new Date(u.lastLoginAt).toLocaleString('vi-VN')
                                : 'Chưa đăng nhập'}
                            </td>
                            <td>
                              <div className="admin-user-actions">
                                {onUpdateUser && selectedRole !== u.role && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void onUpdateUser(u.id, { role: selectedRole })}
                                  >
                                    Lưu vai trò
                                  </button>
                                )}
                                {onUpdateUser && (
                                  <button
                                    type="button"
                                    className="secondary"
                                    disabled={busy}
                                    onClick={() => {
                                      if (isEditingRow) {
                                        setEditingUserRowId(null);
                                      } else {
                                        setEditingUserRowId(u.id);
                                        setEditUserDisplayName(u.displayName ?? '');
                                        setEditUserResetPassword('');
                                      }
                                    }}
                                    data-testid={`admin.users.manage.${u.id}`}
                                  >
                                    {isEditingRow ? 'Đóng' : 'Sửa tên / Đặt MK'}
                                  </button>
                                )}
                                {onUpdateUser && (
                                  <button
                                    type="button"
                                    className="secondary"
                                    disabled={busy}
                                    onClick={() =>
                                      void onUpdateUser(u.id, {
                                        status: u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
                                      })
                                    }
                                  >
                                    {u.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {isEditingRow && onUpdateUser && (
                            <tr className="cms-inline-edit-row">
                              <td colSpan={6}>
                                <form
                                  className="cms-inline-user-editor"
                                  onSubmit={e => {
                                    e.preventDefault();
                                    const patch: AdminUserUpdatePayload = {};
                                    if (editUserDisplayName.trim()) {
                                      patch.displayName = editUserDisplayName.trim();
                                    }
                                    if (editUserResetPassword.trim().length >= 12) {
                                      patch.newPassword = editUserResetPassword.trim();
                                    }
                                    if (!patch.displayName && !patch.newPassword) return;
                                    void (async () => {
                                      const ok = await onUpdateUser(u.id, patch);
                                      if (ok !== false) {
                                        setEditingUserRowId(null);
                                        setEditUserResetPassword('');
                                      }
                                    })();
                                  }}
                                >
                                  <label>
                                    Cập nhật tên hiển thị
                                    <input
                                      maxLength={80}
                                      value={editUserDisplayName}
                                      onChange={e => setEditUserDisplayName(e.target.value)}
                                      placeholder="Nhập họ tên hiển thị…"
                                    />
                                  </label>
                                  <label>
                                    Đặt lại mật khẩu mới trực tiếp (bỏ trống nếu giữ nguyên)
                                    <input
                                      type="password"
                                      minLength={12}
                                      value={editUserResetPassword}
                                      onChange={e => setEditUserResetPassword(e.target.value)}
                                      placeholder="Mật khẩu mới từ 12 ký tự, chữ & số"
                                    />
                                  </label>
                                  <div className="actions no-margin">
                                    <button
                                      type="submit"
                                      disabled={
                                        busy ||
                                        (!editUserDisplayName.trim() &&
                                          editUserResetPassword.trim().length < 12)
                                      }
                                      title={
                                        !editUserDisplayName.trim() &&
                                        editUserResetPassword.trim().length < 12
                                          ? 'Nhập họ tên hiển thị hoặc mật khẩu mới từ 12 ký tự để lưu'
                                          : undefined
                                      }
                                    >
                                      Lưu cập nhật tài khoản
                                    </button>
                                  </div>
                                </form>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filteredAdminUsers.length > usersEffectivePageSize && (
                <TablePagination
                  infoText={`Trang ${safeUsersPage + 1}/${usersTotalPages} · Hiển thị ${pagedAdminUsers.length}/${filteredAdminUsers.length} tài khoản`}
                  hasPrev={safeUsersPage > 0}
                  hasNext={safeUsersPage + 1 < usersTotalPages}
                  disabled={busy}
                  onPrev={() => setUsersPage(p => Math.max(0, p - 1))}
                  onNext={() => setUsersPage(p => Math.min(usersTotalPages - 1, p + 1))}
                  barTestId="admin.users.pagination"
                  infoTestId="admin.users.pagination.info"
                  prevTestId="admin.users.pagination.prev"
                  nextTestId="admin.users.pagination.next"
                />
              )}
            </>
          )}
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 6B — EMAIL LOGS (NHẬT KÝ GỬI EMAIL OTP)
         ===================================================================== */}
      {showEmailLogs && (
        <section
          className="panel"
          aria-label="Nhật ký gửi Email OTP"
          data-testid="admin.email-logs.section"
          id="admin-email-logs-section"
        >
          <div className="adult-toolbar">
            <div>
              <p className="eyebrow">NHẬT KÝ EMAIL GIAO DỊCH (LƯU TRỮ 90 NGÀY)</p>
              <h2>Nhật ký gửi Email OTP &amp; Thông báo Bảo mật</h2>
            </div>
            <div className="actions no-margin">
              <label className="lesson-select-inline">
                Lọc mục đích
                <select
                  name="emailPurposeFilter"
                  value={emailPurposeFilter}
                  onChange={e => {
                    setEmailPurposeFilter(e.target.value);
                    setEmailLogsPage(1);
                  }}
                >
                  <option value="ALL">Tất cả ({emailLogs.length})</option>
                  <option value="REGISTER_VERIFY">Xác thực đăng ký tài khoản</option>
                  <option value="LOGIN_2FA">Mã đăng nhập 2 lớp (2FA)</option>
                  <option value="PASSWORD_RESET">Khôi phục mật khẩu</option>
                  <option value="PASSWORD_CHANGED">Cảnh báo đổi mật khẩu</option>
                  <option value="NEW_DEVICE_LOGIN">Cảnh báo thiết bị đăng nhập mới</option>
                  <option value="EMAIL_CHANGE">Xác nhận đổi địa chỉ email</option>
                </select>
              </label>
              <button
                type="button"
                className="secondary"
                disabled={busy || filteredEmailLogs.length === 0}
                title={
                  filteredEmailLogs.length === 0
                    ? 'Chưa có bản ghi email nào khớp bộ lọc để xuất CSV'
                    : undefined
                }
                onClick={() =>
                  triggerUtf8CsvDownload(
                    'speakup-nhat-ky-email-da-che.csv',
                    buildMaskedEmailLogsCsv(filteredEmailLogs),
                  )
                }
                data-testid="admin.email-logs.export-csv"
              >
                Xuất bảng đối soát (CSV)
              </button>
            </div>
          </div>
          <p className="muted">
            Chỉ hiển thị địa chỉ email đã che một phần, không bao giờ lưu mã OTP hay nội dung thư vào nhật ký.
          </p>
          {filteredEmailLogs.length === 0 ? (
            <p className="muted">Chưa có bản ghi gửi email nào khớp bộ lọc.</p>
          ) : (
            <>
              <div className="admin-table-wrap">
                <table className="admin-table" data-testid="admin.email-logs.table">
                  <thead>
                    <tr>
                      <th>Thời gian tạo</th>
                      <th>Mục đích</th>
                      <th>Người nhận (đã che)</th>
                      <th>Trạng thái</th>
                      <th>Lần thử</th>
                      <th>Thời điểm gửi / Mã thông điệp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedEmailLogs.map(log => (
                      <tr
                        key={log.id}
                        data-testid={`admin.email-logs.row.${log.id}`}
                        data-purpose={log.purpose}
                      >
                        <td>{new Date(log.createdAt).toLocaleString('vi-VN')}</td>
                        <td>{formatEmailPurposeVi(log.purpose)}</td>
                        <td>
                          <code data-tech-code="true">{log.recipientMasked}</code>
                        </td>
                        <td>
                          <span
                            className={
                              log.status === 'SENT' ? 'badge badge-done' : 'badge badge-tech'
                            }
                          >
                            {formatEmailStatusVi(log.status)}
                          </span>
                          {log.errorCode ? (
                            <>
                              {' ('}
                              <code data-tech-code="true">{log.errorCode}</code>
                              {')'}
                            </>
                          ) : (
                            ''
                          )}
                        </td>
                        <td>#{log.attempt ?? 1}</td>
                        <td>
                          {log.sentAt ? new Date(log.sentAt).toLocaleString('vi-VN') : '—'}
                          {log.providerMessageId ? ` · ${log.providerMessageId.slice(0, 18)}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredEmailLogs.length > emailLogsEffectivePageSize && (
                <TablePagination
                  infoText={`Trang ${safeEmailLogsPage}/${emailLogsTotalPages} · Hiển thị ${pagedEmailLogs.length}/${filteredEmailLogs.length} bản ghi email`}
                  hasPrev={safeEmailLogsPage > 1}
                  hasNext={safeEmailLogsPage < emailLogsTotalPages}
                  disabled={busy}
                  onPrev={() => setEmailLogsPage(p => Math.max(1, p - 1))}
                  onNext={() => setEmailLogsPage(p => Math.min(emailLogsTotalPages, p + 1))}
                  barTestId="admin.email-logs.pagination"
                  infoTestId="admin.email-logs.pagination.info"
                  prevTestId="admin.email-logs.pagination.prev"
                  nextTestId="admin.email-logs.pagination.next"
                />
              )}
            </>
          )}
        </section>
      )}

      {/* =====================================================================
          PHÂN HỆ 6C — SYSTEM AUDIT EVENTS (NHẬT KÝ HỆ THỐNG BẤT BIẾN)
         ===================================================================== */}
      {showAudit && (
        <details
          className="panel"
          data-testid="admin.audit-events.section"
          id="admin-audit-section"
          open={userRole === 'AUDITOR' || activeSection === 'audit' || activeSection === 'ops'}
        >
          <summary>
            <strong>Nhật ký hệ thống bất biến ({auditEvents.length} sự kiện kiểm toán)</strong>
          </summary>

          <div className="studio-search-row section-top-gap">
            {auditEvents.length > 0 && (
              <input
                type="search"
                value={auditFilterQuery}
                onChange={e => {
                  setAuditFilterQuery(e.target.value);
                  setAuditPage(0);
                }}
                placeholder="Lọc nhanh hành động hoặc ghi chú kiểm toán…"
              />
            )}
            <button
              type="button"
              className="secondary"
              disabled={busy || filteredAuditEvents.length === 0}
              title={
                filteredAuditEvents.length === 0
                  ? 'Chưa có sự kiện kiểm toán nào để xuất bảng CSV'
                  : undefined
              }
              onClick={() =>
                triggerUtf8CsvDownload(
                  'speakup-nhat-ky-kiem-toan-da-che.csv',
                  buildMaskedAuditEventsCsv(filteredAuditEvents),
                )
              }
              data-testid="admin.audit-events.export-csv"
            >
              Xuất nhật ký kiểm toán (CSV)
            </button>
          </div>

          {filteredAuditEvents.length === 0 ? (
            <p className="muted section-top-gap" data-testid="admin.audit-events.empty">
              Chưa ghi nhận sự kiện kiểm toán hệ thống nào.
            </p>
          ) : (
            <>
              <div className="admin-table-wrap section-top-gap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Hành động</th>
                      <th>Đối tượng</th>
                      <th>Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAuditEvents.map(ev => (
                      <tr key={ev.id}>
                        <td>{new Date(ev.createdAt).toLocaleString('vi-VN')}</td>
                        <td>
                          <strong>{formatAuditActionVi(ev.action)}</strong>
                        </td>
                        <td>{formatAuditTargetVi(ev.targetType)}</td>
                        <td>{ev.reason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredAuditEvents.length > auditEffectivePageSize && (
                <TablePagination
                  infoText={`Trang ${safeAuditPage + 1}/${auditTotalPages} · Hiển thị ${pagedAuditEvents.length}/${filteredAuditEvents.length} sự kiện`}
                  hasPrev={safeAuditPage > 0}
                  hasNext={safeAuditPage + 1 < auditTotalPages}
                  disabled={busy}
                  onPrev={() => setAuditPage(p => Math.max(0, p - 1))}
                  onNext={() => setAuditPage(p => Math.min(auditTotalPages - 1, p + 1))}
                  barTestId="admin.audit.pagination"
                />
              )}
            </>
          )}
        </details>
      )}
    </div>
  );
}
