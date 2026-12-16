'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ROLE_VIETNAMESE_LABELS } from './error-messages';
import { PopIcon } from './icons';
import { Sheet } from './pop-primitives';
import { clearAppSessionAndRevokeCookie } from './session-store';

export interface ContentQueueFilters {
  pack?: string;
  topic?: string;
  interactionMode?: string;
  approvalTier?: string;
  search?: string;
}

export interface RoleNavTab {
  id: string;
  label: string;
  href: string;
  sectionId?: string;
}

const TAB_SECTION_IDS: Record<string, string> = {
  overview: 'admin-overview-section',
  children: 'admin-children-section',
  accounts: 'admin-accounts-section',
  content: 'admin-content-section',
  'email-logs': 'admin-email-logs-section',
  ops: 'admin-ops-section',
  security: 'adult-security-panel',
  assigned: 'guardian-assigned-section',
  review: 'guardian-review-section',
  plan: 'guardian-plan-section',
  report: 'guardian-report-section',
  profile: 'onboarding-section',
  practice: 'practice-section',
  'preview-lessons': 'practice-section',
  games: 'games-section',
};

export function getNavTabSectionId(tabId: string): string | undefined {
  return TAB_SECTION_IDS[tabId];
}

export function isAdminConsoleRole(role?: string | null): boolean {
  return role === 'ADMIN' || role === 'CONTENT_EDITOR' || role === 'AUDITOR';
}

export function canRoleAccessChildren(role?: string | null): boolean {
  return (
    role === 'PARENT' ||
    role === 'CO_GUARDIAN' ||
    role === 'SPECIALIST' ||
    role === 'SUPERVISOR'
  );
}

export function getDefaultWorkspaceHref(role?: string | null): string {
  if (isAdminConsoleRole(role)) return '/workspace/admin';
  if (role === 'SPECIALIST' || role === 'SUPERVISOR' || role === 'TEACHER') {
    return '/workspace/specialist';
  }
  return '/workspace/guardian';
}

export function getDefaultWorkspaceTabId(
  role?: string | null,
  routeScope: 'all' | 'guardian' | 'specialist' | 'admin' = 'all',
): string {
  if (role === 'ADMIN') return 'overview';
  if (role === 'CONTENT_EDITOR') return 'content';
  if (role === 'AUDITOR') return 'ops';
  if (role === 'SPECIALIST' || role === 'SUPERVISOR') return 'assigned';
  if (role === 'PARENT' || role === 'CO_GUARDIAN') return 'report';
  if (routeScope === 'admin') return 'overview';
  if (routeScope === 'specialist') return 'assigned';
  return 'report';
}

