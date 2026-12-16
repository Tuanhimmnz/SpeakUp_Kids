'use client';

import React from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import {
  ABOUT_FAQ_ITEMS,
  VN_LAW_COMPLIANCE_ITEMS,
} from './about-data';

export function AboutTrustSections() {
  return (
    <>
      <section
        id="phap-ly"
        className="about-chapter about-chapter-alt"
        aria-label="Cam kết bảo vệ dữ liệu và trẻ em Việt Nam"
        data-testid="about.vn-law-section"
      >
        <div className="tone-explorer-header">
          <div>
            <p className="about-chapter-kicker">BẢO VỆ DỮ LIỆU &amp; TRẺ EM</p>
            <h2>Cam Kết Quyền Riêng Tư Của Gia Đình</h2>
          </div>
        </div>

        <article className="about-law-card" data-testid="about.vn-law-commitment">
          <div className="about-law-card-head">
            <span className="badge badge-done">Bố mẹ toàn quyền kiểm soát</span>
          </div>
          <h3>Chỉ dùng biệt danh ở nhà · Thu âm khi có đồng ý · Xóa tận gốc bất cứ lúc nào</h3>
          <p className="muted">
            SpeakUp Kids không thu thập tên khai sinh hay ảnh cá nhân của bé, không chia sẻ giọng
            nói cho bên quảng cáo và tự động dọn sạch tệp âm thanh quá 30 ngày hoặc ngay khi gia
            đình xóa hồ sơ.
          </p>
        </article>

        <details className="about-faq-item" data-testid="about.vn-law-details">
          <summary>
            <strong>Xem danh mục 6 văn bản pháp luật Việt Nam được tham chiếu</strong>
          </summary>
          <div
            className="about-law-grid"
            role="list"
            aria-label="Danh mục 6 văn bản pháp luật Việt Nam"
          >
            {VN_LAW_COMPLIANCE_ITEMS.map(law => (
              <article key={law.code} className="about-law-card" role="listitem">
                <div className="about-law-card-head">
                  <span className="badge badge-info">{law.code}</span>
                </div>
                <h3>{law.title}</h3>
                <p className="muted">{law.summary}</p>
              </article>
            ))}
          </div>
        </details>
      </section>

      <section
        id="hoi-dap"
        className="about-chapter"
        aria-label="Câu hỏi thường gặp"
        data-testid="about.section.faq"
      >
        <div className="tone-explorer-header">
          <div>
            <p className="about-chapter-kicker">GIẢI ĐÁP NHANH</p>
            <h2>Câu Hỏi Thường Gặp</h2>
          </div>
        </div>

        <div className="about-faq-list" data-testid="about.faq-list">
          {ABOUT_FAQ_ITEMS.map(faq => (
            <details
              key={faq.id}
              className="about-faq-item"
              data-testid={`about.faq-item.${faq.id}`}
            >
              <summary>
                <strong>{faq.question}</strong>
              </summary>
              <p className="muted">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section
        className="about-cta-band"
        aria-label="Bắt đầu hành trình luyện nói cùng SpeakUp Kids"
        data-testid="about.cta-band"
      >
        <div className="about-cta-band-copy">
          <span className="badge badge-done">Sẵn sàng cùng con</span>
          <h2>Đồng Hành Cùng Bé Luyện Nói Tiếng Việt Mỗi Ngày</h2>
          <p className="muted">
            Mở ngay Góc của Bé thân thiện hoặc khám phá kho giọng đọc người thật miễn phí.
          </p>
        </div>
        <div className="actions">
          <Link href="/library" className="secondary button-link">
            <PopIcon name="book" size={18} />
            <span>Khám phá kho giọng mẫu</span>
          </Link>
        </div>
      </section>
    </>
  );
}
