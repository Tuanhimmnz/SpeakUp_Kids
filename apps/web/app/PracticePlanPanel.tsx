'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  PracticePlanInput,
  PracticePlanResponse,
  RecommendationResponse,
  matchesCanonicalPhonemeGroup10,
  matchesPhonologicalPairGroup,
  normalizeVietnameseText,
  type ContentUnitType,
  type ExerciseSnapshot,
  type PhonemeContrastGroup10Type,
  type PhonologicalPairGroup,
} from '@speakup/contracts';
import type { z } from 'zod';
import { shouldHideTargetTextInChildMode } from './components/ui-kit';
import {
  CONTENT_UNIT_LABELS,
  matchesVietnameseVoiceSearch,
} from './_ui/vietnamese-voice-catalog';

export type PlanPairFilterGroupKey = Exclude<PhonologicalPairGroup, 'other'> | PhonemeContrastGroup10Type;

export const PLAN_PAIR_FILTER_OPTIONS: ReadonlyArray<
  readonly ['ALL' | PlanPairFilterGroupKey, string]
> = [
  ['ALL', 'Tất cả cặp âm'],
  ['l/n', 'l / n'],
  ['tr/ch', 'tr / ch'],
  ['s/x', 's / x'],
  ['r/d/gi', 'r / d / gi'],
  ['ng/ngh', 'ng / ngh'],
  ['c/k/q', 'c / k / q'],
  ['hỏi/ngã', 'Hỏi / Ngã'],
  ['n/ng', '-n / -ng'],
  ['t/c', '-t / -c'],
  ['m/p', '-m / -p'],
];

export const CANONICAL_PAIR_GROUPS = new Set<PlanPairFilterGroupKey>([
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
]);

const PLAN_GROUP_ALIAS_MAP: Readonly<Record<string, PlanPairFilterGroupKey>> = {
  'l/n': 'l/n',
  'n/l': 'l/n',
  'tr/ch': 'tr/ch',
  'ch/tr': 'tr/ch',
  's/x': 's/x',
  'x/s': 's/x',
  'r/d/gi': 'r/d/gi',
  'd/gi/r': 'r/d/gi',
  'ng/ngh': 'ng/ngh',
  'ngh/ng': 'ng/ngh',
  'c/k/q': 'c/k/q',
  'hỏi/ngã': 'hỏi/ngã',
  'ngã/hỏi': 'hỏi/ngã',
  'hoi/nga': 'hỏi/ngã',
  'nga/hoi': 'hỏi/ngã',
  'n/ng': 'n/ng',
  'ng/n': 'n/ng',
  't/c': 't/c',
  'c/t': 't/c',
  'm/p': 'm/p',
  'p/m': 'm/p',
};

export function normalizePlanPairGroupKey(
  rawPair: string | null | undefined,
): PlanPairFilterGroupKey | null {
  if (!rawPair) return null;
  const cleaned = normalizeVietnameseText(rawPair)
    .toLocaleLowerCase('vi-VN')
    .trim()
    .replace(/_/g, '/')
    .replace(/\s*\/\s*/g, '/')
    .replace(/^-/g, '')
    .replace(/\/-/g, '/');
  return PLAN_GROUP_ALIAS_MAP[cleaned] ?? null;
}

export function formatFocusPhonemeBadge(pair: PlanPairFilterGroupKey | PhonologicalPairGroup | string): string {
  const norm = normalizePlanPairGroupKey(pair) ?? pair;
  if (norm === 'hỏi/ngã') return 'Đúng mục tiêu Hỏi / Ngã';
  if (norm === 'n/ng') return 'Đúng mục tiêu -N / -NG';
  if (norm === 't/c') return 'Đúng mục tiêu -T / -C';
  if (norm === 'm/p') return 'Đúng mục tiêu -M / -P';
  return `Đúng mục tiêu ${String(norm).toUpperCase().replace(/\//g, ' / ')}`;
}

export function matchesPlanPairGroup(
  targetText: string,
  group: PlanPairFilterGroupKey,
  explicitPair?: string | null,
): boolean {
  if (!explicitPair && group !== 'n/ng' && group !== 't/c' && group !== 'm/p') {
    return matchesPhonologicalPairGroup(targetText, group);
  }
  return matchesCanonicalPhonemeGroup10(targetText, group, explicitPair);
}

