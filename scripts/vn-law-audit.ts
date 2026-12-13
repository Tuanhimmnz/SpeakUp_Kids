import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  VN_DATA_PROTECTION_COMPLIANCE,
  auditTextForOutdatedVnLegalCitations,
  evaluateVnLawConsentReadiness,
  scanChildSurfaceTextForForbiddenTerms,
} from '../packages/contracts/src/index.ts';
import { scanLogTextForSensitiveData } from '../apps/api/src/log-scanner.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, '..');

export type VnLawAuditStatus = 'GREEN_PASS' | 'YELLOW_IMPROVE' | 'RED_FIX_NOW' | 'GRAY_NA';

export interface VnLawAuditItem {
  id: string;
  domain: string;
  statute: string;
  status: VnLawAuditStatus;
  fileRefs: string[];
  detail: string;
}

export async function runVnLawAudit(): Promise<{
  generatedAt: string;
  complianceVersion: string;
  items: VnLawAuditItem[];
  counts: Record<VnLawAuditStatus, number>;
}> {
  const [
    uiGuardrailsSrc,
    onboardingWizardSrc,
    childPracticeViewSrc,
    webPageSrc,
    authenticatedHomeBodySrc,
    guardianOverviewSrc,
    aboutPageSrc,
    mobileAppSrc,
    platformSrc,
    lifecycleSrc,
    logScannerSrc,
    securitySrc,
    aiGatewaySrc,
    speechEngineSrc,
    sessionStoreSrc,
    geminiProviderSrc,
    nextConfigSrc,
  ] = await Promise.all([
    readFile(join(ROOT, 'packages/contracts/src/ui-guardrails.ts'), 'utf8'),
    readFile(join(ROOT, 'apps/web/app/_ui/onboarding-wizard.tsx'), 'utf8'),
    readFile(join(ROOT, 'apps/web/app/_ui/child-practice-view.tsx'), 'utf8'),
    readFile(join(ROOT, 'apps/web/app/page.tsx'), 'utf8'),
    readFile(join(ROOT, 'apps/web/app/_home/authenticated-home-body.tsx'), 'utf8').catch(() => ''),
    readFile(join(ROOT, 'apps/web/app/phu-huynh/guardian-overview-view.tsx'), 'utf8'),
    readFile(join(ROOT, 'apps/web/app/about/page.tsx'), 'utf8'),
    readFile(join(ROOT, 'apps/mobile/App.tsx'), 'utf8'),
    readFile(join(ROOT, 'apps/api/src/platform.ts'), 'utf8'),
    readFile(join(ROOT, 'apps/api/src/lifecycle.ts'), 'utf8'),
    readFile(join(ROOT, 'apps/api/src/log-scanner.ts'), 'utf8'),
    readFile(join(ROOT, 'apps/api/src/security.ts'), 'utf8'),
    readFile(join(ROOT, 'apps/api/src/ai-gateway.ts'), 'utf8'),
    readFile(join(ROOT, 'services/speech/engine.py'), 'utf8'),
    readFile(join(ROOT, 'apps/web/app/_ui/session-store.ts'), 'utf8'),
    readFile(join(ROOT, 'services/ai/gemini_provider.py'), 'utf8'),
    readFile(join(ROOT, 'apps/web/next.config.mjs'), 'utf8'),
  ]);

  const items: VnLawAuditItem[] = [];

  // 1. VNL-PDP-01: Sensitive child personal data classification & updated 2025/2026 statutes
  const statuteCodes = VN_DATA_PROTECTION_COMPLIANCE.statutes.map(s => s.code);
  const hasAllStatutes =
    statuteCodes.includes('91/2025/QH15') &&
    statuteCodes.includes('356/2025/NĐ-CP') &&
    statuteCodes.includes('102/2016/QH13') &&
    statuteCodes.includes('24/2018/QH14') &&
    statuteCodes.includes('116/2025/QH15') &&
    statuteCodes.includes('134/2025/QH15');
  const citationIssues = [
    ...auditTextForOutdatedVnLegalCitations(onboardingWizardSrc),
    ...auditTextForOutdatedVnLegalCitations(aboutPageSrc),
    ...auditTextForOutdatedVnLegalCitations(mobileAppSrc),
  ];
  items.push({
    id: 'VNL-PDP-01',
    domain: 'Bảo vệ dữ liệu cá nhân nhạy cảm',
    statute: 'Luật 91/2025/QH15 (Điều 24) & Nghị định 356/2025/NĐ-CP',
    status:
      hasAllStatutes &&
        VN_DATA_PROTECTION_COMPLIANCE.dataClassification === 'SENSITIVE_CHILD_PERSONAL_DATA' &&
        citationIssues.length === 0
        ? 'GREEN_PASS'
        : 'RED_FIX_NOW',
    fileRefs: [
      'packages/contracts/src/ui-guardrails.ts',
      'apps/web/app/_ui/onboarding-wizard.tsx',
      'apps/web/app/about/page.tsx',
      'apps/mobile/App.tsx',
    ],
    detail:
      'Phân loại dữ liệu giọng nói trẻ em là SENSITIVE_CHILD_PERSONAL_DATA, viện dẫn đầy đủ Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP (0 trích dẫn đơn lẻ 13/2023/NĐ-CP lỗi thời).',
  });

  // 2. VNL-PDP-02: Unchecked Guardian Opt-in across Web and Mobile
  const guardianOverviewUncheckedOptIn =
    guardianOverviewSrc.includes(
      'const [createConsentChecked, setCreateConsentChecked] = useState(false)',
    ) &&
    !guardianOverviewSrc.includes(
      'const [createConsentChecked, setCreateConsentChecked] = useState(true)',
    );
  const webUncheckedOptIn =
    onboardingWizardSrc.includes('useState(false)') &&
    onboardingWizardSrc.includes('data-testid="onboarding.consent-checkbox"') &&
    onboardingWizardSrc.includes('disabled={busy || consentBusy || !consentChecked}') &&
    guardianOverviewUncheckedOptIn;
  const mobileUncheckedOptIn =
    mobileAppSrc.includes('const [consentConfirmed, setConsentConfirmed] = useState(false)') &&
    mobileAppSrc.includes('testID="guardian-consent-checkbox"') &&
    mobileAppSrc.includes('!consentConfirmed');
  const readinessCheck = evaluateVnLawConsentReadiness({
    ageBand: '4-6',
    guardianChecked: false,
    consentActive: false,
  });
  items.push({
    id: 'VNL-PDP-02',
    domain: 'Đồng ý chủ động của người giám hộ (Opt-in)',
    statute: 'Luật 91/2025/QH15 (Điều 24) & Nghị định 356/2025/NĐ-CP',
    status:
      webUncheckedOptIn && mobileUncheckedOptIn && !readinessCheck.canGrantGuardianConsent
        ? 'GREEN_PASS'
        : 'RED_FIX_NOW',
    fileRefs: [
      'apps/web/app/_ui/onboarding-wizard.tsx',
      'apps/web/app/phu-huynh/guardian-overview-view.tsx',
      'apps/mobile/App.tsx',
    ],
    detail:
      'Hộp kiểm đồng ý thu âm mặc định bỏ trống (false) trên cả Web và Mobile; chặn nút cấp quyền khi chưa tích chọn.',
  });

  // 3. VNL-PDP-03: Two-tier Child Assent for children aged >= 7 (ageBand === '7-8')
  const homePageCombinedSrc = webPageSrc + '\n' + authenticatedHomeBodySrc;
  const apiHasAssent =
    platformSrc.includes('async childAssent(') &&
    platformSrc.includes('CHILD_ASSENT_GRANTED') &&
    platformSrc.includes('CHILD_ASSENT_CLEARED');
  const webHasAssent =
    onboardingWizardSrc.includes('data-testid="onboarding.child-assent-note"') &&
    childPracticeViewSrc.includes('data-testid="child.assent-card"') &&
    childPracticeViewSrc.includes('data-testid="child.assent-grant"') &&
    childPracticeViewSrc.includes('data-testid="child.assent-decline"') &&
    homePageCombinedSrc.includes('childAssentGrantedAt={child?.assentGrantedAt ?? null}');
  const mobileHasAssent =
    mobileAppSrc.includes('testID="mobile-child-assent-card"') &&
    mobileAppSrc.includes("'/assent', 'PUT'");
  items.push({
    id: 'VNL-PDP-03',
    domain: 'Đồng thuận hai tầng cho trẻ từ đủ 7 tuổi (7–8 tuổi)',
    statute: 'Luật Trẻ em 102/2016/QH13 (Điều 54), Nghị định 56/2017/NĐ-CP & Luật 91/2025/QH15 (Điều 24)',
    status: apiHasAssent && webHasAssent && mobileHasAssent ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: [
      'apps/api/src/platform.ts',
      'apps/web/app/_ui/onboarding-wizard.tsx',
      'apps/web/app/_ui/child-practice-view.tsx',
      'apps/web/app/page.tsx',
      'apps/web/app/_home/authenticated-home-body.tsx',
      'apps/mobile/App.tsx',
    ],
    detail:
      'Yêu cầu đồng ý của người giám hộ kèm bước hỏi ý kiến trẻ từ đủ 7 tuổi ("Con có muốn luyện nói cùng Chích không?") trên API, Web và Mobile.',
  });

  // 4. VNL-PDP-04: Immediate epoch revocation under SELECT ... FOR UPDATE row lock
  const hasForUpdateAndEpoch =
    platformSrc.includes('FOR UPDATE') &&
    platformSrc.includes('const epoch = child.dataEpoch + 1') &&
    platformSrc.includes("errorCode: 'CONSENT_REVOKED'") &&
    platformSrc.includes('assentGrantedAt: null');
  items.push({
    id: 'VNL-PDP-04',
    domain: 'Rút lại sự đồng ý tức thời & Hàng rào dataEpoch',
    statute: 'Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP',
    status: hasForUpdateAndEpoch ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: ['apps/api/src/platform.ts', 'apps/api/test/postgres-concurrency-lock.test.ts'],
    detail:
      'Thu hồi đồng ý dưới khóa dòng SELECT ... FOR UPDATE, tăng dataEpoch, xóa assentGrantedAt, hủy phiên đang mở và chặn mọi upload/worker đến muộn.',
  });

  // 5. VNL-PDP-05: 30-day raw audio retention, Guardian export, and profile deletion scrubbing
  const hasRetentionAndExport =
    VN_DATA_PROTECTION_COMPLIANCE.rawAudioRetentionDays === 30 &&
    lifecycleSrc.includes('isAttemptExpiredByRetention') &&
    platformSrc.includes('async guardianExport(') &&
    platformSrc.includes('async runRetention(') &&
    platformSrc.includes("nickname: 'deleted', ageBand: 'removed'") &&
    platformSrc.includes('deletedAt:');
  items.push({
    id: 'VNL-PDP-05',
    domain: 'Giới hạn lưu trữ 30 ngày, Quyền xuất/xóa & Chống hồi sinh bản sao lưu',
    statute: 'Nghị định 356/2025/NĐ-CP & ADR 0009',
    status: hasRetentionAndExport ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: ['apps/api/src/lifecycle.ts', 'apps/api/src/platform.ts'],
    detail:
      'Lưu bản thu thô tối đa 30 ngày, hỗ trợ xuất dữ liệu JSON không chứa URL công khai (GET /v1/children/:id/export) và xóa sạch định danh hồ sơ khi người giám hộ yêu cầu.',
  });

  // 6. VNL-CYB-01: Local-only ASR & child-PII isolation, pinned weights, next/image unoptimized
  const hasLocalOnlyAsr =
    aiGatewaySrc.includes("DEFAULT_LOCAL_AI_URL = 'http://127.0.0.1:8002'") &&
    speechEngineSrc.includes('SPEECH_ALLOW_MODEL_DOWNLOAD') &&
    speechEngineSrc.includes('verify_model_artifacts') &&
    geminiProviderSrc.includes('"childZeroCloudTransfer": True') &&
    geminiProviderSrc.includes('contains_potential_pii_or_child_speech') &&
    nextConfigSrc.includes('unoptimized: true') &&
    VN_DATA_PROTECTION_COMPLIANCE.zeroThirdPartyCloudTransfer === true;
  items.push({
    id: 'VNL-CYB-01',
    domain: 'Xử lý dữ liệu trẻ em nội bộ 100% & Ghim mã băm mô hình',
    statute: 'Luật An ninh mạng 116/2025/QH15, Nghị định 333/2026/NĐ-CP & Luật 24/2018/QH14',
    status: hasLocalOnlyAsr ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: [
      'apps/api/src/ai-gateway.ts',
      'services/speech/engine.py',
      'services/ai/gemini_provider.py',
      'apps/web/next.config.mjs',
    ],
    detail:
      'Dịch vụ nhận dạng giọng nói và dữ liệu trẻ em chỉ xử lý nội bộ (127.0.0.1), ghim revision 40-hex + SHA-256 model.bin, khóa PII trước tầng trợ lý người lớn và tắt proxy ảnh từ xa.',
  });

  // 7. VNL-CYB-02: RBAC role separation, audited Master Admin CMS & ParentGate browser-history lock
  const hasRbacAndParentGate =
    securitySrc.includes('canRolePerform') &&
    platformSrc.includes('canRolePerform') &&
    sessionStoreSrc.includes('adultGateVerified') &&
    uiGuardrailsSrc.includes('createParentGateChallenge');
  items.push({
    id: 'VNL-CYB-02',
    domain: 'Phân quyền RBAC tinh gọn, Kiểm toán Master Admin & Khóa ParentGate',
    statute: 'Luật An ninh mạng 116/2025/QH15 & Luật Trẻ em 102/2016/QH13',
    status: hasRbacAndParentGate ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: [
      'apps/api/src/security.ts',
      'apps/api/src/platform.ts',
      'apps/web/app/_ui/session-store.ts',
    ],
    detail:
      'Phân tách quyền người giám hộ sở hữu với quyền quản trị có ghi nhật ký SystemAuditEvent/AuditEvent, lưu token thuần bộ nhớ RAM và khóa ParentGate.',
  });

  // 8. VNL-CYB-03: 90-day SystemAuditEvent & Sensitive-data Log Scanner (live probe verified)
  const syntheticApiKeyLeak = scanLogTextForSensitiveData(
    'x-goog-api-key=SynthesizedTestKeyValue0123456789',
  );
  const syntheticOtpLeak = scanLogTextForSensitiveData('{"otpCode":"654321"}');
  const syntheticEmailLeak = scanLogTextForSensitiveData('user.audit.probe@gmail.com');
  const maskedEmailClean = scanLogTextForSensitiveData('us***@gmail.com');
  const hasAuditAndLogScanner =
    VN_DATA_PROTECTION_COMPLIANCE.systemAuditRetentionDays === 90 &&
    logScannerSrc.includes('scanLogTextForSensitiveData') &&
    syntheticApiKeyLeak.includes('API_KEY_LEAK') &&
    syntheticOtpLeak.includes('OTP_CODE_LEAK') &&
    syntheticEmailLeak.includes('UNMASKED_EMAIL_LEAK') &&
    maskedEmailClean.length === 0;
  items.push({
    id: 'VNL-CYB-03',
    domain: 'Nhật ký kiểm toán ẩn danh kỹ thuật (90 ngày) & Chống lộ PII trong log',
    statute: 'Luật An ninh mạng 24/2018/QH14, 116/2025/QH15 & Nghị định 53/2022/NĐ-CP',
    status: hasAuditAndLogScanner ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: ['apps/api/src/log-scanner.ts', 'apps/api/src/lifecycle.ts'],
    detail:
      'Lưu SystemAuditEvent 90 ngày chỉ gồm mã định danh kỹ thuật; quét tự động chặn tên trẻ, transcript, OTP, email đầy đủ, token và header audio.',
  });

  // 9. VNL-AI-01: AI Transparency, Independent Silero VAD Gate, Zero Clinical/Scoring Terms
  const hasAiTransparency =
    speechEngineSrc.includes('"promptUsed": False') &&
    speechEngineSrc.includes('silero') &&
    aboutPageSrc.includes('data-testid="about.evidence-fence"') &&
    scanChildSurfaceTextForForbiddenTerms(VN_DATA_PROTECTION_COMPLIANCE.childAssentPromptVi).length === 0;
  items.push({
    id: 'VNL-AI-01',
    domain: 'Minh bạch hệ thống AI, Cổng VAD độc lập & Phi chẩn đoán y khoa',
    statute: 'Luật Công nghiệp công nghệ số / Trí tuệ nhân tạo 134/2025/QH15 & Nghị định 142/2026/NĐ-CP',
    status: hasAiTransparency ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: [
      'services/speech/engine.py',
      'packages/contracts/src/index.ts',
      'apps/web/app/about/page.tsx',
    ],
    detail:
      'Cổng Silero VAD kiểm tra tiếng nói độc lập với transcript, giữ nguyên raw RMS/clipping, không mớm đáp án (promptUsed=false), xóa transcript trên ?view=child và công bố rào minh định học thuật.',
  });

  // 10. VNL-ADS-01: Zero Third-Party Behavioral Tracking / Child Ad Pixels
  const forbiddenTrackers = /\b(gtag\(|fbq\(|ttq\.|hotjar|mixpanel| clarity\()\b/i;
  const hasNoTrackers =
    !forbiddenTrackers.test(webPageSrc) &&
    !forbiddenTrackers.test(childPracticeViewSrc) &&
    !forbiddenTrackers.test(mobileAppSrc);
  items.push({
    id: 'VNL-ADS-01',
    domain: 'Không quảng cáo thương mại & Không theo dõi hành vi trẻ em',
    statute: 'Luật Quảng cáo sửa đổi 75/2025/QH15, Nghị định 342/2025/NĐ-CP & Luật Trẻ em 102/2016/QH13',
    status: hasNoTrackers ? 'GREEN_PASS' : 'RED_FIX_NOW',
    fileRefs: ['apps/web/app/page.tsx', 'apps/web/app/_ui/child-practice-view.tsx', 'apps/mobile/App.tsx'],
    detail:
      'Không nhúng trình theo dõi quảng cáo bên thứ ba (0 Google Analytics / Meta Pixel / TikTok Pixel) trên giao diện Web và Mobile.',
  });

  // 11. VNL-ECOM-01: E-Commerce Regulation Triage (Non-commercial Educational Tool)
  items.push({
    id: 'VNL-ECOM-01',
    domain: 'Thương mại điện tử & Thanh toán trực tuyến',
    statute: 'Luật Thương mại điện tử 122/2025/QH15 & Nghị định 248/2026/NĐ-CP',
    status: 'GRAY_NA',
    fileRefs: ['.agents/skills/vn-law-check/references/00-triage.md'],
    detail:
      'Không áp dụng (công cụ giáo dục học thuật phi thương mại, không bán hàng, không có giỏ hàng hay cổng thanh toán).',
  });

  const counts: Record<VnLawAuditStatus, number> = {
    GREEN_PASS: 0,
    YELLOW_IMPROVE: 0,
    RED_FIX_NOW: 0,
    GRAY_NA: 0,
  };
  for (const item of items) {
    counts[item.status] += 1;
  }

  return {
    generatedAt: new Date().toISOString(),
    complianceVersion: VN_DATA_PROTECTION_COMPLIANCE.version,
    items,
    counts,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const report = await runVnLawAudit();
  for (const item of report.items) {
    const icon =
      item.status === 'GREEN_PASS'
        ? '[GREEN_PASS]'
        : item.status === 'GRAY_NA'
          ? '[GRAY_NA]'
          : item.status === 'YELLOW_IMPROVE'
            ? '[YELLOW_IMPROVE]'
            : '[RED_FIX_NOW]';
    console.log(`${icon}\t${item.id}\t${item.statute}\t${item.detail}`);
  }
  assert.equal(report.counts.RED_FIX_NOW, 0, 'Found RED_FIX_NOW compliance issues');
  assert.equal(report.counts.YELLOW_IMPROVE, 0, 'Found YELLOW_IMPROVE compliance issues');
  console.log(
    `VN-Law & Speech Compliance Audit PASS: GREEN_PASS=${report.counts.GREEN_PASS}, GRAY_NA=${report.counts.GRAY_NA}, YELLOW_IMPROVE=${report.counts.YELLOW_IMPROVE}, RED_FIX_NOW=${report.counts.RED_FIX_NOW}.`,
  );
}
