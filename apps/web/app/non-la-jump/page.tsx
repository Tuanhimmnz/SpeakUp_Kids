'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { PopIcon } from '../_ui/icons';
import { getAppSession, subscribeMemorySession } from '../_ui/session-store';
import { NonLaRunnerArcade } from '../components/speech-games/nonla-runner-arcade';

const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/v1$/, '');
const API_BASE = API_ORIGIN ? `${API_ORIGIN}/v1` : '/v1';

export default function NonLaJumpPage() {
  const [session, setSession] = useState(() => getAppSession());

  useEffect(() => {
    return subscribeMemorySession(() => {
      setSession(getAppSession());
    });
  }, []);

  return (
    <main id="main-content" className="library-page-root">
      <AppHeader
        surface="home"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />
      <div className="nlr-standalone-main">
        <div className="nlr-standalone-breadcrumb">
          <Link href="/" className="secondary nlr-mini-btn">
            <PopIcon name="arrow-left" size={16} />
            <span>Trang chủ</span>
          </Link>
          <Link href="/voice-lab" className="secondary nlr-mini-btn">
            <PopIcon name="mic" size={16} />
            <span>Phòng thử giọng L / N</span>
          </Link>
        </div>

        <NonLaRunnerArcade apiUrl={API_BASE} authToken={session.token || undefined} />
      </div>
      <AppFooter variant="home" />
    </main>
  );
}
