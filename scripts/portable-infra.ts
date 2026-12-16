import 'dotenv/config';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readdirSync } from 'node:fs';
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { createConnection, createServer } from 'node:net';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const command = promisify(execFile);
const root = resolve('.');
const cache = join(root, '.cache', 'portable');
const local = join(root, '.local', 'portable');
const pgData = join(local, 'pgdata');
const pgBin = join(local, 'postgres-bin', 'pgsql', 'bin');
const redisBin = join(local, 'redis-bin', 'Redis-7.4.11-Windows-x64-cygwin');

const artifacts = [
  {
    name: 'postgres-17.11-5.zip',
    url: 'https://get.enterprisedb.com/postgresql/postgresql-17.11-5-windows-x64-binaries.zip',
    sha256: '80379b2c04d51c30225532e0ae04509899141e9957ed096fe749d7fd9df8f82f',
    sourceVerification:
      'Official EDB redirect and multipart ETag 6cb314b462a4f8976abec7c421c3f01e-46; SHA256 locally pinned, not publisher signature',
  },
  {
    name: 'redis-7.4.11.zip',
    url: 'https://github.com/redis-windows/redis-windows/releases/download/7.4.11/Redis-7.4.11-Windows-x64-cygwin.zip',
    sha256: '835999942bbef27e2b01f4a36955522cf19fff6511e67bbfe3fee322f6586705',
    sourceVerification: 'GitHub publisher release asset SHA256; third-party Windows port',
  },
  {
    name: 's3proxy-4.1.1.jar',
    url: 'https://github.com/gaul/s3proxy/releases/download/s3proxy-4.1.1/s3proxy',
    sha256: 'cd2e81919e7e1b8d8a23750c9792bb306a2f841a0222a80919b72e989eedd94b',
    sourceVerification: 'GitHub publisher release asset SHA256',
  },
];

const exists = async (filename: string) => {
  try {
    await access(filename);
    return true;
  } catch {
    return false;
  }
};

const required = (name: string) => {
  const value = process.env[name];
  if (!value || value.includes('CHANGE_ME')) throw new Error('CONFIG_' + name);
  return value;
};

const safePath = (filename: string) => {
  const distance = relative(root, resolve(filename));
  if (distance.startsWith('..') || isAbsolute(distance)) throw new Error('WORKSPACE_PATH_REQUIRED');
  return filename;
};

function isValidLoopbackPort(portStr: string): boolean {
  const n = Number(portStr);
  return Number.isInteger(n) && n >= 1024 && n <= 65535;
}

const owned: ReturnType<typeof spawn>[] = [];
let redisProcess: ReturnType<typeof spawn> | undefined;
let s3Process: ReturnType<typeof spawn> | undefined;
let pgStarted = false;
let stopping = false;

const pgEnvironment = { ...process.env, PGPASSWORD: required('POSTGRES_PASSWORD') };
const user = required('POSTGRES_USER');
const database = required('POSTGRES_DB');
if (!/^[a-z][a-z0-9_]{0,40}$/.test(user) || !/^[a-z][a-z0-9_]{0,40}$/.test(database)) {
  throw new Error('SAFE_DATABASE_NAMES_REQUIRED');
}

const databaseUrl = new URL(required('DATABASE_URL'));
const redisUrl = new URL(required('REDIS_URL'));
const storageUrl = new URL(required('S3_ENDPOINT'));
let activePgPort = databaseUrl.port || '55432';
let activeRedisPort = redisUrl.port || '56379';
const activeS3Port = storageUrl.port || '4569';

if (
  !['127.0.0.1', 'localhost'].includes(databaseUrl.hostname) ||
  !isValidLoopbackPort(activePgPort) ||
  !['127.0.0.1', 'localhost'].includes(redisUrl.hostname) ||
  !isValidLoopbackPort(activeRedisPort) ||
  !['127.0.0.1', 'localhost'].includes(storageUrl.hostname) ||
  !isValidLoopbackPort(activeS3Port)
) {
  throw new Error('ISOLATED_LOCAL_ENDPOINTS_REQUIRED');
}

