import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  GAME_MESSAGES,
  HealthResponse,
  analyzeVietnameseUtteranceAlignment,
  createGameTurnMachine,
  reduceGameTurn,
} from '@speakup/contracts';
import { ApiController } from '../src/http.js';
import { Platform } from '../src/platform.js';
import { verifyPassword } from '../src/security.js';
import {
  createOrPromoteAdminAccount,
  isLegacyDemoAccountEmail,
  parseAdminCreateArgs,
  purgeLegacyDemoAccounts,
} from '../../../scripts/admin-create.js';
import {
  auditApprovedCurriculum,
  decomposeNorthernVietnameseSyllable,
  loadApprovedCurriculumItems,
  parseAndVerifyWavBuffer,
} from '../../../scripts/audit-content.js';

function buildTestWavBuffer(params: {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
  amplitude: number;
}): Buffer {
  const bytesPerSample = params.bitsPerSample / 8;
  const frameCount = Math.floor(params.sampleRate * params.durationSeconds);
  const dataSize = frameCount * params.channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(params.channels, 22);
  buf.writeUInt32LE(params.sampleRate, 24);
  buf.writeUInt32LE(params.sampleRate * params.channels * bytesPerSample, 28);
  buf.writeUInt16LE(params.channels * bytesPerSample, 32);
  buf.writeUInt16LE(params.bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  if (params.bitsPerSample === 16) {
    let offset = 44;
    for (let i = 0; i < frameCount; i += 1) {
      const val = Math.round(
        Math.sin((2 * Math.PI * 440 * i) / params.sampleRate) * params.amplitude * 32767,
      );
      for (let ch = 0; ch < params.channels; ch += 1) {
        buf.writeInt16LE(val, offset);
        offset += 2;
      }
    }
  }
  return buf;
}

test('V31 BUG-01: analyzeVietnameseUtteranceAlignment tags hỏi/ngã tone confusionPair accurately', () => {
  const result = analyzeVietnameseUtteranceAlignment('cổ tích', 'cỗ tích', '4-6');
  assert.equal(result.overallOutcome, 'CLOSE_HIT');
  assert.equal(result.detectedConfusionPair, 'hỏi/ngã');
  assert.equal(result.syllables[0]?.status, 'TONE_SHIFT');
});

test('V31 BUG-02: G3 Story Quest ADULT_CONFIRM_HOLD uses exactCelebrationG3 banner copy', () => {
  const initial = createGameTurnMachine({
    gameType: 'G3',
    mode: 'ADULT_CONFIRM',
    nowMs: 1_000,
    targets: [
      {
        exerciseId: '11111111-1111-4111-8111-111111111111',
        targetText: 'con chào mẹ ạ',
        contentUnit: 'SENTENCE',
        topic: 'chào hỏi',
        promptImage: '/assets/4d/game-g3-story-4d.png',
        modelAudio: '/audio/curriculum-v30/s4-con-chao-me-a.wav',
        source: 'PLAN',
        modelAudioDurationMs: 900,
      },
      {
        exerciseId: '11111111-1111-4111-8111-111111111112',
        targetText: 'bé đi học vui',
        contentUnit: 'SENTENCE',
        topic: 'trường học',
        promptImage: '/assets/4d/game-g3-story-4d.png',
        modelAudio: '/audio/curriculum-v30/s4-be-di-hoc-vui.wav',
        source: 'PLAN',
        modelAudioDurationMs: 900,
      },
    ],
  });

  const waiting = reduceGameTurn(initial, { type: 'PROMPT_AUDIO_ENDED', nowMs: 2_200 });
  assert.equal(waiting.phase, 'WAIT_SPEECH');

  const confirmed = reduceGameTurn(waiting, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'EXACT',
    holdDurationMs: 700,
    nowMs: 3_100,
  });
  assert.equal(confirmed.lastBannerMessage, GAME_MESSAGES.exactCelebrationG3);
  assert.notEqual(confirmed.lastBannerMessage, GAME_MESSAGES.exactCelebrationG2);
});

