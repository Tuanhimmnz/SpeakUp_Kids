'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ParentGateModal } from '../components/ui-kit';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { NonLaVoiceLab } from '../_ui/non-la-voice-lab';
import {
  getActiveChildId,
  getAppSession,
  setAdultGateVerified,
  subscribeMemorySession,
} from '../_ui/session-store';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export default function VoiceLabPage() {
  const router = useRouter();
  const [userRole, setUserRole] = useState<string | undefined>(() => getAppSession().user?.role);
  const [userEmail, setUserEmail] = useState<string | undefined>(
    () => getAppSession().user?.maskedEmail,
  );
  const [hasActiveChildSession, setHasActiveChildSession] = useState<boolean>(() =>
    Boolean(getAppSession().token && getActiveChildId()),
  );
  const [adultVerified, setAdultVerified] = useState<boolean>(
    () => Boolean(getAppSession().adultGateVerified),
  );
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    return subscribeMemorySession(() => {
      const snap = getAppSession();
      setUserRole(snap.user?.role);
      setUserEmail(snap.user?.maskedEmail);
      setHasActiveChildSession(Boolean(snap.token && getActiveChildId()));
      setAdultVerified(Boolean(snap.adultGateVerified));
    });
  }, []);

  const needsChildSessionGate = Boolean(
    hasActiveChildSession &&
      !adultVerified &&
      userRole !== 'ADMIN' &&
      userRole !== 'CONTENT_EDITOR',
  );

  const handleGuardedAdultHref = (href: string) => {
    if (needsChildSessionGate) {
      setPendingHref(href);
      return;
    }
    router.push(href);
  };

  return (
    <main id="speakup-main-content" tabIndex={-1} className="library-page-root" data-testid="voice-lab.page">
      <AppHeader
        surface="voice-lab"
        userRole={userRole}
        userEmail={userEmail}
        compactChildHeader={needsChildSessionGate}
        hideRoleNav={needsChildSessionGate}
        onNavigateAdultHref={needsChildSessionGate ? handleGuardedAdultHref : undefined}
      />

      <NonLaVoiceLab apiUrl={DEFAULT_API_URL} />

      <ParentGateModal
        open={pendingHref !== null}
        onVerified={() => {
          const target = pendingHref;
          setPendingHref(null);
          setAdultGateVerified(true);
          if (target) router.push(target);
        }}
        onCancel={() => setPendingHref(null)}
      />

      <AppFooter
        variant="home"
        hideAdultLinks={needsChildSessionGate}
        onNavigateAdultHref={needsChildSessionGate ? handleGuardedAdultHref : undefined}
      />
    </main>
  );
}
