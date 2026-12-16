import 'dotenv/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaClient, type Prisma } from '@prisma/client';
import { SpeechResponse, evaluateTranscript } from '@speakup/contracts';
import { hashPassword } from '../apps/api/src/security.js';

export interface DemoSecretsFile {
  parentEmail: string;
  parentPassword: string;
  specialistEmail: string;
  specialistPassword: string;
  adminEmail: string;
  adminPassword: string;
}

export interface SeedDemoAccountsOptions {
  rootDir?: string;
  databaseUrl?: string;
  webPort?: number;
  apiPort?: number;
  speechPort?: number;
  mailpitHttpPort?: number;
  smtpPort?: number;
  quiet?: boolean;
}

export interface SeedDemoAccountsResult {
  demoAccountsFile: string;
  parentEmail: string;
  specialistEmail: string;
  adminEmail: string;
  childId: string;
  childNickname: string;
  completedAttempts: number;
}

function generateStrongPassword(prefix: string): string {
  return `${prefix}-${randomBytes(9).toString('base64url')}9A!`;
}

async function loadOrCreateSecrets(secretsPath: string): Promise<DemoSecretsFile> {
  if (existsSync(secretsPath)) {
    const raw = await readFile(secretsPath, 'utf8');
    return JSON.parse(raw) as DemoSecretsFile;
  }
  const secrets: DemoSecretsFile = {
    parentEmail: 'phuhuynh@speakup.local',
    parentPassword: generateStrongPassword('PhDemo'),
    specialistEmail: 'chuyengia@speakup.local',
    specialistPassword: generateStrongPassword('CgDemo'),
    adminEmail: 'quantri@speakup.local',
    adminPassword: generateStrongPassword('QtDemo'),
  };
  await mkdir(resolve(secretsPath, '..'), { recursive: true });
  await writeFile(secretsPath, JSON.stringify(secrets, null, 2), 'utf8');
  return secrets;
}

function buildExerciseSnapshot(ex: {
  id: string;
  title: string;
  targetText: string;
  acceptedAnswers: Prisma.JsonValue;
  contentUnit: string;
  interactionMode: string;
  version: number;
  maxAttempts: number;
  modelAudio: string | null;
  promptImage: string | null;
  topic: string;
  syllableCount: number;
  tones: string[];
  initials: string[];
  curriculumStage: string;
  phonologicalPair: string;
  minimalPairText: string | null;
  minimalPairAudio: string | null;
  minimalPairImage: string | null;
  southernModelAudio: string | null;
  articulatoryCue: Prisma.JsonValue | null;
  dialoguePrompt: string | null;
  dialoguePromptAudio: string | null;
}): Prisma.InputJsonValue {
  const accepted = Array.isArray(ex.acceptedAnswers)
    ? ex.acceptedAnswers.filter((x): x is string => typeof x === 'string')
    : [ex.targetText];
  return {
    id: ex.id,
    title: ex.title,
    targetText: ex.targetText,
    acceptedAnswers: accepted.length > 0 ? accepted : [ex.targetText],
    contentUnit: ex.contentUnit,
    interactionMode: ex.interactionMode,
    version: ex.version,
    maxAttempts: ex.maxAttempts,
    modelAudio: ex.modelAudio,
    promptImage: ex.promptImage,
    topic: ex.topic,
    syllableCount: ex.syllableCount,
    tones: ex.tones,
    initials: ex.initials,
    curriculumStage: ex.curriculumStage,
    phonologicalPair: ex.phonologicalPair,
    minimalPairText: ex.minimalPairText,
    minimalPairAudio: ex.minimalPairAudio,
    minimalPairImage: ex.minimalPairImage,
    southernModelAudio: ex.southernModelAudio,
    articulatoryCue: ex.articulatoryCue,
    dialoguePrompt: ex.dialoguePrompt,
    dialoguePromptAudio: ex.dialoguePromptAudio,
  } as Prisma.InputJsonValue;
}

