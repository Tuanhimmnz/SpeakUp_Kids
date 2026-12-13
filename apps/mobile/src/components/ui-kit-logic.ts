import {
  createParentGateChallenge,
  verifyParentGateAttempt,
  type ParentGateChallenge,
} from '@speakup/contracts';

export type MobileMascotState =
  | 'hello'
  | 'listening'
  | 'thinking'
  | 'happy'
  | 'ask-adult'
  | 'sleepy';

export const MASCOT_LABELS: Record<MobileMascotState, string> = {
  hello: 'Mình cùng nói nhé!',
  listening: 'Chích đang nghe…',
  thinking: 'Chích đang nghĩ một chút…',
  happy: 'Mình đã nghe được rồi!',
  'ask-adult': 'Người lớn xem giúp nhé',
  sleepy: 'Hôm nay mình luyện xong rồi, nghỉ ngơi nhé!',
};

export interface MobileStickerItem {
  id: string;
  title: string;
  description: string;
  unlockSessionCount: number;
}

export const STICKER_CATALOG: readonly MobileStickerItem[] = [
  { id: 'sticker-01', title: 'Chồi non đón nắng', description: 'Hoàn thành phiên luyện thứ 1', unlockSessionCount: 1 },
  { id: 'sticker-02', title: 'Chim Chích vẫy chào', description: 'Hoàn thành phiên luyện thứ 2', unlockSessionCount: 2 },
  { id: 'sticker-03', title: 'Mây trắng dạo chơi', description: 'Hoàn thành phiên luyện thứ 3', unlockSessionCount: 3 },
  { id: 'sticker-04', title: 'Sao nhỏ lấp lánh', description: 'Hoàn thành phiên luyện thứ 4', unlockSessionCount: 4 },
  { id: 'sticker-05', title: 'Cầu vồng sau mưa', description: 'Hoàn thành phiên luyện thứ 5', unlockSessionCount: 5 },
  { id: 'sticker-06', title: 'Chong chóng gió mát', description: 'Hoàn thành phiên luyện thứ 6', unlockSessionCount: 6 },
  { id: 'sticker-07', title: 'Mèo con sưởi nắng', description: 'Hoàn thành phiên luyện thứ 7', unlockSessionCount: 7 },
  { id: 'sticker-08', title: 'Hoa hướng dương tươi', description: 'Hoàn thành phiên luyện thứ 8', unlockSessionCount: 8 },
  { id: 'sticker-09', title: 'Thuyền giấy vượt sóng', description: 'Hoàn thành phiên luyện thứ 9', unlockSessionCount: 9 },
  { id: 'sticker-10', title: 'Trăng tròn dịu êm', description: 'Hoàn thành phiên luyện thứ 10', unlockSessionCount: 10 },
  { id: 'sticker-11', title: 'Khinh khí cầu bay', description: 'Hoàn thành phiên luyện thứ 11', unlockSessionCount: 11 },
  { id: 'sticker-12', title: 'Vườn cây rộn tiếng ca', description: 'Hoàn thành phiên luyện thứ 12', unlockSessionCount: 12 },
] as const;

export function computeUnlockedStickerIds(
  completedSessions = 0,
  unlockedStickerIds: readonly string[] = [],
): string[] {
  const unlockedSet = new Set(unlockedStickerIds);
  for (const item of STICKER_CATALOG) {
    if (completedSessions >= item.unlockSessionCount) {
      unlockedSet.add(item.id);
    }
  }
  return Array.from(unlockedSet);
}

/**
 * Child mode guard (`ui-spec.md` §4.4 & §5.3):
 * PICTURE_NAMING must never display the target answer text beneath the picture card.
 */
export function shouldHideTargetTextInChildMode(interactionMode: string): boolean {
  return interactionMode === 'PICTURE_NAMING';
}

export function shouldHideMobileExerciseTargetText(
  interactionMode: string,
  ageBand?: string,
  hasPromptImage?: boolean,
): boolean {
  if (interactionMode === 'PICTURE_NAMING') return true;
  if (interactionMode === 'CHOICE_SPEAK' && ageBand === '4-6' && Boolean(hasPromptImage)) {
    return true;
  }
  return false;
}

