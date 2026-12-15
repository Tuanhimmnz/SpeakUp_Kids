'use client';

import React from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import type { GuardianTonightPlan } from './guardian-tonight-plan';

export interface GuardianTonightCardProps {
  readonly plan: GuardianTonightPlan;
}

export function GuardianTonightCard({ plan }: GuardianTonightCardProps) {
  return (
    <section
      className="ph-card ph-tonight-card ph-no-print"
      aria-labelledby="ph-tonight-heading"
      data-testid="phu-huynh.tonight-card"
    >
      <div className="ph-section-head">
        <div>
          <p className="ph-eyebrow">ĐỒNG HÀNH TẠI NHÀ · 5 PHÚT TỐI NAY</p>
          <h2 id="ph-tonight-heading" className="ph-title">
            Gợi ý 5 phút tối nay cùng con
          </h2>
          <p className="ph-subtitle">
            {plan.ageBandLabelVi} · {plan.profileBadgeVi}
          </p>
        </div>
        <Link
          href={plan.practiceHref}
          className="ph-btn ph-btn-primary"
          data-testid="phu-huynh.tonight-open-hoc"
        >
          <PopIcon name="play" size={16} />
          <span>Mở lộ trình 5 phút</span>
        </Link>
      </div>

      <div className="ph-tonight-meta">
        <span className="ph-badge ph-badge-growing">{plan.labelVi}</span>
        <span className="ph-coda-chip">
          Cặp từ tối nay: {plan.sampleWords[0]} · {plan.sampleWords[1]}
        </span>
        <span className="ph-badge ph-badge-steady">{plan.totalMinutes} phút · 3 bước nhỏ</span>
      </div>

      <div className="ph-tonight-grid" role="list" aria-label="3 bước đồng hành 5 phút tối nay">
        {plan.steps.map(step => (
          <article
            key={step.stepNumber}
            role="listitem"
            className="ph-tonight-step"
            data-testid={`phu-huynh.tonight-step.${step.stepNumber}`}
          >
            <div className="ph-tonight-step-head">
              <span className="ph-badge ph-badge-growing">Bước {step.stepNumber}</span>
              <span className="ph-phoneme-count">{step.minutes} phút</span>
            </div>
            <strong>{step.title}</strong>
            <p className="ph-phoneme-tip">{step.instruction}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