export function getRoleNavTabs(role?: string | null): RoleNavTab[] {
  if (role === 'ADMIN') {
    return [
      {
        id: 'overview',
        label: 'Tổng quan',
        href: '/workspace/admin?tab=overview',
        sectionId: 'admin-overview-section',
      },
      {
        id: 'children',
        label: 'Hồ sơ các bé',
        href: '/workspace/admin?tab=children',
        sectionId: 'admin-children-section',
      },
      {
        id: 'accounts',
        label: 'Tài khoản',
        href: '/workspace/admin?tab=accounts',
        sectionId: 'admin-accounts-section',
      },
      {
        id: 'content',
        label: 'Kho bài học',
        href: '/workspace/admin?tab=content',
        sectionId: 'admin-content-section',
      },
      {
        id: 'email-logs',
        label: 'Nhật ký email',
        href: '/workspace/admin?tab=email-logs',
        sectionId: 'admin-email-logs-section',
      },
      {
        id: 'ops',
        label: 'Vận hành',
        href: '/workspace/admin?tab=ops',
        sectionId: 'admin-ops-section',
      },
      {
        id: 'preview-lessons',
        label: 'Xem thử bài học',
        href: '/#practice-section',
        sectionId: 'practice-section',
      },
    ];
  }
  if (role === 'CONTENT_EDITOR') {
    return [
      {
        id: 'content',
        label: 'Biên tập bài',
        href: '/workspace/admin?tab=content',
        sectionId: 'admin-content-section',
      },
      {
        id: 'preview-lessons',
        label: 'Xem thử bài học',
        href: '/#practice-section',
        sectionId: 'practice-section',
      },
    ];
  }
  if (role === 'AUDITOR') {
    return [
      {
        id: 'ops',
        label: 'Nhật ký vận hành',
        href: '/workspace/admin?tab=ops',
        sectionId: 'admin-ops-section',
      },
      {
        id: 'email-logs',
        label: 'Nhật ký email',
        href: '/workspace/admin?tab=email-logs',
        sectionId: 'admin-email-logs-section',
      },
    ];
  }
  if (role === 'SPECIALIST' || role === 'SUPERVISOR' || role === 'TEACHER') {
    return [
      {
        id: 'assigned',
        label: 'Trẻ được giao',
        href: '/workspace/specialist?tab=assigned',
        sectionId: 'guardian-assigned-section',
      },
      {
        id: 'review',
        label: 'Đánh giá lượt nói',
        href: '/workspace/specialist?tab=review',
        sectionId: 'guardian-review-section',
      },
      {
        id: 'plan',
        label: 'Kế hoạch',
        href: '/workspace/specialist?tab=plan',
        sectionId: 'guardian-plan-section',
      },
    ];
  }
  return [
    {
      id: 'profile',
      label: 'Hồ sơ bé',
      href: '/#onboarding-section',
      sectionId: 'onboarding-section',
    },
    {
      id: 'practice',
      label: 'Luyện tập',
      href: '/#practice-section',
      sectionId: 'practice-section',
    },
    {
      id: 'games',
      label: 'Trò chơi',
      href: '/#games-section',
      sectionId: 'games-section',
    },
    {
      id: 'report',
      label: 'Báo cáo',
      href: '/workspace/guardian?tab=report',
      sectionId: 'guardian-report-section',
    },
    {
      id: 'security',
      label: 'Bảo mật',
      href: '/workspace/guardian?tab=security',
      sectionId: 'adult-security-panel',
    },
  ];
}

export interface IosEmbeddedWebViewDetection {
  readonly isEmbedded: boolean;
  readonly appLabel: string | null;
}

export function detectIosEmbeddedWebView(rawUa?: string): IosEmbeddedWebViewDetection {
  const ua =
    rawUa ??
    (typeof navigator !== 'undefined' ? (navigator.userAgent ?? '') : '');
  if (!ua) return { isEmbedded: false, appLabel: null };
  const isAppleTouch =
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' &&
      (navigator as { platform?: string }).platform === 'MacIntel' &&
      (navigator.maxTouchPoints ?? 0) > 1);
  if (!isAppleTouch && !/Zalo/i.test(ua)) {
    return { isEmbedded: false, appLabel: null };
  }
  if (/Zalo/i.test(ua)) return { isEmbedded: true, appLabel: 'Zalo' };
  if (/FBAN|FBAV|Messenger|FBIOS/i.test(ua)) return { isEmbedded: true, appLabel: 'Messenger / Facebook' };
  if (/Instagram/i.test(ua)) return { isEmbedded: true, appLabel: 'Instagram' };
  if (/BytedanceWebview|Musical_ly|TikTok/i.test(ua)) return { isEmbedded: true, appLabel: 'TikTok' };
  if (/\bLine\//i.test(ua)) return { isEmbedded: true, appLabel: 'LINE' };
  return { isEmbedded: false, appLabel: null };
}