export function evaluatePasswordStrength(password: string) {
  const minLength12 = password.length >= 12;
  const hasLetterAndNumber = /[A-Za-zÀ-ỹ]/.test(password) && /\d/.test(password);
  const hasUpperOrSymbol = /[A-Z]/.test(password) || /[^A-Za-z0-9\s]/.test(password);
  const passed = [minLength12, hasLetterAndNumber, hasUpperOrSymbol].filter(Boolean).length;
  if (!minLength12 || passed <= 1) {
    return {
      level: 'weak' as const,
      label: 'Cần thêm ký tự (tối thiểu 12 ký tự)',
      minLength12,
      hasLetterAndNumber,
      hasUpperOrSymbol,
    };
  }
  if (passed === 2) {
    return {
      level: 'medium' as const,
      label: 'Trung bình',
      minLength12,
      hasLetterAndNumber,
      hasUpperOrSymbol,
    };
  }
  return {
    level: 'strong' as const,
    label: 'Mạnh',
    minLength12,
    hasLetterAndNumber,
    hasUpperOrSymbol,
  };
}

export const PARENT_GATE_HOLD_MS = 3000;

export function createMobileParentGateState(seed?: number): ParentGateChallenge {
  return createParentGateChallenge(seed);
}

export function evaluateMobileParentGateMath(
  challenge: ParentGateChallenge,
  rawInput: string,
  nowMs: number = Date.now(),
): ParentGateChallenge & { passed: boolean; isLocked: boolean } {
  const trimmed = rawInput.trim();
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return verifyParentGateAttempt(challenge, parsed, nowMs);
}

export function isParentGateHoldComplete(holdElapsedMs: number, isLocked: boolean): boolean {
  return !isLocked && Number.isFinite(holdElapsedMs) && holdElapsedMs >= PARENT_GATE_HOLD_MS;
}

export function getParentGateRemainingLockSec(
  challenge: Pick<ParentGateChallenge, 'lockedUntilMs'>,
  nowMs: number = Date.now(),
): number {
  if (!challenge.lockedUntilMs || challenge.lockedUntilMs <= nowMs) return 0;
  return Math.max(1, Math.ceil((challenge.lockedUntilMs - nowMs) / 1000));
}

export function evaluateMobileParentGateHoldAndMath(
  challenge: ParentGateChallenge,
  rawInput: string,
  holdElapsedMs: number,
  nowMs: number = Date.now(),
): {
  challenge: ParentGateChallenge;
  unlocked: boolean;
  isLocked: boolean;
  feedbackMessage: string;
} {
  if (getParentGateRemainingLockSec(challenge, nowMs) > 0) {
    return {
      challenge,
      unlocked: false,
      isLocked: true,
      feedbackMessage: 'Đã nhập chưa khớp 3 lần liên tiếp. Vui lòng đợi hết thời gian khóa.',
    };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      challenge,
      unlocked: false,
      isLocked: false,
      feedbackMessage: 'Vui lòng nhập kết quả phép tính bằng số trước khi nhấn giữ nút 3 giây.',
    };
  }
  if (!isParentGateHoldComplete(holdElapsedMs, false)) {
    return {
      challenge,
      unlocked: false,
      isLocked: false,
      feedbackMessage:
        'Cần nhập kết quả phép tính và nhấn giữ nút liên tục đủ 3 giây để xác nhận.',
    };
  }
  const evaluated = evaluateMobileParentGateMath(challenge, trimmed, nowMs);
  if (evaluated.passed) {
    return {
      challenge: evaluated,
      unlocked: true,
      isLocked: false,
      feedbackMessage: '',
    };
  }
  return {
    challenge: evaluated,
    unlocked: false,
    isLocked: evaluated.isLocked,
    feedbackMessage: evaluated.isLocked
      ? 'Đã nhập chưa khớp 3 lần liên tiếp. Vui lòng đợi hết thời gian khóa.'
      : `Kết quả chưa khớp (${evaluated.failedAttempts}/${evaluated.maxFailedAttempts}). Vui lòng kiểm tra lại phép tính rồi nhấn giữ đủ 3 giây.`,
  };
}
