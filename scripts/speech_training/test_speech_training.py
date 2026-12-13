"""Comprehensive unit tests and real end-to-end smoke test for `scripts/speech_training`.

Covers:
1. Unicode NFC normalization preserving all 6 Vietnamese tones & rejecting tone-stripped matches in CER/WER.
2. Speaker disjointness enforcement (`train` / `dev` / `holdout` pairwise zero overlap).
3. `EthicalTrainingFirewall` blocking child speech (`isChildSpeech=True`), child PII, pronunciation scores,
   GOP log-prob grades, percentage labels (`%`), and clinical/diagnostic labels.
4. License allowlist (`CC0-1.0`, `CC-BY-4.0`, `BSD-3-Clause`, `MIT`, `Apache-2.0`) and workspace path boundary.
5. Real end-to-end smoke test: `max_steps=2` PyTorch/HuggingFace Whisper fine-tuning on real `CC0-1.0`
   Vietnamese adult recordings -> `CTranslate2 int8` export + SHA-256 pin -> offline `faster-whisper`
   (`local_files_only=True`) and `services/speech/engine.py` `SpeechEngine` transcription on real Vietnamese WAV.
"""

from __future__ import annotations

import contextlib
import io
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unicodedata
import unittest
from unittest.mock import patch
import wave

import numpy as np

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from scripts.speech_training import (  # noqa: E402
    UNPUBLISHED_REVISION_PLACEHOLDER,
    EthicalFirewallViolationError,
    EthicalTrainingFirewall,
    ManifestValidationError,
    SpeakerLeakageError,
    TranscriptLeakageError,
    UnapprovedLicenseError,
    WhisperTrainingConfig,
    WorkspaceBoundaryError,
    compute_vietnamese_cer,
    compute_vietnamese_wer,
    configure_workspace_hf_cache,
    export_whisper_to_ct2_pinned,
    extract_vietnamese_tones,
    normalize_vietnamese_transcript,
    train_from_manifest_file,
    train_from_records,
    validate_manifest_file,
    validate_training_records,
)
from scripts.speech_training.train_vietnamese_whisper import (  # noqa: E402
    HAS_TORCH,
    TimestampPreservingWhisperCollator,
    WhisperSeq2SeqCollator,
    build_whisper_collator,
    main as whisper_cli_main,
    resolve_training_config_from_cli,
    run_whisper_finetune,
    torch,
)

CURATED_MANIFEST_PATH = WORKSPACE_ROOT / "docs" / "evidence" / "curated-vietnamese-audio-manifest.json"
TEST_SCRATCH_ROOT = WORKSPACE_ROOT / ".cache" / "speech-training-test"


def _has_local_hf_whisper_snapshot(repo_id: str = "openai/whisper-tiny") -> bool:
    snapshots_root = (
        WORKSPACE_ROOT
        / ".cache"
        / "hf-models"
        / "hub"
        / ("models--" + repo_id.replace("/", "--"))
        / "snapshots"
    )
    if not snapshots_root.is_dir():
        return False
    for candidate in snapshots_root.iterdir():
        if not candidate.is_dir():
            continue
        has_config = (candidate / "config.json").is_file()
        has_weights = (candidate / "model.safetensors").is_file() or (candidate / "pytorch_model.bin").is_file()
        if has_config and has_weights:
            return True
    return False


def _write_synthetic_pcm16_wav(target_path: Path, *, duration_sec: float = 1.0, sample_rate: int = 16000) -> Path:
    count = int(round(duration_sec * sample_rate))
    samples = (np.sin(np.arange(count) * 2.0 * np.pi * 440.0 / sample_rate) * 6000.0).astype("<i2")
    target_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(target_path), "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(sample_rate)
        writer.writeframes(samples.tobytes())
    return target_path


def _sample_record(
    *,
    sample_id: str = "s1",
    audio_path: str = "apps/web/public/audio/curated-vi/ngoi-sao.wav",
    transcript: str = "ngôi sao",
    speaker_id: str = "spk_alpha",
    split: str = "train",
    license_id: str = "CC0-1.0",
    is_child_speech: object = False,
    extra: dict | None = None,
) -> dict:
    payload = {
        "id": sample_id,
        "audioPath": audio_path,
        "transcript": transcript,
        "speakerId": speaker_id,
        "split": split,
        "license": license_id,
        "isChildSpeech": is_child_speech,
    }
    if extra:
        payload.update(extra)
    return payload