export function IosInAppMicBanner({ forceUserAgent }: { readonly forceUserAgent?: string }) {
  const [detectedApp, setDetectedApp] = useState<string | null>(() =>
    forceUserAgent ? detectIosEmbeddedWebView(forceUserAgent).appLabel : null,
  );
  const [micStatus, setMicStatus] = useState<string>('');

  useEffect(() => {
    if (forceUserAgent !== undefined) {
      setDetectedApp(detectIosEmbeddedWebView(forceUserAgent).appLabel);
      return;
    }
    if (typeof navigator !== 'undefined') {
      setDetectedApp(detectIosEmbeddedWebView(navigator.userAgent).appLabel);
    }
  }, [forceUserAgent]);

  if (!detectedApp) return null;

  const handleRequestMicNow = () => {
    const gum =
      typeof navigator !== 'undefined' && navigator.mediaDevices
        ? navigator.mediaDevices.getUserMedia?.bind(navigator.mediaDevices)
        : undefined;
    if (!gum) {
      setMicStatus(`Trình duyệt trong ${detectedApp} chặn phần cứng Micro — hãy chạm menu góc trên chọn Mở bằng Safari.`);
      return;
    }
    const streamPromise = gum({ audio: true });
    setMicStatus('Đang xin quyền Micro từ trình duyệt…');
    void streamPromise
      .then(stream => {
        for (const track of stream.getTracks()) {
          try { track.stop(); } catch { /* ignore */ }
        }
        setMicStatus('Đã cấp quyền Micro thành công! Bạn có thể bấm nút thu âm ngay bên dưới.');
      })
      .catch(() => {
        setMicStatus(`Chưa mở được Micro trong ${detectedApp} — hãy chạm menu góc trên và chọn Mở bằng Safari.`);
      });
  };

  return (
    <div className="ios-inapp-mic-banner" role="status" data-testid="ios.inapp.mic-banner">
      <span>
        {micStatus ||
          `Bạn đang mở trong ${detectedApp}. Nếu không thấy hỏi quyền Micro, hãy chạm menu góc trên chọn Mở bằng Safari.`}
      </span>
      <div className="ios-inapp-mic-actions">
        <button
          type="button"
          className="secondary btn-sm"
          onClick={handleRequestMicNow}
          data-testid="ios.inapp.test-mic-btn"
        >
          <PopIcon name="mic" size={16} />
          <span>Bấm cấp quyền &amp; Thử Micro ngay</span>
        </button>
      </div>
    </div>
  );
}

export function extractPathnameFromHref(href?: string): string {
  if (!href) return '/';
  const clean = href.split('#')[0]?.split('?')[0]?.trim() ?? '';
  return clean || '/';
}

export type AppSurfaceName =
  | 'home'
  | 'about'
  | 'workspace'
  | 'library'
  | 'voice-lab'
  | 'hoc'
  | 'mua-chu'
  | 'phu-huynh';

export function isSameSurfaceTab(
  surface: AppSurfaceName,
  href?: string,
  currentPathname?: string | null,
): boolean {
  if (!href) return true;
  const targetPathname = extractPathnameFromHref(href);
  if (currentPathname && currentPathname.trim().length > 0) {
    return targetPathname === extractPathnameFromHref(currentPathname);
  }
  const targetsWorkspace = targetPathname.startsWith('/workspace');
  return surface === 'workspace'
    ? targetsWorkspace
    : surface === 'home'
      ? targetPathname === '/'
      : false;
}