test('V31 DB-04: isGameVoiceTurnBusy reflects active voice-turn semaphore before buffering 4MB audio', () => {
  const platform = Object.create(Platform.prototype) as Platform;
  (platform as unknown as { activeGameVoiceTurns: number }).activeGameVoiceTurns = 0;
  assert.equal(platform.isGameVoiceTurnBusy(), false);
  (platform as unknown as { activeGameVoiceTurns: number }).activeGameVoiceTurns = 3;
  assert.equal(platform.isGameVoiceTurnBusy(), false);
  (platform as unknown as { activeGameVoiceTurns: number }).activeGameVoiceTurns = 4;
  assert.equal(platform.isGameVoiceTurnBusy(), true);
});

test('T1.2: Demo/Sandbox endpoints and health flags are completely absent from ApiController, Platform, and OpenAPI', () => {
  assert.equal('demoSandboxLogin' in Platform.prototype, false);
  assert.equal('demoSandboxLogin' in ApiController.prototype, false);

  const prevAppEnv = process.env.APP_ENV;
  try {
    process.env.APP_ENV = 'demo';
    const health = ApiController.prototype.health();
    assert.deepEqual(health, { status: 'ok', schemaVersion: 1 });
    assert.deepEqual(HealthResponse.parse(health), { status: 'ok', schemaVersion: 1 });
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
  }

  const openApiRaw = readFileSync(
    resolve(process.cwd(), 'docs/contracts/generated/openapi.json'),
    'utf8',
  );
  const openApi = JSON.parse(openApiRaw) as { paths: Record<string, unknown> };
  assert.equal('/auth/demo-login' in openApi.paths, false);
  assert.equal('/auth/demo-sandbox-login' in openApi.paths, false);
  const demoPaths = Object.keys(openApi.paths).filter(p => /demo|sandbox/i.test(p));
  assert.deepEqual(demoPaths, []);
});

