'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  DailyPathResponse,
  type DailyPathResponseType,
  type LearnerProfileType,
} from '@speakup/contracts';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { PopIcon } from '../_ui/icons';
import { getAppSession, subscribeMemorySession } from '../_ui/session-store';
import { DailyLessonPlayer } from './daily-lesson-player';
import { DailyPathMap } from './daily-path-map';
import { buildFallbackDailyPath } from './hoc-preview-data';

const RAW_API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
const API_BASE = RAW_API_URL
  ? RAW_API_URL.endsWith('/v1')
    ? RAW_API_URL
    : `${RAW_API_URL}/v1`
  : 'http://localhost:4000/v1';

interface HocChildSummary {
  readonly id: string;
  readonly nickname: string;
  readonly consentActive: boolean;
  readonly learnerProfile: LearnerProfileType;
}

export interface HocPageViewProps {
  readonly initialProfile?: LearnerProfileType;
  readonly initialMode?: 'map' | 'lesson';
  readonly initialDailyPath?: DailyPathResponseType;
}

export function HocDailyPathScreen({
  initialProfile = 'NORTH_STANDARD',
  initialMode = 'map',
  initialDailyPath,
}: HocPageViewProps) {
  const [session, setSession] = useState(() => getAppSession());
  const [childrenList, setChildrenList] = useState<HocChildSummary[]>([]);
  const [activeChildId, setActiveChildId] = useState('');
  const [previewProfile, setPreviewProfile] = useState<LearnerProfileType>(initialProfile);
  const [liveDailyPath, setLiveDailyPath] = useState<DailyPathResponseType | null>(
    initialDailyPath ?? null,
  );
  const [viewMode, setViewMode] = useState<'map' | 'lesson'>(initialMode);
  const [loadingPath, setLoadingPath] = useState(false);

  useEffect(() => {
    return subscribeMemorySession(() => {
      setSession(getAppSession());
    });
  }, []);

  const activeChild = useMemo(
    () => childrenList.find(c => c.id === activeChildId) ?? null,
    [activeChildId, childrenList],
  );

  const loadChildDailyPath = useCallback(
    async (targetChildId: string, token: string, signal?: AbortSignal) => {
      if (!targetChildId || !token) return;
      setLoadingPath(true);
      try {
        const res = await fetch(`${API_BASE}/children/${targetChildId}/daily-path`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal,
        });
        if (!res.ok) return;
        const parsed = DailyPathResponse.safeParse(await res.json());
        if (parsed.success) {
          setLiveDailyPath(parsed.data);
          setPreviewProfile(parsed.data.learnerProfile);
        }
      } catch {
        // Keep fallback daily path when API is offline.
      } finally {
        setLoadingPath(false);
      }
    },
    [],
  );

  useEffect(() => {
    const token = session.token.trim();
    if (!token) {
      setChildrenList([]);
      setActiveChildId('');
      if (!initialDailyPath) setLiveDailyPath(null);
      return;
    }

    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/children`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const raw = (await res.json()) as unknown;
        if (!Array.isArray(raw) || raw.length === 0) return;
        const parsedChildren: HocChildSummary[] = raw
          .map(item => {
            const rec = item as Record<string, unknown>;
            const id = typeof rec.id === 'string' ? rec.id : '';
            const nickname = typeof rec.nickname === 'string' ? rec.nickname : 'Bé';
            const consentActive = Boolean(rec.consentActive);
            const lp: LearnerProfileType =
              rec.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
            return id ? { id, nickname, consentActive, learnerProfile: lp } : null;
          })
          .filter((c): c is HocChildSummary => c !== null);
        if (parsedChildren.length > 0) {
          setChildrenList(parsedChildren);
          const chosen = parsedChildren.find(c => c.consentActive) ?? parsedChildren[0]!;
          setActiveChildId(chosen.id);
          await loadChildDailyPath(chosen.id, token, ctrl.signal);
        }
      } catch {
        // Ignore aborted or offline bootstrap.
      }
    })();

    return () => ctrl.abort();
  }, [initialDailyPath, loadChildDailyPath, session.token]);

  const effectivePath = useMemo(
    () => liveDailyPath ?? buildFallbackDailyPath(previewProfile),
    [liveDailyPath, previewProfile],
  );

  return (
    <main className="hoc-page-shell" data-testid="hoc.page.root">
      <AppHeader
        surface="hoc"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />

      <div className="hoc-page-container">
        <div className="hoc-top-strip">
          <div className="hoc-top-heading">
            <span className="hoc-kicker-tag">LỘ TRÌNH LUYỆN NÓI HẰNG NGÀY</span>
            <h1>Hành trình tiếng Việt rõ lời cùng Chim Chích</h1>
          </div>

          <div className="hoc-top-controls">
            {childrenList.length > 1 && (
              <label className="hoc-child-picker-label">
                <span>Hồ sơ bé:</span>
                <select
                  className="hoc-child-select"
                  value={activeChildId}
                  onChange={ev => {
                    const nextId = ev.target.value;
                    setActiveChildId(nextId);
                    setViewMode('map');
                    void loadChildDailyPath(nextId, session.token.trim());
                  }}
                  data-testid="hoc.child.select"
                >
                  {childrenList.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.nickname}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {!liveDailyPath && (
              <div
                className="hoc-profile-switcher"
                role="group"
                aria-label="Chọn chế độ lộ trình học"
                data-testid="hoc.profile.switcher"
              >
                <button
                  type="button"
                  className={
                    previewProfile === 'NORTH_STANDARD'
                      ? 'hoc-profile-tab hoc-profile-tab-active'
                      : 'hoc-profile-tab'
                  }
                  aria-pressed={previewProfile === 'NORTH_STANDARD'}
                  onClick={() => {
                    setPreviewProfile('NORTH_STANDARD');
                    setViewMode('map');
                  }}
                  data-testid="hoc.profile.north"
                >
                  Phổ thông Bắc Bộ
                </button>
                <button
                  type="button"
                  className={
                    previewProfile === 'ETHNIC_MINORITY'
                      ? 'hoc-profile-tab hoc-profile-tab-active'
                      : 'hoc-profile-tab'
                  }
                  aria-pressed={previewProfile === 'ETHNIC_MINORITY'}
                  onClick={() => {
                    setPreviewProfile('ETHNIC_MINORITY');
                    setViewMode('map');
                  }}
                  data-testid="hoc.profile.ethnic"
                >
                  Tăng cường Tiếng Việt (Dân tộc thiểu số)
                </button>
              </div>
            )}

            {!session.token && (
              <Link
                href="/#home-auth-section"
                className="hoc-btn hoc-btn-secondary"
                data-testid="hoc.guest.login-link"
              >
                <PopIcon name="user" size={18} />
                <span>Đăng nhập lưu chuỗi ngày</span>
              </Link>
            )}
          </div>
        </div>

        {loadingPath && (
          <p className="hoc-loading-note" role="status">
            Đang tải lộ trình hôm nay cho bé...
          </p>
        )}

        {viewMode === 'map' ? (
          <DailyPathMap
            dailyPath={effectivePath}
            childNickname={activeChild?.nickname}
            onStartLesson={() => setViewMode('lesson')}
          />
        ) : (
          <DailyLessonPlayer
            dailyPath={effectivePath}
            apiUrl={API_BASE}
            authToken={session.token}
            childId={activeChild?.id ?? ''}
            onExitToMap={() => {
              setViewMode('map');
              if (activeChild?.id && session.token) {
                void loadChildDailyPath(activeChild.id, session.token);
              }
            }}
            onLessonFinished={summary => {
              setLiveDailyPath(prev =>
                prev
                  ? {
                      ...prev,
                      streakDays: summary.streakDays,
                      todayXp: summary.todayXp,
                      todayMinutes: summary.todayMinutes,
                      goalMet: true,
                    }
                  : prev,
              );
            }}
          />
        )}
      </div>

      <AppFooter variant="home" />
    </main>
  );
}

export default function HocPage() {
  return <HocDailyPathScreen />;
}
