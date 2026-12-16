'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CURRICULUM_STAGES, CURRICULUM_STAGE_META } from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { PopIcon } from '../_ui/icons';
import {
  InteractivePersonaShowcase,
  SonicWaveIllustration,
  VietnameseToneExplorer,
} from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';
import { HandHighlight, Sticker } from '../_ui/pop-primitives';
import { getAppSession, subscribeMemorySession } from '../_ui/session-store';
import {
  ABOUT_SECTION_JUMPS,
  ARCHITECTURE_PILLARS,
  HERO_STAT_PILLS,
  JOURNEY_STEPS,
  STAGE_CARD_TONE_CLASSES,
} from './about-data';
import { AboutTrustSections } from './about-trust-sections';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export function AboutProductShowcase({
  apiUrl = DEFAULT_API_URL,
  showSectionJump = false,
}: {
  apiUrl?: string;
  showSectionJump?: boolean;
}) {
  const [userRole, setUserRole] = useState<string | undefined>(() => getAppSession().user?.role);
  const [userEmail, setUserEmail] = useState<string | undefined>(
    () => getAppSession().user?.maskedEmail,
  );

  useEffect(() => {
    return subscribeMemorySession(() => {
      const snap = getAppSession();
      setUserRole(snap.user?.role);
      setUserEmail(snap.user?.maskedEmail);
    });
  }, []);

  return (
    <main id="speakup-main-content" tabIndex={-1} className="about-page-root" data-testid="about.root">
      <AppHeader surface="about" userRole={userRole} userEmail={userEmail} />

      <section className="panel about-hero-card" data-testid="about.hero">
        <div className="about-hero-grid">
          <div className="about-hero-copy">
            <div className="about-hero-sticker-row">
              <Sticker seedKey="about-hero-pop" tone="sun" icon="sparkles">
                Đồng hành tại nhà
              </Sticker>
              <p className="eyebrow">CÔNG CỤ GIÁO DỤC PHI LÂM SÀNG · LỘ TRÌNH 5 CHẶNG</p>
            </div>
            <h1>
              Không Gian Luyện Nói Tiếng Việt{' '}
              <HandHighlight tone="sun">Ấm Áp, An Toàn</HandHighlight> &amp; Minh Bạch
            </h1>
            <p className="muted about-editorial-prose">
              Cùng bé 4–8 tuổi tập phát âm mỗi ngày qua 2.606 bài luyện nói đã duyệt, giọng đọc
              người thật hai miền và 5 trò chơi tương tác bằng giọng nói.
            </p>

            <div
              className="about-editorial-stats"
              role="list"
              aria-label="Thông tin nền tảng"
              data-testid="about.hero.stats"
            >
              {HERO_STAT_PILLS.map(stat => (
                <div key={stat.label} className="about-editorial-stat" role="listitem">
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>

            <div className="actions">
              <Link href="/" className="button-link" data-testid="about.goto-home">
                <PopIcon name="mic" size={18} />
                <span>Bắt đầu luyện nói cùng bé</span>
              </Link>
            </div>
          </div>

          <div className="about-hero-visual">
            <SonicWaveIllustration state="hello" />
            <p className="muted">Chim Chích đồng hành nhẹ nhàng cùng bé trong từng lượt tập nói.</p>
          </div>
        </div>
      </section>

      <div className={showSectionJump ? 'about-layout-grid' : 'about-content-column'}>
        {showSectionJump && (
          <aside className="about-toc" aria-label="Lối tắt nội dung">
            <div className="about-toc-title">Lối tắt nội dung</div>
            <nav className="about-section-nav" aria-label="Đi nhanh tới từng phần">
              {ABOUT_SECTION_JUMPS.map(item => (
                <a key={item.id} href={`#${item.id}`} className="about-section-link">
                  <span className="about-chapter-num">{item.num}</span>
                  <span>{item.label}</span>
                </a>
              ))}
            </nav>
          </aside>
        )}

        <div className="about-content-column">
          <section
            id="tam-nhin"
            className="about-chapter"
            aria-label="Thiết kế hai bề mặt cho bé và gia đình"
            data-testid="about.section.ethics"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">HAI BỀ MẶT TÁCH BIỆT</p>
                <h2>Dịu Dàng Với Trẻ — Rõ Ràng Với Bố Mẹ</h2>
                <p className="muted">
                  Tách riêng không gian vui học của bé khỏi phần theo dõi chi tiết của người lớn.
                </p>
              </div>
            </div>

            <div className="about-ethics-grid">
              <article className="about-surface-card" data-testid="about.surface.child">
                <span className="badge badge-done">Góc của Bé (4–8 tuổi)</span>
                <h3>Khích lệ tự nhiên, không áp lực thang đo</h3>
                <ul className="persona-highlights-list">
                  <li>Mọi lượt nói hợp lệ đều nhận lời khen ấm áp của Chim Chích.</li>
                  <li>Ẩn chữ trên thẻ đố tranh để bé tự quan sát và gọi tên.</li>
                  <li>Không đồng hồ đếm ngược, không bảng xếp hạng so sánh.</li>
                </ul>
              </article>

              <article className="about-surface-card" data-testid="about.surface.adult">
                <span className="badge badge-info">Không gian Phụ huynh</span>
                <h3>Theo dõi số lượt thực tế &amp; gợi ý 5 phút mỗi tối</h3>
                <ul className="persona-highlights-list">
                  <li>Xem lịch sử tập nói 7–31 ngày và nghe lại bản thu an toàn.</li>
                  <li>Nhận biết rõ âm đầu, vần cuối hoặc thanh điệu con cần tập thêm.</li>
                  <li>Mọi gợi ý tự động đều gắn nhãn minh bạch để bố mẹ chủ động chọn.</li>
                </ul>
              </article>
            </div>
          </section>

          <section
            id="thanh-dieu"
            className="about-chapter about-chapter-alt"
            aria-label="Bản đồ 6 thanh điệu tiếng Việt"
            data-testid="about.section.tones"
          >
            <VietnameseToneExplorer apiUrl={apiUrl} embedded />
          </section>

          <section
            id="hanh-trinh"
            className="about-chapter"
            aria-label="Lộ trình 5 chặng từ âm đơn đến kể chuyện"
            data-testid="about.section.islands"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">LỘ TRÌNH 5 CHẶNG</p>
                <h2>4 Bước Luyện Nói Qua 5 Quần Đảo Ngôn Ngữ</h2>
              </div>
              <div className="actions">
                <Link href="/library" className="secondary button-link">
                  <PopIcon name="book" size={18} />
                  <span>Xem kho 2.606 bài học</span>
                </Link>
              </div>
            </div>

            <div className="about-journey-grid" role="list" aria-label="4 bước luyện nói">
              {JOURNEY_STEPS.map(item => (
                <article key={item.step} className="about-journey-card" role="listitem">
                  <div className="about-journey-card-head">
                    <span className="about-chapter-num">{item.num}</span>
                    <span className="muted">{item.mode}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p className="muted">{item.description}</p>
                </article>
              ))}
            </div>

            <div className="about-islands-grid" role="list" aria-label="5 hòn đảo theo 5 chặng">
              {CURRICULUM_STAGES.map((stageKey, idx) => {
                const stageMeta = CURRICULUM_STAGE_META[stageKey];
                const artHref = resolveMediaHref(apiUrl, stageMeta.islandAsset4d);
                const toneClass = STAGE_CARD_TONE_CLASSES[idx] ?? 'tone-neutral';
                return (
                  <article
                    key={stageKey}
                    role="listitem"
                    className={
                      toneClass === 'tone-teal'
                        ? 'about-island-card tone-teal'
                        : toneClass === 'tone-amber'
                          ? 'about-island-card tone-amber'
                          : toneClass === 'tone-purple'
                            ? 'about-island-card tone-purple'
                            : 'about-island-card tone-neutral'
                    }
                    data-testid={`about.island-card.${stageKey.toLowerCase()}`}
                  >
                    <div className="about-island-card-head">
                      {artHref && (
                        <img
                          src={artHref}
                          alt={`Đảo minh họa ${stageMeta.shortLabel}`}
                          width={64}
                          height={64}
                        />
                      )}
                      <span className="badge badge-done">{stageMeta.shortLabel}</span>
                    </div>
                    <h3>{stageMeta.title}</h3>
                    <p className="muted">{stageMeta.subtitle}</p>
                    <p className="about-island-card-topics">{stageMeta.targetSyllableRange}</p>
                  </article>
                );
              })}
            </div>
          </section>

          <section
            id="vai-tro"
            className="about-chapter about-chapter-alt"
            aria-label="Không gian vai trò đồng hành"
            data-testid="about.section.roles"
          >
            <InteractivePersonaShowcase apiUrl={apiUrl} embedded />
          </section>

          <section
            id="bao-mat"
            className="about-chapter"
            aria-label="Quyền riêng tư và phạm vi hỗ trợ tại nhà"
            data-testid="about.section.architecture"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">QUYỀN RIÊNG TƯ &amp; PHẠM VI HỖ TRỢ</p>
                <h2>An Toàn Dữ Liệu Gia Đình Ngay Từ Thiết Kế</h2>
              </div>
              <div className="actions">
                <Link href="/voice-lab" className="secondary nav-switch-link">
                  <PopIcon name="mic" size={18} />
                  <span>Mở Phòng thử giọng &amp; Lộ trình 10 nhóm đối âm</span>
                </Link>
              </div>
            </div>

            <div className="about-ethics-grid">
              {ARCHITECTURE_PILLARS.map(pillar => (
                <article key={pillar.title} className="about-surface-card">
                  <span className="badge badge-info">{pillar.badge}</span>
                  <h3>{pillar.title}</h3>
                  <p className="muted">{pillar.description}</p>
                </article>
              ))}
            </div>

            <details className="about-evidence-fence" data-testid="about.evidence-fence">
              <summary>
                <strong>Phạm vi hỗ trợ phi lâm sàng &amp; nguồn học liệu minh bạch</strong>
              </summary>
              <div
                className="about-evidence-footnote"
                data-calibration-flag="calibrated=false"
                data-governance-fence="G5-01 G5-03"
                data-family-role="CO_GUARDIAN"
              >
                <p className="muted">
                  Kết quả nhận diện giọng nói chỉ dùng để đồng hành luyện tập tại nhà — chưa hiệu
                  chuẩn lâm sàng trên tập giọng trẻ 4–8 tuổi và không thay thế chuyên viên âm ngữ.
                  Học liệu giọng mẫu biên soạn từ nguồn mở CC0-1.0; phân quyền gia đình hỗ trợ 7 + 1
                  vai trò (gồm Đồng giám hộ) với mã mời đồng hành hiệu lực 24 giờ.
                </p>
              </div>
            </details>
          </section>

          <AboutTrustSections />
        </div>
      </div>

      <AppFooter variant="home" />
    </main>
  );
}

export default function AboutPage() {
  return <AboutProductShowcase />;
}