export function matchChildFocusPhonemePair(
  targetText: string,
  focusPhonemePairs?: readonly string[] | null,
  explicitPair?: string | null,
): PlanPairFilterGroupKey | null {
  if (!focusPhonemePairs || focusPhonemePairs.length === 0) return null;
  for (const rawPair of focusPhonemePairs) {
    const normalized = normalizePlanPairGroupKey(rawPair);
    if (
      normalized &&
      CANONICAL_PAIR_GROUPS.has(normalized) &&
      matchesPlanPairGroup(targetText, normalized, explicitPair)
    ) {
      return normalized;
    }
  }
  return null;
}

const PLAN_TITLE_CLASSIFIERS = new Set([
  'con',
  'cái',
  'quả',
  'trái',
  'chiếc',
  'bông',
  'ngôi',
  'chú',
  'củ',
  'đôi',
  'hạt',
  'cây',
  'bức',
  'tấm',
  'viên',
]);

export function childSafePlanExerciseTitle(exercise: ExerciseSnapshot, index: number): string {
  if (!shouldHideTargetTextInChildMode(exercise.interactionMode)) {
    return exercise.title;
  }
  const normalizedTitle = normalizeVietnameseText(exercise.title).toLocaleLowerCase('vi-VN');
  const titleWords = new Set(
    normalizedTitle
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter(Boolean),
  );
  const candidates = [exercise.targetText, ...(exercise.acceptedAnswers ?? [])]
    .map(entry => normalizeVietnameseText(entry).toLocaleLowerCase('vi-VN'))
    .filter(entry => entry.length > 0);
  for (const answer of candidates) {
    if (normalizedTitle.includes(answer)) {
      return `Hình đố vui #${index + 1}`;
    }
    const contentTokens = answer
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter(tok => tok.length >= 1 && !PLAN_TITLE_CLASSIFIERS.has(tok));
    if (contentTokens.some(tok => titleWords.has(tok))) {
      return `Hình đố vui #${index + 1}`;
    }
  }
  return exercise.title;
}

import { resolveApiBaseUrl } from './_ui/api-url';

const apiUrl = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
const errors: Record<string, string> = {
  PLAN_CONFLICT: 'Kế hoạch vừa có bản cập nhật mới. Hãy tải lại trước khi lưu để không ghi đè.',
  EXERCISE_UNAVAILABLE: 'Có bài không còn được duyệt, thiếu nội dung hoặc không phù hợp nhóm tuổi. Hãy tải lại.',
  CONSENT_REQUIRED: 'Quyền đồng ý đã thay đổi. Hãy mở lại hồ sơ.',
  NOT_FOUND: 'Không còn quyền truy cập hồ sơ. Hãy tải lại danh sách.',
};

