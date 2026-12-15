import {
  formatVietnameseG2pUnitDisplay,
  type GameModeValue,
  type GameTurnPhase,
  type GameTypeValue,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';

export function describeParentPitchLabelVi(pitchHz: number): string {
  if (!Number.isFinite(pitchHz) || pitchHz <= 0) return 'Cao độ giọng bé: Đang lắng nghe';
  if (pitchHz >= 290) return 'Cao độ giọng bé: Thanh sáng rõ';
  if (pitchHz >= 190) return 'Cao độ giọng bé: Ấm vừa phải';
  return 'Cao độ giọng bé: Trầm êm';
}

export function describeParentContrastLabelVi(contrastMargin: number): string {
  if (!Number.isFinite(contrastMargin)) return 'Độ tách biệt âm đích: Đang đối chiếu';
  if (contrastMargin >= 0.5) return 'Độ tách biệt âm đích: Rõ ràng, tách bạch tốt';
  if (contrastMargin >= 0) return 'Độ tách biệt âm đích: Khá gần âm mẫu';
  return 'Độ tách biệt âm đích: Còn nghiêng về từ đối âm';
}

export interface ChildThreePartRetryHints {
  readonly initialOk: boolean;
  readonly initialCue: string;
  readonly rimeOk: boolean;
  readonly rimeCue: string;
  readonly toneOk: boolean;
  readonly toneCue: string;
}

export function buildChildThreePartRetryHints(
  response: GameVoiceTurnResponseType,
): ChildThreePartRetryHints {
  const pronSyls = response.pronunciationScore?.syllables ?? [];
  const syls = response.syllables ?? [];
  const hasPronSyls = pronSyls.length > 0;
  const hasSyls = syls.length > 0;

  const badPronIni = hasPronSyls ? pronSyls.find(s => !s.initial.ok) : undefined;
  const badPronRime = hasPronSyls ? pronSyls.find(s => !s.rime.ok) : undefined;
  const badPronTone = hasPronSyls ? pronSyls.find(s => !s.tone.ok) : undefined;

  const initialOk = !(hasPronSyls
    ? Boolean(badPronIni)
    : hasSyls
      ? syls.some(s => s.status === 'INITIAL_SHIFT' || s.status === 'MISSED')
      : response.focusVerdict === 'FOIL_HEARD');
  const rimeOk = !(hasPronSyls
    ? Boolean(badPronRime)
    : hasSyls && syls.some(s => s.status === 'RHYME_NEAR' || s.status === 'MISSED'));
  const toneOk = !(hasPronSyls
    ? Boolean(badPronTone)
    : hasSyls && syls.some(s => s.status === 'TONE_SHIFT'));

  let initialCue = initialOk ? 'Rõ nét' : 'Chỉnh nhẹ môi lưỡi';
  if (!initialOk && badPronIni) {
    const iniLabel = formatVietnameseG2pUnitDisplay('initial', badPronIni.initial.expected, badPronIni.text);
    initialCue = iniLabel === 'âm mở' ? 'Mở âm đầu nhẹ nhàng' : iniLabel ? `Chỉnh nhẹ âm ${iniLabel}` : 'Chỉnh nhẹ môi lưỡi';
  }

  let rimeCue = rimeOk ? 'Khép gọn' : 'Giữ trọn cuối tiếng';
  if (!rimeOk && badPronRime) {
    const rimeLabel = formatVietnameseG2pUnitDisplay('rime', badPronRime.rime.expected, badPronRime.text);
    if (rimeLabel) rimeCue = `Giữ trọn vần ${rimeLabel}`;
  }

  let toneCue = toneOk ? 'Êm nhịp' : 'Lượn mềm theo mẫu';
  if (!toneOk && badPronTone) {
    const cleanTone = badPronTone.tone.expected.trim();
    if (cleanTone && cleanTone !== '∅') toneCue = `Lượn mềm thanh ${cleanTone}`;
  }

  return { initialOk, initialCue, rimeOk, rimeCue, toneOk, toneCue };
}

export type SpeechGameStageShortcutAction =
  | 'REPLAY_MODEL'
  | 'REPLAY_SLOW'
  | 'TOGGLE_PAUSE'
  | 'FINISH_VOICE_TURN'
  | 'SELECT_STORY_BRANCH_1'
  | 'SELECT_STORY_BRANCH_2';

export function isKeyboardEditableOrInteractiveTarget(
  target: EventTarget | null | undefined,
  options?: { readonly blockButtonsAndLinks?: boolean },
): boolean {
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  } | null;
  if (!el) return false;
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (
    el.isContentEditable ||
    el.getAttribute?.('contenteditable') === 'true' ||
    Boolean(el.closest?.('[contenteditable="true"], [contenteditable=""]'))
  ) {
    return true;
  }
  if (options?.blockButtonsAndLinks) {
    if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true;
    if (el.closest?.('button, a, summary, [role="button"]')) return true;
  }
  return false;
}

export function resolveSpeechGameStageShortcut(params: {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly repeat?: boolean;
  readonly defaultPrevented?: boolean;
  readonly target?: EventTarget | null;
  readonly activeGame: GameTypeValue;
  readonly mode: GameModeValue;
  readonly phase: GameTurnPhase;
  readonly voiceAnalyzing?: boolean;
  readonly slowModelPlaying?: boolean;
}): SpeechGameStageShortcutAction | null {
  if (params.ctrlKey || params.altKey || params.metaKey || params.repeat || params.defaultPrevented || params.phase === 'SESSION_COMPLETE') {
    return null;
  }
  if (isKeyboardEditableOrInteractiveTarget(params.target)) return null;
  const keyLower = params.key.length === 1 ? params.key.toLowerCase() : params.key;
  if (keyLower === 'p') return 'TOGGLE_PAUSE';
  if (params.phase === 'PAUSED') return null;
  if (keyLower === 'r') return params.activeGame === 'G1' && params.phase !== 'WAIT_SPEECH' ? null : 'REPLAY_MODEL';
  if (keyLower === 's') return params.phase === 'WAIT_SPEECH' && (!params.voiceAnalyzing || params.slowModelPlaying) ? 'REPLAY_SLOW' : null;
  if (params.key === ' ' || params.code === 'Space') {
    if (isKeyboardEditableOrInteractiveTarget(params.target, { blockButtonsAndLinks: true })) return null;
    return params.mode === 'VOICE_AI_LIVE' && params.phase === 'WAIT_SPEECH' && !params.voiceAnalyzing && !params.slowModelPlaying ? 'FINISH_VOICE_TURN' : null;
  }
  if (params.activeGame === 'G3' && (params.key === '1' || params.key === '2')) {
    return params.key === '1' ? 'SELECT_STORY_BRANCH_1' : 'SELECT_STORY_BRANCH_2';
  }
  return null;
}
