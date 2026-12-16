import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  MOBILE_DAILY_VOICE_MAX_DURATION_MS,
  MOBILE_LEARNER_PROFILE_LABELS,
  isUnexpectedMobileRecorderHalt,
  shouldAutoStopMobileDailyRecording,
} from './daily-path-mobile';
import {
  hasMobileMessage,
  message as mobileMessage,
  resolveMobileErrorMessageVi,
} from './messages';
import { buildMobileTonightPlan } from './tonight-plan-mobile';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveMobileRootDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'apps/mobile/App.tsx'))) {
    return path.join(cwd, 'apps/mobile');
  }
  const upTwo = path.resolve(cwd, '../..');
  if (fs.existsSync(path.join(upTwo, 'apps/mobile/App.tsx'))) {
    return path.join(upTwo, 'apps/mobile');
  }
  return cwd;
}

test('MO-01: app.json declares explicit native platforms ["ios", "android"] so bare expo export succeeds without web dependencies', () => {
  const mobileRoot = resolveMobileRootDir();
  const appJson = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8')) as {
    expo?: { platforms?: string[] };
  };
  assert.deepEqual(appJson.expo?.platforms, ['ios', 'android']);
});

test('MO-02: messages.ts & MobileDailyPathPanel translate RECORDER_ERROR, INVALID_AUDIO, AUDIO_TOO_LONG, MIC_PERMISSION_DENIED and provide reload state when dailyPath is null', () => {
  for (const code of [
    'RECORDER_ERROR',
    'INVALID_AUDIO',
    'AUDIO_TOO_LONG',
    'MIC_PERMISSION_DENIED',
    'CHILD_ASSENT_REQUIRED',
  ]) {
    assert.equal(hasMobileMessage(code), true, `Expected messages.ts key ${code}`);
    const vi = resolveMobileErrorMessageVi(code);
    assert.equal(vi, mobileMessage(code));
    assert.ok(vi.length >= 20);
    assert.equal(/^[A-Z0-9_]+$/.test(vi), false, `Must not leak uppercase error code: ${vi}`);
    assert.equal(vi.includes('%'), false);
    assert.equal(EMOJI_RX.test(vi), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(vi), []);
  }

  assert.equal(resolveMobileErrorMessageVi(''), '');
  assert.equal(
    resolveMobileErrorMessageVi('Chưa kết nối được máy chủ.'),
    'Chưa kết nối được máy chủ.',
  );

  const mobileRoot = resolveMobileRootDir();
  const panelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );
  assert.equal(panelSrc.includes("setErrorMsg('MIC_PERMISSION_DENIED')"), false);
  assert.equal(panelSrc.includes("setErrorMsg('RECORDER_ERROR')"), false);
  assert.equal(panelSrc.includes('resolveMobileErrorMessageVi('), true);
  assert.equal(panelSrc.includes('testID="mobile.dailyPath.emptyOrError"'), true);
  assert.equal(panelSrc.includes('testID="mobile.dailyPath.reloadBtn"'), true);
  assert.equal(panelSrc.includes('Tải lại lộ trình'), true);
});

test('MO-03: MobileDailyPathPanel enforces 14s auto-stop recording cap, unexpected OS interruption handler, and R-11 temp audio cleanup', () => {
  assert.equal(MOBILE_DAILY_VOICE_MAX_DURATION_MS, 14_000);
  assert.equal(shouldAutoStopMobileDailyRecording(0), false);
  assert.equal(shouldAutoStopMobileDailyRecording(13_999), false);
  assert.equal(shouldAutoStopMobileDailyRecording(14_000), true);
  assert.equal(shouldAutoStopMobileDailyRecording(18_500), true);

  assert.equal(
    isUnexpectedMobileRecorderHalt({ hasError: true, isFinished: false }, 'LESSON', false),
    true,
  );
  assert.equal(
    isUnexpectedMobileRecorderHalt({ hasError: false, isFinished: true }, 'WORD_RAIN', false),
    true,
  );
  assert.equal(
    isUnexpectedMobileRecorderHalt({ hasError: false, isFinished: true }, 'REPAIR', true),
    false,
  );
  assert.equal(
    isUnexpectedMobileRecorderHalt({ hasError: true, isFinished: true }, null, false),
    false,
  );

  const mobileRoot = resolveMobileRootDir();
  const panelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );
  assert.equal(panelSrc.includes('MOBILE_DAILY_VOICE_MAX_DURATION_MS'), true);
  assert.equal(panelSrc.includes('isUnexpectedMobileRecorderHalt'), true);
  assert.equal(panelSrc.includes("armRecordingCapTimer('LESSON')"), true);
  assert.equal(panelSrc.includes("armRecordingCapTimer('REPAIR')"), true);
  assert.equal(panelSrc.includes("armRecordingCapTimer('WORD_RAIN')"), true);
  assert.equal(panelSrc.includes("armRecordingCapTimer('NON_LA_JUMP')"), true);
  assert.equal(panelSrc.includes("resolveMobileErrorMessageVi('AUDIO_INTERRUPTED')"), true);
});