async function isPortExcludedByOs(port: number): Promise<boolean> {
  return new Promise<boolean>(resolvePromise => {
    const probe = createServer();
    probe.once('error', (err: NodeJS.ErrnoException) => {
      resolvePromise(err.code === 'EACCES' || err.code === 'EPERM');
    });
    probe.listen(port, '127.0.0.1', () => {
      probe.close(() => resolvePromise(false));
    });
  });
}

async function freePort(port: number) {
  await new Promise<void>((resolvePromise, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error('PORT_IN_USE_' + port));
    });
    socket.once('error', () => resolvePromise());
    socket.setTimeout(1000, () => {
      socket.destroy();
      reject(new Error('PORT_CHECK_TIMEOUT'));
    });
  });
}

async function waitForTcpReady(
  port: number,
  proc: ReturnType<typeof spawn> | undefined,
  label: string,
  timeoutMs = 25_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc && proc.exitCode !== null) {
      throw new Error(`${label}_EXITED_EARLY`);
    }
    const ok = await new Promise<boolean>(resolveProbe => {
      const sock = createConnection({ host: '127.0.0.1', port });
      sock.once('connect', () => {
        sock.destroy();
        resolveProbe(true);
      });
      sock.once('error', () => {
        sock.destroy();
        resolveProbe(false);
      });
      sock.setTimeout(800, () => {
        sock.destroy();
        resolveProbe(false);
      });
    });
    if (ok) return;
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`${label}_READY_TIMEOUT`);
}

