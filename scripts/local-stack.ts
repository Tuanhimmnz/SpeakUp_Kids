import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { parse as parseDotenv } from 'dotenv';
import { bootstrapLocalModels, syncCurriculumStudioAudio } from './bootstrap-models.ts';
import { ensureLocalEnv } from './setup-local.ts';

const execFileAsync = promisify(execFile);

interface OwnedService {
  name: string;
  proc: ChildProcess;
  gracefulStdinStop?: boolean;
}

function isTcpListening(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise(resolveProbe => {
    const sock = createConnection({ host, port });
    sock.once('connect', () => {
      sock.destroy();
      resolveProbe(true);
    });
    sock.once('error', () => {
      sock.destroy();
      resolveProbe(false);
    });
    sock.setTimeout(1000, () => {
      sock.destroy();
      resolveProbe(false);
    });
  });
}

async function isHttpOk(url: string, timeoutMs = 3000): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForHttpOk(
  label: string,
  url: string,
  timeoutMs = 45_000,
  proc?: ChildProcess,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc && proc.exitCode !== null) {
      throw new Error(`[local-stack] Tiến trình ${label} dừng sớm với mã thoát ${proc.exitCode}`);
    }
    if (await isHttpOk(url, 3000)) return;
    await new Promise(r => setTimeout(r, 400));
  }
  throw new Error(`[local-stack] Quá thời gian chờ dịch vụ ${label} sẵn sàng tại ${url}`);
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function ensurePythonVenv(rootDir: string, env: NodeJS.ProcessEnv): Promise<string> {
  const overridePy = env.SPEAKUP_PYTHON_EXE?.trim();
  if (overridePy && existsSync(overridePy)) {
    return overridePy;
  }

  const venvPy =
    process.platform === 'win32'
      ? join(rootDir, '.venv', 'Scripts', 'python.exe')
      : join(rootDir, '.venv', 'bin', 'python');

  if (existsSync(venvPy)) {
    return venvPy;
  }

  console.log('[local-stack] Chưa có môi trường ảo Python (.venv); đang khởi tạo và cài đặt thư viện dịch vụ giọng nói...');
  const systemPyCandidates = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'];
  let sysPy = '';
  for (const cand of systemPyCandidates) {
    try {
      await execFileAsync(cand, ['--version'], { cwd: rootDir, env, windowsHide: true, timeout: 10_000 });
      sysPy = cand;
      break;
    } catch {
      // Try next python command
    }
  }
  if (!sysPy) {
    throw new Error('[local-stack] Không tìm thấy Python 3.11+ trong PATH. Hãy cài Python 3.11+ trước khi chạy.');
  }

  const venvArgs = sysPy === 'py' ? ['-3', '-m', 'venv', '.venv'] : ['-m', 'venv', '.venv'];
  await execFileAsync(sysPy, venvArgs, {
    cwd: rootDir,
    env,
    windowsHide: true,
    timeout: 120_000,
  });
  await execFileAsync(venvPy, ['-m', 'pip', 'install', '--upgrade', 'pip'], {
    cwd: rootDir,
    env,
    windowsHide: true,
    timeout: 180_000,
  });
  await execFileAsync(venvPy, ['-m', 'pip', 'install', '-r', 'services/speech/requirements.txt'], {
    cwd: rootDir,
    env,
    windowsHide: true,
    timeout: 600_000,
  });
  return venvPy;
}