export function PracticePlanPanel({
  token,
  childId,
  focusPhonemePairs,
  initialSuggestions,
  initialPlan,
  onChoose,
  disabled = false,
  compact = false,
  childMode = false,
}: {
  token: string;
  childId: string;
  focusPhonemePairs?: readonly string[] | null;
  initialSuggestions?: z.infer<typeof RecommendationResponse> | null;
  initialPlan?: z.infer<typeof PracticePlanResponse> | null;
  onChoose?: (exercise: ExerciseSnapshot) => void;
  disabled?: boolean;
  compact?: boolean;
  childMode?: boolean;
}) {
  const [suggestions, setSuggestions] = useState<z.infer<typeof RecommendationResponse> | null>(
    initialSuggestions ?? null,
  );
  const [plan, setPlan] = useState<z.infer<typeof PracticePlanResponse> | null>(
    initialPlan ?? null,
  );
  const [selected, setSelected] = useState<string[]>(
    () => initialPlan?.revisions.at(-1)?.exerciseIds ?? [],
  );
  const [pinned, setPinned] = useState(
    () => initialPlan?.revisions.at(-1)?.pinnedExerciseId ?? '',
  );
  const [targetSessionsPerWeek, setTargetSessionsPerWeek] = useState(() => {
    const target = initialPlan?.revisions.at(-1)?.targetSessionsPerWeek;
    return target ? String(target) : '';
  });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(() => !(initialSuggestions || initialPlan));
  const [error, setError] = useState('');
  const [reloadRequired, setReloadRequired] = useState(false);
  const [showAllChildItems, setShowAllChildItems] = useState(false);
  const [showAllChoices, setShowAllChoices] = useState(false);
  const [choiceSearch, setChoiceSearch] = useState('');
  const [choiceUnit, setChoiceUnit] = useState<'ALL' | ContentUnitType>('ALL');
  const [choicePair, setChoicePair] = useState<'ALL' | PlanPairFilterGroupKey>('ALL');
  const [choiceSelectedOnly, setChoiceSelectedOnly] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');
  const baseFieldId = useId();
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const hasUnsavedDraftRef = useRef(false);
  const latest = plan?.revisions.at(-1);

  async function call(path: string, signal: AbortSignal, method = 'GET', body?: unknown) {
    const timeoutController = new AbortController();
    const onParentAbort = () => timeoutController.abort();
    if (signal.aborted) {
      timeoutController.abort();
    } else {
      signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timeoutId = setTimeout(() => timeoutController.abort(), 15000);
    try {
      const response = await fetch(apiUrl + path, {
        method,
        cache: 'no-store',
        signal: timeoutController.signal,
        headers: {
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.code ?? 'NETWORK_ERROR');
      return data;
    } finally {
      clearTimeout(timeoutId);
      signal.removeEventListener('abort', onParentAbort);
    }
  }

  async function load(preserveDraft = false): Promise<boolean> {
    if (!token || !childId) {
      setBusy(false);
      return false;
    }
    const current = ++generation.current;
    pending.current?.abort();
    const controller = new AbortController(); pending.current = controller;
    setBusy(true); setError('');
    if (!preserveDraft) {
      hasUnsavedDraftRef.current = false;
      setSuggestions(null); setPlan(null); setSelected([]); setPinned(''); setTargetSessionsPerWeek(''); setReason('');
    }
    try {
      const [rawSuggestions, rawPlan] = await Promise.all([call('/children/' + childId + '/recommendations', controller.signal), call('/children/' + childId + '/plan', controller.signal)]);
      if (current !== generation.current) return false;
      const result = RecommendationResponse.parse(rawSuggestions);
      const saved = PracticePlanResponse.parse(rawPlan);
      if (result.dataEpoch !== saved.dataEpoch || result.planRevision !== (saved.revisions.at(-1)?.revision ?? 0)) throw new Error('PLAN_CONFLICT');
      const latestRevision = saved.revisions.at(-1);
      setSuggestions(result); setPlan(saved);
      if (!preserveDraft || !hasUnsavedDraftRef.current) {
        setSelected(latestRevision?.exerciseIds ?? []);
        setPinned(latestRevision?.pinnedExerciseId ?? '');
        setTargetSessionsPerWeek(latestRevision?.targetSessionsPerWeek ? String(latestRevision.targetSessionsPerWeek) : '');
      }
      setReloadRequired(false);
      return true;
    } catch (cause) {
      if (current === generation.current) {
        setError(errors[cause instanceof Error ? cause.message : ''] ?? 'Chưa tải được gợi ý. Kiểm tra kết nối và thử lại.');
        setReloadRequired(true);
      }
      return false;
    }
    finally { if (current === generation.current) setBusy(false); }
  }

  useEffect(() => {
    setShowAllChildItems(false);
    setShowAllChoices(false);
    setChoiceSearch('');
    setChoiceUnit('ALL');
    setChoicePair('ALL');
    setChoiceSelectedOnly(false);
    setSaveStatus('');
    if (token && childId) {
      void load(false);
    } else if (!initialSuggestions && !initialPlan) {
      setBusy(false);
    }
    const visibility = () => {
      if (document.hidden) {
        generation.current++;
        pending.current?.abort();
        setBusy(false);
      } else if (!hasUnsavedDraftRef.current && token && childId) {
        void load(true);
      }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => { generation.current++; pending.current?.abort(); document.removeEventListener('visibilitychange', visibility); };
  }, [token, childId]);

  async function save() {
    if (!plan || busy || reloadRequired) return;
    const parsedSchedule = targetSessionsPerWeek.trim() ? Number(targetSessionsPerWeek) : null;
    const input = PracticePlanInput.safeParse({ dataEpoch: plan.dataEpoch, exerciseIds: selected, pinnedExerciseId: pinned || null, targetSessionsPerWeek: parsedSchedule, reason });
    if (!input.success) { setError('Chọn 1–12 bài, ghim trong danh sách, lịch 1–21 phiên/tuần (nếu nhập) và lý do 10–500 ký tự.'); return; }
    const targetRevision = (latest?.revision ?? 0) + 1;
    const current = ++generation.current;
    pending.current?.abort(); const controller = new AbortController(); pending.current = controller;
    setBusy(true); setError(''); setSaveStatus('');
    try {
      await call('/children/' + childId + '/plan/revisions/' + targetRevision, controller.signal, 'PUT', input.data);
      if (current === generation.current) {
        hasUnsavedDraftRef.current = false;
        const loaded = await load(false);
        if (loaded) {
          setSaveStatus(`Đã lưu kế hoạch (lần cập nhật #${targetRevision}).`);
        }
      }
    } catch (cause) {
      if (current !== generation.current) return;
      const code = cause instanceof Error ? cause.message : '';
      setError(errors[code] ?? 'Chưa xác nhận đã lưu. Hãy thử lưu lại hoặc tải lại danh sách để kiểm tra.');
      if (['PLAN_CONFLICT', 'EXERCISE_UNAVAILABLE', 'CONSENT_REQUIRED', 'NOT_FOUND'].includes(code)) { hasUnsavedDraftRef.current = false; setReloadRequired(true); setSuggestions(null); setPlan(null); setSelected([]); setPinned(''); setReason(''); }
      setBusy(false);
    }
  }

  const allChoices = suggestions?.availableExercises ?? [];
  const hasActiveChoiceFilter =
    choiceSearch.trim().length > 0 ||
    choiceUnit !== 'ALL' ||
    choicePair !== 'ALL' ||
    choiceSelectedOnly;
  const filteredChoices = allChoices.filter(exercise => {
    if (choiceSelectedOnly && !selected.includes(exercise.id)) return false;
    if (choiceUnit !== 'ALL' && exercise.contentUnit !== choiceUnit) return false;
    if (
      choicePair !== 'ALL' &&
      !matchesPlanPairGroup(exercise.targetText, choicePair, exercise.phonologicalPair)
    ) {
      return false;
    }
    if (
      choiceSearch.trim() &&
      !matchesVietnameseVoiceSearch(exercise, choiceSearch, {
        allowPictureNamingTarget: true,
      })
    ) {
      return false;
    }
    return true;
  });

  const sortedChoices = childMode
    ? filteredChoices
    : [...filteredChoices].sort((left, right) => {
        const leftMatch = matchChildFocusPhonemePair(
          left.targetText,
          focusPhonemePairs,
          left.phonologicalPair,
        );
        const rightMatch = matchChildFocusPhonemePair(
          right.targetText,
          focusPhonemePairs,
          right.phonologicalPair,
        );
        if (leftMatch && !rightMatch) return -1;
        if (!leftMatch && rightMatch) return 1;
        return 0;
      });

  const sortedSuggestionItems = suggestions
    ? childMode
      ? suggestions.items
      : [...suggestions.items].sort((left, right) => {
          const leftMatch = matchChildFocusPhonemePair(
            left.exercise.targetText,
            focusPhonemePairs,
            left.exercise.phonologicalPair,
          );
          const rightMatch = matchChildFocusPhonemePair(
            right.exercise.targetText,
            focusPhonemePairs,
            right.exercise.phonologicalPair,
          );
          if (leftMatch && !rightMatch) return -1;
          if (!leftMatch && rightMatch) return 1;
          return 0;
        })
    : [];

  const initialSuggestionCap = childMode ? 4 : 3;
  const visibleItems =
    suggestions && !showAllChildItems
      ? sortedSuggestionItems.slice(0, initialSuggestionCap)
      : sortedSuggestionItems;
  const visibleChoices =
    hasActiveChoiceFilter || showAllChoices ? sortedChoices : sortedChoices.slice(0, 4);
  const canSubmitPlan =
    !busy &&
    !reloadRequired &&
    selected.length > 0 &&
    selected.length <= 12 &&
    reason.trim().length >= 10 &&
    (latest?.revision ?? 0) < 100;
  const suggestionsGridId = `${baseFieldId}-suggestions`;
  const choicesGridId = `${baseFieldId}-choices`;
  const reasonHintId = `${baseFieldId}-reason-hint`;
  const reasonInvalid = reason.trim().length > 0 && reason.trim().length < 10;

  return <section className={compact ? 'panel practice-plan practice-plan-compact' : 'panel practice-plan'} data-child-mode={childMode ? 'true' : undefined} aria-label="Kế hoạch và gợi ý bài">
    <div className="adult-toolbar"><div><p className="eyebrow">BƯỚC NHỎ TIẾP THEO</p><h2>Gợi ý bài luyện</h2></div><button type="button" className="secondary" disabled={busy} onClick={() => { setSaveStatus(''); void load(false); }}>Tải lại gợi ý</button></div>
    {!compact && <p className="muted">Dựa trên 14 ngày gần nhất và phiên bản bài hiện tại. Trục trặc thu âm và lượt chờ người lớn nghe lại được tách riêng, không chê bai hay gây áp lực cho bé. Chỉ ghi nhận quan sát luyện tập, không đánh giá chuyên môn hay độ chuẩn phát âm.</p>}
    {busy && <div className="empty-state-box" role="status"><p className="muted no-margin">Đang xác nhận kế hoạch với máy chủ…</p></div>}
    {saveStatus && !busy && <p role="status" className="muted" data-testid="plan.save-status">{saveStatus}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {suggestions && <>
      {!childMode && <p className="muted">Gợi ý bài tập theo lịch sử luyện nói (lần cập nhật #{suggestions.planRevision}) · tham khảo tại nhà.</p>}
      {suggestions.items.length === 0 && <div className="empty-state-box"><p className="muted no-margin">Chưa có bài đã duyệt, đủ nội dung và phù hợp nhóm tuổi.</p></div>}
      <div id={suggestionsGridId} className="practice-plan-suggestions-grid">
        {visibleItems.map((item, idx) => {
          const displayTitle = childMode
            ? childSafePlanExerciseTitle(item.exercise, idx)
            : item.exercise.title;
          const matchedPair = !childMode
            ? matchChildFocusPhonemePair(
                item.exercise.targetText,
                focusPhonemePairs,
                item.exercise.phonologicalPair,
              )
            : null;
          return (
            <article className="adult-history-row" key={item.exercise.id}>
              <div>
                <strong>{item.rank}. {displayTitle}</strong>
                {matchedPair && (
                  <span className="badge badge-done plan-focus-pair-badge" data-testid="plan.focus-pair-badge">
                    {formatFocusPhonemeBadge(matchedPair)}
                  </span>
                )}
                {childMode ? (
                  <p>Gợi ý nhẹ nhàng cho lượt nói tiếp theo cùng Chim Chích.</p>
                ) : (
                  <>
                    <p>{item.reason}</p>
                    <small>{item.matchedObservations} / {item.eligibleObservations} quan sát khớp nội dung</small>
                  </>
                )}
              </div>
              {onChoose && (
                <button type="button" className="secondary" disabled={busy || disabled} onClick={() => onChoose(item.exercise)}>
                  Chọn bài: {displayTitle}
                </button>
              )}
            </article>
          );
        })}
      </div>
      {suggestions.items.length > initialSuggestionCap && (
        <div className="actions center-actions mt-10">
          <button
            type="button"
            className="secondary plan-expand-btn"
            aria-expanded={showAllChildItems}
            aria-controls={suggestionsGridId}
            onClick={() => setShowAllChildItems(prev => !prev)}
          >
            {showAllChildItems
              ? 'Thu gọn danh sách'
              : `Xem thêm bài gợi ý (${suggestions.items.length - initialSuggestionCap})`}
          </button>
        </div>
      )}
    </>}
    {!childMode && plan && suggestions && <details><summary>Chỉnh kế hoạch và ghim bài · lần cập nhật #{latest?.revision ?? 0}</summary>
      <p>Chọn theo thứ tự muốn luyện (tối đa 12). Người giám hộ hoặc chuyên viên được phân công có thể thay đổi, luôn lưu tác giả và lý do.</p>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset disabled={busy || reloadRequired}>
          <legend>Bài trong kế hoạch ({selected.length}/12 bài đã chọn)</legend>
          {allChoices.length > 4 && (
            <div className="studio-search-row mt-8" data-testid="plan.choices.filter-bar">
              <input
                id={`${baseFieldId}-choice-search`}
                type="search"
                value={choiceSearch}
                onChange={event => setChoiceSearch(event.target.value)}
                placeholder="Tìm từ, chủ đề…"
                aria-label="Tìm bài trong kho"
                data-testid="plan.choices.search"
              />
              <select
                className="compact-select"
                value={choiceUnit}
                onChange={event => setChoiceUnit(event.target.value as 'ALL' | ContentUnitType)}
                aria-label="Lọc theo đơn vị bài"
                data-testid="plan.choices.unit"
              >
                <option value="ALL">Mọi đơn vị</option>
                <option value="WORD">{CONTENT_UNIT_LABELS.WORD}</option>
                <option value="PHRASE">{CONTENT_UNIT_LABELS.PHRASE}</option>
                <option value="SENTENCE">{CONTENT_UNIT_LABELS.SENTENCE}</option>
              </select>
              <select
                className="compact-select"
                value={choicePair}
                onChange={event =>
                  setChoicePair(event.target.value as 'ALL' | PlanPairFilterGroupKey)
                }
                aria-label="Lọc theo cặp âm"
                data-testid="plan.choices.pair"
              >
                {PLAN_PAIR_FILTER_OPTIONS.map(([pairKey, pairLabel]) => (
                  <option key={pairKey} value={pairKey}>
                    {pairLabel}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={choiceSelectedOnly ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'}
                aria-pressed={choiceSelectedOnly}
                onClick={() => setChoiceSelectedOnly(prev => !prev)}
                data-testid="plan.choices.selected-only"
              >
                Đã chọn ({selected.length})
              </button>
              {hasActiveChoiceFilter && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setChoiceSearch('');
                    setChoiceUnit('ALL');
                    setChoicePair('ALL');
                    setChoiceSelectedOnly(false);
                  }}
                  data-testid="plan.choices.reset"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          )}
          {allChoices.length > 4 && (
            <p className="muted mt-8" data-testid="plan.choices.summary">
              Đang hiện {visibleChoices.length}/{allChoices.length} bài trong kho
              {selected.length >= 12 ? ' · Đã đạt tối đa 12 bài; bỏ chọn bớt trước khi thêm.' : ''}
            </p>
          )}
          {visibleChoices.length === 0 ? (
            <p className="muted mt-8" data-testid="plan.choices.empty">
              Không có bài nào khớp bộ lọc hiện tại.
            </p>
          ) : (
            <div id={choicesGridId} className="plan-choices-grid">
              {visibleChoices.map(exercise => {
                const isChecked = selected.includes(exercise.id);
                const matchedPair = matchChildFocusPhonemePair(
                  exercise.targetText,
                  focusPhonemePairs,
                  exercise.phonologicalPair,
                );
                return (
                  <label
                    className={matchedPair ? 'plan-choice plan-choice-focus' : 'plan-choice'}
                    key={exercise.id}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={busy || reloadRequired || (!isChecked && selected.length >= 12)}
                      onChange={event => {
                        hasUnsavedDraftRef.current = true;
                        const checked = event.target.checked;
                        setSelected(values =>
                          checked
                            ? values.length < 12 && !values.includes(exercise.id)
                              ? [...values, exercise.id]
                              : values
                            : values.filter(id => id !== exercise.id),
                        );
                        if (!checked && pinned === exercise.id) setPinned('');
                      }}
                    />
                    <span>
                      {exercise.title}
                      {isChecked ? ' · thứ tự ' + (selected.indexOf(exercise.id) + 1) : ''}
                      {matchedPair && (
                        <span className="badge badge-done plan-focus-pair-badge">
                          {formatFocusPhonemeBadge(matchedPair)}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
          {!hasActiveChoiceFilter && filteredChoices.length > 4 && (
            <div className="actions center-actions mt-10">
              <button
                type="button"
                className="secondary plan-expand-btn"
                aria-expanded={showAllChoices}
                aria-controls={choicesGridId}
                onClick={() => setShowAllChoices(prev => !prev)}
              >
                {showAllChoices
                  ? 'Thu gọn kho bài tập'
                  : `Xem thêm bài trong kho (${filteredChoices.length - 4})`}
              </button>
            </div>
          )}
        </fieldset>
        {selected.some(id => !suggestions.availableExercises.some(exercise => exercise.id === id)) && (
          <p role="alert" className="error">
            Kế hoạch có bài không còn khả dụng.{' '}
            <button
              type="button"
              className="secondary"
              onClick={() => {
                hasUnsavedDraftRef.current = true;
                setSelected(values =>
                  values.filter(id =>
                    suggestions.availableExercises.some(exercise => exercise.id === id)
                  )
                );
                if (!suggestions.availableExercises.some(exercise => exercise.id === pinned))
                  setPinned('');
              }}
            >
              Bỏ bài không khả dụng khỏi bản sửa
            </button>
          </p>
        )}
        <div className="field-row-split">
          <label htmlFor={`${baseFieldId}-pinned`}>
            Bài ghim ưu tiên
            <select id={`${baseFieldId}-pinned`} value={pinned} disabled={busy || reloadRequired} onChange={event => { hasUnsavedDraftRef.current = true; setPinned(event.target.value); }}>
              <option value="">Không ghim</option>
              {selected.map(id => (
                <option key={id} value={id}>
                  {suggestions.availableExercises.find(exercise => exercise.id === id)?.title ??
                    'Bài không còn khả dụng'}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={`${baseFieldId}-schedule`}>
            Mục tiêu số phiên mỗi tuần (1–21, để trống nếu không đặt lịch)
            <input
              id={`${baseFieldId}-schedule`}
              type="number"
              min={1}
              max={21}
              placeholder="Ví dụ: 4"
              value={targetSessionsPerWeek}
              disabled={busy || reloadRequired}
              onChange={event => { hasUnsavedDraftRef.current = true; setTargetSessionsPerWeek(event.target.value); }}
            />
          </label>
        </div>
        <label htmlFor={`${baseFieldId}-reason`}>
          <span className="field-label-head">
            <span>Lý do đổi kế hoạch (không nhập thông tin nhạy cảm)</span>
            <small id={reasonHintId} className={reasonInvalid ? 'field-hint invalid' : 'field-hint'}>
              {reason.trim().length}/500 ký tự (tối thiểu 10)
            </small>
          </span>
          <textarea
            id={`${baseFieldId}-reason`}
            value={reason}
            onChange={event => { hasUnsavedDraftRef.current = true; setReason(event.target.value); }}
            onKeyDown={event => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && canSubmitPlan) {
                event.preventDefault();
                void save();
              }
            }}
            minLength={10}
            maxLength={500}
            required
            disabled={busy || reloadRequired}
            aria-invalid={reasonInvalid}
            aria-describedby={reasonHintId}
            placeholder="Mô tả ngắn gọn lý do điều chỉnh danh sách bài tập cho bé (tối thiểu 10 ký tự)…"
          />
        </label>
        <button
          type="submit"
          disabled={!canSubmitPlan}
        >
          {busy ? 'Đang lưu kế hoạch…' : `Lưu kế hoạch (lần cập nhật #${(latest?.revision ?? 0) + 1})`}
        </button>
      </form>
      {plan.revisions.length > 0 && <details><summary>Lịch sử thay đổi kế hoạch</summary>{[...plan.revisions].reverse().map(entry => <article key={entry.revision}><strong>Lần cập nhật #{entry.revision}{entry.targetSessionsPerWeek ? ' · ' + entry.targetSessionsPerWeek + ' phiên/tuần' : ''}</strong><p>{entry.reason}</p><small>{new Date(entry.createdAt).toLocaleString('vi-VN')} · người lớn đồng hành</small></article>)}</details>}
    </details>}
  </section>;
}