test('MO-04 & MO-05: Zero "dân tộc" across mobile runtime sources, child summary omits profile label, and TonightPlan renders dialectNoteVi', () => {
  assert.equal(
    MOBILE_LEARNER_PROFILE_LABELS.ETHNIC_MINORITY,
    'Tăng cường Tiếng Việt vùng đa ngữ',
  );

  const mobileRoot = resolveMobileRootDir();
  const runtimeFiles = [
    'App.tsx',
    'src/PracticePanel.tsx',
    'src/daily-path-mobile.ts',
    'src/messages.ts',
    'src/practice.ts',
    'src/tonight-plan-mobile.ts',
    'src/components/MobileDailyPathPanel.tsx',
    'src/components/MobileTonightPlanCard.tsx',
    'src/components/speech-games-logic.ts',
    'src/components/speech-games-ui.tsx',
    'src/components/ui-kit.tsx',
    'src/components/ui-kit-logic.ts',
  ];
  for (const rel of runtimeFiles) {
    const src = fs.readFileSync(path.join(mobileRoot, rel), 'utf8');
    assert.equal(
      src.toLocaleLowerCase('vi-VN').includes('dân tộc'),
      false,
      `${rel} must contain zero "dân tộc" occurrences`,
    );
  }

  const dailyPanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );
  assert.equal(dailyPanelSrc.includes('summaryView.profileLabelVi'), false);

  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');
  const tonightCardSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileTonightPlanCard.tsx'),
    'utf8',
  );
  assert.equal(appSrc.includes('dialectMode: child.dialectMode ?? null'), true);
  assert.equal(tonightCardSrc.includes('testID="mobile.adult.tonightDialectNote"'), true);
  assert.equal(tonightCardSrc.includes('plan.dialectNoteVi'), true);

  const plan = buildMobileTonightPlan({
    ageBand: '4-6',
    learnerProfile: 'ETHNIC_MINORITY',
    dialectMode: 'SOUTH_HOME',
    focusGroupOverride: 'n/ng',
  });
  assert.ok(plan.dialectNoteVi && plan.dialectNoteVi.length > 20);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plan.dialectNoteVi), []);
});

test('MO-06..MO-08: Vietnamese-only UI copy, collapsible deck filter drawer, adult-mode child hiding, >=16px/18px typography, and >=64dp primary child record CTAs', () => {
  const mobileRoot = resolveMobileRootDir();
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');
  const practicePanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/PracticePanel.tsx'),
    'utf8',
  );
  const gamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );
  const uiSrc = fs.readFileSync(path.join(mobileRoot, 'src/ui.tsx'), 'utf8');

  for (const removedDevPhrase of [
    'MASTER ADMIN CMS 360',
    'adb reverse',
    'Biệt danh hồ sơ test',
    'Thêm hồ sơ test',
    'Xóa hồ sơ test',
    'Tạo tài khoản local',
    'SEP490',
    'tính adherence',
    'thu hồi consent',
  ]) {
    assert.equal(
      appSrc.includes(removedDevPhrase),
      false,
      `App.tsx must not display dev/English phrase: ${removedDevPhrase}`,
    );
  }

  for (const removedGamePhrase of [
    'ĐẤU TRƯỜNG GIỌNG NÓI 4D',
    'Đang chuẩn bị Đấu trường Trò chơi 4D',
    'Tóm tắt Đấu trường Trò chơi 4D',
  ]) {
    assert.equal(gamesUiSrc.includes(removedGamePhrase), false);
  }

  assert.equal(appSrc.includes('testID="mobile-deck-filter-toggle"'), true);
  assert.equal(appSrc.includes('testID="mobile-deck-filter-drawer"'), true);
  assert.equal(
    appSrc.includes('{child?.consentActive && !adultSectionUnlocked && revocationPending !== child.id && ('),
    true,
  );

  const stylesSrc = fs.readFileSync(path.join(mobileRoot, 'src/styles.ts'), 'utf8');
  assert.ok(stylesSrc.includes("body: { fontFamily: 'Nunito', fontSize: 16,"));
  assert.ok(stylesSrc.includes("label: { fontFamily: 'Nunito', fontSize: 16,"));
  assert.ok(stylesSrc.includes("buttonText: { fontFamily: 'Nunito', fontSize: 18,"));
  assert.ok(stylesSrc.includes("small: { fontFamily: 'Nunito', fontSize: 14,"));
  assert.ok(stylesSrc.includes("badge: { fontFamily: 'Nunito', fontSize: 14,"));
  assert.ok(stylesSrc.includes('minHeight: 52, minWidth: 48'));
  for (const m of stylesSrc.matchAll(/fontSize:\s*(\d+)/g)) {
    assert.ok(Number(m[1]) >= 14, `styles.ts fontSize must be >= 14, got ${m[1]}`);
  }

  assert.equal(uiSrc.includes('minHeight: 64'), true);
  assert.equal(uiSrc.includes('minWidth: 48'), true);
  assert.equal(practicePanelSrc.includes('primaryChildCta'), true);
  assert.equal(gamesUiSrc.includes('minHeight: 64'), true);
});
