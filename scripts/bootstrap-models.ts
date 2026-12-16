import 'dotenv/config';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface RegistryArtifactSpec {
  sha256: string;
  sizeBytes: number;
}

interface RegistryModelEntry {
  id: string;
  localCacheDir?: string;
  artifacts?: Record<string, RegistryArtifactSpec>;
}

interface ModelRegistryFile {
  defaultPronunciationModelId: string;
  models: RegistryModelEntry[];
}

export interface BootstrapModelsOptions {
  rootDir?: string;
  mirrorDir?: string;
  releaseBaseUrl?: string;
  strictPron?: boolean;
  skipAsr?: boolean;
}

export interface BootstrapModelsReport {
  pronModelId: string;
  pronCacheDir: string;
  pronVerified: boolean;
  verifiedArtifacts: string[];
  missingArtifacts: string[];
  speechModel: string;
  asrVerified: boolean;
}

export interface CurriculumAudioSyncReport {
  totalFiles: number;
  alreadyVerified: number;
  copiedFromMirror: number;
  downloadedFromHttps: number;
  missingCount: number;
}

const REQUIRED_RUNTIME_PRON_ARTIFACTS = [
  'wav2vec2_phoneme_tone.int8.onnx',
  'tone_classifier.onnx',
  'vocab.json',
  'calibration.json',
] as const;

const DEFAULT_RELEASE_BASES = [
  'https://github.com/Tuanhimmnz/SpeakUp_Kids/releases/latest/download',
  'https://github.com/Tuanhimmnz/SpeakUp_Kids/releases/download/v3.0.0',
  'https://github.com/Tuanhimmnz/SpeakUp_Kids/releases/download/v3.0.0-rc1',
  'https://github.com/Tuanhimmnz/SpeakUp_Kids/releases/download/v2.9.0',
];

const DEFAULT_CURRICULUM_AUDIO_BASE_URL = 'https://speakup.160-250-133-168.sslip.io';

const CURRICULUM_MANIFEST_REL_PATHS = [
  'docs/curriculum/v30-5stage-manifest.json',
  'docs/curriculum/ln-minimal-pairs-v1.json',
  'docs/curriculum/v37-diverse-curriculum.json',
  'docs/curriculum/v39-expanded-curriculum.json',
  'docs/curriculum/v40-mega-curriculum.json',
] as const;

async function resolveLocalGitOriginRoot(rootDir: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', ['config', '--get', 'remote.origin.url'], {
      cwd: rootDir,
      windowsHide: true,
      timeout: 5000,
    });
    const originUrl = stdout.trim();
    if (!originUrl || /^[a-z][a-z0-9+.-]*:\/\//i.test(originUrl) || originUrl.startsWith('git@')) {
      return null;
    }
    const resolvedOrigin = resolve(rootDir, originUrl);
    return existsSync(resolvedOrigin) ? resolvedOrigin : null;
  } catch {
    return null;
  }
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

async function verifyArtifactFile(filePath: string, spec: RegistryArtifactSpec): Promise<boolean> {
  if (!existsSync(filePath)) return false;
  const st = await stat(filePath);
  if (!st.isFile() || st.size !== spec.sizeBytes) return false;
  const digest = await sha256File(filePath);
  return digest === spec.sha256;
}

async function tryDownloadVerifiedArtifact(
  url: string,
  destPath: string,
  spec: RegistryArtifactSpec,
): Promise<boolean> {
  const partPath = `${destPath}.part`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok || !res.body) return false;
    await pipeline(
      Readable.fromWeb(res.body as import('node:stream/web').ReadableStream),
      createWriteStream(partPath),
    );
    const valid = await verifyArtifactFile(partPath, spec);
    if (!valid) {
      await unlink(partPath).catch(() => undefined);
      return false;
    }
    await rename(partPath, destPath);
    return true;
  } catch {
    await unlink(partPath).catch(() => undefined);
    return false;
  }
}

function isValidWavBuffer(buf: Buffer, expectedSha256?: string): boolean {
  if (buf.byteLength <= 1000) return false;
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') return false;
  if (buf.subarray(8, 12).toString('ascii') !== 'WAVE') return false;
  if (expectedSha256) {
    const actual = createHash('sha256').update(buf).digest('hex');
    return actual === expectedSha256;
  }
  return true;
}

async function isValidWavFileOnDisk(filePath: string, expectedSha256?: string): Promise<boolean> {
  if (!existsSync(filePath)) return false;
  try {
    const buf = await readFile(filePath);
    return isValidWavBuffer(buf, expectedSha256);
  } catch {
    return false;
  }
}