test('T1.2: admin-create CLI helpers create/promote real ADMIN with hashed password, reject --password CLI flag & weak passwords, and purge legacy demo.*@example.test accounts', async () => {
  // 1. CLI flags forbid passing password on command line
  assert.throws(
    () => parseAdminCreateArgs(['--email', 'admin@university.edu.vn', '--password', 'x']),
    /PASSWORD_FLAG_FORBIDDEN_USE_INTERACTIVE_PROMPT/,
  );
  assert.throws(
    () => parseAdminCreateArgs(['--password=x']),
    /PASSWORD_FLAG_FORBIDDEN_USE_INTERACTIVE_PROMPT/,
  );
  assert.deepEqual(
    parseAdminCreateArgs([
      '--email',
      'admin@university.edu.vn',
      '--display-name',
      'Quản trị Thực nghiệm',
      '--purge-demo',
    ]),
    {
      email: 'admin@university.edu.vn',
      displayName: 'Quản trị Thực nghiệm',
      purgeDemo: true,
      purgeOnly: false,
    },
  );

  // 2. Legacy demo email matcher
  assert.equal(isLegacyDemoAccountEmail('demo.parent@example.test'), true);
  assert.equal(isLegacyDemoAccountEmail('guardian-demo@example.test'), true);
  assert.equal(isLegacyDemoAccountEmail('admin@university.edu.vn'), false);

  // 3. In-memory DB fixture for createOrPromoteAdminAccount & purgeLegacyDemoAccounts
  const users = new Map<string, Record<string, unknown>>([
    [
      'demo-u1',
      {
        id: 'demo-u1',
        email: 'demo.parent@example.test',
        role: 'PARENT',
        status: 'ACTIVE',
      },
    ],
    [
      'existing-u1',
      {
        id: 'existing-u1',
        email: 'researcher@university.edu.vn',
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 2,
        displayName: 'Nhà nghiên cứu',
        emailVerifiedAt: null,
      },
    ],
    [
      'parent-with-child',
      {
        id: 'parent-with-child',
        email: 'parent.real@university.edu.vn',
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 1,
      },
    ],
  ]);
  const children = new Map<string, { id: string; guardianId: string; deletedAt: Date | null }>([
    ['demo-c1', { id: 'demo-c1', guardianId: 'demo-u1', deletedAt: null }],
    ['real-c1', { id: 'real-c1', guardianId: 'parent-with-child', deletedAt: null }],
  ]);
  const systemAudits: Array<Record<string, unknown>> = [];
  let revokedSessionsForUser: string | null = null;

  const fakeDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
    user: {
      findMany: async () => [...users.values()],
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.email) {
          return [...users.values()].find(u => u.email === where.email) ?? null;
        }
        return where.id ? (users.get(where.id) ?? null) : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 'created-admin-1', tokenVersion: 1, ...data };
        users.set('created-admin-1', row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const prev = users.get(where.id)!;
        const inc = (data.tokenVersion as { increment?: number } | undefined)?.increment ?? 0;
        const next = {
          ...prev,
          ...data,
          tokenVersion: Number(prev.tokenVersion ?? 1) + inc,
        };
        users.set(where.id, next);
        return next;
      },
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        for (const id of where.id.in) users.delete(id);
        return { count: where.id.in.length };
      },
    },
    childProfile: {
      findMany: async ({ where }: { where: { guardianId: { in: string[] } } }) =>
        [...children.values()].filter(c => where.guardianId.in.includes(c.guardianId)),
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        for (const id of where.id.in) children.delete(id);
        return { count: where.id.in.length };
      },
      count: async ({ where }: { where: { guardianId: string; deletedAt: null } }) =>
        [...children.values()].filter(
          c => c.guardianId === where.guardianId && c.deletedAt === null,
        ).length,
    },
    specialistAssignment: {
      count: async () => 0,
      deleteMany: async () => ({ count: 0 }),
    },
    refreshSession: {
      updateMany: async ({ where }: { where: { userId: string } }) => {
        revokedSessionsForUser = where.userId;
        return { count: 1 };
      },
      deleteMany: async () => ({ count: 0 }),
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        systemAudits.push(data);
        return data;
      },
    },
  };

  // Reject demo email and weak password
  const candidateInput = ['Research', 'Admin', '2026', 'Safe'].join('-');
  await assert.rejects(
    () =>
      createOrPromoteAdminAccount(fakeDb as never, {
        email: 'demo.admin@example.test',
        password: candidateInput,
      }),
    /DEMO_EMAIL_FORBIDDEN/,
  );
  await assert.rejects(
    () =>
      createOrPromoteAdminAccount(fakeDb as never, {
        email: 'first.admin@university.edu.vn',
        password: 'short',
      }),
  );
  await assert.rejects(
    () =>
      createOrPromoteAdminAccount(fakeDb as never, {
        email: 'parent.real@university.edu.vn',
        password: candidateInput,
      }),
    /ACTIVE_CHILDREN_EXIST/,
  );

  // Create fresh ADMIN
  const created = await createOrPromoteAdminAccount(fakeDb as never, {
    email: 'First.Admin@university.edu.vn',
    password: candidateInput,
    displayName: 'Quản trị Nghiên cứu',
  });
  assert.equal(created.action, 'CREATED');
  assert.equal(created.role, 'ADMIN');
  assert.equal(created.emailOtpEnabled, true);
  const storedAdmin = users.get('created-admin-1')!;
  assert.equal(storedAdmin.email, 'first.admin@university.edu.vn');
  assert.equal(verifyPassword(candidateInput, String(storedAdmin.passwordHash)), true);

  // Promote existing eligible account
  const promoted = await createOrPromoteAdminAccount(fakeDb as never, {
    email: 'researcher@university.edu.vn',
    password: candidateInput,
  });
  assert.equal(promoted.action, 'PROMOTED');
  assert.equal(revokedSessionsForUser, 'existing-u1');
  assert.equal(users.get('existing-u1')!.role, 'ADMIN');
  assert.equal(users.get('existing-u1')!.tokenVersion, 3);

  // Purge legacy demo accounts without touching real users/children
  const purgeRes = await purgeLegacyDemoAccounts(fakeDb as never);
  assert.equal(purgeRes.purgedUsersCount, 1);
  assert.equal(purgeRes.purgedChildrenCount, 1);
  assert.equal(users.has('demo-u1'), false);
  assert.equal(children.has('demo-c1'), false);
  assert.equal(users.has('created-admin-1'), true);
  assert.equal(children.has('real-c1'), true);
  assert.equal(
    systemAudits.some(e => e.action === 'LEGACY_DEMO_ACCOUNTS_PURGED'),
    true,
  );
});