async function resolveJava17Executable(): Promise<string> {
  const javaFlag = process.argv.indexOf('--java');
  const candidates: string[] = [];
  if (javaFlag >= 0 && process.argv[javaFlag + 1]) {
    candidates.push(process.argv[javaFlag + 1]!);
  }
  if (process.env.JAVA_HOME) {
    candidates.push(join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'));
  }
  candidates.push('java');

  if (process.platform === 'win32') {
    const winRoots = [
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Microsoft',
    ];
    for (const base of winRoots) {
      if (!existsSync(base)) continue;
      try {
        const dirs = readdirSync(base, { withFileTypes: true })
          .filter(d => d.isDirectory() && /^jdk/i.test(d.name))
          .map(d => join(base, d.name, 'bin', 'java.exe'))
          .reverse();
        candidates.push(...dirs);
      } catch {
        // Ignore unreadable system directories
      }
    }
  }

  for (const candidate of candidates) {
    try {
      const { stdout, stderr } = await command(candidate, ['-version'], {
        windowsHide: true,
        timeout: 8000,
      });
      const combined = `${stdout}\n${stderr}`;
      const verMatch = combined.match(/version\s+"(\d+)(?:\.(\d+))?/i);
      const major = verMatch ? Number(verMatch[1]) : 0;
      if (major >= 17) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }

  console.error(
    '[infra:portable] Thiếu Java 17+ (JDK/JRE >= 17) để khởi chạy S3Proxy cục bộ. Hãy cài đặt JDK 17+ hoặc đặt biến môi trường JAVA_HOME.',
  );
  throw new Error('JAVA_17_REQUIRED');
}

async function syncActivePortToEnvFile(key: 'DATABASE_URL' | 'REDIS_URL', newPort: string): Promise<void> {
  const envFile = join(root, '.env');
  if (!(await exists(envFile))) return;
  try {
    const content = await readFile(envFile, 'utf8');
    const lines = content.split(/\r?\n/);
    let changed = false;
    const updated = lines.map(line => {
      if (!line.startsWith(`${key}=`)) return line;
      const rawVal = line.slice(key.length + 1).trim();
      try {
        const parsed = new URL(rawVal);
        if (parsed.port !== newPort) {
          parsed.port = newPort;
          changed = true;
          return `${key}=${parsed.toString().replace(/\/$/, key === 'REDIS_URL' ? '' : '')}`;
        }
      } catch {
        // Keep line unchanged if URL cannot be parsed
      }
      return line;
    });
    if (changed) {
      await writeFile(envFile, updated.join('\n'), 'utf8');
    }
  } catch {
    // Non-fatal if .env is read-only
  }
}

async function sha256OfFile(filename: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(filename)) hash.update(bytes);
  return hash.digest('hex');
}

async function resolveLocalGitOriginPortableCache(): Promise<string | null> {
  try {
    const { stdout } = await command('git', ['config', '--get', 'remote.origin.url'], {
      cwd: root,
      windowsHide: true,
      timeout: 5000,
    });
    const originUrl = stdout.trim();
    if (!originUrl || /^[a-z][a-z0-9+.-]*:\/\//i.test(originUrl) || originUrl.startsWith('git@')) {
      return null;
    }
    const candidate = join(resolve(root, originUrl), '.cache', 'portable');
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

async function prepare(artifact: (typeof artifacts)[number]) {
  const filename = safePath(join(cache, artifact.name));
  const sharedDir = process.env.SPEAKUP_PORTABLE_CACHE_DIR?.trim() || (await resolveLocalGitOriginPortableCache());
  if (!(await exists(filename)) && sharedDir) {
    const mirrorCandidate = join(resolve(sharedDir), artifact.name);
    if ((await exists(mirrorCandidate)) && (await sha256OfFile(mirrorCandidate)) === artifact.sha256) {
      await copyFile(mirrorCandidate, filename);
    }
  }
  if (!(await exists(filename))) {
    const response = await fetch(artifact.url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok || !response.body) throw new Error('DOWNLOAD_FAILED_' + artifact.name);
    await pipeline(
      Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
      createWriteStream(filename),
    );
  }
  if ((await sha256OfFile(filename)) !== artifact.sha256) {
    throw new Error('CHECKSUM_FAILED_' + artifact.name);
  }
}

async function unpack(filename: string, destination: string, marker: string, postgresOnly = false) {
  if (await exists(marker)) return;
  safePath(filename);
  safePath(destination);
  await mkdir(destination, { recursive: true });
  const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'";
  const script =
    '$ErrorActionPreference="Stop"; Add-Type -AssemblyName System.IO.Compression.FileSystem; $root=' +
    literal(resolve(destination)) +
    '; $archive=[IO.Compression.ZipFile]::OpenRead(' +
    literal(filename) +
    '); try { foreach ($entry in $archive.Entries) { ' +
    (postgresOnly ? 'if ($entry.FullName -notmatch "^pgsql/(bin|lib|share)/") { continue }; ' : '') +
    '$target=[IO.Path]::GetFullPath([IO.Path]::Combine($root,$entry.FullName)); if (!$target.StartsWith($root+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw "ZIP_PATH_REFUSED" }; if ($entry.FullName.EndsWith("/")) { [IO.Directory]::CreateDirectory($target) | Out-Null } else { [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null; [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target,$true) } } } finally { $archive.Dispose() }';
  await command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    cwd: root,
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 1024 * 1024,
  });
  await writeFile(marker, 'verified extraction');
}

function start(executable: string, args: string[], name: string) {
  const log = createWriteStream(join(local, name + '.log'), { flags: 'a' });
  const child = spawn(executable, args, { cwd: local, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  owned.push(child);
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  child.once('error', () => {
    process.exitCode = 1;
    console.error(name + '_START_FAILED');
    void stop();
  });
  child.once('exit', () => {
    log.end();
    if (!stopping) {
      process.exitCode = 1;
      console.error(name + '_EXITED');
      void stop();
    }
  });
  return child;
}

async function stop() {
  if (stopping) return;
  stopping = true;
  if (redisProcess && redisProcess.exitCode === null) {
    try {
      const listener = await command(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort ${activeRedisPort} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess`,
        ],
        { windowsHide: true, timeout: 10000 },
      );
      if (Number(listener.stdout.trim()) === redisProcess.pid) {
        await command(join(redisBin, 'redis-cli.exe'), ['-h', '127.0.0.1', '-p', activeRedisPort, 'shutdown'], {
          env: { ...process.env, REDISCLI_AUTH: required('REDIS_PASSWORD') },
          windowsHide: true,
          timeout: 10000,
        });
      } else {
        console.error('REDIS_LISTENER_NOT_OWNED_SKIP_SHUTDOWN');
      }
    } catch {}
  }
  if (pgStarted) {
    try {
      await command(join(pgBin, 'pg_ctl.exe'), ['-D', pgData, 'stop', '-m', 'fast', '-w'], {
        windowsHide: true,
        timeout: 30000,
      });
    } catch {
      console.error('POSTGRES_STOP_NEEDS_CHECK');
    }
  }
  for (const child of owned) if (child.exitCode === null) child.kill();
  try {
    await writeFile(join(local, 'active-redis-port.txt'), '');
    await writeFile(join(local, 'active-postgres-port.txt'), '');
  } catch {}
  process.stdin.pause();
}

try {
  if (process.platform !== 'win32') throw new Error('WINDOWS_VERIFICATION_ONLY');
  const java = await resolveJava17Executable();
  await mkdir(cache, { recursive: true });
  await mkdir(local, { recursive: true });
  try {
    await writeFile(join(local, 'active-redis-port.txt'), '');
    await writeFile(join(local, 'active-postgres-port.txt'), '');
  } catch {}

  if (activeRedisPort === '56379' && (await isPortExcludedByOs(56379))) {
    await freePort(16379);
    activeRedisPort = '16379';
    await syncActivePortToEnvFile('REDIS_URL', '16379');
    console.warn(
      'REDIS_PORT_56379_EXCLUDED_FALLBACK_16379: Windows excludedportrange blocked 56379; falling back to 127.0.0.1:16379.',
    );
  }
  if (activePgPort === '55432' && (await isPortExcludedByOs(55432))) {
    await freePort(15432);
    activePgPort = '15432';
    await syncActivePortToEnvFile('DATABASE_URL', '15432');
    console.warn(
      'POSTGRES_PORT_55432_EXCLUDED_FALLBACK_15432: Windows excludedportrange blocked 55432; falling back to 127.0.0.1:15432.',
    );
  }

  await Promise.all([Number(activePgPort), Number(activeRedisPort), Number(activeS3Port)].map(freePort));
  await Promise.all(artifacts.map(prepare));
  await unpack(
    join(cache, artifacts[0]!.name),
    join(local, 'postgres-bin'),
    join(local, 'postgres-bin', '.extracted-17.11-5'),
    true,
  );
  await unpack(
    join(cache, artifacts[1]!.name),
    join(local, 'redis-bin'),
    join(local, 'redis-bin', '.extracted-7.4.11'),
  );

  const ownership = join(local, 'cluster-owner.json');
  if (await exists(join(pgData, 'PG_VERSION'))) {
    if (!(await exists(ownership)) || JSON.parse(await readFile(ownership, 'utf8')).workspace !== root) {
      throw new Error('UNOWNED_CLUSTER_REFUSED');
    }
  } else {
    const passwordFile = safePath(join(local, 'pg-password.txt'));
    await writeFile(passwordFile, required('POSTGRES_PASSWORD'));
    try {
      await command(
        join(pgBin, 'initdb.exe'),
        ['-D', pgData, '-U', user, '--pwfile=' + passwordFile, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C'],
        { windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 },
      );
      await writeFile(ownership, JSON.stringify({ workspace: root, purpose: 'SpeakUp adult-fixture local verification' }));
    } finally {
      await writeFile(passwordFile, '');
    }
  }

  const pgLogFile = join(local, 'postgres.log');
  const tryStartPostgres = (portStr: string) =>
    new Promise<void>((resolvePromise, reject) => {
      const launcher = spawn(
        join(pgBin, 'pg_ctl.exe'),
        ['-D', pgData, '-l', pgLogFile, '-o', `-h 127.0.0.1 -p ${portStr}`, 'start', '-w'],
        { windowsHide: true, stdio: 'ignore' },
      );
      const timeout = setTimeout(() => {
        launcher.kill();
        reject(new Error('POSTGRES_START_TIMEOUT'));
      }, 60000);
      launcher.once('error', () => {
        clearTimeout(timeout);
        reject(new Error('POSTGRES_START_FAILED'));
      });
      launcher.once('exit', code => {
        clearTimeout(timeout);
        code === 0 ? resolvePromise() : reject(new Error('POSTGRES_START_FAILED'));
      });
    });

  try {
    await tryStartPostgres(activePgPort);
    pgStarted = true;
  } catch (pgErr) {
    const pgLogTail = (await exists(pgLogFile)) ? await readFile(pgLogFile, 'utf8') : '';
    const isExcludedPort =
      activePgPort === '55432' &&
      (pgLogTail.includes('Permission denied') || pgLogTail.includes('could not create any TCP/IP sockets'));
    if (!isExcludedPort) throw pgErr;
    await freePort(15432);
    activePgPort = '15432';
    await syncActivePortToEnvFile('DATABASE_URL', '15432');
    console.warn(
      'POSTGRES_PORT_55432_EXCLUDED_FALLBACK_15432: Windows excludedportrange blocked 55432; falling back to 127.0.0.1:15432.',
    );
    await tryStartPostgres(activePgPort);
    pgStarted = true;
  }

  await writeFile(join(local, 'active-postgres-port.txt'), activePgPort + '\n');
  const argumentsBase = ['-h', '127.0.0.1', '-p', activePgPort, '-U', user];
  const found = await command(
    join(pgBin, 'psql.exe'),
    [...argumentsBase, '-d', 'postgres', '-Atc', "SELECT 1 FROM pg_database WHERE datname = '" + database + "'"],
    { env: pgEnvironment, windowsHide: true },
  );
  if (!found.stdout.trim()) {
    await command(join(pgBin, 'createdb.exe'), [...argumentsBase, database], {
      env: pgEnvironment,
      windowsHide: true,
    });
  }

  const redisConfig = join(local, 'redis.conf');
  if (!/^[A-Za-z0-9_-]{20,}$/.test(required('REDIS_PASSWORD'))) {
    throw new Error('SAFE_LOCAL_REDIS_PASSWORD_REQUIRED');
  }
  if (activeRedisPort !== '56379') {
    await writeFile(join(local, 'active-redis-port.txt'), activeRedisPort + '\n');
  }
  await writeFile(
    redisConfig,
    `bind 127.0.0.1\nport ${activeRedisPort}\nprotected-mode yes\nappendonly yes\nrequirepass ` +
      required('REDIS_PASSWORD') +
      '\n',
  );
  redisProcess = start(join(redisBin, 'redis-server.exe'), ['redis.conf'], 'redis');

  await mkdir(join(local, 'objects'), { recursive: true });
  const storageConfig = join(local, 's3proxy.properties');
  await writeFile(
    storageConfig,
    `s3proxy.endpoint=http://127.0.0.1:${activeS3Port}\ns3proxy.authorization=aws-v2-or-v4\ns3proxy.identity=` +
      required('S3_ACCESS_KEY') +
      '\ns3proxy.credential=' +
      required('S3_SECRET_KEY') +
      '\njclouds.provider=filesystem\njclouds.filesystem.basedir=' +
      join(local, 'objects').replaceAll('\\', '/') +
      '\n',
  );
  s3Process = start(java, ['-jar', join(cache, 's3proxy-4.1.1.jar'), '--properties', storageConfig], 's3proxy');

  await Promise.all([
    waitForTcpReady(Number(activeRedisPort), redisProcess, 'REDIS', 20_000),
    waitForTcpReady(Number(activeS3Port), s3Process, 'S3PROXY', 25_000),
  ]);

  const wantWriteEvidence = process.argv.includes('--write-evidence');
  const runtimeEvidencePath =
    wantWriteEvidence &&
    (!(await exists('docs/evidence/portable-runtime.json')) || process.argv.includes('--force-overwrite-evidence'))
      ? 'docs/evidence/portable-runtime.json'
      : join(cache, 'portable-runtime-latest.json');
  await writeFile(
    runtimeEvidencePath,
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        profile: 'Windows native verification only; not Docker gate',
        artifacts,
        childDataUsed: false,
        warning:
          'Redis is a third-party Windows port, not an upstream supported deployment. Local credentials and data stay ignored.',
      },
      null,
      2,
    ),
  );
  console.log(
    'Portable services starting on loopback. Wait for API init/health. Send stop on stdin or Ctrl+C to shut down owned services.',
  );
  process.stdin.setEncoding('utf8');
  process.stdin.resume();
  process.stdin.on('data', data => {
    if (String(data).trim() === 'stop') void stop();
  });
  process.once('SIGINT', () => {
    void stop();
  });
  process.once('SIGTERM', () => {
    void stop();
  });
} catch (error) {
  const safeCode =
    error instanceof Error && /^[A-Z0-9_.-]+$/.test(error.message) ? error.message : 'PORTABLE_START_FAILED';
  console.error(safeCode);
  process.exitCode = 1;
  await stop();
}
