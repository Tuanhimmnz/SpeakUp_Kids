import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const command = promisify(execFile);
const adbPath = resolve('.local/android-sdk/platform-tools/adb.exe');
const serial = process.env.SPEAKUP_TEST_EMULATOR ?? 'emulator-5554';
const app = 'vn.speakupkids.practice';
const config = JSON.parse(await readFile('apps/mobile/app.json', 'utf8')).expo;
const screenshots = 'docs/evidence/screenshots/android';
const checks = [];
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function adb(...args) { return (await command(adbPath, ['-s', serial, ...args], { windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 })).stdout; }
async function screenshot(name) {
  const result = await command(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], { windowsHide: true, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 });
  await writeFile(screenshots + '/' + name + '.png', result.stdout);
}
async function nodes() {
  const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  return [...xml.matchAll(/<node\b([^>]+)>/g)].map(match => Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(entry => [entry[1], entry[2].replaceAll('&amp;', '&').replaceAll('&quot;', '"')])));
}
const locate = (node, text) => node.text === text || node['content-desc'] === text || node['resource-id'] === text || node['resource-id']?.endsWith('/' + text);
async function find(text, scroll = true) {
  for (let attempt = 0; attempt < 9; attempt++) {
    const candidates = await nodes();
    const node = candidates.find(entry => locate(entry, text) && entry.bounds !== '[0,0][0,0]');
    if (node) return node;
    if (scroll) await adb('shell', 'input', 'swipe', '530', '1810', '530', '760', '350');
    await delay(300);
  }
  throw new Error('UI_NOT_FOUND: ' + text);
}
async function tap(text, scroll = true) {
  const node = await find(text, scroll);
  const bounds = node.bounds.match(/\d+/g).map(Number);
  await adb('shell', 'input', 'tap', String(Math.floor((bounds[0] + bounds[2]) / 2)), String(Math.floor((bounds[1] + bounds[3]) / 2)));
}
async function input(label, text) { await tap(label); await adb('shell', 'input', 'text', text); }
const PHASE_ALIASES = {
  FEEDBACK: ['FEEDBACK', 'Đã hoàn tất lượt nói'],
  INTERRUPTED: ['INTERRUPTED', 'Lượt nói tạm dừng'],
};
async function waitPhase(phase) {
  const expected = PHASE_ALIASES[phase] ?? [phase];
  for (let attempt = 0; attempt < 9; attempt++) {
    const candidates = await nodes();
    const node = candidates.find(entry => expected.some(label => locate(entry, label)) && entry.bounds !== '[0,0][0,0]');
    if (node) return node;
    await delay(300);
  }
  throw new Error('UI_NOT_FOUND: ' + phase);
}
async function launch() { await adb('shell', 'am', 'start', '-n', app + '/.MainActivity'); await delay(1500); }
async function top() { for (let index = 0; index < 6; index++) await adb('shell', 'input', 'swipe', '530', '700', '530', '1840', '200'); }
let token = '';
let childId = '';
async function api(path, method = 'GET', body) {
  const response = await fetch('http://127.0.0.1:4000/v1' + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(response.ok, 'API status ' + response.status);
  return response.json();
}
async function cachedRecordings() {
  const listing = await adb('shell', 'find', '/data/user/0/' + app + '/cache/Audio', '-maxdepth', '1', '-name', 'recording-*');
  return listing.split(/\r?\n/).filter(line => line.includes('/recording-')).length;
}
try {
  assert.match(serial, /^emulator-\d+$/);
  assert.match(await adb('emu', 'avd', 'name'), /SpeakUp_API36/);
  await adb('shell', 'wm', 'density', '320');
  await mkdir(screenshots, { recursive: true });
  await adb('root'); await adb('wait-for-device');
  await adb('reverse', 'tcp:4000', 'tcp:4000');
  assert.match(await adb('install', '-r', resolve('artifacts/android/SpeakUp-Kids-' + config.version + '-local-demo.apk')), /Success/);
  await adb('shell', 'pm', 'revoke', app, 'android.permission.RECORD_AUDIO').catch(() => {});
  await adb('shell', 'pm', 'clear-permission-flags', app, 'android.permission.RECORD_AUDIO', 'user-set', 'user-fixed');
  const email = 'native-' + randomUUID() + '@example.test';
  const password = 'native-synthetic-test-only-2026';
  token = (await api('/auth/register', 'POST', { email, password })).accessToken;
  childId = (await api('/children', 'POST', { nickname: 'Native demo', ageBand: '4-6' })).id;
  await api('/children/' + childId + '/consent', 'PUT', { granted: true, version: 'audio-practice-v1' });
  await adb('shell', 'am', 'force-stop', app); await launch();
  await find('email', false); await screenshot('login');
  await input('email', email); await input('password', password);
  await adb('shell', 'input', 'keyevent', '4'); await tap('Đăng nhập');
  await delay(1000); await top(); await tap('Native demo');
  checks.push('standalone-release-apk-login-real-api');
  await tap('Bắt đầu ghi âm');
  await tap('permission_deny_button', false);
  await find('Thử lại cùng lần luyện');
  assert.equal((await api('/children/' + childId + '/progress')).observedAttempts, 0);
  await screenshot('microphone-denied'); checks.push('native-system-permission-denial-no-attempt');
  await tap('Thử lại cùng lần luyện', false);
  await tap('permission_allow_foreground_only_button', false);
  await delay(3000);
  await tap('Bắt đầu ghi âm');
  await delay(16000);
  await waitPhase('FEEDBACK');
  const progress = await api('/children/' + childId + '/progress');
  assert.equal(progress.observedAttempts, 1);
  assert.equal(progress.history[0].jobStatus, 'REJECTED');
  const attempt = await api('/attempts/' + progress.history[0].attemptId);
  assert.ok(['NO_SPEECH', 'TOO_QUIET'].includes(attempt.errorCode));
  assert.equal(attempt.evaluation, null);
  assert.equal(await cachedRecordings(), 0);
  await screenshot('feedback'); checks.push('native-m4a-silence-real-upload-queue-decoder-rejected-not-child-failure');
  await tap('Tải lại nhật ký');
  await find('report-observations');
  const report = await api('/children/' + childId + '/report');
  assert.equal(report.totals.observedAttempts, 1);
  assert.equal(report.metrics.targetMatch.value, null);
  const reportNode = await find('report-ratio');
  assert.ok((reportNode.text || reportNode['content-desc']).includes('Chưa có dữ liệu'));
  await screenshot('progress-report');
  checks.push('native-real-report-window-and-null-denominator-after-technical-reject');
  const suggestions = await api('/children/' + childId + '/recommendations');
  const recommended = suggestions.items[0].exercise;
  assert.equal(suggestions.items[0].eligibleObservations, 0);
  await api('/children/' + childId + '/plan/revisions/1', 'PUT', { dataEpoch: suggestions.dataEpoch, exerciseIds: [recommended.id], pinnedExerciseId: recommended.id, reason: 'Synthetic native pinned plan test.' });
  await tap('Tải gợi ý bài');
  await find('Người lớn đã ghim bài này trong kế hoạch hiện hành.');
  await screenshot('recommendation-pin');
  await tap('Chọn bài: ' + recommended.title);
  checks.push('native-real-pinned-recommendation-and-no-weakness-from-silence');
  await top(); await find('Bắt đầu ghi âm');
  await tap('Bắt đầu ghi âm', false); await delay(2000);
  await adb('shell', 'input', 'keyevent', '3'); await delay(2200);
  assert.equal(await cachedRecordings(), 0);
  assert.equal((await api('/children/' + childId + '/progress')).history[0].jobStatus, 'CANCELLED');
  await launch(); await waitPhase('INTERRUPTED'); await screenshot('background-return');
  checks.push('native-home-background-stops-discards-and-cancels');
  await tap('Bắt đầu ghi âm', false); await delay(2000);
  await adb('shell', 'am', 'force-stop', app);
  const orphanFiles = await cachedRecordings();
  assert.ok(orphanFiles >= 1);
  await launch(); await find('email', false);
  assert.equal(await cachedRecordings(), 0);
  checks.push('force-stop-restart-purges-orphan-audio-and-requires-login');
  await writeFile('docs/evidence/android-smoke.json', JSON.stringify({ at: new Date().toISOString(), status: 'PASS', checks, device: 'owned AOSP API36 x86_64 emulator, WHPX, no physical microphone', audio: { codec: 'native AAC/M4A', quality: attempt.errorCode, durationSeconds: attempt.speech?.quality.durationSeconds, provider: attempt.speech?.provenance.provider }, physicalDevice: 'NOT_VERIFIED', spokenVietnamese: 'NOT_VERIFIED', backgroundCall: 'NOT_VERIFIED', recoveryControllerTests: 'separate fake-adapter Node tests' }, null, 2));
  console.log('Android smoke PASS: ' + checks.length + ' scenarios; silence only, no physical microphone.');
} catch (error) {
  await screenshot('failure').catch(() => {});
  await writeFile('docs/evidence/android-smoke-failure.json', JSON.stringify({ at: new Date().toISOString(), status: 'FAIL', checks, error: error instanceof Error ? error.message : 'UNKNOWN' }, null, 2));
  throw error;
} finally {
  try { if (childId) await api('/children/' + childId, 'DELETE'); }
  finally { await adb('shell', 'am', 'force-stop', app).catch(() => {}); }
}