function spawnLoggedService(
  name: string,
  executable: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    logDir: string;
    gracefulStdinStop?: boolean;
  },
): OwnedService {
  const logStream = createWriteStream(join(options.logDir, `${name}.log`), { flags: 'a' });
  const proc = spawn(executable, args, {
    cwd: options.cwd,
    env: options.env,
    windowsHide: true,
    stdio: [options.gracefulStdinStop ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.pipe(logStream);
  proc.stderr?.pipe(logStream);
  return { name, proc, gracefulStdinStop: options.gracefulStdinStop };
}

async function waitForMailpitOtp(mailpitHttpPort: number, email: string, sinceMs: number): Promise<string> {
  const target = email.toLowerCase();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const res = await fetch(`http://127.0.0.1:${mailpitHttpPort}/api/v1/messages`, {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        messages?: Array<{ to?: string[]; otpCode?: string | null; receivedAt?: string }>;
      };
      const hit = [...(json.messages ?? [])]
        .reverse()
        .find(
          m =>
            m.otpCode &&
            (!m.receivedAt || Date.parse(m.receivedAt) >= sinceMs - 1500) &&
            (m.to ?? []).some(addr => addr.toLowerCase().includes(target)),
        );
      if (hit?.otpCode) return hit.otpCode;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`DEMO_ADMIN_OTP_TIMEOUT:${target}`);
}

export async function runLocalStack(): Promise<void> {
  const rootDir = resolve('.');
  const logDir = join(rootDir, '.local', 'stack');
  await mkdir(logDir, { recursive: true });

  const verifyAndExit = process.argv.includes('--verify-and-exit');
  const skipBuild = process.argv.includes('--skip-build');
  const forceRebuildWeb = process.argv.includes('--rebuild-web');
  const portOffsetRaw = getArgValue('--port-offset');
  const portOffset = portOffsetRaw ? Number(portOffsetRaw) : 0;
  if (!Number.isInteger(portOffset) || portOffset < 0 || portOffset > 30000) {
    throw new Error('INVALID_PORT_OFFSET');
  }

  // 1. Setup .env
  console.log('[1/9] Khởi tạo và kiểm tra cấu hình môi trường cục bộ (.env)...');
  await ensureLocalEnv(rootDir);
  const fileEnv = parseDotenv(await readFile(join(rootDir, '.env'), 'utf8'));
  const childEnv: NodeJS.ProcessEnv = { ...fileEnv, ...process.env };

  const dbUrl = new URL(childEnv.DATABASE_URL || 'postgresql://speakup:local@127.0.0.1:55432/speakup');
  const redisUrl = new URL(childEnv.REDIS_URL || 'redis://:local@127.0.0.1:56379');
  const s3Url = new URL(childEnv.S3_ENDPOINT || 'http://127.0.0.1:4569');
  const speechUrl = new URL(childEnv.SPEECH_URL || 'http://127.0.0.1:8001');

  let pgPort = Number(dbUrl.port || 55432);
  let redisPort = Number(redisUrl.port || 56379);
  let s3Port = Number(s3Url.port || 4569);
  let apiPort = Number(childEnv.PORT || 4000);
  let webPort = Number(childEnv.WEB_PORT || 3100);
  let speechPort = Number(speechUrl.port || 8001);
  let smtpPort = Number(childEnv.SMTP_PORT || 1025);
  let mailpitHttpPort = Number(childEnv.MAILPIT_HTTP_PORT || 8025);

  if (portOffset > 0) {
    const slot = portOffset % 10000;
    pgPort = 25432 + slot;
    redisPort = 26379 + slot;
    s3Port = 14569 + slot;
    apiPort = 4000 + portOffset;
    webPort = 3100 + portOffset;
    speechPort = 8001 + portOffset;
    smtpPort = 1025 + portOffset;
    mailpitHttpPort = 8025 + portOffset;
  }

  dbUrl.port = String(pgPort);
  redisUrl.port = String(redisPort);
  s3Url.port = String(s3Port);
  speechUrl.port = String(speechPort);

  childEnv.DATABASE_URL = dbUrl.toString();
  childEnv.REDIS_URL = redisUrl.toString().replace(/\/$/, '');
  childEnv.S3_ENDPOINT = s3Url.toString().replace(/\/$/, '');
  childEnv.SPEECH_URL = speechUrl.toString().replace(/\/$/, '');
  childEnv.PORT = String(apiPort);
  childEnv.WEB_PORT = String(webPort);
  childEnv.SMTP_PORT = String(smtpPort);
  childEnv.MAILPIT_HTTP_PORT = String(mailpitHttpPort);
  childEnv.NEXT_PUBLIC_API_URL = `http://localhost:${apiPort}/v1`;
  childEnv.WEB_ORIGIN = [
    `http://localhost:${webPort}`,
    `http://127.0.0.1:${webPort}`,
    'http://localhost:3100',
    'http://127.0.0.1:3100',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ].join(',');

  Object.assign(process.env, childEnv);

  const tsxCli = join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const prismaCli = join(rootDir, 'node_modules', 'prisma', 'build', 'index.js');
  const nextCli = join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  const demoAccountsMdPath = join(rootDir, '.local', 'demo-accounts.md');

  const owned: OwnedService[] = [];
  let stopping = false;

  const stopOwnedServices = async () => {
    if (stopping) return;
    stopping = true;
    for (const svc of [...owned].reverse()) {
      if (svc.proc.exitCode !== null) continue;
      if (svc.gracefulStdinStop && svc.proc.stdin && !svc.proc.stdin.destroyed) {
        try {
          svc.proc.stdin.write('stop\n');
          await new Promise<void>(resolveWait => {
            const t = setTimeout(() => resolveWait(), 10_000);
            svc.proc.once('exit', () => {
              clearTimeout(t);
              resolveWait();
            });
          });
        } catch {
          // Fall back to kill
        }
      }
      if (svc.proc.exitCode === null) {
        try {
          svc.proc.kill();
        } catch {}
      }
    }
  };

  try {
    // 2. Python .venv & Model Bootstrap
    console.log('[2/9] Kiểm tra môi trường Python (.venv) và đối chiếu mã băm SHA-256 trọng số mô hình...');
    const pyExe = await ensurePythonVenv(rootDir, childEnv);
    const modelReport = await bootstrapLocalModels({ rootDir });

    // 3. Storage Infrastructure (PostgreSQL, Redis, S3Proxy)
    console.log('[3/9] Khởi chạy hạ tầng lưu trữ cục bộ (PostgreSQL, Redis, S3Proxy)...');
    const pgAlreadyUp = await isTcpListening(pgPort);
    if (!pgAlreadyUp) {
      if (process.platform === 'win32') {
        const infraSvc = spawnLoggedService('infra', process.execPath, [tsxCli, 'scripts/portable-infra.ts'], {
          cwd: rootDir,
          env: childEnv,
          logDir,
          gracefulStdinStop: true,
        });
        owned.push(infraSvc);
        await new Promise<void>((resolveInfra, rejectInfra) => {
          let bufText = '';
          const timer = setTimeout(() => {
            rejectInfra(new Error(`[local-stack] Quá thời gian chờ portable-infra khởi động:\n${bufText}`));
          }, 120_000);
          const onData = (chunk: Buffer) => {
            const s = chunk.toString('utf8');
            bufText += s;
            if (s.includes('POSTGRES_PORT_55432_EXCLUDED_FALLBACK_15432')) {
              pgPort = 15432;
              dbUrl.port = '15432';
              childEnv.DATABASE_URL = dbUrl.toString();
              process.env.DATABASE_URL = childEnv.DATABASE_URL;
            }
            if (s.includes('REDIS_PORT_56379_EXCLUDED_FALLBACK_16379')) {
              redisPort = 16379;
              redisUrl.port = '16379';
              childEnv.REDIS_URL = redisUrl.toString().replace(/\/$/, '');
              process.env.REDIS_URL = childEnv.REDIS_URL;
            }
            if (bufText.includes('Portable services starting on loopback')) {
              clearTimeout(timer);
              resolveInfra();
            }
          };
          infraSvc.proc.stdout?.on('data', onData);
          infraSvc.proc.stderr?.on('data', onData);
          infraSvc.proc.once('exit', code => {
            clearTimeout(timer);
            rejectInfra(new Error(`[local-stack] portable-infra dừng sớm (${code}):\n${bufText}`));
          });
        });
      } else {
        await execFileAsync(
          'docker',
          ['compose', '--env-file', '.env', '-f', 'infra/compose.yml', 'up', '-d', 'postgres', 'redis', 'storage'],
          { cwd: rootDir, env: childEnv, timeout: 180_000 },
        );
      }
    }

    // 4. Prisma client + migrations (always generate before any subprocess imports @prisma/client)
    console.log('[4/9] Sinh trình kết nối Prisma và áp dụng lược đồ cơ sở dữ liệu...');
    await execFileAsync(process.execPath, [prismaCli, 'generate', '--schema', 'apps/api/prisma/schema.prisma'], {
      cwd: rootDir,
      env: childEnv,
      windowsHide: true,
      timeout: 90_000,
    });
    await execFileAsync(
      process.execPath,
      [prismaCli, 'migrate', 'deploy', '--schema', 'apps/api/prisma/schema.prisma'],
      { cwd: rootDir, env: childEnv, windowsHide: true, timeout: 90_000 },
    );

    // 5. Curated CC0 audio + 5-Stage Curriculum WAV sync BEFORE db:seed
    console.log('[5/9] Đồng bộ và kiểm chứng mã băm kho âm thanh tiếng Việt (159 WAV CC0 + 3.064 WAV Giáo trình 5 Bậc)...');
    const curriculumAudioReport = await syncCurriculumStudioAudio({ rootDir });
    await execFileAsync(process.execPath, [tsxCli, 'scripts/sync-curated-vietnamese-audio.ts'], {
      cwd: rootDir,
      env: childEnv,
      windowsHide: true,
      timeout: 600_000,
    });
    console.log(
      `[5/9] Âm thanh tiếng Việt: đã xác thực ${
        curriculumAudioReport.alreadyVerified +
        curriculumAudioReport.copiedFromMirror +
        curriculumAudioReport.downloadedFromHttps
      }/${curriculumAudioReport.totalFiles} tệp WAV.`,
    );

    // 6. Seed exercise catalog (188 CURATED_CC0 + 2,418 5-Stage Curriculum = 2,606 APPROVED)
    console.log('[6/9] Nạp đủ 2.606 bài tập Giáo trình 5 Bậc đã duyệt vào cơ sở dữ liệu...');
    await execFileAsync(process.execPath, [tsxCli, 'apps/api/src/seed.ts'], {
      cwd: rootDir,
      env: childEnv,
      windowsHide: true,
      timeout: 90_000,
    });
    if (curriculumAudioReport.missingCount === 0 && existsSync(join(rootDir, 'scripts', 'seed-v30-5stage-curriculum.ts'))) {
      await execFileAsync(
        process.execPath,
        [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'scripts/seed-v30-5stage-curriculum.ts'],
        {
          cwd: rootDir,
          env: childEnv,
          windowsHide: true,
          timeout: 180_000,
          maxBuffer: 16 * 1024 * 1024,
        },
      );
    }

    // 7. Seed local demo accounts (spawned after prisma generate so fresh clones never hit uninitialized PrismaClient)
    console.log('[7/9] Khởi tạo bộ tài khoản minh họa cục bộ (@speakup.local) và hồ sơ Bé Minh An...');
    const { stdout: seedDemoOut } = await execFileAsync(
      process.execPath,
      [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'scripts/seed-demo-accounts.ts'],
      { cwd: rootDir, env: childEnv, windowsHide: true, timeout: 60_000 },
    );
    if (seedDemoOut.trim()) {
      console.log(seedDemoOut.trim());
    }

    // 8. Build Next.js production web app (respecting .local/build.lock)
    const buildIdPath = join(rootDir, 'apps', 'web', '.next', 'BUILD_ID');
    const lockPath = join(rootDir, '.local', 'build.lock');
    if (forceRebuildWeb || !skipBuild || !existsSync(buildIdPath)) {
      console.log('[8/9] Dựng bản sản xuất giao diện Web Next.js...');
      await writeFile(lockPath, `local-stack (${new Date().toISOString()})\n`, 'utf8');
      try {
        await execFileAsync(process.execPath, [nextCli, 'build'], {
          cwd: join(rootDir, 'apps', 'web'),
          env: childEnv,
          windowsHide: true,
          timeout: 240_000,
          maxBuffer: 16 * 1024 * 1024,
        });
      } finally {
        await rm(lockPath, { force: true }).catch(() => undefined);
      }
    } else {
      console.log('[8/9] Tái sử dụng bản dựng sản xuất Next.js hiện có.');
    }

    // 9. Start Mailpit, Speech, API, Worker, Web
    console.log('[9/9] Khởi chạy hộp thư OTP, dịch vụ chấm phát âm, cổng nghiệp vụ, tiến trình nền và giao diện Web...');
    if (!(await isTcpListening(smtpPort))) {
      owned.push(
        spawnLoggedService('mailpit', process.execPath, [tsxCli, 'scripts/dev-mailpit.ts'], {
          cwd: rootDir,
          env: childEnv,
          logDir,
        }),
      );
    }

    const speechBase = `http://127.0.0.1:${speechPort}`;
    let speechProc: ChildProcess | undefined;
    if (!(await isHttpOk(`${speechBase}/health`))) {
      const svc = spawnLoggedService(
        'speech',
        pyExe,
        ['-m', 'uvicorn', 'app:app', '--app-dir', 'services/speech', '--host', '127.0.0.1', '--port', String(speechPort)],
        {
          cwd: rootDir,
          env: childEnv,
          logDir,
        },
      );
      speechProc = svc.proc;
      owned.push(svc);
    }

    const apiBase = `http://127.0.0.1:${apiPort}/v1`;
    let apiProc: ChildProcess | undefined;
    if (!(await isHttpOk(`${apiBase}/health`))) {
      const svc = spawnLoggedService(
        'api',
        process.execPath,
        [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/main.ts', '--qa-control'],
        {
          cwd: rootDir,
          env: { ...childEnv, QA_CONTROL: '1' },
          logDir,
          gracefulStdinStop: true,
        },
      );
      apiProc = svc.proc;
      owned.push(svc);
    }

    owned.push(
      spawnLoggedService(
        'worker',
        process.execPath,
        [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/worker.ts'],
        {
          cwd: rootDir,
          env: childEnv,
          logDir,
        },
      ),
    );

    const webBase = `http://localhost:${webPort}`;
    let webProc: ChildProcess | undefined;
    if (!(await isHttpOk(webBase))) {
      const svc = spawnLoggedService(
        'web',
        process.execPath,
        [nextCli, 'start', '--hostname', '127.0.0.1', '-p', String(webPort)],
        {
          cwd: join(rootDir, 'apps', 'web'),
          env: childEnv,
          logDir,
        },
      );
      webProc = svc.proc;
      owned.push(svc);
    }

    const speechCheckUrl =
      modelReport.pronVerified && modelReport.asrVerified ? `${speechBase}/ready` : `${speechBase}/health`;
    await Promise.all([
      waitForHttpOk('Mailpit OTP', `http://127.0.0.1:${mailpitHttpPort}/api/v1/messages`, 20_000),
      waitForHttpOk('Speech Service', speechCheckUrl, 60_000, speechProc),
      waitForHttpOk('NestJS API', `${apiBase}/health`, 45_000, apiProc),
      waitForHttpOk('Next.js Web', webBase, 45_000, webProc),
    ]);

    if (verifyAndExit) {
      // Check DB exercise counts via subprocess using generated PrismaClient
      const dbCountOut = await execFileAsync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          [
            "import { PrismaClient } from '@prisma/client';",
            `const db = new PrismaClient({ datasources: { db: { url: ${JSON.stringify(childEnv.DATABASE_URL)} } } });`,
            "const approvedCount = await db.exercise.count({ where: { status: 'APPROVED', approved: true, enabled: true } });",
            "const byStage = await db.exercise.groupBy({ by: ['curriculumStage'], where: { status: 'APPROVED', approved: true, enabled: true }, _count: true });",
            "const demoUsers = await db.user.count({ where: { email: { endsWith: '@speakup.local' } } });",
            'console.log(JSON.stringify({ approvedCount, byStage, demoUsers }));',
            'await db.$disconnect();',
          ].join(' '),
        ],
        { cwd: rootDir, env: childEnv, windowsHide: true, timeout: 30_000 },
      );
      const dbSummary = JSON.parse(dbCountOut.stdout.trim()) as {
        approvedCount: number;
        byStage: Array<{ curriculumStage: string; _count: number }>;
        demoUsers: number;
      };
      if (dbSummary.approvedCount < 2606) {
        throw new Error(`EXPECTED_2606_APPROVED_EXERCISES_GOT:${dbSummary.approvedCount}`);
      }
      if (dbSummary.demoUsers !== 3) {
        throw new Error(`EXPECTED_3_DEMO_USERS_GOT:${dbSummary.demoUsers}`);
      }

      // Check Web routes + Speech /ready
      for (const route of ['/', '/about', '/hoc', '/library', '/mua-chu', '/non-la-jump', '/phu-huynh', '/quan-tri/thu-mau', '/voice-lab', '/workspace']) {
        const res = await fetch(`${webBase}${route}`, { signal: AbortSignal.timeout(10_000) });
        if (res.status !== 200) {
          throw new Error(`WEB_ROUTE_CHECK_FAILED:${route}:${res.status}`);
        }
      }
      const speechReadyRes = await fetch(`${speechBase}/ready`, { signal: AbortSignal.timeout(10_000) });
      if (speechReadyRes.status !== 200) {
        throw new Error(`SPEECH_READY_CHECK_FAILED:${speechReadyRes.status}`);
      }
      const speechReadyJson = (await speechReadyRes.json()) as { pronReady?: boolean };
      if (!speechReadyJson.pronReady) {
        throw new Error('SPEECH_PRON_NOT_READY');
      }

      // Check all 3 demo accounts (@speakup.local) login + Bé Minh An /daily-path
      const secretsRaw = JSON.parse(
        await readFile(join(rootDir, '.local', 'stack', 'demo-secrets.json'), 'utf8'),
      ) as {
        parentEmail: string;
        parentPassword: string;
        specialistEmail: string;
        specialistPassword: string;
        adminEmail: string;
        adminPassword: string;
      };

      // 1) Parent login + /children + /daily-path
      const parentLoginRes = await fetch(`${apiBase}/auth/otp/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: secretsRaw.parentEmail,
          password: secretsRaw.parentPassword,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!parentLoginRes.ok) throw new Error(`PARENT_LOGIN_FAILED:${parentLoginRes.status}`);
      const parentJson = (await parentLoginRes.json()) as { accessToken?: string };
      if (!parentJson.accessToken) throw new Error('PARENT_MISSING_ACCESS_TOKEN');

      const childrenRes = await fetch(`${apiBase}/children`, {
        headers: { Authorization: `Bearer ${parentJson.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!childrenRes.ok) throw new Error(`PARENT_CHILDREN_FAILED:${childrenRes.status}`);
      const childrenList = (await childrenRes.json()) as Array<{ id: string; nickname: string }>;
      const minhAn = childrenList.find(c => c.nickname === 'Bé Minh An');
      if (!minhAn) throw new Error('MINH_AN_PROFILE_MISSING');

      const dailyPathRes = await fetch(`${apiBase}/children/${minhAn.id}/daily-path`, {
        headers: { Authorization: `Bearer ${parentJson.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (dailyPathRes.status !== 200) throw new Error(`MINH_AN_DAILY_PATH_FAILED:${dailyPathRes.status}`);

      // 2) Specialist login + assigned /children
      const specLoginRes = await fetch(`${apiBase}/auth/otp/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: secretsRaw.specialistEmail,
          password: secretsRaw.specialistPassword,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!specLoginRes.ok) throw new Error(`SPECIALIST_LOGIN_FAILED:${specLoginRes.status}`);
      const specJson = (await specLoginRes.json()) as { accessToken?: string };
      if (!specJson.accessToken) throw new Error('SPECIALIST_MISSING_ACCESS_TOKEN');
      const specChildrenRes = await fetch(`${apiBase}/children`, {
        headers: { Authorization: `Bearer ${specJson.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (specChildrenRes.status !== 200) throw new Error(`SPECIALIST_CHILDREN_FAILED:${specChildrenRes.status}`);

      // 3) Admin login + 2FA OTP via Mailpit + /admin/overview
      const adminSinceMs = Date.now();
      const adminStep1Res = await fetch(`${apiBase}/auth/otp/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: secretsRaw.adminEmail,
          password: secretsRaw.adminPassword,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!adminStep1Res.ok) throw new Error(`ADMIN_STEP1_FAILED:${adminStep1Res.status}`);
      const adminStep1Json = (await adminStep1Res.json()) as { mfaPendingToken?: string };
      if (!adminStep1Json.mfaPendingToken) throw new Error('ADMIN_MISSING_MFA_TOKEN');
      const otpCode = await waitForMailpitOtp(mailpitHttpPort, secretsRaw.adminEmail, adminSinceMs);
      const adminStep2Res = await fetch(`${apiBase}/auth/otp/login/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mfaPendingToken: adminStep1Json.mfaPendingToken,
          code: otpCode,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!adminStep2Res.ok) throw new Error(`ADMIN_STEP2_FAILED:${adminStep2Res.status}`);
      const adminStep2Json = (await adminStep2Res.json()) as { accessToken?: string };
      if (!adminStep2Json.accessToken) throw new Error('ADMIN_MISSING_ACCESS_TOKEN');
      const adminOverviewRes = await fetch(`${apiBase}/admin/overview`, {
        headers: { Authorization: `Bearer ${adminStep2Json.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (adminOverviewRes.status !== 200) throw new Error(`ADMIN_OVERVIEW_FAILED:${adminOverviewRes.status}`);

      console.log(
        JSON.stringify({
          event: 'LOCAL_STACK_VERIFIED_OK',
          webUrl: webBase,
          apiUrl: apiBase,
          speechUrl: speechBase,
          mailpitUrl: `http://127.0.0.1:${mailpitHttpPort}`,
          approvedExercises: dbSummary.approvedCount,
          stages: dbSummary.byStage,
          demoUsers: dbSummary.demoUsers,
          childNickname: minhAn.nickname,
          demoAccountsFile: demoAccountsMdPath,
        }),
      );
      await stopOwnedServices();
      return;
    }

    console.log(
      [
        '',
        '====================================================================',
        ' HỆ THỐNG SPEAKUP KIDS CỤC BỘ ĐÃ SẴN SÀNG',
        `  - Giao diện Web (Production) : ${webBase}`,
        `  - Cổng dịch vụ API           : ${apiBase} (/health -> 200)`,
        `  - Dịch vụ chấm phát âm       : ${speechBase} (${modelReport.pronVerified ? '/ready -> 200' : '/health -> 200, thiếu trọng số ONNX ngoại tuyến'})`,
        `  - Hộp thư xác thực OTP       : http://127.0.0.1:${mailpitHttpPort}`,
        `  - Tài khoản minh họa cục bộ  : ${demoAccountsMdPath}`,
        ' Nhấn Ctrl+C hoặc gõ "stop" rồi Enter để tắt sạch toàn bộ tiến trình.',
        '====================================================================',
      ].join('\n'),
    );

    process.stdin.setEncoding('utf8');
    process.stdin.resume();
    process.stdin.on('data', chunk => {
      if (String(chunk).trim() === 'stop') {
        void stopOwnedServices().then(() => process.stdin.pause());
      }
    });
    process.once('SIGINT', () => {
      void stopOwnedServices().then(() => process.exit(0));
    });
    process.once('SIGTERM', () => {
      void stopOwnedServices().then(() => process.exit(0));
    });
  } catch (err) {
    await stopOwnedServices();
    throw err;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void runLocalStack().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