export function AppHeader({
  surface,
  userRole,
  userEmail,
  activeNavId,
  currentPathname,
  rightAction,
  hideRoleNav = false,
  compactChildHeader = false,
  onSelectNav,
  onNavigateAdultHref,
  onLogout,
  logoutLabel,
}: {
  surface: AppSurfaceName;
  userRole?: string;
  userEmail?: string;
  activeNavId?: string;
  currentPathname?: string | null;
  rightAction?: React.ReactNode;
  hideRoleNav?: boolean;
  compactChildHeader?: boolean;
  onSelectNav?: (tabId: string) => void;
  onNavigateAdultHref?: (href: string) => void;
  onLogout?: () => void | Promise<void>;
  logoutLabel?: string;
}) {
  const routerPathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutPending, setLogoutPending] = useState(false);

  async function handleHeaderLogout() {
    if (logoutPending) return;
    setLogoutPending(true);
    try {
      if (onLogout) {
        await onLogout();
        return;
      }
      await clearAppSessionAndRevokeCookie({ timeoutMs: 1200 });
      if (typeof window !== 'undefined') {
        window.location.href = '/';
      }
    } finally {
      setLogoutPending(false);
    }
  }
  const livePathname =
    currentPathname !== undefined
      ? currentPathname
      : (routerPathname ?? (typeof window !== 'undefined' ? window.location.pathname : null));
  const navTabs = userRole ? getRoleNavTabs(userRole) : [];
  const defaultWorkspaceHref = getDefaultWorkspaceHref(userRole);
  const resolvedPath = extractPathnameFromHref(livePathname ?? undefined);
  const roleBadgeLabel = userRole ? (ROLE_VIETNAMESE_LABELS[userRole] ?? userRole) : '';

  const isHomeActive = surface === 'home' && resolvedPath === '/';
  const isHocActive = surface === 'hoc' || resolvedPath === '/hoc';
  const isMuaChuActive = surface === 'mua-chu' || resolvedPath === '/mua-chu';
  const isAboutActive = surface === 'about' || resolvedPath === '/about';
  const isLibraryActive = surface === 'library' || resolvedPath === '/library';
  const isVoiceLabActive = surface === 'voice-lab' || resolvedPath === '/voice-lab';
  const isPhuHuynhActive = surface === 'phu-huynh' || resolvedPath === '/phu-huynh';

  return (
    <>
    <div className="app-shell-top" data-testid="app.shell.header">
      <a
        href="#speakup-main-content"
        className="skip-link"
        data-testid="app.header.skip-link"
      >
        Chuyển đến nội dung chính
      </a>
      <header className="app-header" data-testid="app.header">
        <div className="app-header-inner">
          <div className="app-brand-group">
            <Link className="brand" href="/">
              <svg
                className="brand-mark-svg"
                width="28"
                height="28"
                viewBox="0 0 32 32"
                aria-hidden="true"
              >
                <rect x="2" y="2" width="28" height="28" rx="9" fill="#0f766e" />
                <circle cx="14" cy="16" r="6.5" fill="#fbbf24" />
                <circle cx="15.8" cy="14.5" r="1.4" fill="#134e4a" />
                <path d="M20 15.2 L24.2 16.5 L20 17.8 Z" fill="#fb7185" />
                <path
                  d="M23.5 10.5 C26.2 12.6 26.2 19.4 23.5 21.5"
                  fill="none"
                  stroke="#99f6e4"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
              SpeakUp <span>Kids</span>
            </Link>
            <nav className="app-nav global-route-pills" aria-label="Điều hướng trang chính">
              <Link
                href="/"
                className={isHomeActive ? 'global-route-pill active' : 'global-route-pill'}
                aria-current={isHomeActive ? 'page' : undefined}
                data-testid="app.header.nav-home"
              >
                Trang chủ
              </Link>
              <Link
                href="/hoc"
                className={isHocActive ? 'global-route-pill active' : 'global-route-pill'}
                aria-current={isHocActive ? 'page' : undefined}
                data-testid="app.header.nav-hoc"
              >
                Lộ trình
              </Link>
              <Link
                href="/mua-chu"
                className={isMuaChuActive ? 'global-route-pill active' : 'global-route-pill'}
                aria-current={isMuaChuActive ? 'page' : undefined}
                data-testid="app.header.nav-mua-chu"
              >
                Mưa chữ
              </Link>
              {!compactChildHeader && (
                <>
                  <Link
                    href="/library"
                    className={isLibraryActive ? 'global-route-pill active' : 'global-route-pill'}
                    aria-current={isLibraryActive ? 'page' : undefined}
                    data-testid="app.header.nav-library"
                    onClick={event => {
                      if (onNavigateAdultHref) {
                        event.preventDefault();
                        onNavigateAdultHref('/library');
                      }
                    }}
                  >
                    Thư viện
                  </Link>
                  <Link
                    href="/voice-lab"
                    className={isVoiceLabActive ? 'global-route-pill active' : 'global-route-pill'}
                    aria-current={isVoiceLabActive ? 'page' : undefined}
                    data-testid="app.header.nav-voice-lab"
                    onClick={event => {
                      if (onNavigateAdultHref) {
                        event.preventDefault();
                        onNavigateAdultHref('/voice-lab');
                      }
                    }}
                  >
                    Thử giọng
                  </Link>
                  <Link
                    href="/phu-huynh"
                    className={isPhuHuynhActive ? 'global-route-pill active' : 'global-route-pill'}
                    aria-current={isPhuHuynhActive ? 'page' : undefined}
                    data-testid="app.header.nav-phu-huynh"
                    onClick={event => {
                      if (onNavigateAdultHref) {
                        event.preventDefault();
                        onNavigateAdultHref('/phu-huynh');
                      }
                    }}
                  >
                    Phụ huynh
                  </Link>
                  <Link
                    href="/about"
                    className={isAboutActive ? 'global-route-pill active' : 'global-route-pill'}
                    aria-current={isAboutActive ? 'page' : undefined}
                    data-testid="app.header.nav-about"
                    onClick={event => {
                      if (onNavigateAdultHref) {
                        event.preventDefault();
                        onNavigateAdultHref('/about');
                      }
                    }}
                  >
                    Giới thiệu
                  </Link>
                </>
              )}
            </nav>
          </div>

          <div className="app-header-actions">
            {/* Child mode (compactChildHeader): never surface the guardian role/email chip on a child-facing screen. */}
            {userRole && !compactChildHeader && (
              <span
                className="badge badge-done app-account-chip"
                data-testid="app.header.role-badge"
                title={userEmail ? `${roleBadgeLabel} · ${userEmail}` : roleBadgeLabel}
              >
                <span className="app-account-role">{roleBadgeLabel}</span>
                {userEmail && <span className="app-account-email"> · {userEmail}</span>}
              </span>
            )}
            {rightAction}
            {!userRole && !compactChildHeader && surface === 'about' && (
              <Link
                href="/#home-auth-section"
                className="button-link app-header-demo-cta"
                data-testid="app.header.demo-cta"
              >
                Bắt đầu cùng bé
              </Link>
            )}
            {surface !== 'workspace' ? (
              !compactChildHeader && (
                <Link
                  href={defaultWorkspaceHref}
                  className="secondary nav-switch-link"
                  data-testid="app.header.workspace-switch"
                  onClick={event => {
                    if (onNavigateAdultHref) {
                      event.preventDefault();
                      onNavigateAdultHref(defaultWorkspaceHref);
                    }
                  }}
                >
                  Quản lý
                </Link>
              )
            ) : (
              <Link href="/" className="secondary nav-switch-link">
                Về luyện tập
              </Link>
            )}
            {userRole &&
              !compactChildHeader &&
              (Boolean(onLogout) || surface !== 'home' || !rightAction) && (
                <button
                  type="button"
                  className="secondary app-logout-btn"
                  aria-label={logoutLabel ?? 'Đăng xuất'}
                  disabled={logoutPending}
                  data-testid="app.header.logout-btn"
                  onClick={() => {
                    void handleHeaderLogout();
                  }}
                >
                  <PopIcon name="unlock" size={16} />
                  <span className="app-logout-label">{logoutLabel ?? 'Đăng xuất'}</span>
                </button>
              )}
            {!compactChildHeader && (
              <button
                type="button"
                className="secondary mobile-nav-trigger"
                aria-label="Mở trình đơn điều hướng"
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen(true)}
                data-testid="app.header.mobile-menu-btn"
              >
                <PopIcon name="menu" size={20} />
                <span className="sr-only">Trình đơn</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {!compactChildHeader && (
        <Sheet
          open={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
          title="Điều hướng SpeakUp Kids"
          side="right"
          testId="app.header.mobile-sheet"
        >
          <nav className="mobile-drawer-nav" aria-label="Điều hướng di động">
            <Link
              href="/"
              className="mobile-drawer-link"
              onClick={() => setMobileMenuOpen(false)}
            >
              <PopIcon name="home" size={18} />
              <span>Trang chủ</span>
            </Link>
            <Link
              href="/hoc"
              className="mobile-drawer-link"
              onClick={() => setMobileMenuOpen(false)}
            >
              <PopIcon name="map" size={18} />
              <span>Lộ trình ngày</span>
            </Link>
            <Link
              href="/mua-chu"
              className="mobile-drawer-link"
              onClick={() => setMobileMenuOpen(false)}
            >
              <PopIcon name="gamepad" size={18} />
              <span>Mưa chữ</span>
            </Link>
            <Link
              href="/library"
              className="mobile-drawer-link"
              onClick={event => {
                setMobileMenuOpen(false);
                if (onNavigateAdultHref) {
                  event.preventDefault();
                  onNavigateAdultHref('/library');
                }
              }}
            >
              <PopIcon name="book" size={18} />
              <span>Thư viện</span>
            </Link>
            <Link
              href="/voice-lab"
              className="mobile-drawer-link"
              aria-current={surface === 'voice-lab' || resolvedPath === '/voice-lab' ? 'page' : undefined}
              onClick={event => {
                setMobileMenuOpen(false);
                if (surface === 'home' && onNavigateAdultHref) {
                  event.preventDefault();
                  onNavigateAdultHref('/voice-lab');
                }
              }}
            >
              <PopIcon name="mic" size={18} />
              <span>Phòng thử giọng</span>
            </Link>
            <Link
              href="/phu-huynh"
              className="mobile-drawer-link"
              onClick={event => {
                setMobileMenuOpen(false);
                if (onNavigateAdultHref) {
                  event.preventDefault();
                  onNavigateAdultHref('/phu-huynh');
                }
              }}
            >
              <PopIcon name="users" size={18} />
              <span>Phụ huynh</span>
            </Link>
            <Link
              href="/about"
              className="mobile-drawer-link"
              onClick={event => {
                setMobileMenuOpen(false);
                if (onNavigateAdultHref) {
                  event.preventDefault();
                  onNavigateAdultHref('/about');
                }
              }}
            >
              <PopIcon name="sparkles" size={18} />
              <span>Giới thiệu</span>
            </Link>
            {surface !== 'workspace' && (
              <Link
                href={defaultWorkspaceHref}
                className="mobile-drawer-link"
                onClick={event => {
                  setMobileMenuOpen(false);
                  if (onNavigateAdultHref) {
                    event.preventDefault();
                    onNavigateAdultHref(defaultWorkspaceHref);
                  }
                }}
              >
                <PopIcon name="chart" size={18} />
                <span>Không gian quản lý</span>
              </Link>
            )}
            {!userRole ? (
              <Link
                href="/#home-auth-section"
                className="mobile-drawer-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                <PopIcon name="user" size={18} />
                <span>Đăng nhập &amp; Bắt đầu cùng bé</span>
              </Link>
            ) : (
              <button
                type="button"
                className="secondary mobile-drawer-link"
                disabled={logoutPending}
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleHeaderLogout();
                }}
              >
                <PopIcon name="user" size={18} />
                <span>
                  {roleBadgeLabel} · {logoutLabel ?? 'Đăng xuất'}
                </span>
              </button>
            )}
          </nav>
        </Sheet>
      )}

      {userRole && navTabs.length > 0 && !hideRoleNav && !compactChildHeader && (
        <nav
          className="role-nav"
          aria-label="Điều hướng theo vai trò"
          data-testid={`app.role-nav.${userRole.toLowerCase()}`}
        >
          {navTabs.map(tab => {
            const isActive = activeNavId === tab.id;
            const sameSurface = isSameSurfaceTab(surface, tab.href, livePathname);
            return (
              <Link
                key={tab.id}
                href={tab.href}
                className={isActive ? 'tab-btn active' : 'tab-btn'}
                data-testid={`role-nav.tab.${tab.id}`}
                onClick={event => {
                  if (sameSurface && onSelectNav) {
                    event.preventDefault();
                    onSelectNav(tab.id);
                    return;
                  }
                  if (
                    !sameSurface &&
                    onNavigateAdultHref &&
                    extractPathnameFromHref(tab.href).startsWith('/workspace')
                  ) {
                    event.preventDefault();
                    onNavigateAdultHref(tab.href);
                  }
                }}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
    {(surface === 'home' || surface === 'hoc' || surface === 'mua-chu' || surface === 'voice-lab') && (
      <IosInAppMicBanner />
    )}
    </>
  );
}

export function FloatingBackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const syncVisibility = () => {
      const path = window.location?.pathname ?? '';
      const onInteractiveAudioRoute =
        path.startsWith('/voice-lab') ||
        path.startsWith('/hoc') ||
        path.startsWith('/mua-chu') ||
        path.startsWith('/non-la-jump') ||
        path.startsWith('/quan-tri/thu-mau');
      const inChildOrVoiceMode = Boolean(
        document.querySelector(
          '.child-practice-shell, .child-bottom-tabbar, .voice-lab-shell, .hoc-page-shell, .wr-page-shell, .nlr-standalone-main',
        ),
      );
      setVisible(!onInteractiveAudioRoute && !inChildOrVoiceMode && window.scrollY > 720);
    };
    syncVisibility();
    window.addEventListener('scroll', syncVisibility, { passive: true });
    window.addEventListener('resize', syncVisibility, { passive: true });
    window.addEventListener('popstate', syncVisibility);
    document.addEventListener('click', syncVisibility, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncVisibility);
      window.removeEventListener('resize', syncVisibility);
      window.removeEventListener('popstate', syncVisibility);
      document.removeEventListener('click', syncVisibility);
    };
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      className="app-back-to-top"
      aria-label="Lên đầu trang"
      data-testid="app.back-to-top"
      onClick={() => {
        if (typeof window === 'undefined') return;
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      }}
    >
      <PopIcon name="arrow-up" size={18} />
      <span className="app-back-to-top-label">Đầu trang</span>
    </button>
  );
}

export function AppFooter({
  variant = 'home',
  onNavigateAdultHref,
  hideAdultLinks = false,
}: {
  variant?: 'home' | 'workspace';
  onNavigateAdultHref?: (href: string) => void;
  hideAdultLinks?: boolean;
}) {
  const handleAdultLinkClick =
    (href: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (onNavigateAdultHref) {
        event.preventDefault();
        onNavigateAdultHref(href);
      }
    };

  if (hideAdultLinks) {
    return (
      <footer className="app-footer app-footer-slim" data-testid="app.shell.footer">
        <div className="app-footer-inner">
          <div className="app-footer-ethics" data-testid="app.footer.ethics-copy">
            SpeakUp Kids · Cùng Chim Chích luyện phát âm mỗi ngày
          </div>
        </div>
      </footer>
    );
  }

  if (variant === 'workspace') {
    return (
      <footer className="app-footer app-footer-slim" data-testid="app.shell.footer">
        <div className="app-footer-inner">
          <div className="app-footer-ethics" data-testid="app.footer.ethics-copy">
            <strong>SpeakUp Kids</strong> · Bản thu của bé được bảo mật riêng tư, không lưu dấu vết
            trên trình duyệt.
          </div>
          <nav className="app-footer-links" aria-label="Liên kết nhanh chân trang">
            <Link href="/" className="app-footer-link">
              Trang chủ
            </Link>
            <Link href="/hoc" className="app-footer-link">
              Lộ trình
            </Link>
            <Link href="/mua-chu" className="app-footer-link">
              Mưa chữ
            </Link>
            <Link
              href="/library"
              className="app-footer-link"
              onClick={handleAdultLinkClick('/library')}
            >
              Thư viện
            </Link>
            <Link
              href="/voice-lab"
              className="app-footer-link"
              onClick={handleAdultLinkClick('/voice-lab')}
            >
              Phòng thử giọng
            </Link>
            <Link
              href="/phu-huynh"
              className="app-footer-link"
              onClick={handleAdultLinkClick('/phu-huynh')}
            >
              Phụ huynh
            </Link>
            <Link
              href="/workspace"
              className="app-footer-link"
              onClick={handleAdultLinkClick('/workspace')}
            >
              Quản lý
            </Link>
          </nav>
        </div>
      </footer>
    );
  }

  return (
    <footer className="app-footer app-footer-mega" data-testid="app.shell.footer">
      <div className="app-footer-grid" aria-label="Bản đồ liên kết chân trang">
        <div className="app-footer-col">
          <strong className="app-footer-col-title">Luyện nói &amp; Trò chơi</strong>
          <ul className="app-footer-col-list">
            <li>
              <Link href="/hoc" className="app-footer-link">
                Lộ trình hằng ngày
              </Link>
            </li>
            <li>
              <Link href="/mua-chu" className="app-footer-link">
                Trò chơi Mưa chữ
              </Link>
            </li>
            <li>
              <Link
                href="/non-la-jump"
                className="app-footer-link"
                onClick={handleAdultLinkClick('/non-la-jump')}
              >
                Nón Lá · Nói &amp; Nhảy
              </Link>
            </li>
            <li>
              <Link
                href="/library"
                className="app-footer-link"
                onClick={handleAdultLinkClick('/library')}
              >
                Thư viện 30 chủ đề
              </Link>
            </li>
          </ul>
        </div>

        <div className="app-footer-col">
          <strong className="app-footer-col-title">Gia đình &amp; Minh bạch</strong>
          <ul className="app-footer-col-list">
            <li>
              <Link
                href="/phu-huynh"
                className="app-footer-link"
                onClick={handleAdultLinkClick('/phu-huynh')}
              >
                Góc Phụ huynh
              </Link>
            </li>
            <li>
              <Link
                href="/voice-lab"
                className="app-footer-link"
                onClick={handleAdultLinkClick('/voice-lab')}
              >
                Phòng thử giọng
              </Link>
            </li>
            <li>
              <Link
                href="/workspace"
                className="app-footer-link"
                onClick={handleAdultLinkClick('/workspace')}
              >
                Quản lý hồ sơ
              </Link>
            </li>
            <li>
              <Link
                href="/about"
                className="app-footer-link"
                onClick={handleAdultLinkClick('/about')}
              >
                Giới thiệu &amp; Quyền riêng tư
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="app-footer-bottom">
        <p className="app-footer-ethics" data-testid="app.footer.ethics-copy">
          <strong>SpeakUp Kids</strong> · Công cụ giáo dục phi lâm sàng đồng hành cùng gia đình.
        </p>
        <p className="app-footer-legal" data-testid="app.footer.legal-copy">
          Bảo vệ dữ liệu trẻ em theo Luật BVDLCN 91/2025/QH15 &amp; Luật Trẻ em 102/2016/QH13
        </p>
      </div>
      <FloatingBackToTop />
    </footer>
  );
}