class ManifestValidatorUnitTests(unittest.TestCase):
    def test_nfc_normalization_preserves_all_six_vietnamese_tones(self) -> None:
        raw_nfd = unicodedata.normalize("NFD", "  ngôi sao   mặt trời   buổi sáng   sữa  ")
        normalized = normalize_vietnamese_transcript(raw_nfd)
        self.assertEqual(normalized, "ngôi sao mặt trời buổi sáng sữa")
        self.assertEqual(normalized, unicodedata.normalize("NFC", normalized))
        # BOM (\ufeff) strips cleanly at boundaries and does not invent fake word boundaries ([F-10])
        self.assertEqual(normalize_vietnamese_transcript("\ufeffcon mèo"), "con mèo")
        self.assertEqual(normalize_vietnamese_transcript("con\ufeffmèo"), "conmèo")

        tones = extract_vietnamese_tones("ngôi trời sáng hỏi sữa nặng")
        self.assertEqual(tones, ["ngang", "huyền", "sắc", "hỏi", "ngã", "nặng"])

        # Tone-stripped hypothesis ("con meo") must NEVER score 0 error against accented reference ("con mèo")
        self.assertGreater(compute_vietnamese_cer("con mèo", "con meo", normalize=True), 0.0)
        self.assertGreater(compute_vietnamese_wer("con mèo", "con meo", normalize=True), 0.0)
        self.assertEqual(compute_vietnamese_wer("Con mèo!", "con mèo", normalize=True), 0.0)

    def test_unicode_whitespace_nel_vt_ff_and_punctuation_tone_splitting(self) -> None:
        # NEL (\u0085), vertical tab (\x0b), form feed (\x0c), and NBSP (\u00a0) must normalize cleanly
        # to single spaces just like `packages/contracts/src/index.ts` and `scripts/benchmark_eval.py`.
        tricky_ws = "  mặt\u0085trời\x0bsáng\x0csữa\u00a0ngon\u200b  "
        self.assertEqual(normalize_vietnamese_transcript(tricky_ws), "mặt trời sáng sữa ngon")

        # True control characters (e.g. NUL / BEL) must still be rejected
        for ctrl in ("\x00", "\x07", "\x1b"):
            with self.assertRaises(ManifestValidationError) as ctx_ctrl:
                normalize_vietnamese_transcript(f"ngôi{ctrl}sao")
            self.assertEqual(ctx_ctrl.exception.code, "CONTROL_CHAR_IN_TRANSCRIPT")

        # Hyphenated / slash-separated / punctuated Vietnamese compounds must split into per-syllable tones
        self.assertEqual(extract_vietnamese_tones("mặt-trời"), ["nặng", "huyền"])
        self.assertEqual(extract_vietnamese_tones("cá/mèo"), ["sắc", "huyền"])
        self.assertEqual(extract_vietnamese_tones("ngôi-sao, sữa/bánh (hỏi)!"), ["ngang", "ngang", "ngã", "sắc", "hỏi"])

    def test_cross_split_duplicate_audio_path_and_sha256_leakage_blocked(self) -> None:
        # 1. Distinct speakers, same canonical audioPath across train & dev (check_audio_files=False)
        with self.assertRaises(SpeakerLeakageError) as ctx_path:
            validate_training_records(
                [
                    _sample_record(
                        sample_id="p1",
                        speaker_id="spk_one",
                        split="train",
                        audio_path="apps/web/public/audio/curated-vi/banh.wav",
                    ),
                    _sample_record(
                        sample_id="p2",
                        speaker_id="spk_two",
                        split="dev",
                        audio_path="apps/web/public/audio/curated-vi/../curated-vi/banh.wav",
                    ),
                ],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )
        self.assertEqual(ctx_path.exception.code, "CROSS_SPLIT_AUDIO_LEAKAGE")
        self.assertTrue(str(ctx_path.exception).startswith("CROSS_SPLIT_AUDIO_LEAKAGE:"))

        # 2. Distinct speakers & distinct paths, same declared sha256 across dev & holdout (check_audio_files=False)
        dup_sha = "a" * 64
        with self.assertRaises(SpeakerLeakageError) as ctx_decl_sha:
            validate_training_records(
                [
                    _sample_record(
                        sample_id="h1",
                        speaker_id="spk_dev",
                        split="dev",
                        audio_path="apps/web/public/audio/curated-vi/ca.wav",
                        extra={"sha256": dup_sha},
                    ),
                    _sample_record(
                        sample_id="h2",
                        speaker_id="spk_holdout",
                        split="holdout",
                        audio_path="apps/web/public/audio/curated-vi/meo.wav",
                        extra={"sha256": dup_sha},
                    ),
                ],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )
        self.assertEqual(ctx_decl_sha.exception.code, "CROSS_SPLIT_AUDIO_LEAKAGE")

        # 3. Distinct speakers & distinct copied files on disk with identical bytes (check_audio_files=True, no declared sha256)
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        try:
            src_wav = WORKSPACE_ROOT / "apps/web/public/audio/curated-vi/banh.wav"
            copy_train = TEST_SCRATCH_ROOT / "dup_train.wav"
            copy_holdout = TEST_SCRATCH_ROOT / "dup_holdout.wav"
            shutil.copy2(src_wav, copy_train)
            shutil.copy2(src_wav, copy_holdout)

            with self.assertRaises(SpeakerLeakageError) as ctx_actual_sha:
                validate_training_records(
                    [
                        _sample_record(
                            sample_id="disk1",
                            speaker_id="spk_disk_train",
                            split="train",
                            audio_path=".cache/speech-training-test/dup_train.wav",
                        ),
                        _sample_record(
                            sample_id="disk2",
                            speaker_id="spk_disk_holdout",
                            split="holdout",
                            audio_path=".cache/speech-training-test/dup_holdout.wav",
                        ),
                    ],
                    workspace_root=WORKSPACE_ROOT,
                    check_audio_files=True,
                )
            self.assertEqual(ctx_actual_sha.exception.code, "CROSS_SPLIT_AUDIO_LEAKAGE")
        finally:
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)

    def test_hf_cache_and_xet_isolated_before_and_after_constants_import(self) -> None:
        # 1. Fresh Python process without pre-set HF_* env vars must pin HF_HOME, HF_HUB_CACHE,
        #    HUGGINGFACE_HUB_CACHE, and HF_XET_CACHE inside WORKSPACE/.cache/hf-models BEFORE constants freezes.
        clean_env = {
            k: v
            for k, v in os.environ.items()
            if k not in ("HF_HOME", "HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE", "HF_XET_CACHE")
        }
        probe_code = (
            "import json, os, sys; "
            f"sys.path.insert(0, {str(WORKSPACE_ROOT)!r}); "
            "import scripts.speech_training; "
            "import huggingface_hub.constants as c; "
            "print(json.dumps({"
            "'env': {k: os.environ.get(k) for k in ('HF_HOME','HF_HUB_CACHE','HUGGINGFACE_HUB_CACHE','HF_XET_CACHE')},"
            "'const': {k: getattr(c, k, None) for k in ('HF_HOME','HF_HUB_CACHE','HUGGINGFACE_HUB_CACHE','HF_XET_CACHE')}"
            "}))"
        )
        proc = subprocess.run(
            [sys.executable, "-X", "utf8", "-B", "-c", probe_code],
            env=clean_env,
            capture_output=True,
            text=True,
            check=True,
        )
        payload = json.loads(proc.stdout.strip().splitlines()[-1])
        expected_root = WORKSPACE_ROOT / ".cache" / "hf-models"
        expected_map = {
            "HF_HOME": expected_root,
            "HF_HUB_CACHE": expected_root / "hub",
            "HUGGINGFACE_HUB_CACHE": expected_root / "hub",
            "HF_XET_CACHE": expected_root / "xet",
        }
        for key, expected_path in expected_map.items():
            self.assertEqual(Path(payload["env"][key]).resolve(), expected_path.resolve())
            self.assertEqual(Path(payload["const"][key]).resolve(), expected_path.resolve())

        # 2. Even if huggingface_hub.constants was ALREADY imported with stale paths,
        #    `configure_workspace_hf_cache(cache_dir)` must patch the live module attributes directly.
        import huggingface_hub.constants as hf_constants

        custom_cache = TEST_SCRATCH_ROOT / "isolated-hf"
        try:
            hf_constants.HF_HOME = "C:\\stale_outside\\hf"
            hf_constants.HF_HUB_CACHE = "C:\\stale_outside\\hf\\hub"
            hf_constants.HUGGINGFACE_HUB_CACHE = "C:\\stale_outside\\hf\\hub"
            hf_constants.HF_XET_CACHE = "C:\\stale_outside\\hf\\xet"

            returned_hub = configure_workspace_hf_cache(custom_cache, workspace_root=WORKSPACE_ROOT)
            self.assertEqual(returned_hub.resolve(), (custom_cache / "hub").resolve())
            self.assertEqual(Path(hf_constants.HF_HOME).resolve(), custom_cache.resolve())
            self.assertEqual(Path(hf_constants.HF_HUB_CACHE).resolve(), (custom_cache / "hub").resolve())
            self.assertEqual(Path(hf_constants.HUGGINGFACE_HUB_CACHE).resolve(), (custom_cache / "hub").resolve())
            self.assertEqual(Path(hf_constants.HF_XET_CACHE).resolve(), (custom_cache / "xet").resolve())

            with self.assertRaises(WorkspaceBoundaryError):
                configure_workspace_hf_cache(WORKSPACE_ROOT.parent / "escaped-hf", workspace_root=WORKSPACE_ROOT)
        finally:
            configure_workspace_hf_cache(WORKSPACE_ROOT, workspace_root=WORKSPACE_ROOT)
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)

    def test_curated_audio_sync_url_allowlist_ssrf_cap_and_truncated_wav(self) -> None:
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        ts_test_file = TEST_SCRATCH_ROOT / "verify_curated_sync_security.mts"
        sync_module_url = (WORKSPACE_ROOT / "scripts" / "sync-curated-vietnamese-audio.ts").resolve().as_posix()
        ts_test_file.write_text(
            f"""import assert from 'node:assert/strict';
import {{ readFileSync, writeFileSync }} from 'node:fs';
import {{ resolve }} from 'node:path';
import {{
  MAX_CURATED_WAV_BYTES,
  assertSafeWikimediaAudioUrl,
  fetchUpstreamBytes,
  parseAndAssessPcm16Wav,
  syncCuratedVietnameseAudio,
}} from 'file:///{sync_module_url}';

// 1. URL allowlist checks
const okUrl = assertSafeWikimediaAudioUrl(
  'https://upload.wikimedia.org/wikipedia/commons/a/ab/LL-Q9199_%28vie%29-sample.wav',
);
assert.equal(okUrl.hostname, 'upload.wikimedia.org');

const badUrls = [
  'http://upload.wikimedia.org/wikipedia/commons/a/ab/sample.wav',
  'https://evil.example.com/wikipedia/commons/a/ab/sample.wav',
  'https://user:secret@upload.wikimedia.org/wikipedia/commons/a/ab/sample.wav',
  'https://upload.wikimedia.org:8443/wikipedia/commons/a/ab/sample.wav',
  'https://upload.wikimedia.org/wiki/File:sample.wav',
  'https://upload.wikimedia.org/wikipedia/commons/a/../../etc/passwd',
  'https://upload.wikimedia.org/wikipedia/commons/a/b/../secret.wav',
  'https://upload.wikimedia.org/wikipedia/commons/a/%2e%2e/secret.wav',
  'https://upload.wikimedia.org/wikipedia/commons/a/%252e%252e/secret.wav',
  'https://upload.wikimedia.org/wikipedia/commons/a\\\\b\\\\sample.wav',
];
for (const u of badUrls) {{
  assert.throws(() => assertSafeWikimediaAudioUrl(u), /UNTRUSTED_SOURCE_URL/);
}}

// 2. Manual redirect validation: block SSRF redirect to untrusted host
await assert.rejects(
  () =>
    fetchUpstreamBytes(
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/start.wav',
      2,
      async () =>
        new Response(null, {{
          status: 302,
          headers: {{ location: 'http://169.254.169.254/latest/meta-data/' }},
        }}),
    ),
  /UNTRUSTED_SOURCE_URL/,
);

// 3. Max 3 redirect hops enforced
let hopCalls = 0;
await assert.rejects(
  () =>
    fetchUpstreamBytes(
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/hop0.wav',
      2,
      async () => {{
        hopCalls += 1;
        return new Response(null, {{
          status: 302,
          headers: {{ location: `/wikipedia/commons/a/ab/hop${{hopCalls}}.wav` }},
        }});
      }},
    ),
  /TOO_MANY_REDIRECTS/,
);
assert.equal(hopCalls, 4);

// 4. Content-Length cap > 2 MiB rejected immediately with WAV_DOWNLOAD_TOO_LARGE
await assert.rejects(
  () =>
    fetchUpstreamBytes(
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/huge-header.wav',
      2,
      async () =>
        new Response(new Uint8Array(16), {{
          status: 200,
          headers: {{ 'content-length': String(MAX_CURATED_WAV_BYTES + 1) }},
        }}),
    ),
  /WAV_DOWNLOAD_TOO_LARGE/,
);

// 5. Streaming body > 2 MiB without content-length rejected immediately with WAV_DOWNLOAD_TOO_LARGE
let streamCancelled = false;
const oversizedStream = new ReadableStream<Uint8Array>({{
  pull(controller) {{
    controller.enqueue(new Uint8Array(1024 * 1024));
  }},
  cancel() {{
    streamCancelled = true;
  }},
}});
await assert.rejects(
  () =>
    fetchUpstreamBytes(
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/huge-stream.wav',
      2,
      async () => new Response(oversizedStream, {{ status: 200 }}),
    ),
  /WAV_DOWNLOAD_TOO_LARGE/,
);
assert.equal(streamCancelled, true);

// 6. Truncated RIFF/WAVE chunk must throw TRUNCATED_WAV_CHUNK (not clamp with Math.min)
const realWav = readFileSync(resolve({str(WORKSPACE_ROOT)!r}, 'apps/web/public/audio/curated-vi/banh.wav'));
const truncatedWav = realWav.subarray(0, realWav.length - 64);
assert.throws(() => parseAndAssessPcm16Wav(truncatedWav), /TRUNCATED_WAV_CHUNK/);

// 7. Declared byteLength mismatch on disk must be caught
const manifestRaw = JSON.parse(
  readFileSync(resolve({str(WORKSPACE_ROOT)!r}, 'docs/evidence/curated-vietnamese-audio-manifest.json'), 'utf8'),
);
manifestRaw.items[0].byteLength = manifestRaw.items[0].byteLength + 2;
const badManifestPath = resolve({str(TEST_SCRATCH_ROOT)!r}, 'bad_bytelength_manifest.json');
writeFileSync(badManifestPath, JSON.stringify(manifestRaw), 'utf8');
await assert.rejects(
  () => syncCuratedVietnameseAudio({{ manifestPath: badManifestPath, verifyOnly: true }}),
  /BYTE_LENGTH_MISMATCH_ON_DISK/,
);

console.log('CURATED_SYNC_SECURITY_OK');
""",
            encoding="utf-8",
        )
        try:
            npx_bin = shutil.which("npx.cmd") or shutil.which("npx")
            self.assertIsNotNone(npx_bin, "npx must be available in PATH")
            res = subprocess.run(
                [str(npx_bin), "tsx", str(ts_test_file)],
                cwd=str(WORKSPACE_ROOT),
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(res.returncode, 0, f"tsx security check failed:\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")
            self.assertIn("CURATED_SYNC_SECURITY_OK", res.stdout)
        finally:
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)

    def test_speaker_leakage_blocked_across_all_split_pairs(self) -> None:
        # 1. train ∩ holdout overlap
        with self.assertRaises(SpeakerLeakageError) as ctx_th:
            validate_training_records(
                [
                    _sample_record(sample_id="a1", speaker_id="shared_spk", split="train"),
                    _sample_record(sample_id="a2", speaker_id="shared_spk", split="holdout"),
                ],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )
        self.assertEqual(ctx_th.exception.code, "SPEAKER_LEAKAGE_DETECTED")

        # 2. train ∩ dev overlap
        with self.assertRaises(SpeakerLeakageError):
            validate_training_records(
                [
                    _sample_record(sample_id="b1", speaker_id="dup_dev", split="train"),
                    _sample_record(sample_id="b2", speaker_id="dup_dev", split="dev"),
                ],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )

        # 3. dev ∩ holdout overlap
        with self.assertRaises(SpeakerLeakageError):
            validate_training_records(
                [
                    _sample_record(sample_id="c1", speaker_id="train_only", split="train"),
                    _sample_record(sample_id="c2", speaker_id="eval_leak", split="dev"),
                    _sample_record(sample_id="c3", speaker_id="eval_leak", split="holdout"),
                ],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )

    def test_ethical_firewall_blocks_child_speech_and_pii(self) -> None:
        # Block unapproved child speech
        with self.assertRaises(EthicalFirewallViolationError) as ctx_child:
            validate_training_records(
                [_sample_record(sample_id="ch1", is_child_speech=True)],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )
        self.assertEqual(ctx_child.exception.code, "CHILD_SPEECH_BLOCKED")

        # Block omitted/non-boolean isChildSpeech
        with self.assertRaises(EthicalFirewallViolationError) as ctx_missing:
            bad = _sample_record(sample_id="ch2")
            del bad["isChildSpeech"]
            validate_training_records([bad], workspace_root=WORKSPACE_ROOT, check_audio_files=False)
        self.assertEqual(ctx_missing.exception.code, "MISSING_IS_CHILD_SPEECH_FLAG")

        # Block child PII keys
        with self.assertRaises(EthicalFirewallViolationError) as ctx_pii:
            validate_training_records(
                [_sample_record(sample_id="ch3", extra={"childNickname": "Bé Bông"})],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )
        self.assertEqual(ctx_pii.exception.code, "FORBIDDEN_CHILD_PII_FIELD")

        # Explicit IRB + guardian training consent mode requires BOTH approval references
        irb_firewall = EthicalTrainingFirewall(allow_irb_approved_child_speech=True)
        with self.assertRaises(EthicalFirewallViolationError):
            validate_training_records(
                [_sample_record(sample_id="ch4", is_child_speech=True, extra={"irbApprovalRef": "IRB-2026-01"})],
                workspace_root=WORKSPACE_ROOT,
                firewall=irb_firewall,
                check_audio_files=False,
            )
        approved_report = validate_training_records(
            [
                _sample_record(
                    sample_id="ch5",
                    is_child_speech=True,
                    extra={
                        "irbApprovalRef": "IRB-2026-01",
                        "guardianTrainingConsentRef": "CONSENT-EPOCH-7",
                    },
                )
            ],
            workspace_root=WORKSPACE_ROOT,
            firewall=irb_firewall,
            check_audio_files=False,
        )
        self.assertEqual(len(approved_report.samples), 1)

    def test_ethical_firewall_blocks_pronunciation_scores_and_clinical_labels(self) -> None:
        forbidden_cases = [
            {"pronunciationScore": 91.2},
            {"nested": {"gopScore": -0.84}},
            {"diagnosis": "speech sound disorder"},
            {"accuracy%": 85},
            {"notes": "Đạt 95% phát âm chuẩn"},
            {"notes": "Kết luận chẩn đoán lâm sàng"},
        ]
        for idx, extra_fields in enumerate(forbidden_cases):
            with self.subTest(case=idx, extra=extra_fields):
                with self.assertRaises(EthicalFirewallViolationError):
                    validate_training_records(
                        [_sample_record(sample_id=f"forbid-{idx}", extra=extra_fields)],
                        workspace_root=WORKSPACE_ROOT,
                        check_audio_files=False,
                    )

    def test_license_allowlist_and_workspace_boundary(self) -> None:
        # Non-commercial CC-BY-NC-SA-4.0 (e.g. VIVOS) must be blocked by default allowlist
        with self.assertRaises(UnapprovedLicenseError):
            validate_training_records(
                [_sample_record(sample_id="lic1", license_id="CC-BY-NC-SA-4.0")],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )

        # Path traversal outside workspace must be blocked
        with self.assertRaises(WorkspaceBoundaryError):
            validate_training_records(
                [_sample_record(sample_id="path1", audio_path="../../outside_secret.wav")],
                workspace_root=WORKSPACE_ROOT,
                check_audio_files=False,
            )

    def test_v31_transcript_disjointness_and_forbidden_train_transcripts_guard(self) -> None:
        # 1. Default enforce_transcript_disjointness=False remains backward-compatible
        default_ok = validate_training_records(
            [
                _sample_record(
                    sample_id="td1",
                    speaker_id="spk_train_a",
                    split="train",
                    audio_path="apps/web/public/audio/curated-vi/ngoi-sao.wav",
                    transcript="Ngôi sao!",
                ),
                _sample_record(
                    sample_id="td2",
                    speaker_id="spk_dev_a",
                    split="dev",
                    audio_path="apps/web/public/audio/curated-vi/banh.wav",
                    transcript=unicodedata.normalize("NFD", "ngôi sao"),
                ),
            ],
            workspace_root=WORKSPACE_ROOT,
            check_audio_files=False,
        )
        self.assertEqual(default_ok.counts_by_split["train"], 1)

        # 2. enforce_transcript_disjointness=True blocks normalized train ∩ dev and train ∩ holdout
        for eval_split in ("dev", "holdout"):
            with self.assertRaises(TranscriptLeakageError) as ctx_leak:
                validate_training_records(
                    [
                        _sample_record(
                            sample_id=f"tr-{eval_split}",
                            speaker_id="spk_tr_only",
                            split="train",
                            audio_path="apps/web/public/audio/curated-vi/ngoi-sao.wav",
                            transcript="  Lễ-phép! ",
                        ),
                        _sample_record(
                            sample_id=f"ev-{eval_split}",
                            speaker_id=f"spk_{eval_split}_only",
                            split=eval_split,
                            audio_path="apps/web/public/audio/curated-vi/banh.wav",
                            transcript=unicodedata.normalize("NFD", "lễ phép"),
                        ),
                    ],
                    workspace_root=WORKSPACE_ROOT,
                    check_audio_files=False,
                    enforce_transcript_disjointness=True,
                )
            self.assertIsInstance(ctx_leak.exception, ManifestValidationError)
            self.assertEqual(ctx_leak.exception.code, "TRANSCRIPT_LEAKAGE_DETECTED")
            self.assertIn(f"train∩{eval_split}", str(ctx_leak.exception))

        # 3. dev and holdout may share evaluation vocabulary when train is strictly disjoint
        disjoint_ok = validate_training_records(
            [
                _sample_record(
                    sample_id="tr-clean",
                    speaker_id="spk_tr_c",
                    split="train",
                    audio_path="apps/web/public/audio/curated-vi/ngoi-sao.wav",
                    transcript="bầu trời xanh",
                ),
                _sample_record(
                    sample_id="dev-shared",
                    speaker_id="spk_dev_c",
                    split="dev",
                    audio_path="apps/web/public/audio/curated-vi/banh.wav",
                    transcript="con mèo",
                ),
                _sample_record(
                    sample_id="hold-shared",
                    speaker_id="spk_hold_c",
                    split="holdout",
                    audio_path="apps/web/public/audio/curated-vi/meo.wav",
                    transcript="con mèo",
                ),
            ],
            workspace_root=WORKSPACE_ROOT,
            check_audio_files=False,
            enforce_transcript_disjointness=True,
            forbidden_train_transcripts={"con mèo", "Lễ phép!"},
        )
        self.assertEqual(disjoint_ok.counts_by_split, {"train": 1, "dev": 1, "holdout": 1})

        # 4. forbidden_train_transcripts blocks normalized train overlap with V30 / external evaluation sets
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        try:
            manifest_file = TEST_SCRATCH_ROOT / "v31_leak_test.json"
            manifest_file.write_text(
                json.dumps(
                    {
                        "samples": [
                            _sample_record(
                                sample_id="forb-tr-1",
                                speaker_id="spk_forb_tr",
                                split="train",
                                audio_path="apps/web/public/audio/curated-vi/ngoi-sao.wav",
                                transcript=unicodedata.normalize("NFD", "Ngân nga."),
                            )
                        ]
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            with self.assertRaises(TranscriptLeakageError) as ctx_forb:
                validate_manifest_file(
                    manifest_file,
                    workspace_root=WORKSPACE_ROOT,
                    check_audio_files=False,
                    enforce_transcript_disjointness=True,
                    forbidden_train_transcripts={"ngân nga", "lễ phép"},
                )
            self.assertEqual(ctx_forb.exception.code, "TRANSCRIPT_LEAKAGE_DETECTED")
            self.assertIn("forbidden_train_transcripts", str(ctx_forb.exception))
        finally:
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)


class _HermeticFakeFeatureExtractor:
    def __call__(self, waveforms, *, sampling_rate: int = 16000, return_attention_mask: bool = True, return_tensors: str = "pt"):
        batch_size = len(waveforms) if isinstance(waveforms, list) else 1
        return SimpleNamespace(
            input_features=torch.ones((batch_size, 80, 16), dtype=torch.float32) * 0.25,
            attention_mask=torch.ones((batch_size, 16), dtype=torch.long),
        )

    def save_pretrained(self, output_dir: str) -> None:
        (Path(output_dir) / "preprocessor_config.json").write_text('{"feature_size":80}', encoding="utf-8")


class _HermeticFakeTokenizer:
    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        return [1201, 1202]

    def __call__(
        self,
        transcripts: list[str],
        *,
        padding: bool = True,
        truncation: bool = True,
        max_length: int = 448,
        return_tensors: str = "pt",
    ):
        rows = [[50258, 1201, 1202, 50257] for _ in transcripts]
        return SimpleNamespace(
            input_ids=torch.tensor(rows, dtype=torch.long),
            attention_mask=torch.ones((len(rows), 4), dtype=torch.long),
        )


class _HermeticFakeWhisperProcessor:
    def __init__(self) -> None:
        self.feature_extractor = _HermeticFakeFeatureExtractor()
        self.tokenizer = _HermeticFakeTokenizer()

    def get_decoder_prompt_ids(self, *, language: str = "vi", task: str = "transcribe") -> list[tuple[int, int]]:
        return [(1, 50278), (2, 50359)]

    def batch_decode(
        self,
        generated_ids: torch.Tensor,
        *,
        skip_special_tokens: bool = True,
        clean_up_tokenization_spaces: bool = False,
    ) -> list[str]:
        return ["ngôi sao" for _ in range(int(generated_ids.size(0)))]

    def save_pretrained(self, output_dir: str) -> None:
        (Path(output_dir) / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")


class _HermeticTinyWhisperModel(torch.nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.config = SimpleNamespace(
            decoder_start_token_id=50258,
            apply_spec_augment=False,
            use_cache=True,
        )
        self.generation_config = SimpleNamespace(language="vi", task="transcribe")
        encoder = torch.nn.Module()
        encoder.conv1 = torch.nn.Linear(4, 4)
        encoder.conv2 = torch.nn.Linear(4, 4)
        inner = torch.nn.Module()
        inner.encoder = encoder
        self.model = inner
        self.proj = torch.nn.Linear(16, 4)
        self.seen_batches: list[dict[str, object]] = []
        self.encoder_frozen = False

    def freeze_encoder(self) -> None:
        self.encoder_frozen = True
        for param in self.model.encoder.parameters():
            param.requires_grad = False

    def forward(self, input_features: torch.Tensor, labels: torch.Tensor, decoder_input_ids: torch.Tensor | None = None):
        self.seen_batches.append(
            {
                "has_decoder_input_ids": decoder_input_ids is not None,
                "decoder_input_ids": decoder_input_ids.detach().clone() if decoder_input_ids is not None else None,
                "labels": labels.detach().clone(),
            }
        )
        loss = self.proj(input_features[:, 0, :]).pow(2).mean() + 0.05
        return SimpleNamespace(loss=loss)

    def generate(
        self,
        *,
        input_features: torch.Tensor,
        attention_mask: torch.Tensor | None = None,
        language: str = "vi",
        task: str = "transcribe",
        max_new_tokens: int = 64,
    ) -> torch.Tensor:
        return torch.tensor([[50258, 1201, 1202, 50257]] * int(input_features.size(0)), dtype=torch.long)

    def save_pretrained(self, output_dir: str) -> None:
        (Path(output_dir) / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")


class WhisperCliAndProvenanceHermeticUnitTests(unittest.TestCase):
    """100% hermetic CLI, recipe, collator, and provenance unit tests (no GPU, no HF weights, no network)."""

    def tearDown(self) -> None:
        if TEST_SCRATCH_ROOT.exists():
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)

    def test_1_cli_default_disables_closing_timestamps_and_selects_seq2seq_collator(self) -> None:
        cfg_empty, meta_empty = resolve_training_config_from_cli([], workspace_root=WORKSPACE_ROOT)
        self.assertIs(cfg_empty.preserve_closing_timestamps, False)
        self.assertEqual(meta_empty["collatorClass"], "WhisperSeq2SeqCollator")
        self.assertIs(meta_empty["preserveClosingTimestamps"], False)

        cfg, cli_meta = resolve_training_config_from_cli(
            ["--manifest", ".cache/speech-training-test/default.jsonl"],
            workspace_root=WORKSPACE_ROOT,
        )
        self.assertIs(cfg.preserve_closing_timestamps, False)
        self.assertEqual(cli_meta["collatorClass"], "WhisperSeq2SeqCollator")
        self.assertEqual(cli_meta["explicitCliOverrides"], [])

        fake_processor = _HermeticFakeWhisperProcessor()
        collator = build_whisper_collator(cfg, fake_processor, decoder_start_token_id=50258)
        self.assertIsInstance(collator, WhisperSeq2SeqCollator)
        batch_out = collator([{"waveform": np.zeros(16000, dtype=np.float32), "transcript": "ngôi sao"}])
        self.assertNotIn("decoder_input_ids", batch_out)
        self.assertEqual(batch_out["labels"][0, -1].item(), 50257)

    def test_2_cli_preserve_closing_timestamps_selects_timestamp_collator_and_writes_provenance(self) -> None:
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=TEST_SCRATCH_ROOT, prefix="hermetic-cli-ts-") as tmp_dir:
            tmp_path = Path(tmp_dir)
            wav_train = _write_synthetic_pcm16_wav(tmp_path / "train_sample.wav", duration_sec=1.0)
            wav_dev = _write_synthetic_pcm16_wav(tmp_path / "dev_sample.wav", duration_sec=0.8)
            manifest_path = tmp_path / "manifest.jsonl"
            manifest_rows = [
                {
                    "id": "hermetic-train-1",
                    "audioPath": wav_train.relative_to(WORKSPACE_ROOT).as_posix(),
                    "transcript": "ngôi sao",
                    "speakerId": "spk_hermetic_train",
                    "split": "train",
                    "license": "CC0-1.0",
                    "isChildSpeech": False,
                },
                {
                    "id": "hermetic-dev-1",
                    "audioPath": wav_dev.relative_to(WORKSPACE_ROOT).as_posix(),
                    "transcript": "ngôi sao",
                    "speakerId": "spk_hermetic_dev",
                    "split": "dev",
                    "license": "CC0-1.0",
                    "isChildSpeech": False,
                },
            ]
            manifest_path.write_text(
                "\n".join(json.dumps(r, ensure_ascii=False) for r in manifest_rows) + "\n",
                encoding="utf-8",
            )
            ckpt_dir = tmp_path / "ckpt-ts"
            argv = [
                "--manifest",
                manifest_path.relative_to(WORKSPACE_ROOT).as_posix(),
                "--output-dir",
                ckpt_dir.relative_to(WORKSPACE_ROOT).as_posix(),
                "--max-steps",
                "1",
                "--batch-size",
                "1",
                "--preserve-closing-timestamps",
                "--no-allow-model-download",
            ]
            cfg, cli_meta = resolve_training_config_from_cli(argv, workspace_root=WORKSPACE_ROOT)
            self.assertIs(cfg.preserve_closing_timestamps, True)
            self.assertIs(cfg.allow_model_download, False)
            self.assertEqual(cli_meta["collatorClass"], "TimestampPreservingWhisperCollator")

            fake_processor = _HermeticFakeWhisperProcessor()
            collator = build_whisper_collator(cfg, fake_processor, decoder_start_token_id=50258)
            self.assertIsInstance(collator, TimestampPreservingWhisperCollator)

            # Verify closing timestamp token (<|1.00|> == 50364 + 50 == 50414) is retained immediately before <|endoftext|> (50257)
            collated = collator(
                [{"waveform": np.zeros(16000, dtype=np.float32), "duration_sec": 1.0, "transcript": "ngôi sao"}]
            )
            labels_row = collated["labels"][0].tolist()
            expected_closing_ts = TimestampPreservingWhisperCollator.TIMESTAMP_BEGIN_ID + 50
            self.assertEqual(labels_row[2], TimestampPreservingWhisperCollator.TIMESTAMP_BEGIN_ID)
            self.assertEqual(labels_row[-2], expected_closing_ts)
            self.assertEqual(labels_row[-1], TimestampPreservingWhisperCollator.EOT_TOKEN_ID)
            self.assertEqual(collated["decoder_input_ids"][0, -1].item(), expected_closing_ts)

            stub_model = _HermeticTinyWhisperModel()
            stdout_buf = io.StringIO()
            with patch(
                "scripts.speech_training.train_vietnamese_whisper._load_whisper_artifacts",
                return_value=(fake_processor, stub_model),
            ), contextlib.redirect_stdout(stdout_buf):
                exit_code = whisper_cli_main(argv)

            self.assertEqual(exit_code, 0)
            self.assertEqual(len(stub_model.seen_batches), 1)
            self.assertTrue(stub_model.seen_batches[0]["has_decoder_input_ids"])

            prov = json.loads((ckpt_dir / "training_provenance.json").read_text(encoding="utf-8"))
            self.assertIs(prov["preserveClosingTimestamps"], True)
            self.assertEqual(prov["collatorClass"], "TimestampPreservingWhisperCollator")
            self.assertIsNotNone(prov["cliInvocation"])
            self.assertEqual(prov["cliInvocation"]["collatorClass"], "TimestampPreservingWhisperCollator")
            self.assertIs(prov["cliInvocation"]["preserveClosingTimestamps"], True)
            self.assertIn("preserve_closing_timestamps", prov["cliInvocation"]["explicitCliOverrides"])

            # Direct Python call via run_whisper_finetune keeps cliInvocation=None backward compatibility
            report = validate_manifest_file(manifest_path, workspace_root=WORKSPACE_ROOT, check_audio_files=True)
            py_ckpt_dir = tmp_path / "ckpt-py-default"
            with patch(
                "scripts.speech_training.train_vietnamese_whisper._load_whisper_artifacts",
                return_value=(_HermeticFakeWhisperProcessor(), _HermeticTinyWhisperModel()),
            ):
                py_res = run_whisper_finetune(
                    report,
                    WhisperTrainingConfig(
                        output_dir=py_ckpt_dir.relative_to(WORKSPACE_ROOT).as_posix(),
                        max_steps=1,
                        batch_size=1,
                        allow_model_download=False,
                    ),
                    workspace_root=WORKSPACE_ROOT,
                )
            py_prov = json.loads(py_res.provenance_path.read_text(encoding="utf-8"))
            self.assertIsNone(py_prov["cliInvocation"])
            self.assertIs(py_prov["preserveClosingTimestamps"], False)
            self.assertEqual(py_prov["collatorClass"], "WhisperSeq2SeqCollator")

    def test_3_cli_recipe_precedence_and_full_config_flags(self) -> None:
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=TEST_SCRATCH_ROOT, prefix="hermetic-recipe-") as tmp_dir:
            recipe_path = Path(tmp_dir) / "vi_short_recipe.json"
            recipe_payload = {
                "base_model_name_or_path": "vinai/PhoWhisper-tiny",
                "output_dir": ".cache/speech-training-test/from-recipe",
                "learning_rate": 2e-5,
                "weight_decay": 0.05,
                "batch_size": 4,
                "max_steps": 12,
                "max_grad_norm": 0.5,
                "freeze_feature_encoder": False,
                "freeze_full_encoder": True,
                "preserve_closing_timestamps": True,
                "apply_spec_augment": True,
                "max_new_tokens": 32,
                "seed": 123,
                "device": "cpu",
                "allow_model_download": False,
            }
            recipe_path.write_text(json.dumps(recipe_payload, indent=2), encoding="utf-8")
            recipe_rel = recipe_path.relative_to(WORKSPACE_ROOT).as_posix()

            # Recipe sets preserve_closing_timestamps=True when CLI omits the flag
            cfg_from_recipe, meta_recipe = resolve_training_config_from_cli(
                ["--manifest", ".cache/speech-training-test/m.jsonl", "--recipe", recipe_rel],
                workspace_root=WORKSPACE_ROOT,
            )
            self.assertIs(cfg_from_recipe.preserve_closing_timestamps, True)
            self.assertEqual(cfg_from_recipe.base_model_name_or_path, "vinai/PhoWhisper-tiny")
            self.assertAlmostEqual(cfg_from_recipe.weight_decay, 0.05)
            self.assertAlmostEqual(cfg_from_recipe.max_grad_norm, 0.5)
            self.assertEqual(cfg_from_recipe.max_new_tokens, 32)
            self.assertIs(cfg_from_recipe.freeze_feature_encoder, False)
            self.assertIs(cfg_from_recipe.freeze_full_encoder, True)
            self.assertIs(cfg_from_recipe.apply_spec_augment, True)
            self.assertIs(cfg_from_recipe.allow_model_download, False)
            self.assertEqual(meta_recipe["recipePath"], recipe_rel)
            self.assertRegex(meta_recipe["recipeSha256"], r"^[0-9a-f]{64}$")
            self.assertEqual(meta_recipe["collatorClass"], "TimestampPreservingWhisperCollator")

            # Explicit --no-preserve-closing-timestamps (and other newly exposed flags) override --recipe
            cfg_override, meta_override = resolve_training_config_from_cli(
                [
                    "--manifest",
                    ".cache/speech-training-test/m.jsonl",
                    "--recipe",
                    recipe_rel,
                    "--no-preserve-closing-timestamps",
                    "--weight-decay",
                    "0.02",
                    "--max-grad-norm",
                    "1.5",
                    "--max-new-tokens",
                    "48",
                    "--freeze-feature-encoder",
                    "--no-freeze-full-encoder",
                    "--no-apply-spec-augment",
                    "--allow-model-download",
                ],
                workspace_root=WORKSPACE_ROOT,
            )
            self.assertIs(cfg_override.preserve_closing_timestamps, False)
            self.assertAlmostEqual(cfg_override.weight_decay, 0.02)
            self.assertAlmostEqual(cfg_override.max_grad_norm, 1.5)
            self.assertEqual(cfg_override.max_new_tokens, 48)
            self.assertIs(cfg_override.freeze_feature_encoder, True)
            self.assertIs(cfg_override.freeze_full_encoder, False)
            self.assertIs(cfg_override.apply_spec_augment, False)
            self.assertIs(cfg_override.allow_model_download, True)
            self.assertEqual(meta_override["collatorClass"], "WhisperSeq2SeqCollator")

    def test_4_cli_recipe_rejects_unknown_keys_non_object_and_ethical_firewall_violations(self) -> None:
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=TEST_SCRATCH_ROOT, prefix="hermetic-bad-recipe-") as tmp_dir:
            tmp_path = Path(tmp_dir)
            rejected_payloads: list[tuple[str, object]] = [
                ("non_object_array", ["preserve_closing_timestamps"]),
                ("non_object_scalar", 42),
                ("unknown_key", {"preserve_closing_timestamps": True, "unexpected_knob": 1}),
                ("pronunciation_score", {"pronunciationScore": 92.5}),
                ("gop_score_nested", {"extra": {"gopScore": -0.4}}),
                ("unapproved_child_speech", {"isChildSpeech": True}),
                ("child_pii", {"childNickname": "Bé An"}),
                ("clinical_text_in_config", {"output_dir": ".cache/chẩn đoán 95% phát âm"}),
                ("wrong_bool_type", {"preserve_closing_timestamps": "true"}),
                ("bool_for_int", {"max_steps": True}),
            ]
            for label, payload in rejected_payloads:
                with self.subTest(case=label):
                    bad_file = tmp_path / f"{label}.json"
                    bad_file.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
                    with self.assertRaises(ValueError):
                        resolve_training_config_from_cli(
                            [
                                "--manifest",
                                ".cache/speech-training-test/m.jsonl",
                                "--recipe",
                                bad_file.relative_to(WORKSPACE_ROOT).as_posix(),
                            ],
                            workspace_root=WORKSPACE_ROOT,
                        )

            # Outside-workspace recipe path is also blocked with ValueError (WorkspaceBoundaryError)
            with self.assertRaises(WorkspaceBoundaryError):
                resolve_training_config_from_cli(
                    ["--manifest", ".cache/speech-training-test/m.jsonl", "--recipe", "../outside_recipe.json"],
                    workspace_root=WORKSPACE_ROOT,
                )

            # RS-F1: base_model_name_or_path outside workspace and output_dir targeting protected dirs must raise WorkspaceBoundaryError
            boundary_violations: list[tuple[str, dict[str, object]]] = [
                ("base_model_parent_escape", {"base_model_name_or_path": "../outside_model"}),
                ("base_model_deep_escape", {"base_model_name_or_path": "../../outside_model"}),
                ("base_model_drive_escape", {"base_model_name_or_path": "C:/outside_model"}),
                ("output_dir_docs_evidence", {"output_dir": "docs/evidence/out"}),
                ("output_dir_git_dir", {"output_dir": ".git/hooks-out"}),
                ("output_dir_node_modules", {"output_dir": "node_modules/out"}),
                ("output_dir_apps_source", {"output_dir": "apps/api/out"}),
            ]
            for label, payload in boundary_violations:
                with self.subTest(boundary_case=label):
                    bad_boundary_file = tmp_path / f"{label}.json"
                    bad_boundary_file.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
                    with self.assertRaises(WorkspaceBoundaryError):
                        resolve_training_config_from_cli(
                            [
                                "--manifest",
                                ".cache/speech-training-test/m.jsonl",
                                "--recipe",
                                bad_boundary_file.relative_to(WORKSPACE_ROOT).as_posix(),
                            ],
                            workspace_root=WORKSPACE_ROOT,
                        )

            with self.assertRaises(WorkspaceBoundaryError):
                resolve_training_config_from_cli(
                    [
                        "--manifest",
                        ".cache/speech-training-test/m.jsonl",
                        "--base-model",
                        "../outside_cli_model",
                    ],
                    workspace_root=WORKSPACE_ROOT,
                )


class EndToEndWhisperTrainingAndCt2ExportTests(unittest.TestCase):
    def setUp(self) -> None:
        if TEST_SCRATCH_ROOT.exists():
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)
        TEST_SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)

    def tearDown(self) -> None:
        if TEST_SCRATCH_ROOT.exists():
            shutil.rmtree(TEST_SCRATCH_ROOT, ignore_errors=True)

    def test_end_to_end_finetune_export_ct2_int8_and_faster_whisper_transcribe(self) -> None:
        self.assertTrue(
            CURATED_MANIFEST_PATH.is_file(),
            "Curated Vietnamese CC0 manifest must exist before running end-to-end speech training test.",
        )
        curated = json.loads(CURATED_MANIFEST_PATH.read_text(encoding="utf-8"))
        by_slug = {item["slug"]: item for item in curated["items"]}

        # Build a 3-way speaker-disjoint JSONL manifest from real Wikimedia Commons CC0 Vietnamese WAVs:
        # - train: ll_vie_jessica_nguyen (`ngoi-sao`, `mat-troi`, `con-cho`, `buoi-sang`)
        # - dev: ll_vie_penn_zero_mssj (`banh`, `xe-dap`)
        # - holdout: ll_vie_zoopermarkt (`bach-tuoc`)
        split_plan = [
            ("ngoi-sao", "train"),
            ("mat-troi", "train"),
            ("con-cho", "train"),
            ("buoi-sang", "train"),
            ("banh", "dev"),
            ("xe-dap", "dev"),
            ("bach-tuoc", "holdout"),
        ]

        jsonl_path = TEST_SCRATCH_ROOT / "vi_cc0_smoke_manifest.jsonl"
        lines: list[str] = []
        for slug, split_name in split_plan:
            entry = by_slug[slug]
            rel_audio = f"apps/web/public{entry['publicPath']}"
            row = {
                "id": f"cc0-{slug}",
                "audioPath": rel_audio,
                "sha256": entry["wavSha256"],
                "transcript": entry["targetText"],
                "speakerId": entry["speakerId"],
                "split": split_name,
                "license": entry["mediaLicense"],
                "isChildSpeech": False,
                "durationSeconds": entry["durationSeconds"],
                "sourceUrl": entry["sourceUrl"],
            }
            lines.append(json.dumps(row, ensure_ascii=False))
        jsonl_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

        validated = validate_manifest_file(jsonl_path, workspace_root=WORKSPACE_ROOT, check_audio_files=True)
        self.assertEqual(validated.counts_by_split, {"train": 4, "dev": 2, "holdout": 1})
        self.assertEqual(validated.licenses_used, ("CC0-1.0",))

        ckpt_rel = ".cache/speech-training-test/hf-whisper-vi-2steps"
        ct2_rel = ".cache/speech-training-test/ct2-whisper-vi-int8"

        has_local_hf_snapshot = _has_local_hf_whisper_snapshot("openai/whisper-tiny")
        if not HAS_TORCH or (not has_local_hf_snapshot and os.environ.get("SPEAKUP_ALLOW_TEST_HF_DOWNLOAD") != "1"):
            self.skipTest(
                "Skipping real-model HF Whisper smoke test: torch/transformers not installed or .cache/hf-models has no local openai/whisper-tiny snapshot."
            )

        train_cfg = WhisperTrainingConfig(
            base_model_name_or_path="openai/whisper-tiny",
            output_dir=ckpt_rel,
            language="vi",
            task="transcribe",
            learning_rate=5e-6,
            batch_size=2,
            max_steps=2,
            freeze_feature_encoder=True,
            seed=42,
            device="cpu",
            allow_model_download=not has_local_hf_snapshot,
        )
        train_result = train_from_manifest_file(
            jsonl_path,
            train_cfg,
            workspace_root=WORKSPACE_ROOT,
        )

        self.assertEqual(train_result.steps_completed, 2)
        self.assertEqual(len(train_result.step_losses), 2)
        self.assertTrue(all(math.isfinite(loss) and loss > 0.0 for loss in train_result.step_losses))
        self.assertIsNotNone(train_result.dev_before)
        self.assertIsNotNone(train_result.dev_after)
        self.assertTrue(train_result.provenance_path.is_file())
        provenance_json = json.loads(train_result.provenance_path.read_text(encoding="utf-8"))
        self.assertIs(provenance_json["childDataUsed"], False)
        self.assertIs(provenance_json["preserveClosingTimestamps"], False)
        self.assertEqual(provenance_json["collatorClass"], "WhisperSeq2SeqCollator")
        self.assertIsNone(provenance_json["cliInvocation"])
        self.assertTrue((train_result.checkpoint_dir / "preprocessor_config.json").is_file())
        self.assertTrue((train_result.checkpoint_dir / "tokenizer.json").is_file())

        banh_wav = WORKSPACE_ROOT / "apps/web/public/audio/curated-vi/banh.wav"
        custom_commit = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678"
        descriptor = export_whisper_to_ct2_pinned(
            train_result.checkpoint_dir,
            WORKSPACE_ROOT / ct2_rel,
            model_alias="whisper-tiny-vi-smoke",
            quantization="int8",
            workspace_root=WORKSPACE_ROOT,
            verify_audio_path=banh_wav,
            language="vi",
            repo_id="speakup-academic/whisper-tiny-vi-smoke-ct2",
            upstream_repo="openai/whisper-tiny",
            commit_revision=custom_commit,
            license_id="MIT",
        )

        self.assertTrue(descriptor.offline_verified)
        self.assertRegex(descriptor.model_bin_sha256, r"^[0-9a-f]{64}$")
        self.assertGreater(descriptor.model_bin_bytes, 1_000_000)
        self.assertIsNotNone(descriptor.sample_transcript)
        self.assertGreater(len(descriptor.sample_transcript or ""), 0)
        self.assertEqual(
            dict(descriptor.local_runtime_env),
            {
                "SPEECH_MODEL": ct2_rel,
                "SPEECH_MODEL_SHA256": descriptor.model_bin_sha256,
                "SPEECH_ALLOW_MODEL_DOWNLOAD": "0",
            },
        )
        template_entry = descriptor.pinned_models_template["whisper-tiny-vi-smoke"]
        self.assertEqual(
            dict(template_entry),
            {
                "repo_id": "speakup-academic/whisper-tiny-vi-smoke-ct2",
                "upstreamRepo": "openai/whisper-tiny",
                "revision": custom_commit,
                "model_bin_sha256": descriptor.model_bin_sha256,
                "license": "MIT",
                "convertedFormat": "ctranslate2-int8",
            },
        )
        exported_manifest = json.loads(
            (WORKSPACE_ROOT / ct2_rel / "pinned_model_manifest.json").read_text(encoding="utf-8")
        )
        self.assertEqual(exported_manifest["local_runtime_env"], dict(descriptor.local_runtime_env))
        self.assertEqual(exported_manifest["pinned_models_template"], {"whisper-tiny-vi-smoke": dict(template_entry)})

        # Default export without commit_revision uses explicit 40-hex placeholder & rejects malformed commit_revision
        default_ct2_rel = ".cache/speech-training-test/ct2-whisper-vi-default-template"
        default_desc = export_whisper_to_ct2_pinned(
            train_result.checkpoint_dir,
            WORKSPACE_ROOT / default_ct2_rel,
            model_alias="whisper-tiny-vi-local",
            quantization="int8",
            workspace_root=WORKSPACE_ROOT,
        )
        self.assertEqual(
            default_desc.pinned_models_template["whisper-tiny-vi-local"]["revision"],
            UNPUBLISHED_REVISION_PLACEHOLDER,
        )
        self.assertRegex(
            default_desc.pinned_models_template["whisper-tiny-vi-local"]["revision"],
            r"^[0-9a-f]{40}$",
        )
        self.assertEqual(
            default_desc.pinned_models_template["whisper-tiny-vi-local"]["convertedFormat"],
            "ctranslate2-int8",
        )
        with self.assertRaises(ValueError):
            export_whisper_to_ct2_pinned(
                train_result.checkpoint_dir,
                WORKSPACE_ROOT / default_ct2_rel,
                commit_revision="not-a-40-hex-sha",
                workspace_root=WORKSPACE_ROOT,
            )

        # Explicitly load with faster_whisper.WhisperModel(..., local_files_only=True) on real Vietnamese WAV
        from faster_whisper import WhisperModel

        ct2_abs = WORKSPACE_ROOT / ct2_rel
        fw_model = WhisperModel(
            str(ct2_abs),
            device="cpu",
            compute_type="int8",
            cpu_threads=2,
            num_workers=1,
            local_files_only=True,
        )
        segments, info = fw_model.transcribe(
            str(banh_wav),
            language="vi",
            task="transcribe",
            beam_size=2,
            temperature=0,
            vad_filter=False,
        )
        fw_transcript = "".join(seg.text for seg in segments).strip()
        self.assertGreater(len(fw_transcript), 0)
        self.assertEqual(fw_transcript, unicodedata.normalize("NFC", fw_transcript))
        self.assertGreater(info.language_probability, 0.5)

        # Also prove compatibility with production `services/speech/engine.py` SpeechEngine + SHA-256 pinning
        speech_service_dir = WORKSPACE_ROOT / "services" / "speech"
        if str(speech_service_dir) not in sys.path:
            sys.path.insert(0, str(speech_service_dir))
        from engine import SpeechEngine  # type: ignore[import-not-found]

        prod_engine = SpeechEngine(
            name=str(ct2_abs),
            device="cpu",
            compute_type="int8",
            language="vi",
            expected_sha256=descriptor.model_bin_sha256,
            allow_download=False,
        )
        prod_response = prod_engine.transcribe(banh_wav.read_bytes())
        self.assertEqual(prod_response["quality"]["code"], "OK")
        self.assertTrue(prod_response["quality"]["speechDetected"])
        self.assertEqual(prod_response["asrOutcome"], "TRANSCRIBED")
        self.assertIsNone(prod_response["recognitionConfidence"])
        self.assertEqual(prod_engine.model_bin_sha256, descriptor.model_bin_sha256)
        self.assertEqual(prod_response["provenance"]["revision"], descriptor.revision)

    def test_provenance_records_child_data_used_true_when_irb_approved_sample_present(self) -> None:
        # Verify `training_provenance.json` sets `childDataUsed: True` (not hardcoded False)
        # when an IRB + guardian-training-consent approved record has `isChildSpeech=True`.
        has_local_hf_snapshot = HAS_TORCH and _has_local_hf_whisper_snapshot("openai/whisper-tiny")
        irb_firewall = EthicalTrainingFirewall(allow_irb_approved_child_speech=True)
        child_ckpt_rel = ".cache/speech-training-test/hf-irb-flag-check"
        ctx = (
            contextlib.nullcontext()
            if has_local_hf_snapshot
            else patch(
                "scripts.speech_training.train_vietnamese_whisper._load_whisper_artifacts",
                return_value=(_HermeticFakeWhisperProcessor(), _HermeticTinyWhisperModel()),
            )
        )
        with ctx:
            result = train_from_records(
                [
                    _sample_record(
                        sample_id="irb-child-sim-1",
                        audio_path="apps/web/public/audio/curated-vi/ngoi-sao.wav",
                        transcript="ngôi sao",
                        speaker_id="irb_approved_spk_01",
                        split="train",
                        license_id="CC0-1.0",
                        is_child_speech=True,
                        extra={
                            "irbApprovalRef": "IRB-2026-VN-09",
                            "guardianTrainingConsentRef": "CONSENT-TRAIN-EPOCH-3",
                        },
                    )
                ],
                WhisperTrainingConfig(
                    base_model_name_or_path="openai/whisper-tiny",
                    output_dir=child_ckpt_rel,
                    max_steps=1,
                    batch_size=1,
                    freeze_full_encoder=True,
                    allow_model_download=False,
                ),
                workspace_root=WORKSPACE_ROOT,
                firewall=irb_firewall,
            )
        prov = json.loads(result.provenance_path.read_text(encoding="utf-8"))
        self.assertIs(prov["childDataUsed"], True)
        self.assertIs(prov["preserveClosingTimestamps"], False)
        self.assertEqual(prov["collatorClass"], "WhisperSeq2SeqCollator")
        self.assertIsNone(prov["cliInvocation"])


