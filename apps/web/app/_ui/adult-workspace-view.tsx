'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AdminChildDetail360Response,
  AdminChildSummary,
  AdminExerciseResponse,
  AdminOverviewResponse,
  type AiContentDraftResponse,
  AssignmentResponse,
  ChildResponse,
  type DialectModeType,
  type LearnerProfileType,
  ProgressReportResponse,
  ReviewDetailResponse,
  stripVietnameseDiacritics,
  UserResponse,
} from '@speakup/contracts';
import type { z } from 'zod';
import { OtpCodeInput, ParentGateModal, PasswordStrengthMeter } from '../components/ui-kit';
import {
  AppFooter,
  AppHeader,
  canRoleAccessChildren,
  getNavTabSectionId,
  isAdminConsoleRole,
  type ContentQueueFilters,
} from './app-shell';
import {
  PasswordField,
  computeOtpTtlSeconds,
  requestOtpCancel,
  requestOtpResend,
  resolveAuthOtpPurpose,
} from './auth-shared';
import { friendlyWorkspaceError } from './error-messages';
import { GuardianDashboard, type GuardianDashboardSection } from './guardian-dashboard';
import { PopIcon, type PopIconName } from './icons';
import {
  AdminConsole,
  pauseAndResetWorkspaceAudioElements,
  type AdminChildCreatePayload,
  type AdminChildDetail360Data,
  type AdminChildPlanPayload,
  type AdminChildSummaryItem,
  type AdminChildUpdatePayload,
  type AdminConsoleSection,
  type AdminExerciseSavePayload,
  type AdminOverviewData,
  type AdminUserCreatePayload,
  type AdminUserItem,
  type AdminUserUpdatePayload,
  type ContentQueueItem,
  type EmailLogItem,
  type OpsMetricsData,
  type SampleBatchSummary,
  type SystemAuditItem,
} from './admin-console';
import { resolveApiBaseUrl } from './api-url';
import {
  clearAppSession,
  getActiveChildId,
  getAppSession,
  setActiveChildId,
  setAdultGateVerified,
  setAppSession,
  subscribeMemorySession,
} from './session-store';

export type WorkspaceSectionViewMode =
  | 'overview'
  | 'security'
  | Exclude<GuardianDashboardSection, 'overview'>
  | Exclude<AdminConsoleSection, 'overview'>;

const VALID_WORKSPACE_MODES = new Set<string>([
  'overview',
  'security',
  'assigned',
  'report',
  'review',
  'plan',
  'games',
  'children',
  'accounts',
  'catalog',
  'editor',
  'content',
  'queue',
  'voice-lab',
  'ops',
  'email-logs',
  'audit',
]);

const AUDITOR_ALLOWED_TABS = new Set<WorkspaceSectionViewMode>([
  'overview',
  'security',
  'ops',
  'email-logs',
  'audit',
]);

const EDITOR_ALLOWED_TABS = new Set<WorkspaceSectionViewMode>([
  'overview',
  'security',
  'content',
  'queue',
  'catalog',
  'editor',
  'voice-lab',
]);

const ADMIN_ALLOWED_TABS = new Set<WorkspaceSectionViewMode>([
  'overview',
  'children',
  'accounts',
  'catalog',
  'editor',
  'content',
  'queue',
  'voice-lab',
  'ops',
  'email-logs',
  'audit',
  'security',
]);

const GUARDIAN_ALLOWED_TABS = new Set<WorkspaceSectionViewMode>([
  'overview',
  'security',
  'assigned',
  'report',
  'review',
  'plan',
  'games',
]);

const EXTRA_SECTION_DOM_IDS: Record<string, string> = {
  children: 'admin-children-section',
  catalog: 'admin-catalog-section',
  editor: 'admin-catalog-section',
  queue: 'admin-content-section',
  'voice-lab': 'admin-voice-lab-section',
  audit: 'admin-audit-section',
};

function normalizeWorkspaceTabMode(rawTab: string | null | undefined): WorkspaceSectionViewMode {
  if (!rawTab) return 'overview';
  return VALID_WORKSPACE_MODES.has(rawTab) ? (rawTab as WorkspaceSectionViewMode) : 'overview';
}

function resolveSafeWorkspaceTabForRole(
  rawTab: string | null | undefined,
  role?: string,
): WorkspaceSectionViewMode {
  if (!rawTab) return 'overview';
  const normalized = normalizeWorkspaceTabMode(rawTab);
  if (role === 'AUDITOR') {
    return AUDITOR_ALLOWED_TABS.has(normalized) ? normalized : 'ops';
  }
  if (role === 'CONTENT_EDITOR') {
    return EDITOR_ALLOWED_TABS.has(normalized) ? normalized : 'overview';
  }
  if (role === 'ADMIN') {
    return ADMIN_ALLOWED_TABS.has(normalized) ? normalized : 'overview';
  }
  if (canRoleAccessChildren(role)) {
    return GUARDIAN_ALLOWED_TABS.has(normalized) ? normalized : 'overview';
  }
  return normalized;
}

type User = z.infer<typeof UserResponse>;
type Child = z.infer<typeof ChildResponse>;
type Report = z.infer<typeof ProgressReportResponse>;
type Review = z.infer<typeof ReviewDetailResponse>;
type AdminExercise = z.infer<typeof AdminExerciseResponse>;

const apiUrl = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export function isDeleteAccountConfirmationValid(input: string): boolean {
  const normalized = input.trim().normalize('NFC').toUpperCase();
  return normalized === 'XÓA TÀI KHOẢN' || normalized === 'XOA TAI KHOAN';
}

export function isWorkspaceSessionAuthInvalidError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false;
  const status = (cause as { status?: unknown }).status;
  if (status === 401) return true;
  const code = cause instanceof Error ? cause.message : '';
  return (
    code === 'UNAUTHENTICATED' ||
    code === 'TOKEN_REVOKED' ||
    code === 'TOKEN_EXPIRED' ||
    code === 'SESSION_REVOKED' ||
    code === 'INVALID_TOKEN' ||
    code === 'ACCOUNT_LOCKED'
  );
}

