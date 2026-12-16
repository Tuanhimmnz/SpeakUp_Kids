import 'dotenv/config';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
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

const REQUIRED_RUNTIME_PRON_ARTIFACTS = [
  'wav2vec2_phoneme_tone.int8.onnx',
  'tone_classifier.onnx',
  'vocab.json',
  'calibration.json',
] as const;

const DEFAULT_RELEASE_BASE_URL = 'https://github.com/Tuanhimmnz/SpeakUp_Kids/releases/download/v2.9.0';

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

function resolveVenvPython(rootDir: string): string {
  return process.platform === 'win32'
    ? join(rootDir, '.venv', 'Scripts', 'python.exe')
    : join(rootDir, '.venv', 'bin', 'python');
}

async function ensureSpeechAsrModel(rootDir: string, cacheRoot: string, speechModel: string): Promise<boolean> {
  const pyExe = resolveVenvPython(rootDir);
  if (!existsSync(pyExe)) {
    console.warn(
      `[bootstrap-models] Chưa tìm thấy môi trường Python tại ${pyExe}; bỏ qua bước kiểm tra trọng số ${speechModel}.`,
    );
    return false;
  }

  const speechDir = join(rootDir, 'services', 'speech');
  const checkScript = [
    'import sys',
    `sys.path.insert(0, ${JSON.stringify(speechDir)})`,
    'from engine import SpeechEngine, SpeechPolicy',
    `eng_offline = SpeechEngine(name=${JSON.stringify(speechModel)}, cache=${JSON.stringify(cacheRoot)}, device="cpu", compute_type="int8", language="vi", policy=SpeechPolicy(allow_model_download=False))`,
    'try:',
    '    eng_offline.verify_local_ready()',
    '    print("ASR_READY_OFFLINE")',
    'except Exception:',
    `    eng_dl = SpeechEngine(name=${JSON.stringify(speechModel)}, cache=${JSON.stringify(cacheRoot)}, device="cpu", compute_type="int8", language="vi", policy=SpeechPolicy(allow_model_download=True))`,
    '    eng_dl.warmup()',
    '    eng_offline2 = SpeechEngine(name=${JSON.stringify(speechModel)}, cache=${JSON.stringify(cacheRoot)}, device="cpu", compute_type="int8", language="vi", policy=SpeechPolicy(allow_model_download=False))'.replace(
      '${JSON.stringify(speechModel)}',
      JSON.stringify(speechModel),
    ).replace('${JSON.stringify(cacheRoot)}', JSON.stringify(cacheRoot)),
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

  const mirrorArgIdx = process.argv.indexOf('--mirror-dir');
  const mirrorRoot =
    options.mirrorDir ??
    (mirrorArgIdx >= 0 ? process.argv[mirrorArgIdx + 1] : undefined) ??
    process.env.SPEAKUP_MODEL_MIRROR_DIR?.trim();
  const releaseBaseUrl = (
    options.releaseBaseUrl ??
    process.env.SPEAKUP_PRON_RELEASE_BASE_URL?.trim() ??
    DEFAULT_RELEASE_BASE_URL
  ).replace(/\/+$/, '');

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

    // 1. Try local mirror directory if configured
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

    // 2. Try pinned SHA-256 HTTPS release download
    const downloadUrl = `${releaseBaseUrl}/${encodeURIComponent(artifactName)}`;
    const downloaded = await tryDownloadVerifiedArtifact(downloadUrl, targetPath, spec);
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
    : await ensureSpeechAsrModel(rootDir, cacheRoot, speechModel);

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
  void bootstrapLocalModels({ strictPron, skipAsr })
    .then(report => {
      console.log(
        JSON.stringify({
          event: 'BOOTSTRAP_MODELS_REPORT',
          ...report,
        }),
      );
      if (strictPron && (!report.pronVerified || !report.asrVerified)) {
        process.exitCode = 1;
      }
    })
    .catch(err => {
      console.error(err);
      process.exitCode = 1;
    });
}