class V13SpeechTrainingHardeningTests(unittest.TestCase):
    """Regression tests for `BE-STD-06`, `BE-STD-10`, and `BE-STD-11`."""

    def test_lazy_import_text_norm_does_not_load_torch_or_train_module(self) -> None:
        # [BE-STD-06] Verify PEP 562 __getattr__ in scripts/speech_training/__init__.py
        # allows importing scripts.speech_training.text_norm in a fresh subprocess with torch blocked.
        import subprocess

        code = (
            "import builtins, sys; "
            "_orig_import = builtins.__import__; "
            "builtins.__import__ = lambda name, *a, **kw: (_ for _ in ()).throw(ModuleNotFoundError(name)) if name == 'torch' or name.startswith('torch.') else _orig_import(name, *a, **kw); "
            "import scripts.speech_training.text_norm as tn; "
            "import scripts.speech_training as st; "
            "assert tn.normalize_vi_keep_tones('Con\ufeff Mèo!') == 'con mèo'; "
            "assert st.check_transcript_invariants('quả cam') == 'quả cam'; "
            "assert 'scripts.speech_training.train_vietnamese_whisper' not in sys.modules"
        )
        proc = subprocess.run(
            [sys.executable, "-c", code],
            cwd=str(WORKSPACE_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=f"Subprocess failed: {proc.stderr}")

        req_train_path = WORKSPACE_ROOT / "scripts" / "speech_training" / "requirements-train.txt"
        self.assertTrue(req_train_path.is_file(), "requirements-train.txt must exist")
        req_text = req_train_path.read_text(encoding="utf-8")
        self.assertIn("torch==", req_text)
        self.assertIn("transformers==", req_text)
        self.assertIn("-r ../../services/speech/requirements.txt", req_text)

    def test_protected_output_dir_blocks_venv_and_top_level_repo_dirs(self) -> None:
        # [BE-STD-11] --output-dir cannot resolve to REPO_ROOT or protected top-level dirs including .venv
        for protected_target in (
            ".",
            ".venv",
            ".venv/checkpoints",
            ".git/hooks",
            "apps/api/out",
            "packages/contracts/out",
            "services/speech/out",
            "docs/out",
            "scripts/out",
        ):
            with self.assertRaises(WorkspaceBoundaryError) as ctx:
                resolve_training_config_from_cli(
                    ["--output-dir", protected_target],
                    workspace_root=WORKSPACE_ROOT,
                )
            self.assertEqual(ctx.exception.code, "CHECKPOINT_OUTPUT_DIR_PROTECTED_PATH")

    def test_allow_network_download_cli_flag_and_export_whisper_to_ct2_forwarding(self) -> None:
        # [BE-STD-10] Verify --no-allow-network-download sets allow_model_download=False
        # and export_whisper_to_ct2 enforces allow_model_download=False when local checkpoint is missing.
        from scripts.speech_training.train_vietnamese_whisper import export_whisper_to_ct2

        cfg, cli_inv = resolve_training_config_from_cli(
            [
                "--output-dir",
                ".cache/speech-training-test/v13-cli-check",
                "--no-allow-network-download",
                "--export-ct2-dir",
                ".cache/speech-training-test/v13-ct2-check",
            ],
            workspace_root=WORKSPACE_ROOT,
        )
        self.assertFalse(cfg.allow_model_download)
        self.assertFalse(cli_inv["allowModelDownload"])
        self.assertEqual(cli_inv["exportCt2Dir"], ".cache/speech-training-test/v13-ct2-check")

        with self.assertRaises(FileNotFoundError):
            export_whisper_to_ct2(
                Path(".cache/speech-training-test/nonexistent-ckpt"),
                Path(".cache/speech-training-test/v13-ct2-out"),
                allow_model_download=False,
                workspace_root=WORKSPACE_ROOT,
            )

    def test_v27_ensure_tokenizer_json_handles_existing_and_slow_bpe_checkpoints(self) -> None:
        from scripts.speech_training.export_ct2_pinned import _ensure_tokenizer_json

        with tempfile.TemporaryDirectory() as tmp_dir:
            ckpt = Path(tmp_dir)
            # 1. Missing both tokenizer.json and vocab.json+merges.txt raises FileNotFoundError
            with self.assertRaises(FileNotFoundError):
                _ensure_tokenizer_json(ckpt)

            # 2. Slow BPE checkpoint (vocab.json + merges.txt) synthesizes tokenizer.json offline
            (ckpt / "vocab.json").write_text("{}", encoding="utf-8")
            (ckpt / "merges.txt").write_text("#version: 0.2\n", encoding="utf-8")

            class FakeFastTok:
                def save_pretrained(self, dst: str) -> None:
                    (Path(dst) / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")

            fake_transformers = SimpleNamespace(
                AutoTokenizer=SimpleNamespace(
                    from_pretrained=lambda path, use_fast=True, local_files_only=True: FakeFastTok()
                )
            )
            with patch.dict(sys.modules, {"transformers": fake_transformers}):
                resolved = _ensure_tokenizer_json(ckpt)
                self.assertEqual(resolved, ckpt / "tokenizer.json")
                self.assertTrue(resolved.is_file())

            # 3. Subsequent call returns existing non-empty tokenizer.json directly without importing transformers
            self.assertEqual(_ensure_tokenizer_json(ckpt), ckpt / "tokenizer.json")

    def test_v27_export_ct2_pinned_bridges_dtype_to_torch_dtype_for_transformers_446(self) -> None:
        # Verify ctranslate2>=4.8 `dtype=` keyword falls back cleanly to `torch_dtype=` on transformers<=4.46
        src_text = (WORKSPACE_ROOT / "scripts" / "speech_training" / "export_ct2_pinned.py").read_text(encoding="utf-8")
        self.assertIn("_CompatTransformersConverter", src_text)
        self.assertIn('compat_kwargs["torch_dtype"] = compat_kwargs.pop("dtype")', src_text)

    def test_v27_r1_firewall_scans_target_text_and_export_ct2_blocks_protected_dirs(self) -> None:
        from scripts.speech_training.export_ct2_pinned import export_whisper_to_ct2_pinned

        # [P1-01] targetText containing %, fullwidth ％, or clinical/shaming terms must be blocked by EthicalTrainingFirewall
        for bad_target in (
            "bé đạt 95% điểm phát âm sai và chẩn đoán rối loạn",
            "độ chính xác 98％ phát âm chuẩn",
            "liệu trình trị liệu khi con ph\u0251\u0301t âm sai",
        ):
            rec = _sample_record(sample_id="fw-target-1", speaker_id="spk_fw_1", split="train")
            rec.pop("transcript", None)
            rec["targetText"] = bad_target
            with self.assertRaises(EthicalFirewallViolationError, msg=bad_target):
                validate_training_records([rec], workspace_root=WORKSPACE_ROOT, check_audio_files=False)

        # [P1-03] export_whisper_to_ct2_pinned must reject protected repo top-level directories before converter.convert(force=True)
        for protected_out in (".", "services/speech", "apps/api", "docs", ".venv", "artifacts", ".local"):
            with self.assertRaises(WorkspaceBoundaryError) as ctx:
                export_whisper_to_ct2_pinned(
                    Path(".cache/speech-training/nonexistent"),
                    Path(protected_out),
                    workspace_root=WORKSPACE_ROOT,
                )
            self.assertEqual(ctx.exception.code, "CHECKPOINT_OUTPUT_DIR_PROTECTED_PATH")

        # [R2-P2-03] Block .cache root, .cache/models, .cache/hf-models, and overlapping checkpoint_dir
        for cache_protected in (".cache", ".cache/models", ".cache/models/sub", ".cache/hf-models"):
            with self.assertRaises(WorkspaceBoundaryError) as ctx_cache:
                export_whisper_to_ct2_pinned(
                    Path(".cache/speech-training/nonexistent"),
                    Path(cache_protected),
                    workspace_root=WORKSPACE_ROOT,
                )
            self.assertEqual(ctx_cache.exception.code, "CHECKPOINT_OUTPUT_DIR_PROTECTED_CACHE")

        with self.assertRaises(WorkspaceBoundaryError) as ctx_overlap:
            export_whisper_to_ct2_pinned(
                Path(".cache/speech-training/same_dir"),
                Path(".cache/speech-training/same_dir"),
                workspace_root=WORKSPACE_ROOT,
            )
        self.assertEqual(ctx_overlap.exception.code, "CHECKPOINT_OUTPUT_OVERLAPS_SOURCE")

        # [R2-P1-03 & R2-P2-02] EthicalTrainingFirewall blocks Unicode en-dash clinical/score terms AND child/guardian PII in text values
        for bad_r2_val in (
            "bảng chấm\u2013điểm phát âm",
            "bé Minh sinh ngày 12/05/2021 liên hệ parent@gmail.com",
            "Hồ sơ bé Nam 090\u2011123\u20114567",
        ):
            rec_r2 = _sample_record(sample_id="fw-r2-1", speaker_id="spk_fw_r2", split="train", extra={"notes": bad_r2_val})
            with self.assertRaises(EthicalFirewallViolationError, msg=bad_r2_val):
                validate_training_records([rec_r2], workspace_root=WORKSPACE_ROOT, check_audio_files=False)


if __name__ == "__main__":
    unittest.main(verbosity=2)