export async function syncCurriculumStudioAudio(options: {
  rootDir?: string;
  mirrorPublicDir?: string;
  httpsBaseUrl?: string;
  concurrency?: number;
} = {}): Promise<CurriculumAudioSyncReport> {
  const rootDir = resolve(options.rootDir ?? '.');
  const publicDir = join(rootDir, 'apps', 'web', 'public');
  const localOriginRoot = await resolveLocalGitOriginRoot(rootDir);
  const mirrorPublicDir =
    options.mirrorPublicDir ??
    process.env.SPEAKUP_AUDIO_MIRROR_DIR?.trim() ??
    (localOriginRoot ? join(localOriginRoot, 'apps', 'web', 'public') : undefined);
  const httpsBaseUrl = (
    options.httpsBaseUrl ??
    process.env.SPEAKUP_CURRICULUM_AUDIO_BASE_URL?.trim() ??
    DEFAULT_CURRICULUM_AUDIO_BASE_URL
  ).replace(/\/+$/, '');
  const concurrency = Math.max(1, Math.min(24, options.concurrency ?? 16));

  const requiredFiles = new Map<string, string | undefined>();
  const curatedManifestPath = join(rootDir, 'docs', 'evidence', 'curated-vietnamese-audio-manifest.json');
  if (existsSync(curatedManifestPath)) {
    const curatedDoc = JSON.parse(await readFile(curatedManifestPath, 'utf8')) as {
      items?: Array<{ publicPath?: string; wavSha256?: string }>;
    };
    for (const item of curatedDoc.items ?? []) {
      if (item.publicPath && item.publicPath.startsWith('/audio/curated-vi/')) {
        requiredFiles.set(item.publicPath, item.wavSha256);
      }
    }
  }
  for (const relManifest of CURRICULUM_MANIFEST_REL_PATHS) {
    const fullManifest = join(rootDir, relManifest);
    if (!existsSync(fullManifest)) continue;
    const doc = JSON.parse(await readFile(fullManifest, 'utf8')) as {
      items?: Array<{
        modelAudio?: string;
        wavSha256?: string;
        minimalPairAudio?: string | null;
        southernModelAudio?: string | null;
      }>;
    };
    for (const item of doc.items ?? []) {
      if (item.modelAudio && item.modelAudio.startsWith('/audio/')) {
        requiredFiles.set(item.modelAudio, item.wavSha256);
      }
      if (item.minimalPairAudio && item.minimalPairAudio.startsWith('/audio/') && !requiredFiles.has(item.minimalPairAudio)) {
        requiredFiles.set(item.minimalPairAudio, undefined);
      }
      if (item.southernModelAudio && item.southernModelAudio.startsWith('/audio/') && !requiredFiles.has(item.southernModelAudio)) {
        requiredFiles.set(item.southernModelAudio, undefined);
      }
    }
  }

  const entries = [...requiredFiles.entries()];
  let alreadyVerified = 0;
  let copiedFromMirror = 0;
  let downloadedFromHttps = 0;
  let missingCount = 0;
  let cursor = 0;

  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= entries.length) break;
      const [audioRelPath, expectedSha] = entries[idx]!;
      const relClean = audioRelPath.replace(/^\/+/, '');
      const destPath = join(publicDir, relClean);

      if (await isValidWavFileOnDisk(destPath, expectedSha)) {
        alreadyVerified++;
        continue;
      }

      await mkdir(dirname(destPath), { recursive: true });

      if (mirrorPublicDir) {
        const srcPath = join(resolve(mirrorPublicDir), relClean);
        if (await isValidWavFileOnDisk(srcPath, expectedSha)) {
          await copyFile(srcPath, destPath);
          copiedFromMirror++;
          continue;
        }
      }

      let fetchedOk = false;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const res = await fetch(`${httpsBaseUrl}${audioRelPath}`, {
            signal: AbortSignal.timeout(25_000),
          });
          if (!res.ok) continue;
          const buf = Buffer.from(await res.arrayBuffer());
          if (!isValidWavBuffer(buf, expectedSha)) continue;
          const tmpPath = `${destPath}.part-${process.pid}-${idx}`;
          await writeFile(tmpPath, buf);
          await rename(tmpPath, destPath);
          fetchedOk = true;
          break;
        } catch {
          // Retry once
        }
      }

      if (fetchedOk) {
        downloadedFromHttps++;
      } else {
        missingCount++;
      }
    }
  });

  await Promise.all(workers);

  return {
    totalFiles: entries.length,
    alreadyVerified,
    copiedFromMirror,
    downloadedFromHttps,
    missingCount,
  };
}

function resolveVenvPython(rootDir: string): string {
  return process.platform === 'win32'
    ? join(rootDir, '.venv', 'Scripts', 'python.exe')
    : join(rootDir, '.venv', 'bin', 'python');
}

