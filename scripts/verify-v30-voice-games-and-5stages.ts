import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CURRICULUM_STAGES,
  GameContentResponse,
  GameVoiceTurnResponse,
  type CurriculumStageType,
} from '@speakup/contracts';

const API_BASE = process.env.VERIFY_API_URL ?? 'http://127.0.0.1:4000/v1';
const SPEECH_BASE = process.env.VERIFY_SPEECH_URL ?? 'http://127.0.0.1:8001';

async function main() {
  console.log('[V30-Verify] 1. Checking warm PhoWhisper ASR health on :8001...');
  const speechReadyRes = await fetch(`${SPEECH_BASE}/ready`);
  assert.equal(speechReadyRes.status, 200, 'Speech ASR /ready must return 200');
  const speechReady = (await speechReadyRes.json()) as Record<string, unknown>;

  console.log('[V30-Verify] 2. Checking V30 API health & 5-Stage APPROVED catalog on :4000...');
  const apiHealthRes = await fetch(`${API_BASE}/health`);
  assert.equal(apiHealthRes.status, 200, 'API /v1/health must return 200');

  const exercisesRes = await fetch(`${API_BASE}/exercises`);
  assert.equal(exercisesRes.status, 200, 'GET /v1/exercises must return 200');
  const exercises = (await exercisesRes.json()) as Array<{
    id: string;
    targetText: string;
    contentUnit: string;
    curriculumStage?: CurriculumStageType | null;
    phonologicalPair?: string | null;
    modelAudio?: string | null;
  }>;

  const stageCounts: Record<string, number> = {};
  for (const st of CURRICULUM_STAGES) stageCounts[st] = 0;
  for (const ex of exercises) {
    const key = ex.curriculumStage ?? 'UNASSIGNED';
    stageCounts[key] = (stageCounts[key] ?? 0) + 1;
  }
  console.log(`[V30-Verify] Catalog total=${exercises.length}, byStage=`, stageCounts);
  assert.ok(exercises.length >= 500, `Expected >= 500 APPROVED exercises, got ${exercises.length}`);
  for (const st of CURRICULUM_STAGES) {
    assert.ok(
      (stageCounts[st] ?? 0) >= 25,
      `Expected >= 25 exercises in ${st}, got ${stageCounts[st] ?? 0}`,
    );
  }

  console.log('[V30-Verify] 3. Testing 3-Role Demo Sandbox Logins (PARENT, CONTENT_EDITOR, ADMIN)...');
  const loginRole = async (role: 'PARENT' | 'CONTENT_EDITOR' | 'ADMIN') => {
    const res = await fetch(`${API_BASE}/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    assert.ok(res.ok, `Demo login for ${role} must succeed (got ${res.status})`);
    const body = (await res.json()) as { accessToken: string; userId: string; role: string };
    assert.equal(body.role, role);
    return body.accessToken;
  };

  const parentToken = await loginRole('PARENT');
  const editorToken = await loginRole('CONTENT_EDITOR');
  const adminToken = await loginRole('ADMIN');
  assert.ok(editorToken.length > 20);

  console.log('[V30-Verify] 4. Testing Master Admin CMS 360° (/v1/admin/children)...');
  const adminChildrenRes = await fetch(`${API_BASE}/admin/children`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminChildrenRes.status, 200, 'ADMIN GET /v1/admin/children must return 200');
  const adminChildren = (await adminChildrenRes.json()) as Array<{
    id: string;
    nickname: string;
    currentStage: string;
    consentActive: boolean;
  }>;
  assert.ok(adminChildren.length >= 1, 'Expected at least 1 child profile in Admin 360 list');

  const firstAdminChild = adminChildren[0]!;
  const adminDetailRes = await fetch(`${API_BASE}/admin/children/${firstAdminChild.id}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminDetailRes.status, 200, 'ADMIN GET /v1/admin/children/:id must return 200');

  console.log('[V30-Verify] 5. Testing G1, G2, G3 Game Content & Live PhoWhisper Voice Turns...');
  const parentChildrenRes = await fetch(`${API_BASE}/children`, {
    headers: { Authorization: `Bearer ${parentToken}` },
  });
  assert.equal(parentChildrenRes.status, 200);
  const parentChildren = (await parentChildrenRes.json()) as Array<{
    id: string;
    nickname: string;
    consentActive: boolean;
    ageBand: string;
    assentGrantedAt?: string | null;
  }>;
  const activeChild = parentChildren.find(c => c.consentActive) ?? parentChildren[0]!;
  assert.ok(activeChild, 'Parent must have at least 1 child profile');

  if (activeChild.ageBand === '7-8' && !activeChild.assentGrantedAt) {
    await fetch(`${API_BASE}/children/${activeChild.id}/assent`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${parentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ assentGranted: true }),
    });
  }

  const gameDeckCounts: Record<string, number> = {};
  for (const game of ['G1', 'G2', 'G3'] as const) {
    const gcRes = await fetch(`${API_BASE}/children/${activeChild.id}/game-content?game=${game}`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(gcRes.status, 200, `game-content for ${game} must return 200`);
    const parsedGc = GameContentResponse.parse(await gcRes.json());
    assert.equal(parsedGc.available, true, `${game} must be available`);
    gameDeckCounts[game] = parsedGc.items.length;
  }

  // Pick playable curriculum-v30 WAV exercises across all 5 stages and send their real WAV bytes to POST /game-voice-turn!
  const publicDir = resolve('apps/web/public');
  const liveTurnSamples = CURRICULUM_STAGES.flatMap(st =>
    exercises
      .filter(
        ex =>
          ex.curriculumStage === st &&
          ex.modelAudio?.startsWith('/audio/curriculum-v30/') &&
          existsSync(resolve(publicDir, ex.modelAudio.replace(/^\//, ''))),
      )
      .slice(0, st === 'STAGE_2_SYLLABLE_TONE' ? 2 : 1),
  );

  const voiceTurnResults: Array<Record<string, unknown>> = [];
  for (const sample of liveTurnSamples) {
    const wavPath = resolve(publicDir, sample.modelAudio!.replace(/^\//, ''));
    const wavBytes = readFileSync(wavPath);
    const gameForStage =
      sample.curriculumStage === 'STAGE_4_PHRASE_CARRIER' ||
      sample.curriculumStage === 'STAGE_5_DIALOGUE_STORY'
        ? 'G3'
        : sample.curriculumStage === 'STAGE_2_SYLLABLE_TONE'
          ? 'G2'
          : 'G1';
    const started = Date.now();
    const turnRes = await fetch(
      `${API_BASE}/children/${activeChild.id}/game-voice-turn?exerciseId=${sample.id}&game=${gameForStage}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parentToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(wavBytes),
      },
    );
    assert.ok(
      turnRes.ok,
      `Live game-voice-turn for ${sample.targetText} must succeed (got ${turnRes.status})`,
    );
    const parsedTurn = GameVoiceTurnResponse.parse(await turnRes.json());
    const wallMs = Date.now() - started;
    voiceTurnResults.push({
      exerciseId: sample.id,
      stage: sample.curriculumStage,
      game: gameForStage,
      targetText: sample.targetText,
      transcript: parsedTurn.sanitizedTranscript ?? parsedTurn.rawTranscript,
      outcome: parsedTurn.outcome,
      starsDelta: parsedTurn.starsDelta,
      pointsOutOf10: parsedTurn.pointsOutOf10,
      matchedSyllables: `${parsedTurn.matchedSyllableCount}/${parsedTurn.totalSyllableCount}`,
      asrLatencyMs: parsedTurn.latencyMs,
      e2eWallMs: wallMs,
    });
    console.log(
      `  [VoiceTurn ${gameForStage}] target="${sample.targetText}" -> transcript="${parsedTurn.sanitizedTranscript ?? parsedTurn.rawTranscript}" -> ${parsedTurn.outcome} (${parsedTurn.pointsOutOf10}/10, +${parsedTurn.starsDelta} stars, ${wallMs}ms)`,
    );
  }

  const evidenceDir = resolve('docs/overnight/20261127/evidence');
  mkdirSync(evidenceDir, { recursive: true });
  const reportPath = resolve(evidenceDir, 'v30-live-voice-games-report.json');
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        verifiedAt: new Date().toISOString(),
        status: 'PASS',
        speechService: speechReady,
        catalogTotalApproved: exercises.length,
        stageCounts,
        gameDeckCounts,
        admin360ChildrenCount: adminChildren.length,
        voiceTurnResults,
      },
      null,
      2,
    ),
  );
  console.log(`[V30-Verify] SUCCESS! Wrote evidence report to ${reportPath}`);
}

main().catch(err => {
  console.error('[V30-Verify] FAILED:', err);
  process.exitCode = 1;
});