export function AdultWorkspaceView({
  routeScope = 'all',
}: {
  routeScope?: 'all' | 'guardian' | 'specialist' | 'admin';
}) {
  const initialSession = getAppSession();
  const initialRole = initialSession.user?.role;
  const [adultGateVerified, setAdultGateVerifiedState] = useState<boolean>(() =>
    Boolean(
      initialSession.token &&
        (initialSession.adultGateVerified ||
          initialRole === 'ADMIN' ||
          initialRole === 'CONTENT_EDITOR'),
    ),
  );
  const [adultTheme, setAdultTheme] = useState<'adult-light' | 'adult-dark'>('adult-light');
  const [token, setToken] = useState(initialSession.token);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER_OTP' | 'FORGOT_PASSWORD'>('LOGIN');
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpRecipientMasked, setOtpRecipientMasked] = useState('');
  const [otpExpiresIn, setOtpExpiresIn] = useState(300);
  const [otpCooldown, setOtpCooldown] = useState(60);
  const [authNotice, setAuthNotice] = useState('');

  // Separate password-reset, password-change and email-change credentials (SP9-04)
  const [resetNewPasswordInput, setResetNewPasswordInput] = useState('');
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [securityNewPasswordInput, setSecurityNewPasswordInput] = useState('');
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailChangeCurrentPassword, setEmailChangeCurrentPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailChangeChallengeId, setEmailChangeChallengeId] = useState('');
  const [emailChangeCode, setEmailChangeCode] = useState('');
  const [emailChangeExpiresIn, setEmailChangeExpiresIn] = useState(300);
  const [emailChangeCooldown, setEmailChangeCooldown] = useState(60);

  // Primary PARENT 2-step permanent account deletion (SP9-14)
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [deleteAccountConfirmText, setDeleteAccountConfirmText] = useState('');

  // V30 Master Admin CMS 360° States
  const [adminOverview, setAdminOverview] = useState<AdminOverviewData | null>(null);
  const [adminChildren, setAdminChildren] = useState<AdminChildSummaryItem[]>([]);
  const [adminChildrenLoading, setAdminChildrenLoading] = useState(false);
  const [activeAdminChildFilters, setActiveAdminChildFilters] = useState<{
    search?: string;
    ageBand?: string;
    stage?: string;
    guardianId?: string;
  }>({});
  const [selectedChild360, setSelectedChild360] = useState<AdminChildDetail360Data | null>(null);
  const [selectedChild360Loading, setSelectedChild360Loading] = useState(false);
  const [adminAttemptAudioUrls, setAdminAttemptAudioUrls] = useState<Record<string, string>>({});
  const [adminAttemptAudioLoadingId, setAdminAttemptAudioLoadingId] = useState<string | null>(null);
  const adminAttemptAudioRegistryRef = useRef<string[]>([]);

  const [emailLogs, setEmailLogs] = useState<EmailLogItem[]>([]);
  const [contentQueue, setContentQueue] = useState<ContentQueueItem[]>([]);
  const [contentTotalCount, setContentTotalCount] = useState(0);
  const [contentNextCursor, setContentNextCursor] = useState<string | null>(null);
  const [contentCursorStack, setContentCursorStack] = useState<Array<string | null>>([null]);
  const [activeContentFilters, setActiveContentFilters] = useState<ContentQueueFilters>({});
  const [contentQueueLoading, setContentQueueLoading] = useState(false);
  const [contentQueueError, setContentQueueError] = useState('');
  const [sampleBatches, setSampleBatches] = useState<SampleBatchSummary[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserItem[]>([]);
  const [opsMetrics, setOpsMetrics] = useState<OpsMetricsData | null>(null);
  const [auditEvents, setAuditEvents] = useState<SystemAuditItem[]>([]);
  const [person, setPerson] = useState<User | null>(() => initialSession.user);
  const [children, setChildren] = useState<Child[]>([]);
  const [childId, setChildId] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [audioBlobUrl, setAudioBlobUrl] = useState('');
  const [audioLoading, setAudioLoading] = useState(false);
  const [adminExercises, setAdminExercises] = useState<AdminExercise[]>([]);
  const [assignments, setAssignments] = useState<z.infer<typeof AssignmentResponse>[]>([]);
  const [specialistId, setSpecialistId] = useState('');
  const [decision, setDecision] = useState('NEEDS_REVIEW');
  const [reason, setReason] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [timeZone, setTimeZone] = useState('Asia/Ho_Chi_Minh');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<
    | 'load-report'
    | 'reload-profiles'
    | 'update-assignment'
    | 'delete-child'
    | 'open-review'
    | 'save-review'
    | null
  >(null);
  const [error, setError] = useState('');
  const [activeNavId, setActiveNavId] = useState<string>('overview');
  const [workspaceViewMode, setWorkspaceViewMode] = useState<WorkspaceSectionViewMode>('overview');
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [cmdkQuery, setCmdkQuery] = useState('');
  const [cmdkAiBusy, setCmdkAiBusy] = useState(false);
  const [cmdkAiError, setCmdkAiError] = useState('');
  const [cmdkAiResult, setCmdkAiResult] = useState<{
    answer: string;
    isMedicalRefusal: boolean;
    isPromptInjection: boolean;
    citations: Array<{ docPath: string; section: string; title: string }>;
    metaLabel: string;
    aiBadge: string;
    disclaimer: string;
  } | null>(null);
  const cmdkAiGenRef = useRef(0);
  const pendingRequestedTabRef = useRef<string | null>(null);
  const generation = useRef(0);
  const contentQueueGeneration = useRef(0);
  const adminChildrenGenRef = useRef(0);
  const adminChild360GenRef = useRef(0);
  const audioGenRef = useRef(0);
  const audioAbortRef = useRef<AbortController | null>(null);
  const audioUrlRef = useRef('');
  const cmdkDialogRef = useRef<HTMLDivElement | null>(null);
  const cmdkInputRef = useRef<HTMLInputElement | null>(null);
  const cmdkLastFocusRef = useRef<HTMLElement | null>(null);
  const userToggledThemeRef = useRef(false);
  const reloadRef = useRef<() => void>(() => undefined);
  const personRoleRef = useRef<string | undefined>(initialSession.user?.role);
  const tokenRef = useRef<string>(initialSession.token);
  const mfaExpiresAtMsRef = useRef<number>(0);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    personRoleRef.current = person?.role;
  }, [person?.role]);

  function clearAdminAttemptAudioUrls() {
    for (const url of adminAttemptAudioRegistryRef.current) {
      URL.revokeObjectURL(url);
    }
    adminAttemptAudioRegistryRef.current = [];
    setAdminAttemptAudioUrls({});
    setAdminAttemptAudioLoadingId(null);
  }

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        pauseAndResetWorkspaceAudioElements(document);
        clearAudioUrl();
      }
    };
    const handlePageHide = () => {
      pauseAndResetWorkspaceAudioElements(
        typeof document !== 'undefined' ? document : null,
      );
      clearAudioUrl();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
      }
      generation.current += 1;
      contentQueueGeneration.current += 1;
      adminChildrenGenRef.current += 1;
      adminChild360GenRef.current += 1;
      cmdkAiGenRef.current += 1;
      pauseAndResetWorkspaceAudioElements(
        typeof document !== 'undefined' ? document : null,
      );
      clearAudioUrl();
      clearAdminAttemptAudioUrls();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    if (!userToggledThemeRef.current && mql.matches) {
      setAdultTheme('adult-dark');
    }
    const handleChange = (event: MediaQueryListEvent) => {
      if (!userToggledThemeRef.current) {
        setAdultTheme(event.matches ? 'adult-dark' : 'adult-light');
      }
    };
    mql.addEventListener?.('change', handleChange);
    return () => mql.removeEventListener?.('change', handleChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', adultTheme);
    return () => {
      document.documentElement.removeAttribute('data-theme');
    };
  }, [adultTheme]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const htmlEl = document.documentElement;
    const observer = new MutationObserver(() => {
      const attr = htmlEl.getAttribute('data-theme');
      if (attr === 'adult-dark' || attr === 'adult-light') {
        setAdultTheme(prev => (prev === attr ? prev : attr));
      }
    });
    observer.observe(htmlEl, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const resetCmdkAiState = () => {
    cmdkAiGenRef.current += 1;
    setCmdkAiBusy(false);
    setCmdkAiError('');
    setCmdkAiResult(null);
  };

  useEffect(() => {
    resetCmdkAiState();
    pauseAndResetWorkspaceAudioElements(
      typeof document !== 'undefined' ? document : null,
    );
    clearAudioUrl();
  }, [person?.role, workspaceViewMode]);

  useEffect(() => {
    if (!token || !cmdkOpen) return;
    const raf = requestAnimationFrame(() => {
      cmdkInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [cmdkOpen, token]);

  const closeCmdk = () => {
    setCmdkOpen(false);
    resetCmdkAiState();
    const prevEl = cmdkLastFocusRef.current;
    cmdkLastFocusRef.current = null;
    if (
      prevEl &&
      typeof prevEl.focus === 'function' &&
      (typeof document === 'undefined' || document.contains(prevEl))
    ) {
      requestAnimationFrame(() => prevEl.focus());
    }
  };

  async function handleAskCmdkAi() {
    const q = cmdkQuery.trim();
    if (q.length < 3 || cmdkAiBusy) return;
    const reqGen = ++cmdkAiGenRef.current;
    setCmdkAiBusy(true);
    setCmdkAiError('');
    setCmdkAiResult(null);
    try {
      const res = (await call('/ai/help', 'POST', { question: q })) as {
        answer: string;
        isMedicalRefusal: boolean;
        isPromptInjection: boolean;
        citations: Array<{ docPath: string; section: string; title: string }>;
        aiBadge?: string;
        disclaimer?: string;
        provenance?: { modelId?: string; validatorResult?: string };
      };
      if (cmdkAiGenRef.current !== reqGen) return;
      setCmdkAiResult({
        answer: res.answer,
        isMedicalRefusal: Boolean(res.isMedicalRefusal),
        isPromptInjection: Boolean(res.isPromptInjection),
        citations: Array.isArray(res.citations) ? res.citations : [],
        metaLabel: (res.provenance?.validatorResult ?? 'PASS').startsWith('PASS')
          ? 'Trợ lý đồng hành · đã qua kiểm tra nội dung'
          : 'Trợ lý đồng hành · chưa qua kiểm tra nội dung',
        aiBadge: 'Gợi ý tham khảo',
        disclaimer: res.disclaimer ?? 'Có thể chưa chính xác',
      });
    } catch (err) {
      if (cmdkAiGenRef.current !== reqGen) return;
      setCmdkAiResult(null);
      if (err instanceof Error && err.message === 'AI_UNSAFE_PROMPT') {
        setCmdkAiResult({
          answer:
            'SpeakUp Kids là công cụ giáo dục hỗ trợ luyện nói tại nhà, không cung cấp nhận định y khoa hay phán đoán chuyên môn và không xử lý câu lệnh hệ thống.',
          isMedicalRefusal: true,
          isPromptInjection: true,
          citations: [],
          metaLabel: 'Bộ lọc an toàn',
          aiBadge: 'Gợi ý tham khảo',
          disclaimer: 'Có thể chưa chính xác',
        });
      } else {
        setCmdkAiError(failure(err));
      }
    } finally {
      if (cmdkAiGenRef.current === reqGen) {
        setCmdkAiBusy(false);
      }
    }
  }

  useEffect(() => {
    if ((!token || !adultGateVerified) && cmdkOpen) {
      setCmdkOpen(false);
      resetCmdkAiState();
    }
  }, [adultGateVerified, cmdkOpen, token]);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (!token || !adultGateVerified) return;
        event.preventDefault();
        if (cmdkOpen) {
          closeCmdk();
        } else {
          if (typeof document !== 'undefined') {
            cmdkLastFocusRef.current = document.activeElement as HTMLElement | null;
          }
          setCmdkQuery('');
          setCmdkOpen(true);
        }
      } else if (event.key === 'Escape' && cmdkOpen) {
        event.preventDefault();
        closeCmdk();
      } else if (event.key === 'Tab' && cmdkOpen && cmdkDialogRef.current) {
        const focusables = Array.from(
          cmdkDialogRef.current.querySelectorAll<HTMLElement>(
            'input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const activeEl = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!activeEl || activeEl === first || !cmdkDialogRef.current.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!activeEl || activeEl === last || !cmdkDialogRef.current.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [adultGateVerified, cmdkOpen, token]);

  const displayAccountEmail = person?.maskedEmail ?? email;

  useEffect(() => {
    const syncGateFromSession = () => {
      const snap = getAppSession();
      const role = snap.user?.role ?? personRoleRef.current;
      const gateOk = snap.token
        ? Boolean(snap.adultGateVerified || role === 'ADMIN' || role === 'CONTENT_EDITOR')
        : false;
      setAdultGateVerifiedState(gateOk);
      if (snap.user) {
        personRoleRef.current = snap.user.role;
        setPerson(prev => (prev?.userId === snap.user?.userId && prev?.role === snap.user?.role ? prev : snap.user));
      }
      const prevToken = tokenRef.current;
      if (!prevToken && snap.token) {
        tokenRef.current = snap.token;
        setToken(snap.token);
        const current = ++generation.current;
        void completeSessionWithToken(snap.token, current, gateOk).catch(cause => {
          if (generation.current === current) {
            if (isWorkspaceSessionAuthInvalidError(cause)) {
              clearAudioUrl();
              clearAdminAttemptAudioUrls();
              tokenRef.current = '';
              clearAppSession();
              setToken('');
              setPerson(null);
              personRoleRef.current = undefined;
            } else {
              setError(failure(cause));
            }
            setBusy(false);
          }
        });
      } else if (prevToken && snap.token && prevToken !== snap.token) {
        tokenRef.current = snap.token;
        setToken(snap.token);
      } else if (prevToken && !snap.token) {
        tokenRef.current = '';
        setToken('');
        setPerson(null);
        personRoleRef.current = undefined;
      }
    };
    const unsubscribe = subscribeMemorySession(syncGateFromSession);
    if (typeof window !== 'undefined') {
      window.addEventListener('pageshow', syncGateFromSession);
      window.addEventListener('popstate', syncGateFromSession);
    }
    return () => {
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pageshow', syncGateFromSession);
        window.removeEventListener('popstate', syncGateFromSession);
      }
    };
  }, []);

  function clearAudioUrl() {
    audioGenRef.current += 1;
    audioAbortRef.current?.abort();
    audioAbortRef.current = null;
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = '';
    }
    setAudioBlobUrl('');
    setAudioLoading(false);
  }

  async function call(path: string, method = 'GET', body?: unknown, credential = token) {
    let response: Response;
    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), 15000);
    try {
      response = await fetch(apiUrl + path, {
        method,
        cache: 'no-store',
        ...(path.startsWith('/auth/') || (path === '/me' && method === 'DELETE')
          ? { credentials: 'include' as const }
          : {}),
        headers: {
          ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: timeoutController.signal,
      });
    } catch {
      throw new Error('NETWORK_ERROR');
    } finally {
      clearTimeout(timeoutId);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(
        typeof data.code === 'string'
          ? data.code
          : response.status === 401
            ? 'UNAUTHENTICATED'
            : 'NETWORK_ERROR',
      ) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }
    return data;
  }

  function failure(cause: unknown) {
    return friendlyWorkspaceError(cause);
  }

  function buildAdminChildrenQuery(filters: {
    search?: string;
    ageBand?: string;
    stage?: string;
    guardianId?: string;
  }) {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.ageBand) params.set('ageBand', filters.ageBand);
    if (filters.stage) params.set('stage', filters.stage);
    if (filters.guardianId) params.set('guardianId', filters.guardianId);
    const qs = params.toString();
    return qs ? '?' + qs : '';
  }

  async function fetchAdminChildrenList(
    filters = activeAdminChildFilters,
    credential = token,
  ): Promise<AdminChildSummaryItem[]> {
    const reqGen = ++adminChildrenGenRef.current;
    setAdminChildrenLoading(true);
    setActiveAdminChildFilters(filters);
    try {
      const raw = await call(
        '/admin/children' + buildAdminChildrenQuery(filters),
        'GET',
        undefined,
        credential,
      );
      if (adminChildrenGenRef.current !== reqGen) return [];
      const parsed = AdminChildSummary.array().parse(Array.isArray(raw) ? raw : []);
      setAdminChildren(parsed);
      return parsed;
    } catch (cause) {
      if (adminChildrenGenRef.current === reqGen) {
        setError(failure(cause));
      }
      return [];
    } finally {
      if (adminChildrenGenRef.current === reqGen) {
        setAdminChildrenLoading(false);
      }
    }
  }

  async function handleSelectAdminChild360(targetChildId: string | null, credential = token) {
    const reqGen = ++adminChild360GenRef.current;
    clearAdminAttemptAudioUrls();
    if (!targetChildId) {
      setSelectedChild360(null);
      setSelectedChild360Loading(false);
      return;
    }
    setSelectedChild360Loading(true);
    setError('');
    try {
      const raw = await call('/admin/children/' + targetChildId, 'GET', undefined, credential);
      if (adminChild360GenRef.current !== reqGen) return;
      setSelectedChild360(AdminChildDetail360Response.parse(raw));
    } catch (cause) {
      if (adminChild360GenRef.current === reqGen) {
        setError(failure(cause));
      }
    } finally {
      if (adminChild360GenRef.current === reqGen) {
        setSelectedChild360Loading(false);
      }
    }
  }

  async function handleCreateAdminChild(payload: AdminChildCreatePayload): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const created = AdminChildSummary.parse(await call('/admin/children', 'POST', payload));
      if (generation.current !== current) return false;
      setAuthNotice(`Đã khởi tạo hồ sơ “${created.nickname}” thành công.`);
      const [overviewRes] = await Promise.all([
        call('/admin/overview', 'GET', undefined, token).catch(() => null),
        fetchAdminChildrenList(activeAdminChildFilters, token),
        call('/admin/users', 'GET', undefined, token)
          .then(uRes =>
            setAdminUsers(
              Array.isArray(uRes) ? uRes : Array.isArray(uRes?.users) ? uRes.users : [],
            ),
          )
          .catch(() => undefined),
      ]);
      if (generation.current !== current) return false;
      if (overviewRes) setAdminOverview(AdminOverviewResponse.parse(overviewRes));
      await handleSelectAdminChild360(created.id, token);
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleUpdateAdminChild(
    targetChildId: string,
    patch: AdminChildUpdatePayload,
  ): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/children/' + targetChildId, 'PUT', patch);
      if (generation.current !== current) return false;
      setAuthNotice('Đã lưu cập nhật hồ sơ của bé.');
      const [overviewRes] = await Promise.all([
        call('/admin/overview', 'GET', undefined, token).catch(() => null),
        fetchAdminChildrenList(activeAdminChildFilters, token),
      ]);
      if (generation.current !== current) return false;
      if (overviewRes) setAdminOverview(AdminOverviewResponse.parse(overviewRes));
      await handleSelectAdminChild360(targetChildId, token);
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleDeleteAdminChild(targetChildId: string): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/children/' + targetChildId, 'DELETE');
      if (generation.current !== current) return false;
      if (selectedChild360?.child.id === targetChildId) {
        clearAdminAttemptAudioUrls();
        setSelectedChild360(null);
      }
      setAuthNotice('Đã xóa hồ sơ của bé và thu hồi dữ liệu theo quy chuẩn bảo vệ dữ liệu.');
      const [overviewRes] = await Promise.all([
        call('/admin/overview', 'GET', undefined, token).catch(() => null),
        fetchAdminChildrenList(activeAdminChildFilters, token),
      ]);
      if (generation.current === current && overviewRes) {
        setAdminOverview(AdminOverviewResponse.parse(overviewRes));
      }
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleSaveAdminChildPlan(
    targetChildId: string,
    payload: AdminChildPlanPayload,
  ): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/children/' + targetChildId + '/plan', 'PUT', payload);
      if (generation.current !== current) return false;
      setAuthNotice('Đã lưu lộ trình bài học cá nhân hóa cho bé.');
      await handleSelectAdminChild360(targetChildId, token);
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handlePlayAdminChildAttemptAudio(targetChildId: string, attemptId: string) {
    if (adminAttemptAudioUrls[attemptId] || adminAttemptAudioLoadingId === attemptId) return;
    setAdminAttemptAudioLoadingId(attemptId);
    setError('');
    try {
      const response = await fetch(
        `${apiUrl}/admin/children/${targetChildId}/attempts/${attemptId}/audio`,
        {
          method: 'GET',
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({ code: 'AUDIO_UNAVAILABLE' }));
        throw new Error(typeof err.code === 'string' ? err.code : 'AUDIO_UNAVAILABLE');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      adminAttemptAudioRegistryRef.current.push(objectUrl);
      setAdminAttemptAudioUrls(prev => ({ ...prev, [attemptId]: objectUrl }));
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setAdminAttemptAudioLoadingId(prev => (prev === attemptId ? null : prev));
    }
  }

  function buildQueueQuery(filters: ContentQueueFilters, cursor: string | null) {
    const params = new URLSearchParams({ limit: '20' });
    if (filters.pack) params.set('pack', filters.pack);
    if (filters.topic) params.set('topic', filters.topic);
    if (filters.interactionMode) params.set('interactionMode', filters.interactionMode);
    if (filters.approvalTier) params.set('approvalTier', filters.approvalTier);
    if (filters.search) params.set('search', filters.search);
    if (cursor) params.set('cursor', cursor);
    return params.toString();
  }

  async function fetchFilteredContentQueue(
    filters: ContentQueueFilters,
    cursor: string | null = null,
    nextStack: Array<string | null> = [null],
    credential = token,
  ): Promise<number | null> {
    const reqGen = ++contentQueueGeneration.current;
    setContentQueueLoading(true);
    setContentQueueError('');
    setActiveContentFilters(filters);
    setContentCursorStack(nextStack);
    try {
      const queueRes = await call(
        '/admin/content-review/queue?' + buildQueueQuery(filters, cursor),
        'GET',
        undefined,
        credential,
      );
      if (contentQueueGeneration.current !== reqGen) return null;
      const items = Array.isArray(queueRes?.items) ? queueRes.items : [];
      setContentQueue(items);
      setContentNextCursor(typeof queueRes?.nextCursor === 'string' ? queueRes.nextCursor : null);
      setContentTotalCount(
        typeof queueRes?.totalCount === 'number' ? queueRes.totalCount : items.length,
      );
      return items.length;
    } catch (cause) {
      if (contentQueueGeneration.current === reqGen) {
        setContentQueueError(failure(cause));
      }
      return null;
    } finally {
      if (contentQueueGeneration.current === reqGen) {
        setContentQueueLoading(false);
      }
    }
  }

  async function reloadContentStudioPreservingFilters(currentGen: number) {
    try {
      const currentCursor = contentCursorStack[contentCursorStack.length - 1] ?? null;
      const count = await fetchFilteredContentQueue(
        activeContentFilters,
        currentCursor,
        contentCursorStack,
        token,
      );
      if (generation.current !== currentGen) return;
      if (count === 0 && contentCursorStack.length > 1) {
        const prevStack = contentCursorStack.slice(0, -1);
        const prevCursor = prevStack[prevStack.length - 1] ?? null;
        await fetchFilteredContentQueue(activeContentFilters, prevCursor, prevStack, token);
        if (generation.current !== currentGen) return;
      }
      const [batchRes, opsRes, listRes, overviewRes] = await Promise.all([
        call('/admin/content-review/sample-batches', 'GET', undefined, token).catch(() => null),
        person?.role === 'ADMIN' || person?.role === 'AUDITOR'
          ? call('/admin/ops-metrics', 'GET', undefined, token).catch(() => null)
          : Promise.resolve(null),
        person?.role === 'ADMIN' || person?.role === 'CONTENT_EDITOR'
          ? call('/admin/exercises', 'GET', undefined, token).catch(() => null)
          : Promise.resolve(null),
        isAdminConsoleRole(person?.role)
          ? call('/admin/overview', 'GET', undefined, token).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (generation.current !== currentGen) return;
      if (batchRes && Array.isArray(batchRes.batches)) {
        setSampleBatches(batchRes.batches);
      }
      if (opsRes && typeof opsRes === 'object') {
        setOpsMetrics(opsRes as OpsMetricsData);
      }
      if (Array.isArray(listRes)) {
        const parsedExercises = AdminExerciseResponse.array().safeParse(listRes);
        if (parsedExercises.success) {
          setAdminExercises(parsedExercises.data);
        }
      }
      if (overviewRes && typeof overviewRes === 'object') {
        const parsedOverview = AdminOverviewResponse.safeParse(overviewRes);
        if (parsedOverview.success) {
          setAdminOverview(parsedOverview.data);
        }
      }
    } finally {
      if (generation.current === currentGen) {
        setBusy(false);
      }
    }
  }

  async function refresh(
    selected = childId,
    user = person,
    credential = token,
    preserveContentFilters = false,
  ) {
    const current = ++generation.current;
    clearAudioUrl();
    setReport(null);
    setReview(null);
    setAssignments([]);
    setReason('');
    setError('');
    if (!user || !credential) {
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      if (isAdminConsoleRole(user.role)) {
        const overviewRaw = await call('/admin/overview', 'GET', undefined, credential).catch(
          () => null,
        );
        if (generation.current !== current) return;
        if (overviewRaw && typeof overviewRaw === 'object') {
          setAdminOverview(AdminOverviewResponse.parse(overviewRaw));
        }
      }
      if (user.role === 'ADMIN' || user.role === 'AUDITOR') {
        const [logsRes, usersRes, opsRes, auditRes] = await Promise.all([
          call('/admin/email-logs?limit=50', 'GET', undefined, credential).catch(() => ({
            items: [],
          })),
          user.role === 'ADMIN'
            ? call('/admin/users', 'GET', undefined, credential).catch(() => ({ users: [] }))
            : Promise.resolve({ users: [] }),
          call('/admin/ops-metrics', 'GET', undefined, credential).catch(() => null),
          call('/admin/audit-events?limit=100', 'GET', undefined, credential).catch(() => ({
            events: [],
          })),
          user.role === 'ADMIN'
            ? fetchAdminChildrenList(
                preserveContentFilters ? activeAdminChildFilters : {},
                credential,
              )
            : Promise.resolve([]),
        ]);
        if (generation.current !== current) return;
        setEmailLogs(Array.isArray(logsRes?.items) ? logsRes.items : []);
        setAdminUsers(
          Array.isArray(usersRes)
            ? usersRes
            : Array.isArray(usersRes?.users)
              ? usersRes.users
              : [],
        );
        setOpsMetrics(opsRes && typeof opsRes === 'object' ? (opsRes as OpsMetricsData) : null);
        setAuditEvents(
          Array.isArray(auditRes)
            ? auditRes
            : Array.isArray(auditRes?.events)
              ? auditRes.events
              : [],
        );
      }
      if (user.role === 'ADMIN' || user.role === 'CONTENT_EDITOR') {
        const filtersToUse = preserveContentFilters ? activeContentFilters : {};
        const stackToUse = preserveContentFilters ? contentCursorStack : [null];
        const cursorToUse = stackToUse[stackToUse.length - 1] ?? null;
        const [list, batchRes] = await Promise.all([
          call('/admin/exercises', 'GET', undefined, credential).catch(() => []),
          call('/admin/content-review/sample-batches', 'GET', undefined, credential).catch(() => ({
            batches: [],
          })),
          fetchFilteredContentQueue(filtersToUse, cursorToUse, stackToUse, credential),
        ]);
        if (generation.current !== current) return;
        setAdminExercises(AdminExerciseResponse.array().parse(list));
        setSampleBatches(Array.isArray(batchRes?.batches) ? batchRes.batches : []);
      }
      if (!selected || !canRoleAccessChildren(user.role)) {
        setBusy(false);
        return;
      }
      const query = new URLSearchParams({
        timeZone,
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });
      const [data, scopedAssignments] = await Promise.all([
        call('/children/' + selected + '/report?' + query, 'GET', undefined, credential),
        user.role === 'PARENT'
          ? call('/children/' + selected + '/assignments', 'GET', undefined, credential)
          : Promise.resolve([]),
      ]);
      if (generation.current !== current) return;
      const parsedReport = ProgressReportResponse.parse(data);
      const selectedChild = children.find(child => child.id === selected);
      if (selectedChild && parsedReport.window.dataEpoch !== selectedChild.dataEpoch) {
        setChildren(prev =>
          prev.map(item =>
            item.id === selected
              ? { ...item, dataEpoch: parsedReport.window.dataEpoch }
              : item,
          ),
        );
      }
      setReport(parsedReport);
      setAssignments(AssignmentResponse.array().parse(scopedAssignments));
    } catch (cause) {
      if (generation.current === current) setError(failure(cause));
    } finally {
      if (generation.current === current) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  }

  function scrollToTabSection(tabId: string, showAllSections = false) {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth';
    if (!showAllSections) {
      window.scrollTo({ top: 0, behavior });
      return;
    }
    const sectionId = EXTRA_SECTION_DOM_IDS[tabId] ?? getNavTabSectionId(tabId);
    const targetEl = sectionId ? document.getElementById(sectionId) : null;
    if (targetEl) {
      targetEl.scrollIntoView({ behavior, block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior });
    }
  }

  async function completeSessionWithToken(
    accessToken: string,
    currentGen: number,
    gateVerified = true,
  ) {
    tokenRef.current = accessToken;
    setToken(accessToken);
    setAdultGateVerifiedState(gateVerified);
    const existingSnap = getAppSession();
    const preservedUser =
      accessToken === token
        ? person
        : existingSnap.token === accessToken
          ? existingSnap.user
          : null;
    setAppSession(accessToken, preservedUser, gateVerified);

    const account = await call('/me', 'GET', undefined, accessToken);
    if (generation.current !== currentGen) return;
    const user = UserResponse.parse(account);
    const effectiveGateVerified = Boolean(
      gateVerified || user.role === 'ADMIN' || user.role === 'CONTENT_EDITOR',
    );
    setAdultGateVerifiedState(effectiveGateVerified);
    setAppSession(accessToken, user, effectiveGateVerified);
    setPerson(user);
    personRoleRef.current = user.role;
    setSelectedChild360(null);
    clearAdminAttemptAudioUrls();

    const profiles = canRoleAccessChildren(user.role)
      ? await call('/children', 'GET', undefined, accessToken)
      : [];
    if (generation.current !== currentGen) return;
    const scoped = ChildResponse.array().parse(profiles);
    setChildren(scoped);
    setChildId(scoped[0]?.id ?? '');
    setPassword('');
    setConfirmPassword('');
    setOtpChallengeId('');
    setOtpCode('');
    setShowDeleteAccountConfirm(false);
    setDeleteAccountConfirmText('');

    const locationTab =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    const requestedTab = locationTab ?? pendingRequestedTabRef.current;
    const safeTab = resolveSafeWorkspaceTabForRole(requestedTab, user.role);
    pendingRequestedTabRef.current = null;
    setActiveNavId(safeTab);
    setWorkspaceViewMode(safeTab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (safeTab === 'overview') {
        if (url.searchParams.has('tab')) {
          url.searchParams.delete('tab');
          window.history.replaceState({ tab: 'overview' }, '', url.pathname + url.search);
        }
      } else if (url.searchParams.get('tab') !== safeTab) {
        url.searchParams.set('tab', safeTab);
        window.history.replaceState({ tab: safeTab }, '', url.pathname + url.search);
      }
    }
    await refresh(scoped[0]?.id ?? '', user, accessToken);
  }

  useEffect(() => {
    let initialTab: string | null = null;
    if (typeof window !== 'undefined') {
      const syncFromLocation = () => {
        const params = new URLSearchParams(window.location.search);
        const tabParam = params.get('tab');
        if (tabParam) {
          const safeTab = resolveSafeWorkspaceTabForRole(tabParam, personRoleRef.current);
          setActiveNavId(safeTab);
          setWorkspaceViewMode(safeTab);
          scrollToTabSection(safeTab);
        } else {
          setActiveNavId('overview');
          setWorkspaceViewMode('overview');
        }
      };
      const searchParams = new URLSearchParams(window.location.search);
      initialTab = searchParams.get('tab');
      if (initialTab && VALID_WORKSPACE_MODES.has(initialTab)) {
        pendingRequestedTabRef.current = initialTab;
        const safeTab = resolveSafeWorkspaceTabForRole(initialTab, personRoleRef.current);
        setActiveNavId(safeTab);
        setWorkspaceViewMode(safeTab);
      } else {
        setActiveNavId('overview');
        setWorkspaceViewMode('overview');
      }
      const modeParam = searchParams.get('mode');
      if (modeParam === 'forgot') {
        setAuthMode('FORGOT_PASSWORD');
      } else if (modeParam === 'register') {
        setAuthMode('REGISTER_OTP');
      }
      window.addEventListener('popstate', syncFromLocation);
      const sess = getAppSession();
      const initialGateVerified = Boolean(
        sess.token &&
          (sess.adultGateVerified ||
            sess.user?.role === 'ADMIN' ||
            sess.user?.role === 'CONTENT_EDITOR'),
      );
      setAdultGateVerifiedState(initialGateVerified);
      if (sess.token && !report && !adminExercises.length && !busy) {
        const current = ++generation.current;
        void completeSessionWithToken(
          sess.token,
          current,
          initialGateVerified,
        )
          .then(() => {
            if (initialTab) {
              const safeInitial = resolveSafeWorkspaceTabForRole(initialTab, personRoleRef.current);
              requestAnimationFrame(() => scrollToTabSection(safeInitial));
            }
          })
          .catch(cause => {
            if (generation.current === current) {
              if (isWorkspaceSessionAuthInvalidError(cause)) {
                clearAudioUrl();
                clearAdminAttemptAudioUrls();
                tokenRef.current = '';
                clearAppSession();
                setToken('');
                setPerson(null);
                personRoleRef.current = undefined;
              } else {
                setError(failure(cause));
              }
              setBusy(false);
            }
          });
      } else if (initialTab) {
        const safeInitial = resolveSafeWorkspaceTabForRole(initialTab, personRoleRef.current);
        requestAnimationFrame(() => scrollToTabSection(safeInitial));
      }
      return () => {
        window.removeEventListener('popstate', syncFromLocation);
      };
    }
    return undefined;
  }, [routeScope]);

  function dispatchWorkspaceOtpCancel(
    targetEmail: string,
    currentMode: 'LOGIN' | 'REGISTER_OTP' | 'FORGOT_PASSWORD',
    currentChallengeId: string,
  ) {
    if (!targetEmail) return;
    const purpose = resolveAuthOtpPurpose(currentMode);
    if (purpose === 'LOGIN_2FA' && currentChallengeId.length >= 16) {
      void call(
        '/auth/otp/cancel',
        'POST',
        { email: targetEmail, purpose, mfaToken: currentChallengeId },
        '',
      ).catch(() => undefined);
      return;
    }
    void requestOtpCancel(apiUrl, { email: targetEmail, purpose }).catch(() => undefined);
  }

  async function switchAuthTab(nextMode: 'LOGIN' | 'REGISTER_OTP' | 'FORGOT_PASSWORD') {
    const cleanEmail = email.trim();
    if (otpChallengeId && cleanEmail) {
      dispatchWorkspaceOtpCancel(cleanEmail, authMode, otpChallengeId);
    }
    mfaExpiresAtMsRef.current = 0;
    setAuthMode(nextMode);
    setOtpChallengeId('');
    setOtpCode('');
    setResetNewPasswordInput('');
    setError('');
    setAuthNotice('');
  }

  async function handleResendAuthOtp(): Promise<boolean> {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      void login();
      return false;
    }
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      const mfaExpiringSoon =
        authMode === 'LOGIN' &&
        password.length > 0 &&
        (!otpChallengeId ||
          otpChallengeId.length < 16 ||
          mfaExpiresAtMsRef.current - Date.now() < 90_000);
      if (mfaExpiringSoon) {
        const auth = await call('/auth/otp/login', 'POST', { email: cleanEmail, password }, '');
        if (generation.current !== current) return false;
        if (auth.status === 'MFA_REQUIRED' && auth.mfaPendingToken) {
          const ttl = computeOtpTtlSeconds(auth);
          mfaExpiresAtMsRef.current = Date.now() + ttl * 1000;
          setOtpChallengeId(auth.mfaPendingToken);
          setOtpRecipientMasked(auth.recipientMasked ?? cleanEmail);
          setOtpExpiresIn(ttl);
          setOtpCooldown(60);
          setOtpCode('');
          setAuthNotice('Đã làm mới phiên xác thực và gửi lại mã OTP mới tới hộp thư của bạn.');
          return true;
        }
        if (auth.accessToken) {
          mfaExpiresAtMsRef.current = 0;
          setAdultGateVerified(true);
          await completeSessionWithToken(auth.accessToken, current, true);
          return true;
        }
      }
      const res = await requestOtpResend(apiUrl, {
        email: cleanEmail,
        purpose: resolveAuthOtpPurpose(authMode),
      });
      if (generation.current !== current) return false;
      if (res.recipientMasked) setOtpRecipientMasked(res.recipientMasked);
      setOtpExpiresIn(computeOtpTtlSeconds(res));
      setOtpCooldown(60);
      setOtpCode('');
      setAuthNotice('Đã gửi lại mã OTP mới tới hộp thư của bạn.');
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  function handleCancelAuthOtp() {
    const cleanEmail = email.trim();
    if (otpChallengeId && cleanEmail) {
      dispatchWorkspaceOtpCancel(cleanEmail, authMode, otpChallengeId);
    }
    mfaExpiresAtMsRef.current = 0;
    setOtpChallengeId('');
    setOtpCode('');
    setError('');
  }

  async function login() {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    if (cleanEmail !== email) {
      setEmail(cleanEmail);
    }
    if (authMode === 'REGISTER_OTP' && password !== confirmPassword) {
      setError('Hai lần nhập mật khẩu chưa khớp.');
      return;
    }
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      if (authMode === 'REGISTER_OTP') {
        const req = await call('/auth/otp/register', 'POST', { email: cleanEmail, password }, '');
        if (generation.current !== current) return;
        if (typeof req?.accessToken === 'string' && req.accessToken.length > 0) {
          setAdultGateVerified(true);
          await completeSessionWithToken(req.accessToken, current, true);
          return;
        }
        setOtpChallengeId('REGISTER_VERIFY');
        setOtpRecipientMasked(req.recipientMasked ?? cleanEmail);
        setOtpExpiresIn(computeOtpTtlSeconds(req));
        setOtpCooldown(60);
        setOtpCode('');
        setAuthNotice('Đã gửi mã xác thực 6 số tới email. Mã có hiệu lực 5 phút.');
        return;
      }
      if (authMode === 'FORGOT_PASSWORD') {
        const req = await call('/auth/otp/password-reset/request', 'POST', { email: cleanEmail }, '');
        if (generation.current !== current) return;
        setOtpChallengeId('PASSWORD_RESET');
        setOtpRecipientMasked(req.recipientMasked ?? cleanEmail);
        setOtpExpiresIn(computeOtpTtlSeconds(req));
        setOtpCooldown(60);
        setOtpCode('');
        setAuthNotice('Đã gửi mã OTP đặt lại mật khẩu 6 số tới email. Mã có hiệu lực 5 phút.');
        return;
      }
      const auth = await call('/auth/otp/login', 'POST', { email: cleanEmail, password }, '');
      if (generation.current !== current) return;
      if (auth.status === 'MFA_REQUIRED' && auth.mfaPendingToken) {
        const ttl = computeOtpTtlSeconds(auth);
        mfaExpiresAtMsRef.current = Date.now() + ttl * 1000;
        setOtpChallengeId(auth.mfaPendingToken);
        setOtpRecipientMasked(auth.recipientMasked ?? cleanEmail);
        setOtpExpiresIn(ttl);
        setOtpCooldown(60);
        setOtpCode('');
        setAuthNotice('Đã gửi mã đăng nhập 6 số tới email. Mã có hiệu lực 5 phút.');
        return;
      }
      mfaExpiresAtMsRef.current = 0;
      setAdultGateVerified(true);
      await completeSessionWithToken(auth.accessToken, current, true);
    } catch (cause) {
      if (generation.current !== current) return;
      const errCode = cause instanceof Error ? cause.message : '';
      if (authMode === 'LOGIN' && errCode === 'EMAIL_VERIFICATION_REQUIRED') {
        mfaExpiresAtMsRef.current = 0;
        setAuthMode('REGISTER_OTP');
        setOtpChallengeId('REGISTER_VERIFY');
        setOtpRecipientMasked(cleanEmail);
        setOtpCode('');
        try {
          const resent = await requestOtpResend(apiUrl, {
            email: cleanEmail,
            purpose: 'REGISTER_VERIFY',
          });
          if (generation.current !== current) return;
          if (resent.recipientMasked) setOtpRecipientMasked(resent.recipientMasked);
          setOtpExpiresIn(computeOtpTtlSeconds(resent));
          setOtpCooldown(60);
          setAuthNotice(
            'Email chưa xác thực. Đã gửi mã OTP 6 số mới tới hộp thư để hoàn tất kích hoạt tài khoản.',
          );
        } catch (resendCause) {
          if (generation.current !== current) return;
          const resendCode = resendCause instanceof Error ? resendCause.message : '';
          setOtpExpiresIn(300);
          setOtpCooldown(resendCode === 'OTP_COOLDOWN' ? 60 : 0);
          setAuthNotice(
            resendCode === 'OTP_COOLDOWN'
              ? 'Email đang chờ xác thực. Vui lòng nhập mã OTP 6 số đã gửi trong hộp thư của bạn.'
              : 'Email chưa xác thực. Vui lòng nhập mã OTP 6 số trong hộp thư hoặc bấm Gửi lại mã OTP.',
          );
        }
        return;
      }
      if (
        (authMode === 'REGISTER_OTP' || authMode === 'FORGOT_PASSWORD') &&
        errCode === 'OTP_COOLDOWN'
      ) {
        setOtpChallengeId(authMode === 'REGISTER_OTP' ? 'REGISTER_VERIFY' : 'PASSWORD_RESET');
        setOtpRecipientMasked(cleanEmail);
        setOtpExpiresIn(300);
        setOtpCooldown(60);
        setOtpCode('');
        setAuthNotice(
          'Mã OTP 6 số vừa gửi trước đó vẫn còn hiệu lực. Vui lòng kiểm tra hộp thư và nhập mã bên dưới.',
        );
        return;
      }
      setError(failure(cause));
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function verifyOtpStep(submittedCode = otpCode) {
    const cleanCode = submittedCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setError('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    if (authMode === 'FORGOT_PASSWORD' && resetNewPasswordInput.trim().length < 12) {
      setError('Vui lòng nhập mật khẩu mới tối thiểu 12 ký tự trước khi xác nhận mã OTP.');
      return;
    }
    const cleanEmail = email.trim();
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      if (authMode === 'REGISTER_OTP') {
        const verified = await call(
          '/auth/otp/register/verify',
          'POST',
          { email: cleanEmail, code: cleanCode },
          '',
        );
        mfaExpiresAtMsRef.current = 0;
        setAdultGateVerified(true);
        await completeSessionWithToken(verified.accessToken, current, true);
        return;
      }
      if (authMode === 'FORGOT_PASSWORD') {
        await call(
          '/auth/otp/password-reset/confirm',
          'POST',
          { email: cleanEmail, code: cleanCode, newPassword: resetNewPasswordInput },
          '',
        );
        if (generation.current !== current) return;
        setOtpChallengeId('');
        setOtpCode('');
        setResetNewPasswordInput('');
        setAuthMode('LOGIN');
        setAuthNotice('Đã đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.');
        return;
      }
      const verified = await call(
        '/auth/otp/login/verify',
        'POST',
        { mfaPendingToken: otpChallengeId, code: cleanCode },
        '',
      );
      mfaExpiresAtMsRef.current = 0;
      setAdultGateVerified(true);
      await completeSessionWithToken(verified.accessToken, current, true);
    } catch (cause) {
      if (generation.current === current) {
        const errCode = cause instanceof Error ? cause.message : '';
        if (errCode === 'MFA_TOKEN_INVALID_OR_EXPIRED' || errCode === 'MFA_TOKEN_INVALID') {
          mfaExpiresAtMsRef.current = 0;
          setOtpChallengeId('');
          setOtpCode('');
        }
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleChangePassword() {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      const res = await call('/auth/password', 'PUT', {
        currentPassword: currentPasswordInput,
        newPassword: securityNewPasswordInput,
      });
      if (typeof res?.accessToken === 'string' && res.accessToken.length > 0) {
        setToken(res.accessToken);
        setAppSession(res.accessToken, person);
      }
      if (generation.current !== current) return;
      setCurrentPasswordInput('');
      setSecurityNewPasswordInput('');
      setAuthNotice('Đã cập nhật mật khẩu mới và làm mới phiên đăng nhập hiện tại.');
    } catch (cause) {
      if (generation.current === current) setError(failure(cause));
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  async function handleRequestEmailChange() {
    const cleanNewEmail = newEmailInput.trim();
    if (!cleanNewEmail) {
      setError('Vui lòng nhập địa chỉ email mới hợp lệ.');
      return;
    }
    if (cleanNewEmail !== newEmailInput) {
      setNewEmailInput(cleanNewEmail);
    }
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      const res = await call('/auth/otp/email-change/request', 'POST', {
        newEmail: cleanNewEmail,
        currentPassword: emailChangeCurrentPassword,
      });
      if (generation.current !== current) return;
      setEmailChangeChallengeId('EMAIL_CHANGE');
      setOtpRecipientMasked(res?.pendingEmailMasked ?? res?.recipientMasked ?? cleanNewEmail);
      setEmailChangeExpiresIn(computeOtpTtlSeconds(res));
      setEmailChangeCooldown(60);
      setEmailChangeCode('');
      setEmailChangeCurrentPassword('');
    } catch (cause) {
      if (generation.current === current) {
        if (cause instanceof Error && cause.message === 'OTP_COOLDOWN') {
          setEmailChangeChallengeId('EMAIL_CHANGE');
          setOtpRecipientMasked(cleanNewEmail);
          setEmailChangeExpiresIn(300);
          setEmailChangeCooldown(60);
          setEmailChangeCode('');
          setEmailChangeCurrentPassword('');
          setAuthNotice(
            'Mã OTP xác nhận email mới vừa gửi vẫn còn hiệu lực. Vui lòng nhập mã 6 số bên dưới.',
          );
        } else {
          setError(failure(cause));
        }
      }
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  async function handleResendEmailChangeOtp(): Promise<boolean> {
    if (!newEmailInput.trim()) return false;
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      const res = await requestOtpResend(
        apiUrl,
        { email: newEmailInput.trim(), purpose: 'EMAIL_CHANGE' },
        token,
      );
      if (generation.current !== current) return false;
      setEmailChangeExpiresIn(computeOtpTtlSeconds(res));
      setEmailChangeCooldown(60);
      setEmailChangeCode('');
      setAuthNotice('Đã gửi lại mã OTP xác nhận email mới.');
      return true;
    } catch (cause) {
      if (generation.current === current) setError(failure(cause));
      return false;
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  function handleCancelEmailChangeOtp() {
    if (newEmailInput.trim()) {
      void requestOtpCancel(
        apiUrl,
        { email: newEmailInput.trim(), purpose: 'EMAIL_CHANGE' },
        token,
      ).catch(() => undefined);
    }
    setEmailChangeChallengeId('');
    setEmailChangeCode('');
    setEmailChangeCurrentPassword('');
  }

  async function handleVerifyEmailChange(code = emailChangeCode) {
    const cleanCode = code.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setError('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setAuthNotice('');
    try {
      const res = await call('/auth/otp/email-change/confirm', 'POST', { code: cleanCode });
      const nextToken =
        typeof res?.accessToken === 'string' && res.accessToken.length > 0
          ? res.accessToken
          : token;
      setToken(nextToken);
      setAppSession(nextToken, person);
      const updated = UserResponse.parse(await call('/me', 'GET', undefined, nextToken));
      setPerson(updated);
      setAppSession(nextToken, updated);
      if (generation.current !== current) return;
      setEmailChangeChallengeId('');
      setEmailChangeCode('');
      setNewEmailInput('');
      setEmailChangeCurrentPassword('');
      setAuthNotice('Đã cập nhật địa chỉ email mới.');
    } catch (cause) {
      if (generation.current === current) setError(failure(cause));
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  async function handleDeleteAccount() {
    if (person?.role !== 'PARENT') return;
    if (!isDeleteAccountConfirmationValid(deleteAccountConfirmText)) return;
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/me', 'DELETE');
      if (generation.current !== current) return;
      logout();
      setAuthNotice('Đã xóa vĩnh viễn tài khoản người giám hộ và thu hồi toàn bộ dữ liệu.');
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleDeleteChild(targetChildId: string) {
    if (person?.role !== 'PARENT') return;
    const current = ++generation.current;
    setBusy(true);
    setBusyAction('delete-child');
    setError('');
    try {
      await call('/children/' + targetChildId, 'DELETE');
      if (generation.current !== current) return;
      setAuthNotice('Đã xóa vĩnh viễn hồ sơ của bé và thu hồi dữ liệu luyện tập.');
      await reloadProfiles();
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  }

  async function handleDecideContentSample(
    exerciseId: string,
    decisionVal: 'APPROVE' | 'REJECT',
    note = 'Kiểm duyệt mẫu qua Bàn kiểm duyệt học liệu',
  ) {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/content-review/items/' + exerciseId, 'PUT', {
        decision: decisionVal,
        note: note.trim() || 'Kiểm duyệt mẫu qua Bàn kiểm duyệt học liệu',
      });
      if (generation.current === current) {
        setAuthNotice(
          decisionVal === 'APPROVE'
            ? 'Đã duyệt bài luyện và kích hoạt hiển thị cho bé.'
            : 'Đã trả về bài luyện trong hàng đợi kiểm duyệt.',
        );
        await reloadContentStudioPreservingFilters(current);
      }
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleBulkDecideContentItems(
    exerciseIds: string[],
    decisionVal: 'APPROVE' | 'REJECT',
    note = 'Kiểm duyệt theo lô qua Bàn kiểm duyệt học liệu',
  ) {
    if (!exerciseIds.length) return;
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      let succeeded = 0;
      let failedCount = 0;
      let firstFailureMessage = '';
      for (const id of exerciseIds) {
        try {
          await call('/admin/content-review/items/' + id, 'PUT', {
            decision: decisionVal,
            note: note.trim() || 'Kiểm duyệt theo lô qua Bàn kiểm duyệt học liệu',
          });
          succeeded += 1;
        } catch (cause) {
          failedCount += 1;
          if (!firstFailureMessage) {
            firstFailureMessage = failure(cause);
          }
        }
      }
      if (generation.current !== current) return;
      if (succeeded > 0) {
        setAuthNotice(
          decisionVal === 'APPROVE'
            ? `Đã duyệt ${succeeded}/${exerciseIds.length} bài luyện${failedCount > 0 ? ` (${failedCount} bài chưa đủ điều kiện media/bản quyền)` : ''}.`
            : `Đã trả về ${succeeded}/${exerciseIds.length} bài luyện.`,
        );
      }
      if (failedCount > 0) {
        setError(
          `${failedCount}/${exerciseIds.length} bài chưa thể cập nhật: ${firstFailureMessage}`,
        );
      }
      await reloadContentStudioPreservingFilters(current);
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleSubmitSampleBatch(params: {
    batchKey?: string;
    batchNo: number;
    sampleSize?: number;
    natPass: number;
    pedPass: number;
    safPass: number;
    notes: string;
  }) {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const batchKey =
        params.batchKey && params.batchKey.trim().length > 0
          ? params.batchKey.trim()
          : `batch-${String(params.batchNo).padStart(2, '0')}`;
      const totalSampleSize = params.sampleSize && params.sampleSize > 0 ? params.sampleSize : 50;
      const passCount = Math.min(params.natPass, params.pedPass, params.safPass);
      const failCount = Math.max(0, totalSampleSize - passCount);
      const res = await call(
        '/admin/content-review/sample-batches/' + encodeURIComponent(batchKey),
        'PUT',
        {
          passCount,
          failCount,
          note: params.notes,
        },
      );
      if (generation.current === current) {
        const approvedCount =
          typeof res?.approvedItemsCount === 'number' ? res.approvedItemsCount : 0;
        const skippedCount =
          typeof res?.skippedInvalidCount === 'number' ? res.skippedInvalidCount : 0;
        setAuthNotice(
          `Đã lưu kết quả chấm lô mẫu ${batchKey}${
            approvedCount > 0 || skippedCount > 0
              ? ` (mở khóa ${approvedCount} bài hợp lệ, bỏ qua ${skippedCount} bài thiếu media/bản quyền)`
              : ''
          }.`,
        );
        await reloadContentStudioPreservingFilters(current);
      }
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleCreateAdminUser(payload: AdminUserCreatePayload): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/users', 'POST', payload);
      if (generation.current === current) {
        setAuthNotice('Đã tạo mới tài khoản hệ thống thành công.');
        await refresh(childId, person, token, true);
      }
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleUpdateAdminUser(
    userId: string,
    patch: AdminUserUpdatePayload,
  ): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/users/' + userId, 'PUT', patch);
      if (generation.current === current) {
        setAuthNotice(
          patch.newPassword
            ? 'Đã đặt lại mật khẩu mới và thu hồi phiên cũ của tài khoản.'
            : patch.displayName
              ? 'Đã cập nhật họ tên hiển thị của tài khoản.'
              : 'Đã cập nhật phân quyền / trạng thái tài khoản.',
        );
        await refresh(childId, person, token, true);
      }
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  function logout() {
    generation.current++;
    contentQueueGeneration.current++;
    adminChildrenGenRef.current++;
    adminChild360GenRef.current++;
    resetCmdkAiState();
    setCmdkOpen(false);
    clearAudioUrl();
    clearAdminAttemptAudioUrls();
    tokenRef.current = '';
    clearAppSession();
    setAdultGateVerifiedState(false);
    setToken('');
    setPerson(null);
    personRoleRef.current = undefined;
    setChildren([]);
    setChildId('');
    setReport(null);
    setReview(null);
    setAdminOverview(null);
    setAdminChildren([]);
    setSelectedChild360(null);
    setAdminExercises([]);
    setEmailLogs([]);
    setContentQueue([]);
    setContentQueueError('');
    setSampleBatches([]);
    setAdminUsers([]);
    setOpsMetrics(null);
    setAuditEvents([]);
    setAssignments([]);
    setReason('');
    setSpecialistId('');
    setPassword('');
    setConfirmPassword('');
    setResetNewPasswordInput('');
    setCurrentPasswordInput('');
    setSecurityNewPasswordInput('');
    setNewEmailInput('');
    setEmailChangeCurrentPassword('');
    setEmailChangeChallengeId('');
    setEmailChangeCode('');
    setShowDeleteAccountConfirm(false);
    setDeleteAccountConfirmText('');
    setOtpChallengeId('');
    setOtpCode('');
    setAuthNotice('');
    setBusy(false);
    setError('');
  }

  async function reloadProfiles() {
    const current = ++generation.current;
    clearAudioUrl();
    setBusy(true);
    setBusyAction('reload-profiles');
    setReport(null);
    setReview(null);
    setAssignments([]);
    setError('');
    try {
      if (!canRoleAccessChildren(person?.role)) {
        await refresh('', person, token, true);
        return;
      }
      const scoped = ChildResponse.array().parse(await call('/children'));
      if (generation.current !== current) return;
      setChildren(scoped);
      const selected = scoped.some(child => child.id === childId) ? childId : scoped[0]?.id ?? '';
      setChildId(selected);
      await refresh(selected);
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  }

  useEffect(() => {
    reloadRef.current = () => {
      if (token) void reloadProfiles();
    };
  });

  useEffect(() => {
    const visibility = () => {
      if (document.hidden) {
        if (typeof document !== 'undefined') {
          document.querySelectorAll('audio').forEach(el => {
            if (!el.paused) el.pause();
          });
        }
        clearAudioUrl();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      generation.current++;
      clearAudioUrl();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  async function assignment(active: boolean, target = specialistId) {
    const current = ++generation.current;
    setBusy(true);
    setBusyAction('update-assignment');
    setReport(null);
    setReview(null);
    setAssignments([]);
    setError('');
    try {
      await call('/children/' + childId + '/assignments/' + target.trim(), 'PUT', { active });
      if (generation.current !== current) return;
      setSpecialistId('');
      await refresh();
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  }

  async function handleUpdateOwnedChildProfile(
    targetChildId: string,
    patch: {
      currentStage?:
        | 'STAGE_1_ARTICULATION'
        | 'STAGE_2_SYLLABLE_TONE'
        | 'STAGE_3_WORD_POSITION'
        | 'STAGE_4_PHRASE_CARRIER'
        | 'STAGE_5_DIALOGUE_STORY';
      focusPhonemePairs?: string[];
      dialectMode?: DialectModeType;
      learnerProfile?: LearnerProfileType;
      dailyGoalMinutes?: number;
    },
  ): Promise<boolean> {
    if (!targetChildId) return false;
    setError('');
    try {
      const raw = await call('/children/' + targetChildId + '/profile', 'PUT', patch);
      const updated = ChildResponse.parse(raw);
      setChildren(prev => prev.map(c => (c.id === updated.id ? updated : c)));
      setAuthNotice(`Đã cập nhật lộ trình & phương ngữ cho ${updated.nickname}.`);
      return true;
    } catch (cause) {
      setError(failure(cause));
      return false;
    }
  }

  async function openReview(attemptId: string) {
    const current = ++generation.current;
    if (typeof document !== 'undefined') {
      document.querySelectorAll('audio').forEach(el => {
        if (!el.paused) el.pause();
      });
    }
    clearAudioUrl();
    setBusy(true);
    setBusyAction('open-review');
    setReview(null);
    setReason('');
    setError('');
    try {
      const detail = ReviewDetailResponse.parse(await call('/attempts/' + attemptId + '/reviews'));
      if (generation.current !== current) return;
      setReview(detail);
      setDecision(detail.effectiveDecision ?? 'NEEDS_REVIEW');
      void playAttemptAudio(attemptId, { autoPreload: true });
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  }

  async function playAttemptAudio(attemptId: string, options?: { autoPreload?: boolean }) {
    const current = generation.current;
    clearAudioUrl();
    const myAudioGen = ++audioGenRef.current;
    const controller = new AbortController();
    audioAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    setAudioLoading(true);
    if (!options?.autoPreload) {
      setError('');
    }
    try {
      const response = await fetch(apiUrl + '/attempts/' + attemptId + '/audio', {
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token },
        signal: controller.signal,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({ code: 'NETWORK_ERROR' }));
        throw new Error(err.code ?? 'NETWORK_ERROR');
      }
      const blob = await response.blob();
      if (
        generation.current !== current ||
        audioGenRef.current !== myAudioGen ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      audioUrlRef.current = objectUrl;
      setAudioBlobUrl(objectUrl);
      if (!options?.autoPreload) {
        const detail = ReviewDetailResponse.parse(
          await call('/attempts/' + attemptId + '/reviews'),
        );
        if (generation.current === current && audioGenRef.current === myAudioGen) {
          setReview(detail);
        }
      }
    } catch (cause) {
      if (audioGenRef.current !== myAudioGen) {
        return;
      }
      if ((cause as Error)?.name === 'AbortError' && !timedOut) {
        return;
      }
      if (options?.autoPreload) {
        return;
      }
      if (generation.current === current) {
        setError(
          timedOut
            ? 'Quá thời gian tải bản ghi âm (15 giây). Vui lòng bấm thử lại.'
            : failure(cause),
        );
      }
    } finally {
      clearTimeout(timeoutId);
      if (audioGenRef.current === myAudioGen) {
        setAudioLoading(false);
      }
    }
  }

  async function createAdminExercise(payload: AdminExerciseSavePayload): Promise<boolean> {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const cleanTarget = payload.targetText.trim();
      const rawAccepted = payload.accepted
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
      const acceptedAnswers = Array.from(
        new Set(rawAccepted.includes(cleanTarget) ? rawAccepted : [cleanTarget, ...rawAccepted]),
      );
      const bodyPayload = {
        title: payload.title,
        targetText: cleanTarget,
        acceptedAnswers: acceptedAnswers.length ? acceptedAnswers : [cleanTarget],
        contentUnit: payload.contentUnit ?? 'PHRASE',
        interactionMode: payload.mode,
        maxAttempts: 5,
        ageBands:
          payload.ageBands && payload.ageBands.length > 0 ? payload.ageBands : ['4-6', '7-8'],
        promptImage: payload.image.trim() || null,
        modelAudio: payload.audio.trim() || null,
        mediaLicense: payload.license,
        mediaSource: payload.source,
        ...(payload.topic ? { topic: payload.topic } : {}),
        ...(payload.curriculumStage ? { curriculumStage: payload.curriculumStage } : {}),
        ...(payload.phonologicalPair ? { phonologicalPair: payload.phonologicalPair } : {}),
        ...(payload.minimalPairText !== undefined
          ? { minimalPairText: payload.minimalPairText }
          : {}),
        ...(payload.dialoguePrompt !== undefined ? { dialoguePrompt: payload.dialoguePrompt } : {}),
        ...(payload.dialoguePromptAudio !== undefined
          ? { dialoguePromptAudio: payload.dialoguePromptAudio }
          : {}),
      };
      if (payload.exerciseId) {
        await call('/admin/exercises/' + payload.exerciseId, 'PUT', bodyPayload);
      } else {
        await call('/admin/exercises', 'POST', bodyPayload);
      }
      if (generation.current === current) {
        setAuthNotice(
          payload.exerciseId
            ? 'Đã cập nhật nội dung bài học 5 Bậc.'
            : 'Đã lưu bài học 5 Bậc mới vào kho.',
        );
        await refresh(childId, person, token, true);
      }
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function changeExerciseStatus(id: string, status: 'DRAFT' | 'APPROVED' | 'DISABLED') {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await call('/admin/exercises/' + id + '/status', 'PUT', { status });
      if (generation.current === current) {
        setAuthNotice('Đã cập nhật trạng thái xuất bản của bài học.');
        await refresh(childId, person, token, true);
      }
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function handleBulkChangeExerciseStatus(
    exerciseIds: string[],
    status: 'DRAFT' | 'APPROVED' | 'DISABLED',
  ): Promise<boolean> {
    if (!exerciseIds.length) return false;
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const res = (await call('/admin/exercises/bulk-status', 'POST', {
        exerciseIds,
        status,
      })) as { updatedCount?: number };
      if (generation.current === current) {
        const count = typeof res?.updatedCount === 'number' ? res.updatedCount : exerciseIds.length;
        setAuthNotice(`Đã cập nhật trạng thái hàng loạt cho ${count} bài học trong kho 5 Bậc.`);
        await refresh(childId, person, token, true);
      }
      return true;
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
      return false;
    } finally {
      if (generation.current === current) {
        setBusy(false);
      }
    }
  }

  async function saveReview() {
    if (!review) return;
    const savedAttemptId = review.attemptId;
    const current = ++generation.current;
    setBusy(true);
    setBusyAction('save-review');
    setError('');
    try {
      await call(
        '/attempts/' + savedAttemptId + '/reviews/' + (review.effectiveRevision + 1),
        'PUT',
        { decision, reason },
      );
      if (generation.current === current) {
        await refresh();
        const detail = ReviewDetailResponse.parse(
          await call('/attempts/' + savedAttemptId + '/reviews'),
        );
        setReview(detail);
        setDecision(detail.effectiveDecision ?? 'NEEDS_REVIEW');
      }
    } catch (cause) {
      if (generation.current === current) {
        setError(failure(cause));
      }
    } finally {
      if (generation.current === current) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  }

  function selectWorkspaceSection(nextMode: WorkspaceSectionViewMode) {
    const safeMode = resolveSafeWorkspaceTabForRole(nextMode, personRoleRef.current);
    setWorkspaceViewMode(safeMode);
    setActiveNavId(safeMode);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (safeMode === 'overview') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', safeMode);
      }
      window.history.pushState({ tab: safeMode }, '', url.pathname + url.search);
    }
    requestAnimationFrame(() => scrollToTabSection(safeMode));
  }

  function handleSelectNav(tabId: string) {
    const safeMode = resolveSafeWorkspaceTabForRole(tabId, personRoleRef.current);
    setActiveNavId(safeMode);
    setWorkspaceViewMode(safeMode);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (safeMode === 'overview') {
        url.searchParams.delete('tab');
        window.history.pushState({ tab: 'overview' }, '', url.pathname + url.search);
      } else if (url.searchParams.get('tab') !== safeMode) {
        url.searchParams.set('tab', safeMode);
        window.history.pushState({ tab: safeMode }, '', url.pathname + url.search);
      }
    }
    requestAnimationFrame(() => scrollToTabSection(safeMode));
  }

  const sidebarItems = useMemo(() => {
    const items: Array<{ id: WorkspaceSectionViewMode; icon: PopIconName; label: string }> = [
      {
        id: 'overview',
        icon: isAdminConsoleRole(person?.role) ? 'chart' : 'sparkles',
        label: 'Tổng quan',
      },
    ];
    if (canRoleAccessChildren(person?.role)) {
      items.push(
        { id: 'report', icon: 'layers', label: 'Báo cáo & Chủ đề' },
        { id: 'plan', icon: 'calendar', label: 'Kế hoạch luyện tập' },
        { id: 'review', icon: 'volume-wave', label: 'Nhật ký & Nghe lại' },
        { id: 'games', icon: 'gamepad', label: 'Trò chơi giọng nói' },
        { id: 'assigned', icon: 'users', label: 'Hồ sơ & Đồng hành' },
      );
    }
    if (isAdminConsoleRole(person?.role)) {
      if (person?.role === 'ADMIN') {
        items.push(
          { id: 'children', icon: 'heart', label: 'Hồ sơ các bé' },
          { id: 'accounts', icon: 'users', label: 'Tài khoản' },
        );
      }
      if (person?.role === 'ADMIN' || person?.role === 'CONTENT_EDITOR') {
        items.push(
          { id: 'catalog', icon: 'book', label: 'Học liệu 5 Bậc' },
          { id: 'queue', icon: 'clipboard', label: 'Kiểm duyệt' },
          { id: 'voice-lab', icon: 'mic', label: 'Thử nhận dạng giọng' },
        );
      }
      if (person?.role === 'ADMIN' || person?.role === 'AUDITOR') {
        items.push({ id: 'ops', icon: 'sliders', label: 'Vận hành' });
      }
    }
    items.push({ id: 'security', icon: 'lock', label: 'Bảo mật & Mật khẩu' });
    return items;
  }, [person?.role]);

  const commandPaletteActions = useMemo(() => {
    const list: Array<{
      id: string;
      icon: PopIconName;
      title: string;
      subtitle: string;
      href?: string;
      run?: () => void;
    }> = [];

    for (const nav of sidebarItems) {
      list.push({
        id: `nav:${nav.id}`,
        icon: nav.icon,
        title: `Mở: ${nav.label}`,
        subtitle: 'Điều hướng nhanh trong không gian quản trị',
        run: () => selectWorkspaceSection(nav.id),
      });
    }

    for (const childItem of children) {
      list.push({
        id: `child:${childItem.id}`,
        icon: 'user',
        title: `Chuyển sang hồ sơ: ${childItem.nickname}`,
        subtitle: childItem.consentActive ? 'Đang bật đồng ý thu âm' : 'Chưa bật đồng ý thu âm',
        run: () => {
          setChildId(childItem.id);
          void refresh(childItem.id);
        },
      });
    }

    for (const adminChild of adminChildren.slice(0, 12)) {
      list.push({
        id: `admin-child:${adminChild.id}`,
        icon: 'heart',
        title: `Mở hồ sơ: ${adminChild.nickname}`,
        subtitle: `Phụ huynh ${adminChild.guardianMaskedEmail} · ${adminChild.ageBand} tuổi`,
        run: () => {
          selectWorkspaceSection('children');
          void handleSelectAdminChild360(adminChild.id);
        },
      });
    }

    list.push(
      {
        id: 'theme:toggle',
        icon: adultTheme === 'adult-dark' ? 'sun' : 'moon',
        title:
          adultTheme === 'adult-dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối',
        subtitle: 'Đổi bảng màu hiển thị ngay trên phiên hiện tại',
        run: () => {
          userToggledThemeRef.current = true;
          setAdultTheme(prev => (prev === 'adult-light' ? 'adult-dark' : 'adult-light'));
        },
      },
      {
        id: 'route:home',
        icon: 'mic',
        title: 'Về Phòng Luyện Nói & Trò chơi giọng nói',
        subtitle: 'Màn hình Gia đình & Bé',
        href: '/',
      },
      {
        id: 'route:library',
        icon: 'volume-wave',
        title: 'Mở Kho Giọng Mẫu Tiếng Việt',
        subtitle: '30 chủ đề học liệu & giọng đọc người thật',
        href: '/library',
      },
      {
        id: 'route:voice-lab',
        icon: 'sparkles',
        title: 'Mở Phòng Thử Giọng Nón Lá',
        subtitle: 'Đối chiếu cặp âm L / N & khẩu hình tiếng Việt',
        href: '/voice-lab',
      },
    );

    const needle = stripVietnameseDiacritics(cmdkQuery.trim().toLowerCase());
    if (!needle) return list;
    return list.filter(item =>
      stripVietnameseDiacritics(`${item.title} ${item.subtitle}`.toLowerCase()).includes(needle),
    );
  }, [sidebarItems, children, adminChildren, adultTheme, cmdkQuery]);

  const guardianActiveSection: GuardianDashboardSection =
    workspaceViewMode === 'assigned' ||
    workspaceViewMode === 'report' ||
    workspaceViewMode === 'review' ||
    workspaceViewMode === 'plan' ||
    workspaceViewMode === 'games'
      ? workspaceViewMode
      : 'overview';

  const adminActiveSection: AdminConsoleSection =
    workspaceViewMode === 'children' ||
    workspaceViewMode === 'accounts' ||
    workspaceViewMode === 'catalog' ||
    workspaceViewMode === 'editor' ||
    workspaceViewMode === 'content' ||
    workspaceViewMode === 'queue' ||
    workspaceViewMode === 'voice-lab' ||
    workspaceViewMode === 'ops' ||
    workspaceViewMode === 'email-logs' ||
    workspaceViewMode === 'audit'
      ? workspaceViewMode
      : 'overview';

  const confirmMismatch =
    authMode === 'REGISTER_OTP' && confirmPassword.length > 0 && password !== confirmPassword;
  const handleGuardianUnifiedRefresh = () => {
    void reloadProfiles();
  };
  const showTopbarRefresh =
    workspaceViewMode === 'security' || !person || !canRoleAccessChildren(person.role);

  return (
    <main
      id="speakup-main-content"
      tabIndex={-1}
      className="adult-workspace"
      data-theme={adultTheme}
      data-testid={`workspace.root.${routeScope}`}
    >
      <AppHeader
        surface="workspace"
        userRole={person?.role}
        userEmail={displayAccountEmail}
        activeNavId={activeNavId}
        onSelectNav={handleSelectNav}
        hideRoleNav={true}
        rightAction={
          <div className="workspace-header-actions">
            {token && (
              <button
                type="button"
                className="secondary cmdk-trigger-btn"
                aria-label="Lệnh nhanh (Ctrl+K)"
                onClick={event => {
                  cmdkLastFocusRef.current = event.currentTarget;
                  setCmdkQuery('');
                  setCmdkOpen(true);
                }}
                data-testid="workspace.cmdk.trigger"
              >
                <PopIcon name="search" size={16} />
                <span>Lệnh nhanh (Ctrl+K)</span>
              </button>
            )}
            <button
              type="button"
              className="secondary theme-toggle-btn"
              aria-label={adultTheme === 'adult-dark' ? 'Giao diện sáng' : 'Giao diện tối'}
              onClick={() => {
                userToggledThemeRef.current = true;
                setAdultTheme(prev => (prev === 'adult-light' ? 'adult-dark' : 'adult-light'));
              }}
              aria-pressed={adultTheme === 'adult-dark'}
              data-testid="workspace.theme-toggle"
            >
              <PopIcon name={adultTheme === 'adult-dark' ? 'sun' : 'moon'} size={16} />
              <span>{adultTheme === 'adult-dark' ? 'Giao diện sáng' : 'Giao diện tối'}</span>
            </button>
          </div>
        }
      />

      {error && (
        <p className="error" role="alert" data-testid="workspace.error">
          {error}
        </p>
      )}
      {authNotice && (
        <p role="status" className="panel auth-notice-banner" data-testid="auth.notice">
          {authNotice}
        </p>
      )}

      {!token ? (
        <form
          className="panel auth auth-card"
          onSubmit={event => {
            event.preventDefault();
            if (otpChallengeId) void verifyOtpStep();
            else void login();
          }}
          data-testid="workspace.auth.form"
        >
          <div className="intro workspace-auth-intro">
            <p className="eyebrow">ĐĂNG NHẬP DÀNH CHO NGƯỜI LỚN</p>
            <h1>Không gian Gia đình, Biên tập &amp; Quản trị</h1>
            <p>
              Theo dõi việc luyện nói của bé, biên tập bài học 5 Bậc và quản lý tài khoản ở cùng một nơi.
            </p>
          </div>
          <div
            className="auth-tabs auth-tabs-spaced"
            role="tablist"
            aria-label="Chọn chế độ xác thực"
            onKeyDown={event => {
              const modes: Array<'LOGIN' | 'REGISTER_OTP' | 'FORGOT_PASSWORD'> = [
                'LOGIN',
                'REGISTER_OTP',
                'FORGOT_PASSWORD',
              ];
              const currentIndex = modes.indexOf(authMode);
              if (currentIndex === -1) return;
              let nextIndex = -1;
              if (event.key === 'ArrowRight') {
                nextIndex = (currentIndex + 1) % modes.length;
              } else if (event.key === 'ArrowLeft') {
                nextIndex = (currentIndex - 1 + modes.length) % modes.length;
              } else if (event.key === 'Home') {
                nextIndex = 0;
              } else if (event.key === 'End') {
                nextIndex = modes.length - 1;
              }
              if (nextIndex !== -1) {
                event.preventDefault();
                const nextMode = modes[nextIndex]!;
                void switchAuthTab(nextMode);
                const tabs =
                  event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                tabs[nextIndex]?.focus();
              }
            }}
          >
            <button
              id="workspace-auth-tab-login"
              type="button"
              role="tab"
              aria-selected={authMode === 'LOGIN'}
              aria-controls="workspace-auth-tabpanel"
              tabIndex={authMode === 'LOGIN' ? 0 : -1}
              className={authMode === 'LOGIN' ? 'auth-tab active' : 'auth-tab secondary'}
              data-testid="auth.tab.login"
              onClick={() => void switchAuthTab('LOGIN')}
            >
              Đăng nhập
            </button>
            <button
              id="workspace-auth-tab-register"
              type="button"
              role="tab"
              aria-selected={authMode === 'REGISTER_OTP'}
              aria-controls="workspace-auth-tabpanel"
              tabIndex={authMode === 'REGISTER_OTP' ? 0 : -1}
              className={authMode === 'REGISTER_OTP' ? 'auth-tab active' : 'auth-tab secondary'}
              data-testid="auth.tab.register"
              onClick={() => void switchAuthTab('REGISTER_OTP')}
            >
              Tạo tài khoản
            </button>
            <button
              id="workspace-auth-tab-forgot"
              type="button"
              role="tab"
              aria-selected={authMode === 'FORGOT_PASSWORD'}
              aria-controls="workspace-auth-tabpanel"
              tabIndex={authMode === 'FORGOT_PASSWORD' ? 0 : -1}
              className={authMode === 'FORGOT_PASSWORD' ? 'auth-tab active' : 'auth-tab secondary'}
              data-testid="auth.tab.forgot"
              onClick={() => void switchAuthTab('FORGOT_PASSWORD')}
            >
              Quên mật khẩu
            </button>
          </div>
          <div
            id="workspace-auth-tabpanel"
            role="tabpanel"
            aria-labelledby={
              authMode === 'REGISTER_OTP'
                ? 'workspace-auth-tab-register'
                : authMode === 'FORGOT_PASSWORD'
                  ? 'workspace-auth-tab-forgot'
                  : 'workspace-auth-tab-login'
            }
          >
            {authMode !== 'LOGIN' && (
              <h2>
                {authMode === 'REGISTER_OTP'
                  ? 'Đăng ký phụ huynh qua OTP Email'
                  : 'Khôi phục mật khẩu qua OTP Email'}
              </h2>
            )}
            {!otpChallengeId ? (
              <>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    required
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    autoComplete="username"
                    placeholder="ban@example.com"
                  />
                </label>
                {authMode !== 'FORGOT_PASSWORD' && (
                  <PasswordField
                    label={authMode === 'REGISTER_OTP' ? 'Mật khẩu mới (từ 12 ký tự)' : 'Mật khẩu'}
                    name="password"
                    value={password}
                    onChange={setPassword}
                    showPassword={showPassword}
                    onToggleShowPassword={() => setShowPassword(prev => !prev)}
                    minLength={authMode === 'REGISTER_OTP' ? 12 : 8}
                    autoComplete={authMode === 'REGISTER_OTP' ? 'new-password' : 'current-password'}
                    placeholder={
                      authMode === 'REGISTER_OTP'
                        ? 'Tối thiểu 12 ký tự, gồm chữ và số'
                        : 'Nhập mật khẩu của bạn'
                    }
                  />
                )}
                {authMode === 'REGISTER_OTP' && (
                  <>
                    <PasswordStrengthMeter password={password} />
                    <label>
                      Nhập lại mật khẩu
                      <input
                        name="confirmPassword"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={event => setConfirmPassword(event.target.value)}
                        autoComplete="new-password"
                        placeholder="Nhập lại đúng mật khẩu ở trên"
                        aria-invalid={confirmMismatch}
                        data-testid="auth.register.confirm-password"
                      />
                      {confirmPassword.length > 0 && (
                        <small className={confirmMismatch ? 'field-hint invalid' : 'field-hint valid'}>
                          {confirmMismatch
                            ? 'Hai mật khẩu chưa khớp.'
                            : 'Mật khẩu xác nhận đã khớp.'}
                        </small>
                      )}
                    </label>
                  </>
                )}
                <button
                  type="submit"
                  className="auth-submit"
                  disabled={busy || confirmMismatch}
                  data-testid="auth.submit"
                >
                  {busy
                    ? 'Đang xử lý…'
                    : authMode === 'REGISTER_OTP'
                      ? 'Gửi mã xác thực đăng ký'
                      : authMode === 'FORGOT_PASSWORD'
                        ? 'Gửi mã OTP đặt lại mật khẩu'
                        : 'Đăng nhập'}
                </button>
              </>
            ) : (
              <>
                {authMode === 'FORGOT_PASSWORD' && (
                  <>
                    <PasswordField
                      label="Mật khẩu mới (tối thiểu 12 ký tự)"
                      name="newPassword"
                      value={resetNewPasswordInput}
                      onChange={setResetNewPasswordInput}
                      showPassword={showPassword}
                      onToggleShowPassword={() => setShowPassword(prev => !prev)}
                      minLength={12}
                      autoComplete="new-password"
                      inputTestId="auth.reset.new-password"
                    />
                    <PasswordStrengthMeter password={resetNewPasswordInput} />
                  </>
                )}
                <OtpCodeInput
                  value={otpCode}
                  onChange={setOtpCode}
                  onSubmit={code => void verifyOtpStep(code)}
                  onResend={() => handleResendAuthOtp()}
                  onCancel={handleCancelAuthOtp}
                  expiresInSeconds={otpExpiresIn}
                  resendCooldownSeconds={otpCooldown}
                  disabled={busy}
                  recipientMasked={otpRecipientMasked}
                  autoSubmit={
                    authMode !== 'FORGOT_PASSWORD' || resetNewPasswordInput.trim().length >= 12
                  }
                />
              </>
            )}
          </div>
        </form>
      ) : !adultGateVerified ? (
        <section className="panel" data-testid="workspace.parent-gate-locked">
          <h1>Cổng dành cho người lớn đang khóa</h1>
          <p className="muted">
            Vui lòng hoàn thành phép tính xác nhận người lớn để mở bảng điều khiển.
          </p>
          <ParentGateModal
            open={true}
            onVerified={() => {
              setAdultGateVerified(true);
              setAdultGateVerifiedState(true);
            }}
            onCancel={() => {
              if (typeof window !== 'undefined') {
                window.location.replace('/');
              }
            }}
          />
        </section>
      ) : (
        <div className="adult-workspace-shell" data-testid="workspace.shell">
          <h1 className="sr-only">Không gian quản trị &amp; đồng hành SpeakUp Kids</h1>
          <aside
            className="adult-sidebar-rail panel"
            aria-label="Thanh điều hướng phân hệ"
            data-testid="workspace.sidebar.rail"
          >
            <div className="adult-sidebar-head">
              <span className="eyebrow">MỤC CHÍNH</span>
            </div>

            <nav
              className="adult-sidebar-nav workspace-sidebar-nav"
              aria-label="Phân khu chức năng"
              data-testid={
                isAdminConsoleRole(person?.role)
                  ? 'admin.section-tabs'
                  : 'guardian.section-tabs'
              }
            >
              {sidebarItems.map(item => {
                const isItemActive =
                  workspaceViewMode === item.id ||
                  (item.id === 'queue' && workspaceViewMode === 'content');
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={
                      isItemActive
                        ? 'adult-sidebar-link adult-sidebar-link-active'
                        : 'adult-sidebar-link'
                    }
                    title={item.label}
                    aria-label={item.label}
                    aria-current={isItemActive ? 'page' : undefined}
                    onClick={() => selectWorkspaceSection(item.id)}
                    data-testid={`workspace.sidebar.item.${item.id}`}
                  >
                    <span className="adult-sidebar-link-icon" aria-hidden="true">
                      <PopIcon name={item.icon} size={18} />
                    </span>
                    <span className="adult-sidebar-link-text">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="adult-sidebar-shortcuts">
              <span className="eyebrow">LIÊN KẾT NHANH</span>
              <Link href="/" className="adult-sidebar-route-link">
                <PopIcon name="gamepad" size={16} />
                <span>Góc Luyện nói &amp; Trò chơi</span>
              </Link>
              <Link href="/library" className="adult-sidebar-route-link">
                <PopIcon name="volume-wave" size={16} />
                <span>Kho giọng mẫu 30 chủ đề</span>
              </Link>
              <Link href="/voice-lab" className="adult-sidebar-route-link">
                <PopIcon name="mic" size={16} />
                <span>Phòng thử giọng đối âm</span>
              </Link>
              <Link
                href="/phu-huynh"
                className="adult-sidebar-route-link"
                data-testid="workspace.shortcut.phu-huynh"
              >
                <PopIcon name="chart" size={16} />
                <span>Bảng tiến độ Phụ huynh</span>
              </Link>
              {(person?.role === 'ADMIN' || person?.role === 'CONTENT_EDITOR') && (
                <Link
                  href="/quan-tri/thu-mau"
                  className="adult-sidebar-route-link"
                  data-testid="workspace.shortcut.thu-mau"
                >
                  <PopIcon name="headphones" size={16} />
                  <span>Phòng thu mẫu giọng Bắc</span>
                </Link>
              )}
            </div>
          </aside>

          <div className="adult-workspace-main">
            <header
              className="workspace-topbar-compact adult-toolbar panel"
              data-testid="workspace.toolbar"
            >
              <div className="workspace-topbar-left" data-testid="workspace.role-nav">
                <strong>
                  {person?.role === 'ADMIN'
                    ? 'Quản trị hệ thống'
                    : person?.role === 'CONTENT_EDITOR'
                      ? 'Biên tập học liệu'
                      : person?.role === 'AUDITOR'
                        ? 'Giám sát vận hành'
                        : person?.role === 'SPECIALIST' || person?.role === 'SUPERVISOR'
                          ? 'Chuyên viên & Giám sát'
                          : 'Gia đình & Phụ huynh'}
                </strong>
                <span className="muted" aria-hidden="true">
                  ·
                </span>
                <span className="muted">
                  {sidebarItems.find(
                    item =>
                      item.id === workspaceViewMode ||
                      (item.id === 'queue' && workspaceViewMode === 'content'),
                  )?.label ?? 'Tổng quan'}
                </span>
              </div>
              <div className="workspace-topbar-right actions no-margin">
                {(person?.role === 'ADMIN' || person?.role === 'CONTENT_EDITOR') && (
                  <Link
                    href="/quan-tri/thu-mau"
                    className="secondary button-link"
                    data-testid="workspace.toolbar.thu-mau"
                  >
                    <PopIcon name="headphones" size={15} />
                    <span>Phòng thu mẫu</span>
                  </Link>
                )}
                {showTopbarRefresh && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => void refresh(childId, person, token, true)}
                    data-testid="workspace.refresh-btn"
                  >
                    <PopIcon name="refresh" size={15} />
                    <span>Làm mới</span>
                  </button>
                )}
              </div>
            </header>

            {workspaceViewMode === 'security' && (
              <div
                className="guardian-focus-banner"
                data-testid="workspace.security-focused-banner"
              >
                <span>
                  Phần đang mở: <strong>Bảo mật tài khoản, mật khẩu &amp; email OTP</strong>
                </span>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => selectWorkspaceSection('overview')}
                >
                  Về trang tổng quan
                </button>
              </div>
            )}

            {workspaceViewMode !== 'security' &&
              guardianActiveSection === 'overview' &&
              person &&
              canRoleAccessChildren(person.role) && (
                <div
                  className="guardian-focus-banner"
                  data-testid="workspace.guardian-overview-phu-huynh-note"
                >
                  <span>
                    {person.role === 'SPECIALIST' || person.role === 'SUPERVISOR'
                      ? 'Mở Bảng Tiến Độ Hằng Ngày để xem lộ trình 4 mức thành thạo và xuất phiếu tổng hợp tuần A4 cho gia đình.'
                      : 'Mở Góc Phụ Huynh để xem bảng tiến độ 4 mức hằng ngày và in phiếu theo dõi tuần A4.'}
                  </span>
                  <Link
                    href="/phu-huynh"
                    className="secondary button-link"
                    data-testid="workspace.overview.open-phu-huynh"
                  >
                    <PopIcon name="chart" size={15} />
                    <span>
                      {person.role === 'SPECIALIST' || person.role === 'SUPERVISOR'
                        ? 'Mở Bảng Tiến Độ'
                        : 'Mở Góc Phụ Huynh'}
                    </span>
                  </Link>
                </div>
              )}

            {workspaceViewMode !== 'security' && person && isAdminConsoleRole(person.role) && (
              <AdminConsole
                apiUrl={apiUrl}
                authToken={token}
                userRole={person.role}
                busy={busy}
                activeSection={adminActiveSection}
                onSelectSection={sec => selectWorkspaceSection(sec)}
                adminOverview={adminOverview}
                adminChildren={adminChildren}
                adminChildrenLoading={adminChildrenLoading}
                selectedChild360={selectedChild360}
                selectedChild360Loading={selectedChild360Loading}
                adminAttemptAudioUrls={adminAttemptAudioUrls}
                adminAttemptAudioLoadingId={adminAttemptAudioLoadingId}
                onFilterAdminChildren={filters => void fetchAdminChildrenList(filters)}
                onSelectAdminChild360={targetId => void handleSelectAdminChild360(targetId)}
                onCreateAdminChild={payload => handleCreateAdminChild(payload)}
                onUpdateAdminChild={(targetId, patch) => handleUpdateAdminChild(targetId, patch)}
                onDeleteAdminChild={targetId => handleDeleteAdminChild(targetId)}
                onSaveAdminChildPlan={(targetId, payload) =>
                  handleSaveAdminChildPlan(targetId, payload)
                }
                onPlayAdminChildAttemptAudio={(targetId, attemptId) =>
                  void handlePlayAdminChildAttemptAudio(targetId, attemptId)
                }
                contentQueue={contentQueue}
                contentTotalCount={contentTotalCount}
                contentNextCursor={contentNextCursor}
                contentPageIndex={contentCursorStack.length - 1}
                canPrevContentPage={contentCursorStack.length > 1}
                contentQueueLoading={contentQueueLoading}
                contentQueueError={contentQueueError}
                onNextContentPage={() => {
                  if (contentNextCursor) {
                    void fetchFilteredContentQueue(activeContentFilters, contentNextCursor, [
                      ...contentCursorStack,
                      contentNextCursor,
                    ]);
                  }
                }}
                onPrevContentPage={() => {
                  if (contentCursorStack.length > 1) {
                    const nextStack = contentCursorStack.slice(0, -1);
                    const prevCursor = nextStack[nextStack.length - 1] ?? null;
                    void fetchFilteredContentQueue(activeContentFilters, prevCursor, nextStack);
                  }
                }}
                sampleBatches={sampleBatches}
                adminExercises={adminExercises}
                emailLogs={emailLogs}
                adminUsers={adminUsers}
                opsMetrics={opsMetrics}
                auditEvents={auditEvents}
                onFilterQueue={filters => void fetchFilteredContentQueue(filters, null, [null])}
                onDecideContentItem={(id, dec, note) =>
                  void handleDecideContentSample(id, dec, note)
                }
                onBulkDecideContentItems={(ids, dec, note) =>
                  void handleBulkDecideContentItems(ids, dec, note)
                }
                onSubmitSampleBatch={params => void handleSubmitSampleBatch(params)}
                onChangeExerciseStatus={(id, status) => void changeExerciseStatus(id, status)}
                onBulkChangeExerciseStatus={(ids, status) =>
                  handleBulkChangeExerciseStatus(ids, status)
                }
                onCreateAdminExercise={payload => createAdminExercise(payload)}
                onGenerateAiContentDraft={async payload =>
                  (await call('/ai/content-draft', 'POST', payload)) as z.infer<
                    typeof AiContentDraftResponse
                  >
                }
                onCreateUser={payload => handleCreateAdminUser(payload)}
                onUpdateUser={(userId, patch) => handleUpdateAdminUser(userId, patch)}
              />
            )}

            {workspaceViewMode !== 'security' && person && canRoleAccessChildren(person.role) && (
              <GuardianDashboard
                apiUrl={apiUrl}
                token={token}
                person={person}
                childrenList={children}
                childId={childId}
                from={from}
                to={to}
                timeZone={timeZone}
                busy={busy}
                busyAction={busyAction}
                activeSection={guardianActiveSection}
                onSelectSection={sec => selectWorkspaceSection(sec)}
                onUpdateChildProfile={(targetId, patch) =>
                  handleUpdateOwnedChildProfile(targetId, patch)
                }
                report={report}
                review={review}
                audioBlobUrl={audioBlobUrl}
                audioLoading={audioLoading}
                assignments={assignments}
                specialistId={specialistId}
                decision={decision}
                reason={reason}
                onSelectChild={nextId => {
                  setChildId(nextId);
                  setActiveChildId(nextId);
                  void refresh(nextId);
                }}
                onDeleteChild={targetId => void handleDeleteChild(targetId)}
                onChangeFrom={setFrom}
                onChangeTo={setTo}
                onChangeTimeZone={setTimeZone}
                onRefreshReport={handleGuardianUnifiedRefresh}
                onReloadProfiles={handleGuardianUnifiedRefresh}
                onChangeSpecialistId={setSpecialistId}
                onUpdateAssignment={(active, targetId) => void assignment(active, targetId)}
                onOpenReview={attemptId => void openReview(attemptId)}
                onPlayAttemptAudio={attemptId => void playAttemptAudio(attemptId)}
                onChangeDecision={setDecision}
                onChangeReason={setReason}
                onSaveReview={() => void saveReview()}
                onRequestAiWeeklySummary={async payload => {
                  const res = (await call('/ai/weekly-summary', 'POST', payload)) as {
                    summary: string;
                    usedFallback: boolean;
                    provenance?: { modelId?: string; validatorResult?: string };
                  };
                  return {
                    summary: res.summary,
                    modelId: res.provenance?.modelId ?? 'local-ai',
                    validatorResult: res.provenance?.validatorResult ?? 'PASS',
                    usedFallback: Boolean(res.usedFallback),
                  };
                }}
              />
            )}

            {(workspaceViewMode === 'security' ||
              (workspaceViewMode === 'overview' && !isAdminConsoleRole(person?.role))) && (
              <details
                className={
                  workspaceViewMode === 'overview'
                    ? 'panel security-overview-details'
                    : 'panel'
                }
                data-testid="adult.security.panel"
                id="adult-security-panel"
                open={activeNavId === 'security' || workspaceViewMode === 'security'}
              >
                <summary>
                  <strong>
                    <PopIcon name="lock" size={16} />{' '}
                    <span>
                      Bảo mật tài khoản, Đổi mật khẩu &amp; Quản lý thiết bị ({displayAccountEmail})
                    </span>
                  </strong>
                </summary>
                <p className="muted">
                  Trạng thái xác thực 2 lớp (2FA):{' '}
                  {person?.role === 'ADMIN'
                    ? 'Đang bật (bắt buộc với Quản trị viên)'
                    : 'Tùy chọn qua OTP Email'}
                  .
                </p>
                <div className="security-forms-grid">
                  <form
                    className="security-form-card"
                    onSubmit={e => {
                      e.preventDefault();
                      void handleChangePassword();
                    }}
                  >
                    <h3>Đổi mật khẩu</h3>
                    <PasswordField
                      label="Mật khẩu hiện tại"
                      name="currentPassword"
                      value={currentPasswordInput}
                      onChange={setCurrentPasswordInput}
                      showPassword={showPassword}
                      onToggleShowPassword={() => setShowPassword(prev => !prev)}
                      autoComplete="current-password"
                      disabled={busy}
                      inputTestId="security.password.current"
                    />
                    <label>
                      Mật khẩu mới (từ 12 ký tự)
                      <input
                        name="newPassword"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={12}
                        disabled={busy}
                        value={securityNewPasswordInput}
                        onChange={e => setSecurityNewPasswordInput(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Tối thiểu 12 ký tự, gồm chữ và số"
                        data-testid="security.password.new"
                      />
                    </label>
                    {securityNewPasswordInput.length > 0 && (
                      <PasswordStrengthMeter password={securityNewPasswordInput} />
                    )}
                    <button
                      type="submit"
                      className="secondary full-width"
                      disabled={busy}
                      data-testid="security.password.submit"
                    >
                      {busy ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
                    </button>
                  </form>

                  <div className="security-form-card">
                    <h3>Đổi địa chỉ email nhận OTP</h3>
                    {!emailChangeChallengeId ? (
                      <form
                        onSubmit={e => {
                          e.preventDefault();
                          void handleRequestEmailChange();
                        }}
                      >
                        <label>
                          Email mới
                          <input
                            name="newEmail"
                            type="email"
                            required
                            disabled={busy}
                            value={newEmailInput}
                            onChange={e => setNewEmailInput(e.target.value)}
                            placeholder="email-moi@example.com"
                            data-testid="security.email.new"
                          />
                        </label>
                        <label>
                          Xác nhận mật khẩu hiện tại
                          <input
                            name="emailChangeCurrentPassword"
                            type={showPassword ? 'text' : 'password'}
                            required
                            disabled={busy}
                            value={emailChangeCurrentPassword}
                            onChange={e => setEmailChangeCurrentPassword(e.target.value)}
                            autoComplete="current-password"
                            data-testid="security.email.password"
                          />
                        </label>
                        <button
                          type="submit"
                          className="secondary full-width"
                          disabled={busy}
                          data-testid="security.email.request"
                        >
                          {busy ? 'Đang gửi mã…' : 'Gửi OTP tới email mới'}
                        </button>
                      </form>
                    ) : (
                      <OtpCodeInput
                        value={emailChangeCode}
                        onChange={setEmailChangeCode}
                        onSubmit={code => void handleVerifyEmailChange(code)}
                        onResend={() => handleResendEmailChangeOtp()}
                        onCancel={handleCancelEmailChangeOtp}
                        expiresInSeconds={emailChangeExpiresIn}
                        resendCooldownSeconds={emailChangeCooldown}
                        disabled={busy}
                        recipientMasked={otpRecipientMasked}
                      />
                    )}
                  </div>
                </div>

                {person?.role === 'PARENT' && (
                  <div
                    className="danger-zone-card section-top-gap"
                    data-testid="workspace.delete-account-section"
                  >
                    <div className="adult-toolbar">
                      <div>
                        <strong>Xóa vĩnh viễn tài khoản người giám hộ</strong>
                        <p className="muted">
                          Thao tác này thu hồi quyền đồng ý, xóa vĩnh viễn tài khoản chính và toàn
                          bộ hồ sơ, bản thu âm liên quan.
                        </p>
                      </div>
                      {!showDeleteAccountConfirm && (
                        <button
                          type="button"
                          className="secondary danger-outline-btn"
                          disabled={busy}
                          onClick={() => {
                            setShowDeleteAccountConfirm(true);
                            setDeleteAccountConfirmText('');
                          }}
                          data-testid="workspace.delete-account-trigger"
                        >
                          Xóa tài khoản…
                        </button>
                      )}
                    </div>

                    {showDeleteAccountConfirm && (
                      <form
                        className="danger-confirm-box mt-10"
                        onSubmit={e => {
                          e.preventDefault();
                          void handleDeleteAccount();
                        }}
                      >
                        <label>
                          Nhập đúng cụm chữ <strong>XÓA TÀI KHOẢN</strong> để xác nhận xóa vĩnh
                          viễn:
                          <input
                            name="confirmDeleteAccount"
                            value={deleteAccountConfirmText}
                            onChange={e => setDeleteAccountConfirmText(e.target.value)}
                            placeholder="XÓA TÀI KHOẢN"
                            autoComplete="off"
                            disabled={busy}
                            data-testid="workspace.delete-account-confirm-input"
                          />
                        </label>
                        <div className="actions">
                          <button
                            type="submit"
                            className="danger-btn"
                            disabled={
                              busy || !isDeleteAccountConfirmationValid(deleteAccountConfirmText)
                            }
                            title={
                              !isDeleteAccountConfirmationValid(deleteAccountConfirmText)
                                ? 'Nhập đúng cụm chữ XÓA TÀI KHOẢN để mở khóa nút xác nhận'
                                : undefined
                            }
                            data-testid="workspace.delete-account-btn"
                          >
                            Xác nhận xóa vĩnh viễn tài khoản
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => {
                              setShowDeleteAccountConfirm(false);
                              setDeleteAccountConfirmText('');
                            }}
                          >
                            Hủy
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </details>
            )}
          </div>
        </div>
      )}

      {token && cmdkOpen && (
        <div
          className="cmdk-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Bảng lệnh nhanh người lớn"
          data-testid="workspace.cmdk.modal"
          onClick={e => {
            if (e.target === e.currentTarget) closeCmdk();
          }}
        >
          <div ref={cmdkDialogRef} className="cmdk-dialog panel">
            <div className="cmdk-header">
              <input
                ref={cmdkInputRef}
                type="search"
                autoFocus
                className="cmdk-search-input"
                value={cmdkQuery}
                onChange={e => setCmdkQuery(e.target.value)}
                onKeyDown={e => {
                  if (
                    e.key === 'Enter' &&
                    commandPaletteActions.length === 0 &&
                    cmdkQuery.trim().length >= 3 &&
                    !cmdkAiBusy
                  ) {
                    e.preventDefault();
                    void handleAskCmdkAi();
                  }
                }}
                placeholder="Tìm nhanh phân hệ, mở hồ sơ của bé, đổi chế độ sáng/tối…"
                aria-label="Tìm lệnh điều hướng nhanh"
                data-testid="workspace.cmdk.input"
              />
              <button
                type="button"
                className="secondary cmdk-close-btn"
                onClick={closeCmdk}
                data-testid="workspace.cmdk.close"
              >
                Đóng (Esc)
              </button>
            </div>
            <div className="cmdk-ai-bar">
              <button
                type="button"
                className="secondary"
                disabled={cmdkAiBusy || cmdkQuery.trim().length < 3}
                title={
                  cmdkQuery.trim().length < 3
                    ? 'Nhập tối thiểu 3 ký tự vào ô tìm kiếm để tra cứu hướng dẫn'
                    : undefined
                }
                aria-busy={cmdkAiBusy}
                onClick={() => void handleAskCmdkAi()}
                data-testid="workspace.cmdk.ask-ai"
              >
                <PopIcon name="sparkles" size={15} />
                <span>
                  {cmdkAiBusy
                    ? 'Đang tra cứu hướng dẫn…'
                    : 'Tra cứu hướng dẫn đồng hành'}
                </span>
              </button>
              <span className="muted">
                {cmdkQuery.trim().length < 3
                  ? 'Nhập tối thiểu 3 ký tự ở ô trên để hỏi tài liệu hướng dẫn'
                  : 'Chỉ tra cứu tài liệu hướng dẫn, không gửi thông tin của bé'}
              </span>
            </div>
            {cmdkAiError && (
              <p className="error" role="alert" data-testid="workspace.cmdk.ai-error">
                {cmdkAiError}
              </p>
            )}
            {cmdkAiResult && (
              <div
                className="cmdk-ai-answer"
                aria-live="polite"
                data-testid="workspace.cmdk.ai-answer"
              >
                <div>
                  <span className="badge badge-info">{cmdkAiResult.aiBadge}</span>{' '}
                  <strong>
                    {cmdkAiResult.isMedicalRefusal || cmdkAiResult.isPromptInjection
                      ? 'Từ chối theo bộ lọc an toàn nội dung'
                      : 'Trả lời từ bộ hướng dẫn đồng hành'}
                  </strong>{' '}
                  <small className="muted">
                    ({cmdkAiResult.metaLabel} · {cmdkAiResult.disclaimer})
                  </small>
                </div>
                <p>{cmdkAiResult.answer}</p>
                {cmdkAiResult.citations.length > 0 && (
                  <div className="cmdk-ai-citations">
                    {cmdkAiResult.citations.map((c, idx) => (
                      <span key={`${c.docPath}-${idx}`} className="badge badge-info">
                        {c.title}
                        {c.section ? ` · ${c.section}` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="cmdk-results" role="group" aria-label="Kết quả lệnh nhanh">
              {commandPaletteActions.length === 0 ? (
                <p className="muted cmdk-empty">Không có lệnh nào khớp từ khóa đang nhập.</p>
              ) : (
                commandPaletteActions.map(action =>
                  action.href ? (
                    <Link
                      key={action.id}
                      href={action.href}
                      className="cmdk-item"
                      onClick={closeCmdk}
                      data-testid={`workspace.cmdk.action.${action.id}`}
                    >
                      <span className="cmdk-item-icon" aria-hidden="true">
                        <PopIcon name={action.icon} size={18} />
                      </span>
                      <span className="cmdk-item-body">
                        <strong>{action.title}</strong>
                        <small>{action.subtitle}</small>
                      </span>
                    </Link>
                  ) : (
                    <button
                      key={action.id}
                      type="button"
                      className="cmdk-item"
                      onClick={() => {
                        action.run?.();
                        closeCmdk();
                      }}
                      data-testid={`workspace.cmdk.action.${action.id}`}
                    >
                      <span className="cmdk-item-icon" aria-hidden="true">
                        <PopIcon name={action.icon} size={18} />
                      </span>
                      <span className="cmdk-item-body">
                        <strong>{action.title}</strong>
                        <small>{action.subtitle}</small>
                      </span>
                    </button>
                  ),
                )
              )}
            </div>
          </div>
        </div>
      )}

      <AppFooter variant="workspace" />
    </main>
  );
}