export async function seedDemoAccounts(
  options: SeedDemoAccountsOptions = {},
): Promise<SeedDemoAccountsResult> {
  const rootDir = resolve(options.rootDir ?? '.');
  const secretsPath = join(rootDir, '.local', 'stack', 'demo-secrets.json');
  const demoMdPath = join(rootDir, '.local', 'demo-accounts.md');
  const webPort = options.webPort ?? Number(process.env.WEB_PORT || 3100);
  const apiPort = options.apiPort ?? Number(process.env.PORT || 4000);
  const speechPort =
    options.speechPort ?? Number(new URL(process.env.SPEECH_URL || 'http://127.0.0.1:8001').port || 8001);
  const smtpPort = options.smtpPort ?? Number(process.env.SMTP_PORT || 1025);
  const mailpitHttpPort = options.mailpitHttpPort ?? Number(process.env.MAILPIT_HTTP_PORT || 8025);

  const db = new PrismaClient(
    options.databaseUrl ? { datasources: { db: { url: options.databaseUrl } } } : undefined,
  );

  try {
    const secrets = await loadOrCreateSecrets(secretsPath);
    const now = new Date();

    const [parentHash, specialistHash, adminHash] = await Promise.all([
      hashPassword(secrets.parentPassword),
      hashPassword(secrets.specialistPassword),
      hashPassword(secrets.adminPassword),
    ]);

    const parentUser = await db.user.upsert({
      where: { email: secrets.parentEmail },
      update: {
        passwordHash: parentHash,
        role: 'PARENT',
        status: 'ACTIVE',
        displayName: 'Nguyễn Thu Hà',
        emailVerifiedAt: now,
        emailOtpEnabled: false,
        failedLoginCount: 0,
        lockedUntil: null,
      },
      create: {
        email: secrets.parentEmail,
        passwordHash: parentHash,
        role: 'PARENT',
        status: 'ACTIVE',
        displayName: 'Nguyễn Thu Hà',
        emailVerifiedAt: now,
        emailOtpEnabled: false,
      },
    });

    const specialistUser = await db.user.upsert({
      where: { email: secrets.specialistEmail },
      update: {
        passwordHash: specialistHash,
        role: 'SPECIALIST',
        status: 'ACTIVE',
        displayName: 'ThS. Trần Minh Khoa',
        emailVerifiedAt: now,
        emailOtpEnabled: false,
        failedLoginCount: 0,
        lockedUntil: null,
      },
      create: {
        email: secrets.specialistEmail,
        passwordHash: specialistHash,
        role: 'SPECIALIST',
        status: 'ACTIVE',
        displayName: 'ThS. Trần Minh Khoa',
        emailVerifiedAt: now,
        emailOtpEnabled: false,
      },
    });

    await db.user.upsert({
      where: { email: secrets.adminEmail },
      update: {
        passwordHash: adminHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        displayName: 'Quản trị viên Cục bộ',
        emailVerifiedAt: now,
        emailOtpEnabled: true,
        failedLoginCount: 0,
        lockedUntil: null,
      },
      create: {
        email: secrets.adminEmail,
        passwordHash: adminHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        displayName: 'Quản trị viên Cục bộ',
        emailVerifiedAt: now,
        emailOtpEnabled: true,
      },
    });

    // Find or create ChildProfile ("Bé Minh An")
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    let child = await db.childProfile.findFirst({
      where: {
        guardianId: parentUser.id,
        nickname: 'Bé Minh An',
        deletedAt: null,
      },
    });

    if (!child) {
      child = await db.childProfile.create({
        data: {
          guardianId: parentUser.id,
          nickname: 'Bé Minh An',
          ageBand: '4-6',
          currentStage: 'STAGE_3_WORD_POSITION',
          focusPhonemePairs: ['l/n', 's/x'],
          dialectMode: 'STANDARD_SCHOOL',
          learnerProfile: 'NORTH_STANDARD',
          dailyGoalMinutes: 10,
          streakDays: 5,
          lastStreakDate: todayUtc,
          assentGrantedAt: now,
          consentActive: true,
          dataEpoch: 1,
        },
      });
    } else if (!child.consentActive || !child.assentGrantedAt) {
      const nextEpoch = Math.max(1, child.dataEpoch);
      child = await db.childProfile.update({
        where: { id: child.id },
        data: {
          consentActive: true,
          assentGrantedAt: child.assentGrantedAt ?? now,
          dataEpoch: nextEpoch,
          streakDays: Math.max(5, child.streakDays),
          lastStreakDate: todayUtc,
        },
      });
    }

    const childId = child.id;
    const dataEpoch = child.dataEpoch;

    const existingConsent = await db.consentEvent.count({
      where: { childId, dataEpoch, granted: true },
    });
    if (existingConsent === 0) {
      await db.consentEvent.create({
        data: {
          childId,
          granted: true,
          version: 'audio-practice-v1',
          dataEpoch,
          actorId: parentUser.id,
        },
      });
    }

    await db.specialistAssignment.upsert({
      where: {
        childId_specialistId: {
          childId,
          specialistId: specialistUser.id,
        },
      },
      update: { active: true },
      create: {
        childId,
        specialistId: specialistUser.id,
        active: true,
      },
    });

    await db.practiceSchedule.upsert({
      where: {
        childId_dataEpoch_revision: {
          childId,
          dataEpoch,
          revision: 1,
        },
      },
      update: {
        daysOfWeek: [1, 3, 5, 6],
        startHour: 19,
        durationMinutes: 10,
        timezone: 'Asia/Ho_Chi_Minh',
        updatedAt: now,
      },
      create: {
        childId,
        dataEpoch,
        revision: 1,
        daysOfWeek: [1, 3, 5, 6],
        startHour: 19,
        durationMinutes: 10,
        timezone: 'Asia/Ho_Chi_Minh',
        reminderEnabled: false,
        actorId: parentUser.id,
      },
    });

    const eligibleExercises = await db.exercise.findMany({
      where: {
        approved: true,
        enabled: true,
        ageBands: { has: '4-6' },
      },
      take: 12,
      orderBy: { createdAt: 'asc' },
    });

    // Seed 3 contract-validated completed practice attempts + 1 specialist review if fewer than 2 exist
    let completedAttempts = await db.practiceAttempt.count({
      where: { childId, dataEpoch, status: 'COMPLETED' },
    });

    if (completedAttempts < 2 && eligibleExercises.length > 0) {
      const sampleExercises = eligibleExercises.slice(0, Math.min(3, eligibleExercises.length));
      const createdAttemptIds: string[] = [];

      for (let i = 0; i < sampleExercises.length; i++) {
        const ex = sampleExercises[i]!;
        const snapshot = buildExerciseSnapshot(ex);
        const startedAt = new Date(now.getTime() - (3 - i) * 3_600_000);
        const finishedAt = new Date(startedAt.getTime() + 45_000);
        const spokenTranscript = i === 1 ? 'chưa rõ' : ex.targetText;
        const acceptedList = Array.isArray(ex.acceptedAnswers)
          ? ex.acceptedAnswers.filter((x): x is string => typeof x === 'string')
          : [ex.targetText];

        const speechPayload = SpeechResponse.parse({
          schemaVersion: 1,
          transcript: spokenTranscript,
          recognitionConfidence: null,
          confidenceKind: null,
          asrOutcome: 'TRANSCRIBED',
          quality: {
            code: 'OK',
            speechDetected: true,
            durationSeconds: 1.05,
            rms: 0.088,
            clippingRatio: 0,
          },
          provenance: {
            provider: 'faster-whisper',
            model: 'phowhisper-tiny',
            revision: 'cc51d32be916efebde04ff549854fa1741cb5c02',
            engine: 'faster-whisper/1.2.1',
            preprocessingVersion: 'decode-mono16k-quality-v2;gain=peak-limited',
            language: 'vi',
            promptUsed: false,
          },
          latencyMs: 68.4,
          rawSignals: {},
        });

        const evalPayload = evaluateTranscript({
          transcript: speechPayload.transcript ?? spokenTranscript,
          acceptedAnswers: acceptedList.length > 0 ? acceptedList : [ex.targetText],
          recognitionConfidence: speechPayload.recognitionConfidence,
        });

        const session = await db.practiceSession.create({
          data: {
            childId,
            exerciseId: ex.id,
            snapshot,
            state: 'COMPLETED',
            createdAt: startedAt,
            expiresAt: new Date(startedAt.getTime() + 30 * 60_000),
            completedAt: finishedAt,
          },
        });

        const attempt = await db.practiceAttempt.create({
          data: {
            childId,
            sessionId: session.id,
            dataEpoch,
            idempotencyKey: randomUUID(),
            correlationId: randomUUID(),
            snapshot,
            status: 'COMPLETED',
            mimeType: 'audio/wav',
            byteSize: 32044,
            checksum: createHash('sha256').update(`${session.id}:${i}`).digest('hex'),
            uploadDeadline: new Date(startedAt.getTime() + 15 * 60_000),
            evaluation: evalPayload as unknown as Prisma.InputJsonValue,
            speech: speechPayload as unknown as Prisma.InputJsonValue,
            createdAt: startedAt,
            completedAt: finishedAt,
          },
        });
        createdAttemptIds.push(attempt.id);
      }

      if (createdAttemptIds[0]) {
        await db.reviewRevision.create({
          data: {
            attemptId: createdAttemptIds[0],
            revision: 1,
            actorId: specialistUser.id,
            decision: 'TARGET_MATCHED',
            reason: 'Trẻ phát âm rõ âm đầu và giữ đúng thanh điệu mục tiêu.',
          },
        });
      }

      completedAttempts = await db.practiceAttempt.count({
        where: { childId, dataEpoch, status: 'COMPLETED' },
      });
    }

    // Seed 7-day DailyProgress
    const daySpecs = [
      { offset: -6, minutes: 8, xp: 40, lessons: 1, goalMet: false },
      { offset: -4, minutes: 10, xp: 60, lessons: 2, goalMet: true },
      { offset: -3, minutes: 12, xp: 75, lessons: 2, goalMet: true },
      { offset: -2, minutes: 10, xp: 60, lessons: 2, goalMet: true },
      { offset: -1, minutes: 15, xp: 90, lessons: 3, goalMet: true },
      { offset: 0, minutes: 11, xp: 70, lessons: 2, goalMet: true },
    ];

    for (const spec of daySpecs) {
      const dayDate = new Date(todayUtc.getTime() + spec.offset * 86_400_000);
      await db.dailyProgress.upsert({
        where: { childId_day: { childId, day: dayDate } },
        update: {
          minutes: spec.minutes,
          xp: spec.xp,
          lessonsCompleted: spec.lessons,
          goalMet: spec.goalMet,
          updatedAt: now,
        },
        create: {
          childId,
          day: dayDate,
          minutes: spec.minutes,
          xp: spec.xp,
          lessonsCompleted: spec.lessons,
          goalMet: spec.goalMet,
        },
      });
    }

    // Seed Leitner ReviewItem boxes 1..4
    const boxes = [1, 1, 2, 2, 3, 3, 4, 4];
    const verdicts = ['RETRY', 'CLOSE', 'CLOSE', 'GOOD', 'GOOD', 'GOOD', 'GOOD', 'GOOD'];
    for (let i = 0; i < Math.min(boxes.length, eligibleExercises.length); i++) {
      const exId = eligibleExercises[i]!.id;
      const box = boxes[i]!;
      const dueAt = new Date(now.getTime() + (box - 2) * 86_400_000);
      await db.reviewItem.upsert({
        where: { childId_exerciseId: { childId, exerciseId: exId } },
        update: {
          box,
          dueAt,
          lastVerdict: verdicts[i]!,
          reviewCount: box + 1,
          updatedAt: now,
        },
        create: {
          childId,
          exerciseId: exId,
          box,
          dueAt,
          lastVerdict: verdicts[i]!,
          reviewCount: box + 1,
        },
      });
    }

    // Seed 1 completed GameSession for Mưa chữ
    const existingGames = await db.gameSession.count({ where: { childId } });
    if (existingGames === 0) {
      await db.gameSession.create({
        data: {
          childId,
          dataEpoch,
          clientSessionKey: randomUUID(),
          gameType: 'WORD_RAIN',
          mode: 'SLOW_0_8X',
          targetsSeen: 8,
          targetsCompleted: 7,
          starsEarned: 3,
          soloVoiceTriggers: 7,
          aiExactCount: 5,
          aiCloseCount: 2,
          aiRetryCount: 1,
          curriculumStage: 'STAGE_3_WORD_POSITION',
          lnLevel: 'L1_WORD',
          lnTargetHeardCount: 6,
          lnFoilHeardCount: 1,
          durationSec: 95,
          completed: true,
          startedAt: new Date(now.getTime() - 120_000),
          completedAt: now,
        },
      });
    }

    await mkdir(join(rootDir, '.local'), { recursive: true });
    const markdown = `# Tài khoản Minh họa Cục bộ — SpeakUp Kids (KHÔNG ĐƯA VÀO KHO MÃ)

> **Lưu ý bảo mật**: Tệp này nằm trong \`.local/demo-accounts.md\` (đã loại trừ qua \`.gitignore\`), chỉ phục vụ chạy thử và trình diễn trên máy cục bộ. Mật khẩu được sinh ngẫu nhiên riêng cho từng máy và tách biệt hoàn toàn với máy chủ trực tuyến.

## 1. Địa chỉ dịch vụ cục bộ

- **Giao diện Web (Next.js bản dựng sản xuất)**: \`http://localhost:${webPort}\`
- **Cổng dịch vụ nghiệp vụ (NestJS)**: \`http://127.0.0.1:${apiPort}/v1\` (Kiểm tra: \`http://127.0.0.1:${apiPort}/v1/health\`)
- **Dịch vụ chấm phát âm Bắc Bộ (\`wav2vec2-vi-north-pron-v2\`)**: \`http://127.0.0.1:${speechPort}\` (Kiểm tra: \`http://127.0.0.1:${speechPort}/ready\`)
- **Hộp thư xác thực OTP cục bộ**:
  - SMTP: \`127.0.0.1:${smtpPort}\`
  - Giao diện xem mã OTP trên trình duyệt: \`http://127.0.0.1:${mailpitHttpPort}\`
  - Điểm cuối JSON tra cứu thư: \`http://127.0.0.1:${mailpitHttpPort}/api/v1/messages\` và \`http://127.0.0.1:${mailpitHttpPort}/api/latest-otp\`

---

## 2. Danh sách 3 tài khoản minh họa cục bộ (\`@speakup.local\`)

| Vai trò | Họ tên hiển thị | Email đăng nhập | Mật khẩu cục bộ | Xác thực OTP 2 lớp |
|---|---|---|---|---|
| Phụ huynh (\`PARENT\`) | Nguyễn Thu Hà | \`${secrets.parentEmail}\` | \`${secrets.parentPassword}\` | Tắt (vào thẳng bằng mật khẩu) |
| Chuyên gia (\`SPECIALIST\`) | ThS. Trần Minh Khoa | \`${secrets.specialistEmail}\` | \`${secrets.specialistPassword}\` | Tắt (vào thẳng bằng mật khẩu) |
| Quản trị viên (\`ADMIN\`) | Quản trị viên Cục bộ | \`${secrets.adminEmail}\` | \`${secrets.adminPassword}\` | Bắt buộc (xem mã 6 chữ số tại \`http://127.0.0.1:${mailpitHttpPort}\`) |

### Hồ sơ trẻ gắn sẵn cho tài khoản Phụ huynh & Chuyên gia
- **Tên gọi**: \`Bé Minh An\` (\`childId = ${childId}\`, nhóm tuổi \`4-6\`, chặng \`STAGE_3_WORD_POSITION\`, cặp âm trọng tâm \`l/n\`, \`s/x\`).
- **Đồng thuận dữ liệu**: Đã cấp đầy đủ đồng thuận phụ huynh (\`audio-practice-v1\`) và xác nhận của trẻ.
- **Lịch sử luyện tập**: \`${completedAttempts}\` lượt luyện nói đã hoàn tất (có nhận xét chuyên môn của \`ThS. Trần Minh Khoa\`), 1 phiên trò chơi *Mưa chữ*, chuỗi \`5\` ngày liên tiếp, biểu đồ thời lượng 7 ngày và các mục ôn tập rải đều 4 hộp Leitner (\`1..4\`).

---

## 3. Lệnh nạp lại dữ liệu minh họa (chạy lặp an toàn)

\`\`\`powershell
npx tsx --tsconfig apps/api/tsconfig.json scripts/seed-demo-accounts.ts
\`\`\`
`;

    await writeFile(demoMdPath, markdown, 'utf8');

    if (!options.quiet) {
      console.log(
        [
          '====================================================================',
          ' Đã khởi tạo xong tài khoản minh họa cục bộ (@speakup.local):',
          `  - Phụ huynh  : ${secrets.parentEmail} (hồ sơ: Bé Minh An, ${completedAttempts} lượt tập)`,
          `  - Chuyên gia : ${secrets.specialistEmail} (đã phân công theo dõi Bé Minh An)`,
          `  - Quản trị   : ${secrets.adminEmail} (OTP 2 lớp tại http://127.0.0.1:${mailpitHttpPort})`,
          `  - Thông tin đăng nhập chi tiết: ${demoMdPath}`,
          '====================================================================',
        ].join('\n'),
      );
    }

    return {
      demoAccountsFile: demoMdPath,
      parentEmail: secrets.parentEmail,
      specialistEmail: secrets.specialistEmail,
      adminEmail: secrets.adminEmail,
      childId,
      childNickname: 'Bé Minh An',
      completedAttempts,
    };
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void seedDemoAccounts({ quiet: process.argv.includes('--quiet') }).catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
