'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AdultWorkspaceView } from '../../_ui/adult-workspace-view';

export default function SpecialistWorkspacePage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/workspace/admin');
  }, [router]);

  return <AdultWorkspaceView routeScope="admin" />;
}