const ASR_REPO_DIR_MAP: Readonly<Record<string, string>> = {
  'phowhisper-tiny': 'models--vinai--PhoWhisper-tiny-ct2',
  'phowhisper-base': 'models--vinai--PhoWhisper-base-ct2',
  'phowhisper-small': 'models--mad1999--pho-whisper-small-ct2',
  tiny: 'models--Systran--faster-whisper-tiny',
  base: 'models--Systran--faster-whisper-base',
};

async function ensureSpeechAsrModel(
  rootDir: string,
  cacheRoot: string,
  speechModel: string,
  mirrorModelsDir?: string,
): Promise<boolean> {
  const pyExe = resolveVenvPython(rootDir);
  if (!existsSync(pyExe)) {
    console.warn(
      `[bootstrap-models] Chưa tìm thấy môi trường Python tại ${pyExe}; bỏ qua bước kiểm tra trọng số ${speechModel}.`,
    );
    return false;
  }

  const repoDirName = ASR_REPO_DIR_MAP[speechModel];
  if (repoDirName && mirrorModelsDir && !existsSync(join(cacheRoot, repoDirName))) {
    const mirrorAsrDir = join(resolve(mirrorModelsDir), repoDirName);
    if (existsSync(mirrorAsrDir)) {
      await cp(mirrorAsrDir, join(cacheRoot, repoDirName), { recursive: true });
    }
  }

  const speechDir = join(rootDir, 'services', 'speech');
  const checkScript = [
    'import sys',
    `sys.path.insert(0, ${JSON.stringify(speechDir)})`,
    'from engine import SpeechEngine',
    `eng_offline = SpeechEngine(name=${JSON.stringify(speechModel)}, cache=${JSON.stringify(cacheRoot)}, device="cpu", compute_type="int8", language="vi", allow_download=False)`,
    'try:',
    '    eng_offline.verify_local_ready()',
    '    print("ASR_READY_OFFLINE")',
    'except Exception:',
    `    eng_dl = SpeechEngine(name=${JSON.stringify(speechModel)}, cache=${JSON.stringify(cacheRoot)}, device="cpu", compute_type="int8", language="vi", allow_download=True)`,
    '    eng_dl.warmup()',
    `    eng_offline2 = SpeechEngine(name=${JSON.stringify(speechModel)}, cache=${JSON.stringify(cacheRoot)}, device="cpu", compute_type="int8", language="vi", allow_download=False)`,
    '    eng_offline2.verify_local_ready()',
    '    print("ASR_DOWNLOADED_AND_VERIFIED")',
  ].join('\n');

  try {
    const { stdout } = await execFileAsync(pyExe, ['-c', checkScript], {
      cwd: rootDir,
      windowsHide: true,
      timeout: 300_000,
    });
    return stdout.includes('ASR_READY_OFFLINE') || stdout.includes('ASR_DOWNLOADED_AND_VERIFIED');
  } catch (err) {
    const msg = err instanceof Error ? err.message.split('\n')[0] : String(err);
    console.warn(`[bootstrap-models] Không thể nạp mô hình chép lời dự phòng (${speechModel}): ${msg}`);
    return false;
  }
}

