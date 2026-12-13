'use client';

import React, { useEffect, useState } from 'react';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { getAppSession, subscribeMemorySession } from '../_ui/session-store';
import {
  WordRainCanvas,
  type WordRainAgeBand,
} from '../components/word-rain';

const RAW_API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
const API_BASE = RAW_API_URL
  ? RAW_API_URL.endsWith('/v1')
    ? RAW_API_URL
    : `${RAW_API_URL}/v1`
  : 'http://localhost:4000/v1';

interface ActiveChildRecord {
  readonly id: string;
  readonly nickname: string;
  readonly ageBand: WordRainAgeBand;
  readonly focusPhonemePairs?: readonly string[] | null;
  readonly learnerProfile?: {
    readonly focusPhonemeGroups?: readonly string[] | null;
    readonly focusPhonemePairs?: readonly string[] | null;
  } | null;
}

function extractFocusGroups(child: ActiveChildRecord | null): readonly string[] | null {
  if (!child) return null;
  const fromProfile = child.learnerProfile?.focusPhonemeGroups;
  if (Array.isArray(fromProfile) && fromProfile.length > 0) {
    return fromProfile;
  }
  const fromProfilePairs = child.learnerProfile?.focusPhonemePairs;
  if (Array.isArray(fromProfilePairs) && fromProfilePairs.length > 0) {
    return fromProfilePairs;
  }
  if (Array.isArray(child.focusPhonemePairs) && child.focusPhonemePairs.length > 0) {
    return child.focusPhonemePairs;
  }
  return null;
}

export default function MuaChuPage() {
  const [session, setSession] = useState(() => getAppSession());
  const [activeChild, setActiveChild] = useState<ActiveChildRecord | null>(null);

  useEffect(() => {
    return subscribeMemorySession(() => {
      setSession(getAppSession());
    });
  }, []);

  useEffect(() => {
    const token = session.token.trim();
    if (!token) {
      setActiveChild(null);
      return;
    }

    let alive = true;
    const ctrl = new AbortController();

    (async () => {
      try {
        const res = await fetch(`${API_BASE}/children`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: ctrl.signal,
        });
        if (!res.ok || !alive) return;
        const payload = (await res.json()) as unknown;
        if (!Array.isArray(payload) || payload.length === 0 || !alive) {
          setActiveChild(null);
          return;
        }
        const chosenRaw =
          (payload.find(c => Boolean((c as Record<string, unknown>)?.consentActive)) as
            | Record<string, unknown>
            | undefined) ?? (payload[0] as Record<string, unknown>);
        const first = chosenRaw;
        const id = typeof first.id === 'string' ? first.id : '';
        const nickname = typeof first.nickname === 'string' ? first.nickname : '';
        const ageBand: WordRainAgeBand =
          first.ageBand === '7-8' ? '7-8' : '4-6';
        if (!id) {
          setActiveChild(null);
          return;
        }
        setActiveChild({
          id,
          nickname,
          ageBand,
          focusPhonemePairs: Array.isArray(first.focusPhonemePairs)
            ? (first.focusPhonemePairs as string[])
            : null,
          learnerProfile:
            first.learnerProfile && typeof first.learnerProfile === 'object'
              ? (first.learnerProfile as ActiveChildRecord['learnerProfile'])
              : null,
        });
      } catch {
        if (alive) {
          setActiveChild(null);
        }
      }
    })();

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [session.token]);

  return (
    <main id="main-content" className="wr-page-shell">
      <AppHeader
        surface="home"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />
      <div className="wr-page-container">
        <WordRainCanvas
          apiUrl={API_BASE}
          authToken={session.token || undefined}
          childId={activeChild?.id}
          childNickname={activeChild?.nickname}
          ageBand={activeChild?.ageBand ?? '4-6'}
          focusPhonemeGroups={extractFocusGroups(activeChild)}
          allowAgeBandSwitch={!activeChild}
          showTopBackLinks
        />
      </div>
      <AppFooter variant="home" />
    </main>
  );
}