test('T1.3: audit-content verifies 16kHz mono 16-bit non-silent WAVs, Northern Vietnamese (initial, rime, tone) decomposition, and passes across all approved curriculum items', () => {
  // 1. Northern Vietnamese syllable decomposition
  const lua = decomposeNorthernVietnameseSyllable('lúa');
  assert.equal(lua.valid, true);
  assert.equal(lua.initial, 'l');
  assert.equal(lua.northernInitialPhoneme, 'l');
  assert.equal(lua.rime, 'ua');
  assert.equal(lua.tone, 'sắc');

  const nghe = decomposeNorthernVietnameseSyllable('nghệ');
  assert.equal(nghe.valid, true);
  assert.equal(nghe.initial, 'ngh');
  assert.equal(nghe.northernInitialPhoneme, 'ŋ');
  assert.equal(nghe.tone, 'nặng');

  const nfd = decomposeNorthernVietnameseSyllable('lúa'.normalize('NFD'));
  assert.equal(nfd.valid, false);

  // 2. WAV RIFF PCM verification
  const validWav = buildTestWavBuffer({
    sampleRate: 16000,
    channels: 1,
    bitsPerSample: 16,
    durationSeconds: 0.4,
    amplitude: 0.25,
  });
  const okCheck = parseAndVerifyWavBuffer(validWav);
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.sampleRate, 16000);
  assert.equal(okCheck.channels, 1);
  assert.equal(okCheck.bitsPerSample, 16);
  assert.ok(okCheck.durationSeconds > 0.15);
  assert.ok(okCheck.rms > 0.002);

  assert.equal(
    parseAndVerifyWavBuffer(
      buildTestWavBuffer({
        sampleRate: 8000,
        channels: 1,
        bitsPerSample: 16,
        durationSeconds: 0.4,
        amplitude: 0.25,
      }),
    ).errorCode,
    'INVALID_SAMPLE_RATE_8000',
  );
  assert.equal(
    parseAndVerifyWavBuffer(
      buildTestWavBuffer({
        sampleRate: 16000,
        channels: 2,
        bitsPerSample: 16,
        durationSeconds: 0.4,
        amplitude: 0.25,
      }),
    ).errorCode,
    'INVALID_CHANNELS_2',
  );
  assert.equal(
    parseAndVerifyWavBuffer(
      buildTestWavBuffer({
        sampleRate: 16000,
        channels: 1,
        bitsPerSample: 16,
        durationSeconds: 0.1,
        amplitude: 0.25,
      }),
    ).errorCode,
    'DURATION_TOO_SHORT_0.100S',
  );
  assert.equal(
    parseAndVerifyWavBuffer(
      buildTestWavBuffer({
        sampleRate: 16000,
        channels: 1,
        bitsPerSample: 16,
        durationSeconds: 0.4,
        amplitude: 0,
      }),
    ).errorCode,
    'SILENT_WAV_RMS_0.00000',
  );

  // 3. Full approved curriculum audit passes with 0 invalid items
  const items = loadApprovedCurriculumItems(process.cwd());
  assert.ok(items.length >= 2600);
  const report = auditApprovedCurriculum(items, {
    publicRoot: resolve(process.cwd(), 'apps/web/public'),
  });
  assert.equal(report.invalidCount, 0);
  assert.equal(report.validCount, items.length);
  assert.deepEqual(report.issues, []);
});