export async function bootstrapLocalModels(
  options: BootstrapModelsOptions = {},
): Promise<BootstrapModelsReport> {
  const rootDir = resolve(options.rootDir ?? '.');
  const registryPath = join(rootDir, 'models', 'registry.json');
  const registry = JSON.parse(await readFile(registryPath, 'utf8')) as ModelRegistryFile;
  const pronModelId = registry.defaultPronunciationModelId || 'wav2vec2-vi-north-pron-v2';
  const pronEntry = registry.models.find(m => m.id === pronModelId);
  if (!pronEntry || !pronEntry.artifacts) {
    throw new Error(`Không tìm thấy cấu hình tạo tác cho ${pronModelId} trong models/registry.json`);
  }

  const rawSpeechCache = process.env.SPEECH_CACHE?.trim() || '.cache/models';
  const cacheRoot = resolve(rootDir, rawSpeechCache);
  const pronCacheDir = join(cacheRoot, pronModelId);
  await mkdir(pronCacheDir, { recursive: true });

  const localOriginRoot = await resolveLocalGitOriginRoot(rootDir);
  const mirrorArgIdx = process.argv.indexOf('--mirror-dir');
  const mirrorRoot =
    options.mirrorDir ??
    (mirrorArgIdx >= 0 ? process.argv[mirrorArgIdx + 1] : undefined) ??
    process.env.SPEAKUP_MODEL_MIRROR_DIR?.trim() ??
    (localOriginRoot ? join(localOriginRoot, '.cache', 'models') : undefined);

  const customBase = options.releaseBaseUrl ?? process.env.SPEAKUP_PRON_RELEASE_BASE_URL?.trim();
  const releaseBases = customBase
    ? [customBase.replace(/\/+$/, '')]
    : DEFAULT_RELEASE_BASES;

  const verifiedArtifacts: string[] = [];
  const missingArtifacts: string[] = [];

  for (const artifactName of REQUIRED_RUNTIME_PRON_ARTIFACTS) {
    const spec = pronEntry.artifacts[artifactName];
    if (!spec) {
      missingArtifacts.push(artifactName);
      continue;
    }
    const targetPath = join(pronCacheDir, artifactName);
    if (await verifyArtifactFile(targetPath, spec)) {
      verifiedArtifacts.push(artifactName);
      continue;
    }

    // 1. Try local mirror directory if available (always SHA-256 verified)
    if (mirrorRoot) {
      const candidates = [
        join(resolve(mirrorRoot), pronModelId, artifactName),
        join(resolve(mirrorRoot), artifactName),
      ];
      let copiedFromMirror = false;
      for (const src of candidates) {
        if (await verifyArtifactFile(src, spec)) {
          await copyFile(src, targetPath);
          copiedFromMirror = true;
          break;
        }
      }
      if (copiedFromMirror && (await verifyArtifactFile(targetPath, spec))) {
        verifiedArtifacts.push(artifactName);
        continue;
      }
    }

    // 2. Try pinned SHA-256 HTTPS release download bases
    let downloaded = false;
    for (const baseUrl of releaseBases) {
      const downloadUrl = `${baseUrl}/${encodeURIComponent(artifactName)}`;
      if (await tryDownloadVerifiedArtifact(downloadUrl, targetPath, spec)) {
        downloaded = true;
        break;
      }
    }
    if (downloaded) {
      verifiedArtifacts.push(artifactName);
    } else {
      missingArtifacts.push(artifactName);
    }
  }

  // Optional FP32 verification if present on disk
  const fp32Spec = pronEntry.artifacts['wav2vec2_phoneme_tone.onnx'];
  const fp32Path = join(pronCacheDir, 'wav2vec2_phoneme_tone.onnx');
  if (fp32Spec && existsSync(fp32Path)) {
    const fp32Ok = await verifyArtifactFile(fp32Path, fp32Spec);
    if (!fp32Ok) {
      throw new Error('SHA256_MISMATCH_wav2vec2_phoneme_tone.onnx');
    }
  }

  const speechModel = process.env.SPEECH_MODEL?.trim() || 'phowhisper-tiny';
  const asrVerified = options.skipAsr
    ? true
    : await ensureSpeechAsrModel(rootDir, cacheRoot, speechModel, mirrorRoot);

  const pronVerified = missingArtifacts.length === 0;
  if (!pronVerified) {
    console.warn(
      [
        `[bootstrap-models] Thiếu ${missingArtifacts.length} tệp trọng số ONNX trong ${pronCacheDir}: ${missingArtifacts.join(', ')}.`,
        `  - Để nạp ngoại tuyến, đặt biến SPEAKUP_MODEL_MIRROR_DIR trỏ tới thư mục chứa ${pronModelId} hoặc chép đủ 4 tệp khớp SHA-256 trong models/registry.json vào ${pronCacheDir}.`,
        `  - Để tải qua HTTPS, đặt SPEAKUP_PRON_RELEASE_BASE_URL trỏ tới gói phát hành chứa các tệp tạo tác.`,
      ].join('\n'),
    );
    if (options.strictPron) {
      throw new Error(`PRON_MODEL_ARTIFACTS_MISSING:${missingArtifacts.join(',')}`);
    }
  }

  return {
    pronModelId,
    pronCacheDir,
    pronVerified,
    verifiedArtifacts,
    missingArtifacts,
    speechModel,
    asrVerified,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const strictPron = process.argv.includes('--strict');
  const skipAsr = process.argv.includes('--skip-asr');
  const syncCurriculumAudio = process.argv.includes('--sync-curriculum-audio');
  void (async () => {
    const report = await bootstrapLocalModels({ strictPron, skipAsr });
    console.log(
      JSON.stringify({
        event: 'BOOTSTRAP_MODELS_REPORT',
        ...report,
      }),
    );
    if (syncCurriculumAudio) {
      const audioReport = await syncCurriculumStudioAudio();
      console.log(
        JSON.stringify({
          event: 'SYNC_CURRICULUM_AUDIO_REPORT',
          ...audioReport,
        }),
      );
      if (strictPron && audioReport.missingCount > 0) {
        process.exitCode = 1;
      }
    }
    if (strictPron && (!report.pronVerified || !report.asrVerified)) {
      process.exitCode = 1;
    }
  })().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
