import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve('.');
const npm = resolve(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const venvWin = resolve(root, '.venv/Scripts/python.exe');
const venvPosix = resolve(root, '.venv/bin/python');
const python =
  process.env.SPEAKUP_PYTHON ??
  (existsSync(venvWin) ? venvWin : existsSync(venvPosix) ? venvPosix : 'python');
const webPort = process.env.WEB_PORT || process.env.PORT || '3000';
const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
await mkdir('.cache', { recursive: true });
const checks = [];
const tasks = [
  ['npm run test', process.execPath, [npm, 'run', 'test']],
  ['npm run test:mobile', process.execPath, [npm, 'run', 'test:mobile']],
  ['npm run test:prepush', process.execPath, [npm, 'run', 'test:prepush']],
  ['npm run typecheck', process.execPath, [npm, 'run', 'typecheck']],
  ['npm run typecheck:mobile', process.execPath, [npm, 'run', 'typecheck:mobile']],
  ['npm run lint --workspace @speakup/mobile', process.execPath, [npm, 'run', 'lint', '--workspace', '@speakup/mobile']],
  ['npm run contracts:export', process.execPath, [npm, 'run', 'contracts:export']],
  ['npm run audio:verify', process.execPath, [npm, 'run', 'audio:verify']],
  ['npm run check:vnlaw', process.execPath, [npm, 'run', 'check:vnlaw']],
  ['npm run validate:docs', process.execPath, [npm, 'run', 'validate:docs']],
  ['npm run build:web', process.execPath, [npm, 'run', 'build:web']],
  ['Python speech unittest', python, ['-X', 'utf8', '-B', '-m', 'unittest', 'discover', '-s', 'services/speech', '-p', 'test_*.py', '-v']],
  ['Python AI guardrails unittest', python, ['-X', 'utf8', '-B', '-m', 'unittest', 'discover', '-s', 'services/ai', '-p', 'test_*.py', '-v']],
  ['Python fixture unittest', python, ['-X', 'utf8', '-B', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_fixture.py', '-v']],
  ['Python benchmark unittest', python, ['-X', 'utf8', '-B', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_benchmark.py', '-v']],
  ['Python DOCX export unittest', python, ['-X', 'utf8', '-B', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_docx_export.py', '-v']],
  ['Python speech_training unittest', python, ['-X', 'utf8', '-B', '-m', 'unittest', 'discover', '-s', 'scripts/speech_training', '-p', 'test_*.py', '-v']],
  ['Python APK artifact verification', python, ['-X', 'utf8', '-B', 'scripts/verify-android-artifact.py']],
  ['npm run check:prepush', process.execPath, [npm, 'run', 'check:prepush']],
];

async function runSingle(executable, args, logPath) {
  const output = await open(logPath, 'w');
  try {
    const child = spawn(executable, args, {
      cwd: root,
      stdio: ['ignore', output.fd, output.fd],
      windowsHide: true,
      env: {
        ...process.env,
        CI: '1',
        EXPO_NO_TELEMETRY: '1',
        NEXT_TELEMETRY_DISABLED: '1',
        WEB_PORT: webPort,
        PORT: webPort,
      },
    });
    return await new Promise((accept, reject) => {
      child.once('error', reject);
      child.once('exit', accept);
    });
  } finally {
    await output.close();
  }
}

for (const [label, executable, args] of tasks) {
  const at = new Date().toISOString();
  const log = '.cache/verify-' + localDate + '-' + checks.length + '.log';
  let exitCode = await runSingle(executable, args, log);
  if (exitCode !== 0 && label === 'npm run build:web') {
    const logText = await readFile(log, 'utf8').catch(() => '');
    if (logText.includes('Retry the same command to continue the original task')) {
      exitCode = await runSingle(executable, args, log);
    }
  }
  checks.push({ command: label, at, finished: new Date().toISOString(), exitCode, log });
  console.log(label + ': ' + exitCode);
}
const failed = checks.some(check => check.exitCode !== 0);
const outEvidencePath = process.env.VERIFY_EVIDENCE_OUT || '.cache/verification-' + localDate + '.json';
await writeFile(outEvidencePath, JSON.stringify({ at: new Date().toISOString(), localDate, timezone: 'Asia/Ho_Chi_Minh', supersedes: 'docs/evidence/verification-' + localDate + '.json', status: failed ? 'FAIL' : 'LOCAL_PASS_WITH_LIMITATIONS', reviewMode: 'sequential-same-session-and-parallel-subagents-not-independent', checks, runtimeEvidence: ['recommendations.json', 'recommendations-web.json', 'session-lifecycle.json', 'specialist-review.json', 'content-admin.json', 'workspace-web.json', 'recovery-security.json', 'backup-restore.json', 'load-test.json', 'automated-walkthrough-2026-10-23.json', 'asr-benchmark.json', 'proposal-docx-v2.json', 'android-smoke.json', 'android-build.json', 'ui-verification.json', 'account-security-verification.json', 'ai-evaluation.json', 'ai-features-verification.json', 'content-library-10k.json', 'content-10k-verification.json', 'content-10k-import.json', 'content-10k-import-benchmark.json'], securityGate: 'NOT_CLEARED_FOR_PUBLIC_RELEASE', adultHumanUsability: 'NOT_VERIFIED', childBenchmark: 'NOT_VERIFIED', physicalMicrophone: 'NOT_VERIFIED', localLlmAndTtsRealModels: 'NOT_VERIFIED', contentLibraryHumanApproval: 'PARTIAL_SEED_APPROVED_10K_VALIDATED_PENDING_HUMAN_REVIEW', independentReview: false }, null, 2));
process.exitCode = failed ? 1 : 0;
