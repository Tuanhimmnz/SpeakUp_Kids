"""Fake-provider tests for the speech pipeline policy (no model weights loaded).

Evidence class: unit / fake-provider. These tests prove policy wiring only; they do not prove
real-model accuracy or latency (see scripts/speech_negative_smoke.py for real-model smoke).
"""

import contextlib
import hashlib
import inspect
import io
import json
import os
import re
import tempfile
import unicodedata
import unittest
from unittest.mock import patch
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import sys

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from audio import InvalidAudioError, decode_audio
from engine import (
    CHILD_F0_THRESHOLD_HZ,
    CHILD_TARGET_F0_HZ,
    DEFAULT_SPEECH_MODEL,
    HALLUCINATION_PHRASES,
    PINNED_MODELS,
    ModelBusyError,
    ModelUnavailableError,
    SpeechConfigError,
    SpeechEngine,
    SpeechPipeline,
    SpeechPolicy,
    apply_input_gain,
    estimate_voiced_f0_hz_fast,
    normalize_high_pitch_child_audio,
    resolve_model_path,
    validate_contrast_candidates,
    verify_local_ready,
    verify_model_artifacts,
)

ROOT = Path(__file__).resolve().parents[2]
TMP_TEST_MODELS_ROOT = ROOT / ".cache" / "tmp-test-models"
RATE = 16000


@contextlib.contextmanager
def isolated_download_root(prefix: str = "pipeline-test-cache-"):
    TMP_TEST_MODELS_ROOT.mkdir(parents=True, exist_ok=True)
    isolated_env = {
        key: value
        for key, value in os.environ.items()
        if key
        not in {
            "HF_HOME",
            "HF_HUB_CACHE",
            "HUGGINGFACE_HUB_CACHE",
            "HF_XET_CACHE",
            "SPEECH_MODEL",
            "SPEECH_CACHE",
            "SPEECH_MODEL_SHA256",
            "SPEECH_MODEL_REVISION",
            "SPEECH_ALLOW_MODEL_DOWNLOAD",
        }
    }
    try:
        with tempfile.TemporaryDirectory(dir=TMP_TEST_MODELS_ROOT, prefix=prefix) as temp_dir:
            download_root = Path(temp_dir) / "download_root"
            download_root.mkdir(parents=True, exist_ok=True)
            with patch.dict("os.environ", isolated_env, clear=True):
                yield download_root
    finally:
        try:
            TMP_TEST_MODELS_ROOT.rmdir()
        except OSError:
            pass


def create_synthetic_ct2_snapshot(
    download_root: Path,
    model_key: str = "tiny",
    *,
    revision: str | None = None,
    vocab_filename: str = "vocabulary.txt",
    weights_payload: bytes | None = None,
) -> tuple[Path, str]:
    spec = PINNED_MODELS[model_key]
    effective_rev = revision if revision is not None else spec["revision"]
    payload = weights_payload if weights_payload is not None else f"synthetic-ct2-{model_key}-weights".encode("utf-8")
    repo_folder = Path(download_root) / ("models--" + spec["repo_id"].replace("/", "--"))
    refs_dir = repo_folder / "refs"
    snapshot_dir = repo_folder / "snapshots" / effective_rev
    refs_dir.mkdir(parents=True, exist_ok=True)
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    (refs_dir / "main").write_text(effective_rev, encoding="utf-8")
    (snapshot_dir / "model.bin").write_bytes(payload)
    (snapshot_dir / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
    (snapshot_dir / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
    vocab_text = '{"a": 0}' if vocab_filename.endswith(".json") else "con\nmèo\n"
    (snapshot_dir / vocab_filename).write_text(vocab_text, encoding="utf-8")
    actual_sha256 = hashlib.sha256(payload).hexdigest()
    return snapshot_dir, actual_sha256


def wav_bytes(samples, rate=RATE):
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(rate)
        writer.writeframes(np.asarray(samples).astype("<i2").tobytes())
    return output.getvalue()


def tone(seconds=1.0, amplitude=4000, frequency=440):
    count = int(seconds * RATE)
    return np.sin(np.arange(count) * 2 * np.pi * frequency / RATE) * amplitude


def segment(text, start=0.0, end=0.5):
    return SimpleNamespace(text=text, start=start, end=end, avg_logprob=-0.3, no_speech_prob=0.1)


class FakeAsr:
    def __init__(self, *outputs):
        self.outputs = list(outputs) or [[]]
        self.calls = []

    def __call__(self, samples, **kwargs):
        self.calls.append({"samples": samples, **kwargs})
        output = self.outputs[min(len(self.calls) - 1, len(self.outputs) - 1)]
        return [segment(text) for text in output], 1.0


class FakeVad:
    def __init__(self, regions):
        self.regions = regions
        self.calls = []

    def __call__(self, samples, parameters):
        self.calls.append({"samples": samples, "parameters": parameters})
        return self.regions


SPEECH = [{"start": 1600, "end": 9600}]
PROVENANCE = {"provider": "fake-unit-test", "model": "fake", "revision": "test-only", "engine": "fake/0"}


def pipeline(asr, vad, policy=None, clock=None):
    kwargs = {"clock": clock} if clock else {}
    return SpeechPipeline(asr=asr, vad=vad, policy=policy or SpeechPolicy(), provenance=PROVENANCE, **kwargs)


class SpeechGateTests(unittest.TestCase):
    def test_no_vad_speech_never_reaches_asr_even_if_decoder_would_hallucinate(self):
        for name, samples in {
            "fan-like noise": np.random.default_rng(1).normal(0, 2500, RATE * 2),
            "pure tone": tone(2.0),
            "clicks": np.where(np.arange(RATE * 2) % 4000 < 20, 20000, 0),
        }.items():
            asr = FakeAsr([HALLUCINATION_PHRASES[4]], ["con mèo"])
            result = pipeline(asr, FakeVad([])).transcribe(wav_bytes(samples))
            self.assertEqual(result["rawSignals"]["rawQualityCode"], "OK", name)
            self.assertEqual(result["quality"]["code"], "NO_SPEECH", name)
            self.assertFalse(result["quality"]["speechDetected"], name)
            self.assertIsNone(result["transcript"], name)
            self.assertEqual(asr.calls, [], name)

    def test_speech_detected_comes_from_vad_not_transcript(self):
        asr = FakeAsr(["con mèo"])
        result = pipeline(asr, FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertTrue(result["quality"]["speechDetected"])
        self.assertEqual(result["quality"]["code"], "OK")
        self.assertEqual(result["transcript"], "con mèo")
        self.assertEqual(result["rawSignals"]["speechActivity"]["regions"], 1)
        self.assertEqual(result["rawSignals"]["decodePasses"], 1)

    def test_vad_speech_with_empty_asr_keeps_transcript_null_and_does_not_fake_text(self):
        asr = FakeAsr([""])
        result = pipeline(asr, FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertTrue(result["quality"]["speechDetected"])
        self.assertIsNone(result["transcript"])
        self.assertEqual(result["rawSignals"]["asrOutcome"], "EMPTY_TRANSCRIPT")
        self.assertEqual(len(asr.calls), 1, "VAD-off fallback must be off by default")

    def test_known_hallucination_is_dropped_but_not_the_only_gate(self):
        asr = FakeAsr(["Cảm ơn các bạn đã xem"])
        result = pipeline(asr, FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertIsNone(result["transcript"])
        self.assertTrue(result["rawSignals"]["hallucinationFiltered"])
        self.assertEqual(result["rawSignals"]["segments"], [])


class RawQualityTests(unittest.TestCase):
    def test_too_quiet_is_never_upgraded_by_asr_text(self):
        quiet = np.ones(RATE) * 33
        payload = wav_bytes(quiet)
        raw = decode_audio(payload)
        asr = FakeAsr(["con mèo"])
        result = pipeline(asr, FakeVad(SPEECH)).transcribe(payload)
        self.assertEqual(result["quality"]["code"], "TOO_QUIET")
        self.assertFalse(result["quality"]["speechDetected"])
        self.assertIsNone(result["transcript"])
        self.assertEqual(asr.calls, [])
        self.assertEqual(result["quality"]["rms"], raw.rms)
        self.assertEqual(result["quality"]["clippingRatio"], raw.clipping_ratio)

    def test_clipped_is_reported_from_raw_samples(self):
        asr = FakeAsr(["con mèo"])
        result = pipeline(asr, FakeVad(SPEECH)).transcribe(wav_bytes(np.full(RATE, 32767)))
        self.assertEqual(result["quality"]["code"], "CLIPPED")
        self.assertIsNone(result["transcript"])
        self.assertEqual(asr.calls, [])

    def test_peak_limited_gain_never_creates_clipping_and_keeps_raw_metrics(self):
        quiet_speechlike = tone(1.0, amplitude=200)
        quiet_speechlike[:50] = 30000  # one loud transient caps the gain
        audio = decode_audio(wav_bytes(quiet_speechlike))
        boosted, gain = apply_input_gain(audio, SpeechPolicy())
        self.assertLessEqual(float(np.max(np.abs(boosted))), 0.98 + 1e-6)
        self.assertGreaterEqual(gain, 1.0)
        self.assertLessEqual(gain, 12.0)
        self.assertEqual(decode_audio(wav_bytes(quiet_speechlike)).rms, audio.rms)

        plain = decode_audio(wav_bytes(tone(1.0, amplitude=300)))
        boosted, gain = apply_input_gain(plain, SpeechPolicy())
        self.assertAlmostEqual(gain, 12.0, places=4)
        self.assertLessEqual(float(np.max(np.abs(boosted))), 0.98)
        unchanged, off_gain = apply_input_gain(plain, SpeechPolicy(gain_mode="off"))
        self.assertEqual(off_gain, 1.0)
        self.assertIs(unchanged, plain.samples)

    def test_duration_boundaries(self):
        expectations = {0.39: "TOO_SHORT", 0.40: "OK", 15.00: "OK", 15.01: "TOO_LONG"}
        for seconds, expected in expectations.items():
            samples = np.ones(int(round(seconds * RATE))) * 2000
            self.assertEqual(decode_audio(wav_bytes(samples)).code, expected, seconds)

    def test_malformed_and_spoofed_payloads_are_invalid_audio(self):
        valid = wav_bytes(tone())
        for payload in (b"RIFF\x00\x00\x00\x00WAVEfmt ", valid[:40], b"OggS" + b"\x00" * 100, b"\x1aE\xdf\xa3garbage-webm"):
            with self.assertRaises(InvalidAudioError):
                decode_audio(payload)
        with self.assertRaises(ValueError):
            decode_audio(b"not audio although the client called it audio/wav")


class FallbackTests(unittest.TestCase):
    def test_fallback_is_opt_in_and_runs_at_most_once_without_vad(self):
        asr = FakeAsr([""], ["con mèo"], ["should never be used"])
        result = pipeline(asr, FakeVad(SPEECH), SpeechPolicy(vad_off_fallback=True)).transcribe(wav_bytes(tone()))
        self.assertEqual(len(asr.calls), 2)
        self.assertFalse(asr.calls[0]["vad_filter"])
        self.assertIsNone(asr.calls[0]["vad_parameters"])
        self.assertFalse(asr.calls[1]["vad_filter"])
        self.assertIsNone(asr.calls[1]["vad_parameters"])
        self.assertEqual(result["transcript"], "con mèo")
        self.assertTrue(result["rawSignals"]["fallbackUsed"])
        self.assertEqual(result["rawSignals"]["decodePasses"], 2)

    def test_fallback_skipped_for_long_audio(self):
        asr = FakeAsr([""], ["x"])
        pipeline(asr, FakeVad(SPEECH), SpeechPolicy(vad_off_fallback=True)).transcribe(wav_bytes(tone(7.0)))
        self.assertEqual(len(asr.calls), 1)

    def test_fallback_skipped_when_deadline_budget_is_spent(self):
        ticks = iter(np.arange(0, 1000, 5.0))  # every clock read advances 5 s
        asr = FakeAsr([""], ["x"])
        pipeline(asr, FakeVad(SPEECH), SpeechPolicy(vad_off_fallback=True, fallback_budget_ms=1000), clock=lambda: float(next(ticks))).transcribe(wav_bytes(tone()))
        self.assertEqual(len(asr.calls), 1)


class BoundaryTests(unittest.TestCase):
    def test_asr_adapter_never_receives_target_or_prompt(self):
        asr = FakeAsr(["con mèo"])
        pipeline(asr, FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertEqual(set(asr.calls[0]) - {"samples"}, {"language", "beam_size", "vad_filter", "vad_parameters"})
        self.assertEqual(asr.calls[0]["language"], "vi")
        parameters = set(inspect.signature(SpeechPipeline.transcribe).parameters)
        self.assertEqual(parameters, {"self", "payload"})

    def test_faster_whisper_adapter_pins_no_prompt_no_hotwords_no_context(self):
        captured = {}

        class FakeModel:
            def transcribe(self, samples, **kwargs):
                captured.update(kwargs)
                return iter([segment("a")]), SimpleNamespace(language_probability=1.0)

        engine = object.__new__(SpeechEngine)
        engine.model = FakeModel()
        engine._faster_whisper_asr(np.zeros(RATE, dtype=np.float32), language="vi", beam_size=5, vad_filter=True, vad_parameters={"threshold": 0.5})
        self.assertIsNone(captured["initial_prompt"])
        self.assertIsNone(captured["hotwords"])
        self.assertIsNone(captured["prefix"])
        self.assertFalse(captured["condition_on_previous_text"])
        self.assertEqual(captured["task"], "transcribe")
        self.assertEqual(captured["language"], "vi")
        self.assertEqual(captured["max_initial_timestamp"], 0.2)
        self.assertAlmostEqual(captured["repetition_penalty"], 1.12)
        self.assertEqual(captured["no_repeat_ngram_size"], 3)
        self.assertTrue(captured["suppress_blank"])

        # Strict legacy stub model that does not accept extra V31 decoder kwargs still works cleanly
        strict_captured = {}

        class StrictFakeModel:
            def transcribe(
                self,
                samples,
                *,
                language,
                task,
                beam_size,
                temperature,
                initial_prompt,
                prefix,
                hotwords,
                condition_on_previous_text,
                vad_filter,
            ):
                strict_captured["language"] = language
                strict_captured["vad_filter"] = vad_filter
                return iter([segment("lễ phép")]), SimpleNamespace(language_probability=0.99)

        strict_engine = object.__new__(SpeechEngine)
        strict_engine.model = StrictFakeModel()
        segs, lang_p = strict_engine._faster_whisper_asr(
            np.zeros(RATE, dtype=np.float32),
            language="vi",
            beam_size=5,
            vad_filter=False,
            vad_parameters=None,
        )
        self.assertEqual(segs[0].text, "lễ phép")
        self.assertAlmostEqual(lang_p, 0.99)
        self.assertFalse(strict_captured["vad_filter"])

    def test_v31_single_vad_asymmetric_pad_and_short_clip_200ms_zero_context_pad(self):
        # 1. Short clip (2.0s <= 4.0s): voiced [8000..16000] expands asymmetrically [-5760, +4160] -> [2240..20160]
        #    (17920 samples) + symmetric 200ms (3200 + 3200 = 6400 samples) zero pad = 24320 samples, vad_filter=False
        asr_short = FakeAsr(["lễ phép"])
        vad_short = FakeVad([{"start": 8000, "end": 16000}])
        res_short = pipeline(asr_short, vad_short).transcribe(wav_bytes(tone(2.0)))
        self.assertEqual(res_short["transcript"], "lễ phép")
        self.assertEqual(len(vad_short.calls), 1)
        self.assertEqual(len(asr_short.calls), 1)
        self.assertFalse(asr_short.calls[0]["vad_filter"])
        self.assertIsNone(asr_short.calls[0]["vad_parameters"])
        passed_short = asr_short.calls[0]["samples"]
        self.assertEqual(passed_short.shape[0], (20160 - 2240) + 6400)
        self.assertTrue(np.all(passed_short[:3200] == 0.0))
        self.assertTrue(np.all(passed_short[-3200:] == 0.0))
        self.assertGreater(float(np.max(np.abs(passed_short[3200:-3200]))), 0.0)

        # 2. Long clip (5.0s > 4.0s): overlapping expanded regions merge, NO 200ms zero-context pad added
        asr_long = FakeAsr(["cả nhà cùng ăn tối"])
        vad_long = FakeVad([{"start": 16000, "end": 24000}, {"start": 30000, "end": 40000}])
        res_long = pipeline(asr_long, vad_long).transcribe(wav_bytes(tone(5.0)))
        self.assertEqual(res_long["transcript"], "cả nhà cùng ăn tối")
        self.assertFalse(asr_long.calls[0]["vad_filter"])
        # Region 1 expands to [10240..28160], Region 2 expands to [24240..44160] -> merges to [10240..44160] = 33920 samples
        self.assertEqual(asr_long.calls[0]["samples"].shape[0], 44160 - 10240)

    def test_response_shape_keeps_confidence_null_and_prompt_unused(self):
        result = pipeline(FakeAsr(["con mèo"]), FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertIsNone(result["recognitionConfidence"])
        self.assertIsNone(result["confidenceKind"])
        self.assertFalse(result["provenance"]["promptUsed"])
        self.assertIn(";cfg=", result["provenance"]["preprocessingVersion"])
        self.assertEqual(result["schemaVersion"], 1)
        serialized = repr(result["rawSignals"])
        self.assertNotIn("con mèo", serialized, "rawSignals must not duplicate transcript text")

    def test_busy_engine_rejects_instead_of_queueing_inside_python(self):
        engine = pipeline(FakeAsr(["a"]), FakeVad(SPEECH))
        engine.lock.acquire()
        try:
            with self.assertRaises(ModelBusyError):
                engine.transcribe(wav_bytes(tone()))
        finally:
            engine.lock.release()


class PolicyTests(unittest.TestCase):
    def test_env_policy_is_allowlisted(self):
        self.assertEqual(SpeechPolicy.from_env({}), SpeechPolicy())
        self.assertTrue(SpeechPolicy.from_env({"SPEECH_VAD_OFF_FALLBACK": "1"}).vad_off_fallback)
        for bad in (
            {"SPEECH_VAD_OFF_FALLBACK": "true"},
            {"SPEECH_GAIN_MODE": "unbounded"},
            {"SPEECH_GAIN_MAX": "40"},
            {"SPEECH_VAD_THRESHOLD": "0.01"},
            {"SPEECH_BEAM_SIZE": "abc"},
        ):
            with self.assertRaises(SpeechConfigError, msg=str(bad)):
                SpeechPolicy.from_env(bad)

    def test_fingerprint_changes_with_policy(self):
        base = pipeline(FakeAsr(), FakeVad([]))
        changed = pipeline(FakeAsr(), FakeVad([]), SpeechPolicy(gain_mode="off"))
        self.assertNotEqual(base.config_fingerprint, changed.config_fingerprint)
        self.assertIn("gain=off", changed.preprocessing_version)

    def test_fingerprint_follows_runtime_language(self):
        engine = pipeline(FakeAsr(["a"]), FakeVad(SPEECH))
        before = engine.preprocessing_version
        engine.language = "en"
        result = engine.transcribe(wav_bytes(tone()))
        self.assertNotEqual(before, engine.preprocessing_version)
        self.assertEqual(result["provenance"]["preprocessingVersion"], engine.preprocessing_version)
        self.assertEqual(result["provenance"]["language"], "en")


class AsrOutcomeAndSpeechSummaryTests(unittest.TestCase):
    def test_all_five_asr_outcomes_and_typed_quality_speech_summary(self):
        # 1. SKIPPED_QUALITY (raw quality != OK: TOO_SHORT, TOO_QUIET, CLIPPED, NO_SPEECH silence, TOO_LONG)
        for name, samples in {
            "too_short": np.ones(int(0.25 * RATE)) * 2000,
            "too_quiet": np.ones(RATE) * 33,
            "clipped": np.full(RATE, 32767),
            "digital_silence": np.zeros(RATE),
            "too_long": np.ones(int(15.05 * RATE)) * 2000,
        }.items():
            res = pipeline(FakeAsr(["con mèo"]), FakeVad(SPEECH)).transcribe(wav_bytes(samples))
            self.assertEqual(res["asrOutcome"], "SKIPPED_QUALITY", name)
            self.assertEqual(
                res["quality"]["speech"],
                {"detector": "silero-vad", "regions": 0, "paddedSpeechSeconds": 0.0},
                name,
            )
            self.assertIsNone(res["transcript"], name)

        # 2. SKIPPED_NO_SPEECH (raw quality OK, VAD finds 0 regions)
        no_speech = pipeline(FakeAsr(["con mèo"]), FakeVad([])).transcribe(wav_bytes(tone()))
        self.assertEqual(no_speech["asrOutcome"], "SKIPPED_NO_SPEECH")
        self.assertEqual(no_speech["quality"]["code"], "NO_SPEECH")
        self.assertFalse(no_speech["quality"]["speechDetected"])
        self.assertEqual(
            no_speech["quality"]["speech"],
            {"detector": "silero-vad", "regions": 0, "paddedSpeechSeconds": 0.0},
        )
        self.assertEqual(no_speech["rawSignals"]["speechActivity"], no_speech["quality"]["speech"])

        # 3. TRANSCRIBED (speech detected + valid non-hallucination transcript)
        transcribed = pipeline(FakeAsr(["con mèo"]), FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertEqual(transcribed["asrOutcome"], "TRANSCRIBED")
        self.assertEqual(transcribed["transcript"], "con mèo")
        self.assertEqual(
            transcribed["quality"]["speech"],
            {"detector": "silero-vad", "regions": 1, "paddedSpeechSeconds": 0.5},
        )
        self.assertEqual(transcribed["rawSignals"]["speechActivity"], transcribed["quality"]["speech"])
        self.assertNotIn("asrOutcome", transcribed["rawSignals"])

        # 4. FILTERED (speech detected + decoder produced known hallucination)
        filtered = pipeline(FakeAsr(["Hãy subscribe kênh"]), FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertEqual(filtered["asrOutcome"], "FILTERED")
        self.assertIsNone(filtered["transcript"])
        self.assertTrue(filtered["rawSignals"]["hallucinationFiltered"])
        self.assertEqual(filtered["rawSignals"]["asrOutcome"], "EMPTY_TRANSCRIPT")
        self.assertEqual(
            filtered["quality"]["speech"],
            {"detector": "silero-vad", "regions": 1, "paddedSpeechSeconds": 0.5},
        )

        # 5. EMPTY (speech detected + decoder returned empty text)
        empty = pipeline(FakeAsr([""]), FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        self.assertEqual(empty["asrOutcome"], "EMPTY")
        self.assertIsNone(empty["transcript"])
        self.assertEqual(empty["rawSignals"]["asrOutcome"], "EMPTY_TRANSCRIPT")
        self.assertEqual(
            empty["quality"]["speech"],
            {"detector": "silero-vad", "regions": 1, "paddedSpeechSeconds": 0.5},
        )

    def test_transcript_truncates_by_utf16_code_units_within_2000_budget(self):
        astral_repeat = "\U0001f3b5" * 1500  # 1500 codepoints == 3000 UTF-16 code units
        res = pipeline(FakeAsr([astral_repeat]), FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        transcript = res["transcript"]
        self.assertIsNotNone(transcript)
        utf16_units = sum(2 if ord(c) > 0xFFFF else 1 for c in transcript)
        self.assertLessEqual(utf16_units, 2000)
        self.assertEqual(utf16_units, 2000)
        self.assertEqual(len(transcript), 1000)
        self.assertEqual(res["asrOutcome"], "TRANSCRIBED")

        # Odd UTF-16 boundary: 1 ASCII char + 1000 astral chars -> stops at 1 + 999*2 == 1999 units
        mixed = "a" + ("\U0001f3b5" * 1000)
        mixed_res = pipeline(FakeAsr([mixed]), FakeVad(SPEECH)).transcribe(wav_bytes(tone()))
        mixed_units = sum(2 if ord(c) > 0xFFFF else 1 for c in mixed_res["transcript"])
        self.assertEqual(mixed_units, 1999)

    def test_non_finite_segment_probabilities_and_negative_clock_stay_json_safe(self):
        def degenerate_asr(samples, **kwargs):
            bad_seg = SimpleNamespace(
                text="con mèo",
                start=0.0,
                end=0.5,
                avg_logprob=float("-inf"),
                no_speech_prob=float("nan"),
            )
            return [bad_seg], float("inf")

        backward_ticks = iter([10.0, 9.8, 9.7, 9.6, 9.5, 9.4, 9.3, 9.2])
        res = pipeline(degenerate_asr, FakeVad(SPEECH), clock=lambda: float(next(backward_ticks))).transcribe(wav_bytes(tone()))
        self.assertEqual(res["latencyMs"], 0.0)
        self.assertIsNone(res["rawSignals"]["languageProbability"])
        self.assertIsNone(res["rawSignals"]["segments"][0]["averageLogProbability"])
        self.assertIsNone(res["rawSignals"]["segments"][0]["noSpeechProbability"])
        # Must serialize cleanly under strict RFC 8259 JSON (Starlette JSONResponse uses allow_nan=False)
        strict_json = json.dumps(res, allow_nan=False)
        self.assertIn('"asrOutcome": "TRANSCRIBED"', strict_json)


class ModelLoadingTests(unittest.TestCase):
    def test_unpinned_model_without_checksum_is_refused(self):
        with isolated_download_root("speech-unpinned-") as download_root:
            with self.assertRaises(ModelUnavailableError) as raised:
                SpeechEngine(name="large-v3", cache=str(download_root), allow_download=False)
            self.assertEqual(raised.exception.code, "MODEL_NOT_PINNED")

    def test_hermetic_isolated_download_root_resolves_snapshot_without_shared_model_cache(self):
        with isolated_download_root("speech-hermetic-root-") as download_root:
            self.assertNotEqual(download_root.resolve(), (ROOT / ".cache" / "models").resolve())
            self.assertEqual(list(download_root.iterdir()), [])

            # Empty download_root never falls back to .cache/models
            with self.assertRaises(ModelUnavailableError) as empty_err:
                resolve_model_path(
                    "tiny",
                    str(download_root),
                    PINNED_MODELS["tiny"]["revision"],
                    allow_download=False,
                )
            self.assertEqual(empty_err.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")

            snapshot_dir, actual_sha256 = create_synthetic_ct2_snapshot(download_root, "tiny")
            resolved = Path(
                resolve_model_path(
                    "tiny",
                    str(download_root),
                    PINNED_MODELS["tiny"]["revision"],
                    allow_download=False,
                    expected_sha256=actual_sha256,
                )
            ).resolve()
            self.assertEqual(resolved, snapshot_dir.resolve())
            self.assertTrue(resolved.is_relative_to(download_root.resolve()))

            fake_vad = download_root / "silero_vad_v6.onnx"
            fake_vad.write_bytes(b"synthetic-vad-onnx")
            loaded_calls = []

            class StubWhisperModel:
                def __init__(self, model_path, **kwargs):
                    loaded_calls.append({"model_path": Path(model_path).resolve(), **kwargs})

            with patch("faster_whisper.WhisperModel", StubWhisperModel):
                hermetic_engine = SpeechEngine(
                    name="tiny",
                    cache=str(download_root),
                    expected_sha256=actual_sha256,
                    allow_download=False,
                    vad_model_path=fake_vad,
                )
            self.assertEqual(hermetic_engine.model_dir.resolve(), snapshot_dir.resolve())
            self.assertEqual(hermetic_engine.model_bin_sha256, actual_sha256)
            self.assertEqual(loaded_calls[-1]["model_path"], snapshot_dir.resolve())
            self.assertTrue(loaded_calls[-1]["local_files_only"])

    def test_missing_weights_do_not_trigger_silent_download(self):
        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="speech-empty-cache-") as empty:
            with self.assertRaises(ModelUnavailableError) as raised:
                SpeechEngine(name="tiny", cache=empty, allow_download=False)
        self.assertEqual(raised.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")

    def test_model_directory_without_weights_is_not_ready(self):
        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="speech-no-weights-") as model_dir:
            with self.assertRaises(ModelUnavailableError) as raised:
                SpeechEngine(name=model_dir, expected_sha256="0" * 64, allow_download=False)
        self.assertEqual(raised.exception.code, "MODEL_WEIGHTS_MISSING")

    def test_incomplete_ctranslate2_artifacts_raise_model_artifacts_incomplete(self):
        (ROOT / ".cache").mkdir(exist_ok=True)
        weights_bytes = b"synthetic-model-weights"
        weights_sha = hashlib.sha256(weights_bytes).hexdigest()

        def populate_complete(directory: Path, vocab_name: str = "vocabulary.txt"):
            (directory / "model.bin").write_bytes(weights_bytes)
            (directory / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
            (directory / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
            (directory / vocab_name).write_text("con\nmèo\n", encoding="utf-8")

        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="speech-artifacts-") as base_dir:
            base = Path(base_dir)
            # Both vocabulary.txt and vocabulary.json snapshots pass artifact check
            for vocab_variant in ("vocabulary.txt", "vocabulary.json"):
                sub = base / f"valid-{vocab_variant}"
                sub.mkdir()
                populate_complete(sub, vocab_variant)
                verify_model_artifacts(sub)

            # Missing or 0-byte config.json, tokenizer.json, or vocabulary raises MODEL_ARTIFACTS_INCOMPLETE
            for missing_file in ("config.json", "tokenizer.json", "vocabulary.txt"):
                missing_dir = base / f"missing-{missing_file}"
                missing_dir.mkdir()
                populate_complete(missing_dir)
                (missing_dir / missing_file).unlink()
                with self.assertRaises(ModelUnavailableError) as raised:
                    SpeechEngine(name=str(missing_dir), expected_sha256=weights_sha, allow_download=False)
                self.assertEqual(raised.exception.code, "MODEL_ARTIFACTS_INCOMPLETE")

                empty_dir = base / f"empty-{missing_file}"
                empty_dir.mkdir()
                populate_complete(empty_dir)
                (empty_dir / missing_file).write_bytes(b"")
                with self.assertRaises(ModelUnavailableError) as raised_empty:
                    SpeechEngine(name=str(empty_dir), expected_sha256=weights_sha, allow_download=False)
                self.assertEqual(raised_empty.exception.code, "MODEL_ARTIFACTS_INCOMPLETE")

    def test_missing_or_empty_silero_vad_onnx_fails_readiness_even_without_warmup(self):
        (ROOT / ".cache").mkdir(exist_ok=True)
        weights_bytes = b"synthetic-model-weights"
        weights_sha = hashlib.sha256(weights_bytes).hexdigest()
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="speech-vad-check-") as temp_dir:
            base = Path(temp_dir)
            snapshot = base / "snapshot"
            snapshot.mkdir()
            (snapshot / "model.bin").write_bytes(weights_bytes)
            (snapshot / "config.json").write_text("{}", encoding="utf-8")
            (snapshot / "tokenizer.json").write_text("{}", encoding="utf-8")
            (snapshot / "vocabulary.txt").write_text("a\n", encoding="utf-8")

            missing_vad = base / "missing_silero_vad_v6.onnx"
            with self.assertRaises(ModelUnavailableError) as raised_missing:
                verify_local_ready(snapshot, missing_vad)
            self.assertEqual(raised_missing.exception.code, "MODEL_ARTIFACTS_INCOMPLETE")

            empty_vad = base / "empty_silero_vad_v6.onnx"
            empty_vad.write_bytes(b"")
            with patch.dict("os.environ", {"SPEECH_WARMUP": "0"}):
                with self.assertRaises(ModelUnavailableError) as raised_engine:
                    SpeechEngine(
                        name=str(snapshot),
                        expected_sha256=weights_sha,
                        allow_download=False,
                        vad_model_path=empty_vad,
                    )
                self.assertEqual(raised_engine.exception.code, "MODEL_ARTIFACTS_INCOMPLETE")

    def test_pinned_models_allowlist_and_default_rollback_safety(self):
        self.assertEqual(DEFAULT_SPEECH_MODEL, "tiny")
        self.assertEqual(
            set(PINNED_MODELS),
            {
                "tiny",
                "base",
                "phowhisper-tiny",
                "phowhisper-base",
                "phowhisper-tiny-vi-short",
                "phowhisper-tiny-vi-short-v2",
                "phowhisper-base-vi-short",
                "phowhisper-base-vi-short-v2",
                "phowhisper-base-vi-5stage-v3",
                "phowhisper-base-vi-5stage-v4",
                "phowhisper-small",
                "phowhisper-small-vi-short",
                "phowhisper-small-vi-short-v2",
                "phowhisper-small-vi-5stage-v3",
            },
        )
        for model_key, spec in PINNED_MODELS.items():
            self.assertIsNotNone(re.fullmatch(r"[a-f0-9]{40}", spec["revision"]), model_key)
            self.assertIsNotNone(re.fullmatch(r"[a-f0-9]{64}", spec["model_bin_sha256"]), model_key)
            self.assertTrue(spec["repo_id"], model_key)
            self.assertTrue(spec["upstreamRepo"], model_key)
            self.assertIn(spec["license"], {"MIT", "BSD-3-Clause"}, model_key)
        self.assertEqual(PINNED_MODELS["phowhisper-tiny"]["upstreamRepo"], "vinai/PhoWhisper-tiny")
        self.assertEqual(PINNED_MODELS["phowhisper-base"]["upstreamRepo"], "vinai/PhoWhisper-base")
        self.assertEqual(PINNED_MODELS["phowhisper-tiny-vi-short"]["upstreamRepo"], "vinai/PhoWhisper-tiny")
        self.assertTrue(PINNED_MODELS["phowhisper-tiny-vi-short"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-tiny-vi-short-v2"]["upstreamRepo"], "vinai/PhoWhisper-tiny")
        self.assertTrue(PINNED_MODELS["phowhisper-tiny-vi-short-v2"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-base-vi-short"]["upstreamRepo"], "vinai/PhoWhisper-base")
        self.assertTrue(PINNED_MODELS["phowhisper-base-vi-short"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-base-vi-short-v2"]["upstreamRepo"], "vinai/PhoWhisper-base")
        self.assertTrue(PINNED_MODELS["phowhisper-base-vi-short-v2"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-base-vi-5stage-v3"]["upstreamRepo"], "vinai/PhoWhisper-base")
        self.assertTrue(PINNED_MODELS["phowhisper-base-vi-5stage-v3"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-base-vi-5stage-v4"]["upstreamRepo"], "vinai/PhoWhisper-base")
        self.assertTrue(PINNED_MODELS["phowhisper-base-vi-5stage-v4"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-small-vi-short"]["upstreamRepo"], "vinai/PhoWhisper-small")
        self.assertTrue(PINNED_MODELS["phowhisper-small-vi-short"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-small-vi-short-v2"]["upstreamRepo"], "vinai/PhoWhisper-small")
        self.assertTrue(PINNED_MODELS["phowhisper-small-vi-short-v2"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-small-vi-5stage-v3"]["upstreamRepo"], "vinai/PhoWhisper-small")
        self.assertTrue(PINNED_MODELS["phowhisper-small-vi-5stage-v3"].get("localOnly"))
        self.assertEqual(PINNED_MODELS["phowhisper-small"]["repo_id"], "mad1999/pho-whisper-small-ct2")
        self.assertEqual(PINNED_MODELS["phowhisper-small"]["upstreamRepo"], "vinai/PhoWhisper-small")
        self.assertEqual(PINNED_MODELS["phowhisper-small"]["convertedFormat"], "ctranslate2-int8")
        self.assertTrue(PINNED_MODELS["phowhisper-small"].get("prebuiltCt2"))
        self.assertEqual(PINNED_MODELS["phowhisper-tiny"]["license"], "BSD-3-Clause")
        self.assertEqual(PINNED_MODELS["phowhisper-base"]["license"], "BSD-3-Clause")
        self.assertEqual(PINNED_MODELS["phowhisper-tiny-vi-short"]["license"], "BSD-3-Clause")
        self.assertEqual(PINNED_MODELS["phowhisper-small"]["license"], "BSD-3-Clause")

    def test_phowhisper_missing_cache_fails_offline_without_silent_download(self):
        import huggingface_hub

        real_snapshot_download = huggingface_hub.snapshot_download
        with isolated_download_root("speech-phowhisper-empty-") as empty_root:
            empty = str(empty_root)
            with patch("engine._convert_upstream_whisper_to_ct2") as convert_spy, patch(
                "huggingface_hub.snapshot_download", wraps=real_snapshot_download
            ) as snapshot_spy:
                for candidate in sorted(PINNED_MODELS.keys()):
                    with self.assertRaises(ModelUnavailableError) as raised:
                        SpeechEngine(name=candidate, cache=empty, allow_download=False)
                    self.assertEqual(raised.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")
                # All 9 localOnly fine-tuned models also refuse remote download even when allow_download=True
                local_only_aliases = sorted(k for k, v in PINNED_MODELS.items() if v.get("localOnly"))
                self.assertEqual(len(local_only_aliases), 9)
                for local_only_alias in local_only_aliases:
                    with self.assertRaises(ModelUnavailableError) as raised_local_only:
                        SpeechEngine(name=local_only_alias, cache=empty, allow_download=True)
                    self.assertEqual(raised_local_only.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")

                # Unpinned external repo without explicit revision is rejected fail-closed even with SHA-256 & allow_download=True
                with self.assertRaises(SpeechConfigError) as unpinned_rev_err:
                    SpeechEngine(
                        name="org/unpinned-repo",
                        cache=empty,
                        expected_sha256="a" * 64,
                        allow_download=True,
                    )
                self.assertEqual(unpinned_rev_err.exception.code, "MODEL_REVISION_REQUIRED")

                # Corrupt snapshot on ALL 14 pinned aliases fails closed with MODEL_REVISION_MISMATCH offline (and online for localOnly)
                for m_alias, m_spec in sorted(PINNED_MODELS.items()):
                    vocab_fn = "vocabulary.txt" if m_alias in {"tiny", "base"} else "vocabulary.json"
                    create_synthetic_ct2_snapshot(
                        empty_root,
                        m_alias,
                        vocab_filename=vocab_fn,
                        weights_payload=f"tampered-corrupt-{m_alias}".encode("utf-8"),
                    )
                    with self.assertRaisesRegex(ValueError, "MODEL_REVISION_MISMATCH"):
                        SpeechEngine(name=m_alias, cache=empty, allow_download=bool(m_spec.get("localOnly", False)))

                convert_spy.assert_not_called()
                online_calls = [c for c in snapshot_spy.call_args_list if not c.kwargs.get("local_files_only", False)]
                self.assertEqual(online_calls, [])

    def test_speech_model_env_switches_between_phowhisper_and_tiny_rollback_offline(self):
        import app as service

        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="speech-rollback-") as temp_dir:
            cache_root = Path(temp_dir)
            vad_onnx = cache_root / "silero_vad_v6.onnx"
            vad_onnx.write_bytes(b"fake-onnx-vad")

            fake_hashes = {}
            for key, vocab_file in (("tiny", "vocabulary.txt"), ("phowhisper-tiny", "vocabulary.json")):
                spec = PINNED_MODELS[key]
                repo_folder = cache_root / ("models--" + spec["repo_id"].replace("/", "--"))
                snap = repo_folder / "snapshots" / spec["revision"]
                refs = repo_folder / "refs"
                snap.mkdir(parents=True)
                refs.mkdir(parents=True)
                (refs / "main").write_text(spec["revision"], encoding="utf-8")
                weights_payload = f"weights-{key}".encode("utf-8")
                fake_hashes[key] = hashlib.sha256(weights_payload).hexdigest()
                (snap / "model.bin").write_bytes(weights_payload)
                (snap / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
                (snap / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
                (snap / vocab_file).write_text('{"a": 0}' if vocab_file.endswith(".json") else "a\n", encoding="utf-8")

            patched_pinned = {
                key: {**spec, "model_bin_sha256": fake_hashes.get(key, spec["model_bin_sha256"])}
                for key, spec in PINNED_MODELS.items()
            }
            whisper_calls = []

            class StubWhisperModel:
                def __init__(self, model_path, **kwargs):
                    whisper_calls.append({"model_path": model_path, **kwargs})

            with patch("engine.PINNED_MODELS", patched_pinned), patch(
                "engine.resolve_vad_model_path", return_value=vad_onnx
            ), patch("faster_whisper.WhisperModel", StubWhisperModel):
                with patch.dict(
                    "os.environ",
                    {"SPEECH_MODEL": "phowhisper-tiny", "SPEECH_CACHE": str(cache_root), "SPEECH_WARMUP": "0"},
                    clear=False,
                ):
                    pho_engine = service.load_engine()
                self.assertEqual(pho_engine.name, "phowhisper-tiny")
                self.assertEqual(pho_engine.revision, PINNED_MODELS["phowhisper-tiny"]["revision"])
                self.assertTrue(whisper_calls[-1]["local_files_only"])

                # Safe rollback to default "tiny" when SPEECH_MODEL is set back to tiny
                with patch.dict(
                    "os.environ",
                    {"SPEECH_MODEL": "tiny", "SPEECH_CACHE": str(cache_root), "SPEECH_WARMUP": "0"},
                    clear=False,
                ):
                    rollback_engine = service.load_engine()
                self.assertEqual(rollback_engine.name, "tiny")
                self.assertEqual(rollback_engine.revision, PINNED_MODELS["tiny"]["revision"])
                self.assertTrue(whisper_calls[-1]["local_files_only"])

    def test_phowhisper_missing_converter_deps_or_revision_fails_before_download(self):
        import huggingface_hub
        import importlib.util as real_importlib_util

        real_find_spec = real_importlib_util.find_spec
        real_snapshot_download = huggingface_hub.snapshot_download
        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="speech-missing-deps-") as empty:
            for missing_pkg in ("torch", "transformers"):
                def fake_find_spec(pkg_name, *args, _missing=missing_pkg, **kwargs):
                    if pkg_name == _missing:
                        return None
                    return real_find_spec(pkg_name, *args, **kwargs)

                with patch("importlib.util.find_spec", side_effect=fake_find_spec), patch(
                    "huggingface_hub.snapshot_download", wraps=real_snapshot_download
                ) as snapshot_spy:
                    with self.assertRaises(ModelUnavailableError) as raised:
                        SpeechEngine(name="phowhisper-tiny", cache=empty, allow_download=True)
                    self.assertEqual(raised.exception.code, "MODEL_CONVERTER_DEPS_MISSING")
                    online_calls = [
                        call
                        for call in snapshot_spy.call_args_list
                        if not call.kwargs.get("local_files_only", False)
                        or call.args[:1] == ("vinai/PhoWhisper-tiny",)
                    ]
                    self.assertEqual(online_calls, [])

            with self.assertRaises(SpeechConfigError) as rev_err:
                resolve_model_path("phowhisper-tiny", empty, revision="", allow_download=True)
            self.assertEqual(rev_err.exception.code, "MODEL_REVISION_REQUIRED")

    def test_phowhisper_atomic_conversion_recovers_corrupt_snapshot_and_isolates_hf_cache(self):
        import os

        (ROOT / ".cache").mkdir(exist_ok=True)
        spec = PINNED_MODELS["phowhisper-tiny"]
        rev = spec["revision"]
        weights_payload = b"converted-ct2-phowhisper-tiny-int8"
        expected_sha = hashlib.sha256(weights_payload).hexdigest()
        patched_pinned = {
            **PINNED_MODELS,
            "phowhisper-tiny": {**spec, "model_bin_sha256": expected_sha},
        }

        for broken_mode in ("empty_dir", "zero_byte_weights"):
            with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix=f"speech-atomic-{broken_mode}-") as temp_dir:
                cache_root = Path(temp_dir)
                vad_onnx = cache_root / "silero_vad_v6.onnx"
                vad_onnx.write_bytes(b"fake-onnx-vad")

                # Pre-create a broken/incomplete snapshot dir that local_files_only=True would return
                repo_folder = cache_root / ("models--" + spec["repo_id"].replace("/", "--"))
                snap_dir = repo_folder / "snapshots" / rev
                snap_dir.mkdir(parents=True)
                if broken_mode == "zero_byte_weights":
                    (snap_dir / "model.bin").write_bytes(b"")
                    (snap_dir / "stale.partial").write_text("partial", encoding="utf-8")

                convert_targets = []

                def fake_snapshot_download(repo_id, *, revision, cache_dir, **kwargs):
                    self.assertEqual(repo_id, spec["upstreamRepo"])
                    self.assertEqual(revision, rev)
                    src = Path(cache_dir) / "src-snapshot"
                    src.mkdir(parents=True, exist_ok=True)
                    (src / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
                    (src / "preprocessor_config.json").write_text('{"feature_size":80}', encoding="utf-8")
                    return str(src)

                class FakeConverter:
                    def __init__(self, model_name_or_path, copy_files=None, low_cpu_mem_usage=False):
                        self.copy_files = list(copy_files or [])

                    def convert(self, output_dir, quantization=None, force=False):
                        out = Path(output_dir)
                        convert_targets.append(out)
                        out.mkdir(parents=True, exist_ok=True)
                        (out / "model.bin").write_bytes(weights_payload)
                        (out / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
                        (out / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
                        (out / "vocabulary.json").write_text('{"con": 1}', encoding="utf-8")

                class FailingConverter(FakeConverter):
                    def convert(self, output_dir, quantization=None, force=False):
                        out = Path(output_dir)
                        out.mkdir(parents=True, exist_ok=True)
                        (out / "partial.bin").write_bytes(b"half")
                        raise RuntimeError("disk full during convert")

                class StubWhisperModel:
                    def __init__(self, model_path, **kwargs):
                        self.model_path = model_path
                        self.kwargs = kwargs

                clean_env = {
                    k: v
                    for k, v in os.environ.items()
                    if k not in {"HF_HOME", "HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE", "HF_XET_CACHE"}
                }
                with patch.dict("os.environ", clean_env, clear=True), patch(
                    "engine.PINNED_MODELS", patched_pinned
                ), patch("engine.resolve_vad_model_path", return_value=vad_onnx), patch(
                    "importlib.util.find_spec", return_value=object()
                ), patch(
                    "huggingface_hub.snapshot_download", side_effect=fake_snapshot_download
                ), patch(
                    "faster_whisper.WhisperModel", StubWhisperModel
                ):
                    # 1. Failed conversion cleans up .tmp-* and _hf_upstream in finally
                    with patch("ctranslate2.converters.TransformersConverter", FailingConverter):
                        with self.assertRaises(RuntimeError):
                            SpeechEngine(name="phowhisper-tiny", cache=str(cache_root), allow_download=True)
                    leftover_tmps = list(snap_dir.parent.glob(".tmp-*"))
                    self.assertEqual(leftover_tmps, [])
                    self.assertFalse((cache_root.resolve() / "_hf_upstream").exists())

                    # 2. Subsequent retry atomically converts into .tmp-* and replaces broken snap_dir
                    with patch("ctranslate2.converters.TransformersConverter", FakeConverter):
                        recovered = SpeechEngine(name="phowhisper-tiny", cache=str(cache_root), allow_download=True)

                    self.assertEqual(recovered.name, "phowhisper-tiny")
                    self.assertEqual(recovered.revision, rev)
                    self.assertEqual(len(convert_targets), 1)
                    self.assertTrue(convert_targets[0].name.startswith(f".tmp-{rev}-"))
                    self.assertFalse(convert_targets[0].exists())
                    self.assertFalse((snap_dir / "stale.partial").exists())
                    verify_model_artifacts(snap_dir, expected_sha)
                    self.assertFalse((cache_root.resolve() / "_hf_upstream").exists())

                    expected_hf_home = str(cache_root.resolve() / "_hf_home")
                    self.assertEqual(os.environ["HF_HOME"], expected_hf_home)
                    self.assertEqual(os.environ["HF_XET_CACHE"], str(cache_root.resolve() / "_hf_home" / "xet"))

    def test_phowhisper_small_prebuilt_ct2_verifies_sha_without_conversion(self):
        with isolated_download_root("speech-phowhisper-small-valid-") as download_root:
            snapshot_dir, actual_sha256 = create_synthetic_ct2_snapshot(
                download_root,
                "phowhisper-small",
                vocab_filename="vocabulary.json",
            )
            fake_vad = download_root / "silero_vad_v6.onnx"
            fake_vad.write_bytes(b"fake-onnx-vad")
            patched_pinned = {
                **PINNED_MODELS,
                "phowhisper-small": {**PINNED_MODELS["phowhisper-small"], "model_bin_sha256": actual_sha256},
            }
            loaded_calls = []

            class StubWhisperModel:
                def __init__(self, model_path, **kwargs):
                    loaded_calls.append({"model_path": Path(model_path).resolve(), **kwargs})

            with patch("engine.PINNED_MODELS", patched_pinned), patch(
                "engine.resolve_vad_model_path", return_value=fake_vad
            ), patch("engine._convert_upstream_whisper_to_ct2") as convert_spy, patch(
                "faster_whisper.WhisperModel", StubWhisperModel
            ):
                offline_engine = SpeechEngine(
                    name="phowhisper-small",
                    cache=str(download_root),
                    allow_download=False,
                    vad_model_path=fake_vad,
                )
                convert_spy.assert_not_called()
                self.assertEqual(offline_engine.name, "phowhisper-small")
                self.assertEqual(offline_engine.revision, PINNED_MODELS["phowhisper-small"]["revision"])
                self.assertEqual(offline_engine.model_bin_sha256, actual_sha256)
                self.assertEqual(loaded_calls[-1]["model_path"], snapshot_dir.resolve())
                self.assertTrue(loaded_calls[-1]["local_files_only"])

                # Also verify the allow_download=True prebuilt download path bypasses CT2 conversion and verifies SHA-256.
                empty_cache = download_root / "empty-for-download"
                empty_cache.mkdir()
                download_calls = []

                def fake_download_model(repo_id, *, cache_dir=None, local_files_only=False, revision=None):
                    download_calls.append(
                        {"repo_id": repo_id, "local_files_only": local_files_only, "revision": revision}
                    )
                    if local_files_only:
                        raise FileNotFoundError("not cached")
                    return str(snapshot_dir)

                with patch("faster_whisper.utils.download_model", side_effect=fake_download_model):
                    online_engine = SpeechEngine(
                        name="phowhisper-small",
                        cache=str(empty_cache),
                        allow_download=True,
                        vad_model_path=fake_vad,
                    )
                convert_spy.assert_not_called()
                self.assertEqual(
                    download_calls,
                    [
                        {
                            "repo_id": "mad1999/pho-whisper-small-ct2",
                            "local_files_only": True,
                            "revision": PINNED_MODELS["phowhisper-small"]["revision"],
                        },
                        {
                            "repo_id": "mad1999/pho-whisper-small-ct2",
                            "local_files_only": False,
                            "revision": PINNED_MODELS["phowhisper-small"]["revision"],
                        },
                    ],
                )
                self.assertEqual(online_engine.model_bin_sha256, actual_sha256)

    def test_phowhisper_small_prebuilt_ct2_corrupt_weights_fail_closed(self):
        with isolated_download_root("speech-phowhisper-small-corrupt-") as download_root:
            snapshot_dir, corrupt_sha = create_synthetic_ct2_snapshot(
                download_root,
                "phowhisper-small",
                vocab_filename="vocabulary.json",
                weights_payload=b"corrupted-phowhisper-small-weights",
            )
            self.assertNotEqual(corrupt_sha, PINNED_MODELS["phowhisper-small"]["model_bin_sha256"])
            fake_vad = download_root / "silero_vad_v6.onnx"
            fake_vad.write_bytes(b"fake-onnx-vad")
            whisper_calls = []

            class UnexpectedWhisperModel:
                def __init__(self, *args, **kwargs):
                    whisper_calls.append((args, kwargs))

            with patch("engine.resolve_vad_model_path", return_value=fake_vad), patch(
                "engine._convert_upstream_whisper_to_ct2"
            ) as convert_spy, patch("faster_whisper.WhisperModel", UnexpectedWhisperModel):
                with self.assertRaises(SpeechConfigError) as offline_err:
                    SpeechEngine(
                        name="phowhisper-small",
                        cache=str(download_root),
                        allow_download=False,
                        vad_model_path=fake_vad,
                    )
                self.assertEqual(offline_err.exception.code, "MODEL_REVISION_MISMATCH")

                with patch("faster_whisper.utils.download_model", return_value=str(snapshot_dir)):
                    with self.assertRaises(SpeechConfigError) as online_err:
                        SpeechEngine(
                            name="phowhisper-small",
                            cache=str(download_root),
                            allow_download=True,
                            vad_model_path=fake_vad,
                        )
                    self.assertEqual(online_err.exception.code, "MODEL_REVISION_MISMATCH")

                convert_spy.assert_not_called()
                self.assertEqual(whisper_calls, [])

    def test_phowhisper_small_missing_offline_cache_fails_without_network_call(self):
        import huggingface_hub

        real_snapshot_download = huggingface_hub.snapshot_download
        with isolated_download_root("speech-phowhisper-small-offline-") as download_root:
            whisper_calls = []

            class UnexpectedWhisperModel:
                def __init__(self, *args, **kwargs):
                    whisper_calls.append((args, kwargs))

            with patch("engine._convert_upstream_whisper_to_ct2") as convert_spy, patch(
                "huggingface_hub.snapshot_download", wraps=real_snapshot_download
            ) as snapshot_spy, patch("faster_whisper.WhisperModel", UnexpectedWhisperModel):
                with self.assertRaises(ModelUnavailableError) as direct_err:
                    SpeechEngine(name="phowhisper-small", cache=str(download_root), allow_download=False)
                self.assertEqual(direct_err.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")

                with patch.dict("os.environ", {"SPEECH_ALLOW_MODEL_DOWNLOAD": "0"}):
                    with self.assertRaises(ModelUnavailableError) as env_err:
                        SpeechEngine(name="phowhisper-small", cache=str(download_root))
                    self.assertEqual(env_err.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")

                convert_spy.assert_not_called()
                self.assertEqual(whisper_calls, [])
                online_calls = [c for c in snapshot_spy.call_args_list if not c.kwargs.get("local_files_only", False)]
                self.assertEqual(online_calls, [])
                self.assertGreaterEqual(len(snapshot_spy.call_args_list), 2)


class HttpTests(unittest.TestCase):
    def setUp(self):
        from fastapi.testclient import TestClient

        import app as service

        self.service = service
        self.client = TestClient(service.app)  # no context manager: lifespan (real model) is not run
        service.app.state.engine = None
        service.app.state.not_ready_code = "MODEL_NOT_AVAILABLE_LOCALLY"

    def tearDown(self):
        self.service.app.state.engine = None

    def post(self):
        return self.client.post("/v1/transcriptions", files={"file": ("recording", wav_bytes(tone()), "audio/wav")})

    def test_not_ready_is_explicit(self):
        response = self.client.get("/ready")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "MODEL_NOT_AVAILABLE_LOCALLY")
        self.assertEqual(self.post().json()["code"], "MODEL_UNAVAILABLE")

    def test_ready_never_returns_200_when_verify_local_ready_detects_missing_vad_onnx(self):
        from fastapi.testclient import TestClient

        with isolated_download_root("speech-missing-vad-") as download_root:
            self.assertNotEqual(download_root.resolve(), (ROOT / ".cache" / "models").resolve())
            snapshot_dir, actual_sha256 = create_synthetic_ct2_snapshot(download_root, "tiny")
            missing_vad = download_root / "nonexistent-silero_vad_v6.onnx"
            self.assertFalse(missing_vad.exists())

            # 1. Runtime /ready check fails closed with 503 if Silero VAD ONNX is missing on disk
            engine = pipeline(FakeAsr(["a"]), FakeVad(SPEECH))
            engine.verify_local_ready = lambda: verify_local_ready(snapshot_dir, missing_vad)
            self.service.app.state.engine = engine

            response = self.client.get("/ready")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["status"], "not-ready")
            self.assertEqual(response.json()["code"], "MODEL_ARTIFACTS_INCOMPLETE")

            # 2. Startup load_engine() + FastAPI lifespan against isolated download_root (zero reliance on .cache/models)
            whisper_inits = []

            class UnexpectedWhisperModel:
                def __init__(self, *args, **kwargs):
                    whisper_inits.append((args, kwargs))

            hermetic_env = {
                "SPEECH_MODEL": "tiny",
                "SPEECH_CACHE": str(download_root),
                "SPEECH_MODEL_SHA256": actual_sha256,
                "SPEECH_ALLOW_MODEL_DOWNLOAD": "0",
                "SPEECH_WARMUP": "0",
            }
            with patch.dict("os.environ", hermetic_env, clear=False), patch(
                "engine.resolve_vad_model_path", return_value=missing_vad
            ), patch("faster_whisper.WhisperModel", UnexpectedWhisperModel):
                with self.assertRaises(ModelUnavailableError) as raised:
                    self.service.load_engine()
                self.assertEqual(raised.exception.code, "MODEL_ARTIFACTS_INCOMPLETE")
                self.assertEqual(whisper_inits, [])

                with TestClient(self.service.app) as lifespan_client:
                    lifespan_ready = lifespan_client.get("/ready")
                    self.assertEqual(lifespan_ready.status_code, 503)
                    self.assertEqual(
                        lifespan_ready.json(),
                        {"status": "not-ready", "code": "MODEL_ARTIFACTS_INCOMPLETE"},
                    )
                    lifespan_post = lifespan_client.post(
                        "/v1/transcriptions",
                        files={"file": ("recording", wav_bytes(tone()), "audio/wav")},
                    )
                    self.assertEqual(lifespan_post.status_code, 503)
                    self.assertEqual(lifespan_post.json()["code"], "MODEL_UNAVAILABLE")

    def test_error_mapping_is_technical_and_does_not_leak_runtime_messages(self):
        class Raising:
            def __init__(self, error):
                self.error = error

            def transcribe(self, payload):
                raise self.error

        cases = [
            (InvalidAudioError(), 422, "INVALID_AUDIO"),
            (ModelBusyError(), 503, "MODEL_BUSY"),
            (RuntimeError("CUDA out of memory at /secret/path"), 500, "MODEL_ERROR"),
            (ValueError("numpy shape mismatch"), 500, "MODEL_ERROR"),
        ]
        for error, status, code in cases:
            self.service.app.state.engine = Raising(error)
            response = self.post()
            self.assertEqual(response.status_code, status, code)
            self.assertEqual(response.json()["code"], code)
            self.assertNotIn("secret", response.text)

    def test_ready_reports_provenance_when_loaded(self):
        engine = pipeline(FakeAsr(["a"]), FakeVad(SPEECH))
        self.service.app.state.engine = engine
        body = self.client.get("/ready").json()
        self.assertEqual(body["status"], "ready")
        self.assertEqual(body["preprocessingVersion"], engine.preprocessing_version)
        response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["transcript"], "a")


class PolicyAblationTests(unittest.TestCase):
    def test_policy_ablation_matrix_preserves_raw_metrics_and_distinct_fingerprints(self):
        quiet_speech_bytes = wav_bytes(tone(1.2, amplitude=350))
        fan_noise_bytes = wav_bytes(np.random.default_rng(7).normal(0, 2200, int(1.5 * RATE)))
        raw_quiet = decode_audio(quiet_speech_bytes)

        policies = {
            "default_peak_vad050_nofallback": SpeechPolicy(),
            "gain_off_vad050_nofallback": SpeechPolicy(gain_mode="off"),
            "peak_vad035_nofallback": SpeechPolicy(vad_threshold=0.35),
            "peak_vad050_fallback_on": SpeechPolicy(vad_off_fallback=True),
        }

        fingerprints = set()
        for name, pol in policies.items():
            # 1. Negative fan noise with 0 VAD speech regions is always rejected before ASR
            neg_asr = FakeAsr(["con mèo"])
            neg_res = pipeline(neg_asr, FakeVad([]), pol).transcribe(fan_noise_bytes)
            self.assertEqual(neg_res["quality"]["code"], "NO_SPEECH", name)
            self.assertFalse(neg_res["quality"]["speechDetected"], name)
            self.assertEqual(neg_res["asrOutcome"], "SKIPPED_NO_SPEECH", name)
            self.assertIsNone(neg_res["transcript"], name)
            self.assertEqual(neg_asr.calls, [], name)

            # 2. Quiet valid speech preserves raw RMS and raw clippingRatio across all gain/VAD policies
            pos_asr = FakeAsr([""], ["con mèo"])
            pos_res = pipeline(pos_asr, FakeVad(SPEECH), pol).transcribe(quiet_speech_bytes)
            self.assertEqual(pos_res["quality"]["rms"], raw_quiet.rms, name)
            self.assertEqual(pos_res["quality"]["clippingRatio"], raw_quiet.clipping_ratio, name)
            self.assertTrue(pos_res["quality"]["speechDetected"], name)
            self.assertFalse(pos_res["provenance"]["promptUsed"], name)
            fingerprints.add(pos_res["provenance"]["preprocessingVersion"])

            if pol.vad_off_fallback:
                self.assertEqual(pos_res["asrOutcome"], "TRANSCRIBED", name)
                self.assertEqual(pos_res["transcript"], "con mèo", name)
                self.assertTrue(pos_res["rawSignals"]["fallbackUsed"], name)
                self.assertEqual(pos_res["rawSignals"]["decodePasses"], 2, name)
            else:
                self.assertEqual(pos_res["asrOutcome"], "EMPTY", name)
                self.assertIsNone(pos_res["transcript"], name)
                self.assertFalse(pos_res["rawSignals"]["fallbackUsed"], name)
                self.assertEqual(pos_res["rawSignals"]["decodePasses"], 1, name)

        # Every policy variant must produce a distinct preprocessingVersion fingerprint
        self.assertEqual(len(fingerprints), len(policies))

    def test_v21_gain_nan_guard_ceiling_clamp_zero_vad_region_and_http_validation_envelope(self):
        from audio import DecodedAudio
        from engine import apply_input_gain

        # 1. apply_input_gain rejects non-finite RMS/samples and strictly clamps to peak_ceiling
        bad_audio = DecodedAudio(np.array([float("nan"), 0.1], dtype=np.float32), 1.0, float("nan"), 0.0, "OK", 0.1)
        with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
            apply_input_gain(bad_audio, SpeechPolicy())

        edge_samples = np.full(16000, 0.35, dtype=np.float32)
        edge_audio = DecodedAudio(edge_samples, 1.0, 0.01, 0.0, "OK", 0.35)
        pol_ceil = SpeechPolicy(peak_ceiling=0.95)
        gained, gain = apply_input_gain(edge_audio, pol_ceil)
        self.assertGreater(gain, 1.0)
        self.assertLessEqual(float(np.max(np.abs(gained))), 0.95 + 1e-7)

        # 2. Zero-duration VAD region [{"start": 100, "end": 100}] must classify NO_SPEECH, not call ASR
        zero_asr = FakeAsr(["con mèo"])
        zero_res = pipeline(zero_asr, FakeVad([{"start": 100, "end": 100}])).transcribe(wav_bytes(tone(1.0)))
        self.assertEqual(zero_res["quality"]["code"], "NO_SPEECH")
        self.assertEqual(zero_asr.calls, [])

        # 3. Missing file field returns structured 400 INVALID_REQUEST + X-Correlation-ID (not 422 INVALID_AUDIO)
        import app as service
        from fastapi.testclient import TestClient

        with TestClient(service.app) as client:
            bad_req = client.post("/v1/transcriptions")
            self.assertEqual(bad_req.status_code, 400)
            body = bad_req.json()
            self.assertEqual(body["code"], "INVALID_REQUEST")
            self.assertTrue(body["correlationId"])
            self.assertEqual(bad_req.headers.get("X-Correlation-ID"), body["correlationId"])

            # V24: PayloadLimitMiddleware rejects oversized streaming/multipart bodies with 413 PAYLOAD_TOO_LARGE
            valid_cid = "11111111-1111-4111-8111-111111111124"
            too_big_bytes = b"a" * (service.MAX_PAYLOAD_BYTES + service.MULTIPART_OVERHEAD_BYTES + 2048)
            too_big = client.post(
                "/v1/transcriptions",
                content=too_big_bytes,
                headers={
                    "Content-Type": "application/octet-stream",
                    "X-Correlation-ID": valid_cid,
                },
            )
            self.assertEqual(too_big.status_code, 413)
            big_body = too_big.json()
            self.assertEqual(big_body["code"], "PAYLOAD_TOO_LARGE")
            self.assertEqual(big_body["correlationId"], valid_cid)
            self.assertEqual(too_big.headers.get("X-Correlation-ID"), valid_cid)

    def test_v26_chunked_413_pre_multipart_503_zero_disk_spool_ready_ttl_and_revision_guard(self):
        import app as service
        from engine import SpeechConfigError, resolve_model_path
        from starlette.formparsers import MultiPartParser as StarletteMultiPartParser
        from fastapi.testclient import TestClient

        # 1. Zero-disk spool invariant: MultiPartParser.spool_max_size exceeds max 4MiB + multipart overhead
        self.assertGreater(
            service.IN_MEMORY_SPOOL_BYTES,
            service.MAX_PAYLOAD_BYTES + service.MULTIPART_OVERHEAD_BYTES,
        )
        if hasattr(StarletteMultiPartParser, "spool_max_size"):
            self.assertGreater(
                StarletteMultiPartParser.spool_max_size,
                service.MAX_PAYLOAD_BYTES + service.MULTIPART_OVERHEAD_BYTES,
            )

        # 2. Revision & SHA-256 format guards reject path traversal or malformed hashes before filesystem/network
        with tempfile.TemporaryDirectory() as tmp_cache:
            with self.assertRaises(SpeechConfigError) as bad_rev:
                resolve_model_path("tiny", tmp_cache, revision="../../evil", allow_download=False)
            self.assertEqual(bad_rev.exception.code, "INVALID_MODEL_REVISION")

            with self.assertRaises(SpeechConfigError) as bad_sha:
                resolve_model_path(
                    "tiny",
                    tmp_cache,
                    revision="a" * 40,
                    expected_sha256="not-a-valid-sha256",
                    allow_download=False,
                )
            self.assertEqual(bad_sha.exception.code, "INVALID_MODEL_SHA256")

        with TestClient(service.app) as client:
            # 3. Chunked generator without Content-Length exceeding limit returns 413 PAYLOAD_TOO_LARGE (not 400)
            def oversized_chunks():
                chunk = b"x" * (512 * 1024)
                for _ in range(10):  # 5 MiB total > 4 MiB + 64 KiB
                    yield chunk

            chunked_res = client.post(
                "/v1/transcriptions",
                content=oversized_chunks(),
                headers={"Content-Type": "multipart/form-data; boundary=----SpeakUpBoundary"},
            )
            self.assertEqual(chunked_res.status_code, 413)
            self.assertEqual(chunked_res.json()["code"], "PAYLOAD_TOO_LARGE")

            # 4. Pre-multipart 503 MODEL_BUSY when app.state.engine.lock is held, and /ready 3s TTL cache
            import threading

            stub_engine = SimpleNamespace(
                lock=threading.Lock(),
                provider="local-faster-whisper",
                name="phowhisper-small",
                revision="9b086d1fca43d39efa2fde11f75b3968151d7d09",
                preprocessing_version="vi-v1",
                warmup_ms=12.5,
                verify_calls=0,
            )

            def verify_stub():
                stub_engine.verify_calls += 1

            stub_engine.verify_local_ready = verify_stub
            prev_engine = getattr(service.app.state, "engine", None)
            prev_cache = getattr(service.app.state, "ready_verified_cache", None)
            service.app.state.engine = stub_engine
            service.app.state.ready_verified_cache = None
            try:
                # /ready caches verify_local_ready() within 3s TTL
                r1 = client.get("/ready")
                r2 = client.get("/ready")
                self.assertEqual(r1.status_code, 200)
                self.assertEqual(r2.status_code, 200)
                self.assertEqual(stub_engine.verify_calls, 1)

                stub_engine.lock.acquire()
                try:
                    busy_res = client.post(
                        "/v1/transcriptions",
                        files={"file": ("sample.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
                    )
                    self.assertEqual(busy_res.status_code, 503)
                    self.assertEqual(busy_res.json()["code"], "MODEL_BUSY")
                    self.assertEqual(busy_res.headers.get("Connection"), "close")
                finally:
                    stub_engine.lock.release()

                # 5. Concurrent in_flight_transcriptions >= 1 rejects before multipart buffering with 503 + Connection: close
                service.app.state.in_flight_transcriptions = 1
                try:
                    inflight_res = client.post(
                        "/v1/transcriptions",
                        files={"file": ("sample.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
                    )
                    self.assertEqual(inflight_res.status_code, 503)
                    self.assertEqual(inflight_res.json()["code"], "MODEL_BUSY")
                    self.assertEqual(inflight_res.headers.get("Connection"), "close")
                finally:
                    service.app.state.in_flight_transcriptions = 0
            finally:
                service.app.state.engine = prev_engine
                service.app.state.ready_verified_cache = prev_cache

    def test_v26_r1_multiseg_space_pre_nfc_utf16_merged_vad_and_lockless_decode(self):
        import unicodedata

        # 1. Multi-segment ASR output without leading spaces joins cleanly with " " ("nón lá", never "nónlá")
        multi_res = pipeline(FakeAsr(["nón", "lá"]), FakeVad(SPEECH)).transcribe(wav_bytes(tone(1.0)))
        self.assertEqual(multi_res["transcript"], "nón lá")

        # 2. Decomposed NFD Vietnamese transcript normalizes to NFC BEFORE _truncate_utf16 budget
        nfd_long = unicodedata.normalize("NFD", "á" * 1500)  # 3000 NFD code units -> 1500 NFC code units
        nfc_res = pipeline(FakeAsr([nfd_long]), FakeVad(SPEECH)).transcribe(wav_bytes(tone(1.0)))
        self.assertEqual(len(nfc_res["transcript"]), 1500)
        self.assertEqual(nfc_res["transcript"], "á" * 1500)

        # 3. Overlapping / near-boundary VAD regions merge and clamp so paddedSpeechSeconds <= durationSeconds
        overlapping_vad = [
            {"start": 0, "end": 10000},
            {"start": 4000, "end": 16000},
        ]
        vad_res = pipeline(FakeAsr(["con mèo"]), FakeVad(overlapping_vad)).transcribe(wav_bytes(tone(1.0)))
        self.assertLessEqual(
            vad_res["quality"]["speech"]["paddedSpeechSeconds"],
            vad_res["quality"]["durationSeconds"],
        )

        # 4. Stateless decode_audio runs BEFORE acquiring engine.lock (invalid audio fails with 422 even when lock is held)
        locked_pipe = pipeline(FakeAsr(["con mèo"]), FakeVad(SPEECH))
        locked_pipe.lock.acquire()
        try:
            with self.assertRaises(InvalidAudioError):
                locked_pipe.transcribe(b"RIFF\x00\x00\x00\x00WAVEfmt ")
        finally:
            locked_pipe.lock.release()


class ContrastScoringTests(unittest.TestCase):
    def _make_fake_aligner(self, score_map):
        calls = []

        def _align(asr_samples, clean_candidates, language):
            calls.append(
                {
                    "samples_len": int(asr_samples.shape[0]),
                    "candidates": list(clean_candidates),
                    "language": language,
                }
            )
            out = []
            for cand in clean_candidates:
                probs = np.clip(np.asarray(score_map.get(cand, [0.25, 0.25]), dtype=np.float64), 1e-9, 1.0)
                out.append(
                    {
                        "text": cand,
                        "meanLogProb": round(float(np.mean(np.log(probs))), 4),
                        "minTokenProb": round(float(np.min(probs)), 4),
                        "tokenCount": int(len(probs)),
                    }
                )
            return out

        return _align, calls

    def test_validate_contrast_candidates_normalization_bounds_and_order(self):
        nfd_non_la = unicodedata.normalize("NFD", "  nón   lá ")
        cleaned_two = validate_contrast_candidates(json.dumps([" lón  lá ", nfd_non_la]))
        self.assertEqual(cleaned_two, ["lón lá", "nón lá"])

        cleaned_four = validate_contrast_candidates(["một", "hai", "ba", "a" * 120])
        self.assertEqual(len(cleaned_four), 4)
        self.assertEqual(cleaned_four[-1], "a" * 120)

        invalid_inputs = [
            "not-json",
            "",
            "{}",
            "123",
            '"just-a-string"',
            [],
            ["nón lá"],
            ["a", "b", "c", "d", "e"],
            ["nón lá", 123],
            ["nón lá", None],
            ["nón lá", True],
            ["nón lá", ""],
            ["nón lá", "   "],
            ["nón lá", "a" * 121],
            ["nón lá", "lón\x00lá"],
            ["nón lá", "lón\nlá"],
            ["nón lá", "lón\tlá"],
            ["nón lá", "lón\x7flá"],
            ["nón lá", "NÓN  LÁ"],
            [unicodedata.normalize("NFD", "nón lá"), unicodedata.normalize("NFC", "nón lá")],
        ]
        for bad in invalid_inputs:
            with self.assertRaisesRegex(ValueError, "INVALID_CANDIDATES", msg=repr(bad)):
                validate_contrast_candidates(bad)

        # Validation fails before touching decode_audio or engine.lock
        locked_pipe = pipeline(FakeAsr(["nón lá"]), FakeVad(SPEECH))
        locked_pipe.lock.acquire()
        try:
            with self.assertRaisesRegex(ValueError, "INVALID_CANDIDATES"):
                locked_pipe.score_candidates(b"not-valid-audio", ["only-one"])
            with self.assertRaisesRegex(ValueError, "INVALID_CANDIDATES"):
                locked_pipe.score_candidates(b"not-valid-audio", "ab")
        finally:
            locked_pipe.lock.release()

    def test_pipeline_score_candidates_silence_quality_default_aligner_and_privacy(self):
        aligner, align_calls = self._make_fake_aligner(
            {"lón lá": [0.0001, 0.05, 0.9], "nón lá": [0.92, 0.95, 0.99]}
        )
        asr = FakeAsr(["nón lá"])
        pipe = SpeechPipeline(
            asr=asr,
            vad=FakeVad(SPEECH),
            policy=SpeechPolicy(),
            provenance=PROVENANCE,
            aligner=aligner,
        )
        res = pipe.score_candidates(wav_bytes(tone(1.0)), ["lón lá", "nón lá"])
        self.assertEqual(res["schemaVersion"], 1)
        self.assertEqual(res["transcript"], "nón lá")
        self.assertIsNone(res["recognitionConfidence"])
        self.assertIsNone(res["confidenceKind"])
        self.assertFalse(res["calibrated"])
        self.assertFalse(res["provenance"]["promptUsed"])
        self.assertEqual(res["asrOutcome"], "TRANSCRIBED")
        self.assertEqual([c["text"] for c in res["candidates"]], ["lón lá", "nón lá"])
        self.assertLess(res["candidates"][0]["meanLogProb"], res["candidates"][1]["meanLogProb"])
        self.assertEqual(len(align_calls), 1)
        self.assertNotIn("lón lá", repr(res["rawSignals"]))

        # Base SpeechPipeline without aligner returns None scores cleanly
        no_align_pipe = SpeechPipeline(
            asr=FakeAsr(["nón lá"]),
            vad=FakeVad(SPEECH),
            policy=SpeechPolicy(),
            provenance=PROVENANCE,
        )
        fallback_res = no_align_pipe.score_candidates(wav_bytes(tone(1.0)), ["nón lá", "lón lá"])
        self.assertEqual(
            fallback_res["candidates"],
            [
                {"text": "nón lá", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0},
                {"text": "lón lá", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0},
            ],
        )

        # NO_SPEECH (VAD empty) and SKIPPED_QUALITY (digital silence) return speechDetected=False and meanLogProb=None
        vad_empty_asr = FakeAsr(["nón lá"])
        vad_empty_align, vad_empty_align_calls = self._make_fake_aligner({})
        no_speech_pipe = SpeechPipeline(
            asr=vad_empty_asr,
            vad=FakeVad([]),
            policy=SpeechPolicy(),
            provenance=PROVENANCE,
            aligner=vad_empty_align,
        )
        no_speech_res = no_speech_pipe.score_candidates(wav_bytes(tone(1.0)), ["lón lá", "nón lá"])
        self.assertFalse(no_speech_res["quality"]["speechDetected"])
        self.assertEqual(no_speech_res["quality"]["code"], "NO_SPEECH")
        self.assertEqual(no_speech_res["asrOutcome"], "SKIPPED_NO_SPEECH")
        self.assertIsNone(no_speech_res["transcript"])
        self.assertEqual(vad_empty_asr.calls, [])
        self.assertEqual(vad_empty_align_calls, [])
        self.assertEqual(
            no_speech_res["candidates"],
            [
                {"text": "lón lá", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0},
                {"text": "nón lá", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0},
            ],
        )

        digital_silence_res = pipe.score_candidates(wav_bytes(np.zeros(RATE)), ["nón lá", "lón lá"])
        self.assertFalse(digital_silence_res["quality"]["speechDetected"])
        self.assertEqual(digital_silence_res["asrOutcome"], "SKIPPED_QUALITY")
        self.assertIsNone(digital_silence_res["transcript"])
        self.assertTrue(all(c["meanLogProb"] is None and c["tokenCount"] == 0 for c in digital_silence_res["candidates"]))

    def test_faster_whisper_align_encodes_once_per_request_and_caches_tokenizer(self):
        encode_calls = []
        align_calls = []
        tokenizer_inits = []

        class StubTokenizer:
            def __init__(self, hf_tok, multilingual, task=None, language=None):
                tokenizer_inits.append((multilingual, task, language))
                self.sot_sequence = [50258, 50278, 50359]

            def encode(self, text):
                if text.strip() == "empty_tok":
                    return []
                return [101, 102] if "nón" in text else [201, 202, 203]

        class StubCt2Whisper:
            is_multilingual = True

            def align(self, enc, sot_sequence, text_tokens, num_frames):
                align_calls.append((enc, list(sot_sequence), text_tokens, num_frames))
                toks = text_tokens[0]
                if toks == [101, 102]:
                    return [SimpleNamespace(text_token_probs=[0.8, 0.9])]
                return [SimpleNamespace(text_token_probs=[0.0, 0.05, 0.5])]

        class StubFeatureExtractor:
            nb_max_frames = 3000

            def __call__(self, samples):
                return np.zeros((80, 140), dtype=np.float32)

        class StubWhisperModel:
            hf_tokenizer = object()
            model = StubCt2Whisper()
            feature_extractor = StubFeatureExtractor()

            def encode(self, padded_feats):
                encode_calls.append(padded_feats.shape)
                return "encoded-storage-view"

        eng = object.__new__(SpeechEngine)
        eng.model = StubWhisperModel()
        eng._align_tokenizers = {}

        with patch("faster_whisper.tokenizer.Tokenizer", StubTokenizer):
            scored_1 = eng._faster_whisper_align(
                np.zeros(RATE, dtype=np.float32),
                ["lón lá", "nón lá", "empty_tok"],
                "vi",
            )
            scored_2 = eng._faster_whisper_align(
                np.zeros(RATE, dtype=np.float32),
                ["nón lá", "lón lá"],
                "vi",
            )

        # Encoder runs exactly once per request (not once per candidate), tokenizer cached for "vi"
        self.assertEqual(len(encode_calls), 2)
        self.assertEqual(encode_calls[0], (80, 3000))
        self.assertEqual(len(tokenizer_inits), 1)
        self.assertEqual(tokenizer_inits[0], (True, "transcribe", "vi"))
        self.assertEqual(len(align_calls), 4)
        self.assertTrue(all(call[3] == 140 for call in align_calls))

        # Verify 0.0 probability is clamped to 1e-9 (finite log-prob) and empty tokens yield None/0
        self.assertEqual(scored_1[0]["text"], "lón lá")
        self.assertTrue(np.isfinite(scored_1[0]["meanLogProb"]))
        self.assertEqual(scored_1[0]["tokenCount"], 3)
        self.assertEqual(scored_1[1]["text"], "nón lá")
        self.assertAlmostEqual(scored_1[1]["meanLogProb"], round(float(np.mean(np.log([0.8, 0.9]))), 4))
        self.assertEqual(scored_1[1]["minTokenProb"], 0.8)
        self.assertEqual(scored_1[1]["tokenCount"], 2)
        self.assertEqual(scored_1[2], {"text": "empty_tok", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0})
        self.assertEqual([c["text"] for c in scored_2], ["nón lá", "lón lá"])

    def test_http_contrast_scores_shuffled_order_validation_silence_payload_limit_and_busy(self):
        from fastapi.testclient import TestClient

        import app as service

        aligner, _ = self._make_fake_aligner(
            {
                "lón lá": [0.0005, 0.08, 0.91],
                "nón lá": [0.91, 0.96, 0.99],
                "bón lá": [0.002, 0.12, 0.88],
            }
        )
        prev_engine = getattr(service.app.state, "engine", None)
        prev_inflight = getattr(service.app.state, "in_flight_transcriptions", 0)
        client = TestClient(service.app)
        try:
            service.app.state.engine = SpeechPipeline(
                asr=FakeAsr(["nón lá"]),
                vad=FakeVad(SPEECH),
                policy=SpeechPolicy(),
                provenance=PROVENANCE,
                aligner=aligner,
            )

            # a) Valid shuffled 2-candidate and 3-candidate requests preserve exact candidate order
            for cand_list in (["lón lá", "nón lá"], ["nón lá", "lón lá"], ["bón lá", "nón lá", "lón lá"]):
                res = client.post(
                    "/v1/contrast-scores",
                    files={"file": ("clip.wav", wav_bytes(tone(1.0)), "audio/wav")},
                    data={"candidates": json.dumps(cand_list, ensure_ascii=False)},
                )
                self.assertEqual(res.status_code, 200, cand_list)
                body = res.json()
                self.assertEqual([c["text"] for c in body["candidates"]], cand_list)
                self.assertFalse(body["provenance"]["promptUsed"])
                self.assertFalse(body["calibrated"])
                self.assertIsNone(body["recognitionConfidence"])
                self.assertIsNone(body["confidenceKind"])
                self.assertTrue(all(isinstance(c["meanLogProb"], float) for c in body["candidates"]))
                scores_by_text = {c["text"]: c["meanLogProb"] for c in body["candidates"]}
                self.assertGreater(scores_by_text["nón lá"], scores_by_text["lón lá"])
                self.assertTrue(res.headers.get("X-Correlation-ID"))

            # b) Validation errors -> 400 INVALID_REQUEST and oversized payload -> 413 PAYLOAD_TOO_LARGE
            bad_candidate_payloads = [
                json.dumps(["nón lá"]),
                json.dumps(["a", "b", "c", "d", "e"]),
                "not-valid-json",
                "{}",
                json.dumps(["nón lá", "NÓN  LÁ"], ensure_ascii=False),
                json.dumps(["nón lá", "   "], ensure_ascii=False),
                json.dumps(["nón lá", "lón\x00lá"], ensure_ascii=False),
                json.dumps(["nón lá", "a" * 121], ensure_ascii=False),
            ]
            for raw_cands in bad_candidate_payloads:
                bad_res = client.post(
                    "/v1/contrast-scores",
                    files={"file": ("clip.wav", wav_bytes(tone(1.0)), "audio/wav")},
                    data={"candidates": raw_cands},
                )
                self.assertEqual(bad_res.status_code, 400, raw_cands)
                self.assertEqual(bad_res.json()["code"], "INVALID_REQUEST", raw_cands)

            missing_form = client.post(
                "/v1/contrast-scores",
                files={"file": ("clip.wav", wav_bytes(tone(1.0)), "audio/wav")},
            )
            self.assertEqual(missing_form.status_code, 400)
            self.assertEqual(missing_form.json()["code"], "INVALID_REQUEST")

            oversized_file = b"x" * (service.MAX_PAYLOAD_BYTES + 8)
            too_large_res = client.post(
                "/v1/contrast-scores",
                files={"file": ("big.wav", oversized_file, "audio/wav")},
                data={"candidates": json.dumps(["lón lá", "nón lá"])},
            )
            self.assertEqual(too_large_res.status_code, 413)
            self.assertEqual(too_large_res.json()["code"], "PAYLOAD_TOO_LARGE")

            # c) Silence / NO_SPEECH audio -> 200 with speechDetected: False and meanLogProb: None
            service.app.state.engine = SpeechPipeline(
                asr=FakeAsr(["nón lá"]),
                vad=FakeVad([]),
                policy=SpeechPolicy(),
                provenance=PROVENANCE,
                aligner=aligner,
            )
            silence_res = client.post(
                "/v1/contrast-scores",
                files={"file": ("silence.wav", wav_bytes(tone(1.0)), "audio/wav")},
                data={"candidates": json.dumps(["lón lá", "nón lá"], ensure_ascii=False)},
            )
            self.assertEqual(silence_res.status_code, 200)
            silence_body = silence_res.json()
            self.assertFalse(silence_body["quality"]["speechDetected"])
            self.assertEqual(silence_body["quality"]["code"], "NO_SPEECH")
            self.assertEqual(
                silence_body["candidates"],
                [
                    {"text": "lón lá", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0},
                    {"text": "nón lá", "meanLogProb": None, "minTokenProb": None, "tokenCount": 0},
                ],
            )

            # d) Concurrent lock busy -> 503 MODEL_BUSY (both engine.lock and in_flight_transcriptions guard)
            busy_engine = service.app.state.engine
            busy_engine.lock.acquire()
            try:
                locked_res = client.post(
                    "/v1/contrast-scores",
                    files={"file": ("clip.wav", wav_bytes(tone(1.0)), "audio/wav")},
                    data={"candidates": json.dumps(["lón lá", "nón lá"])},
                )
                self.assertEqual(locked_res.status_code, 503)
                self.assertEqual(locked_res.json()["code"], "MODEL_BUSY")
                self.assertEqual(locked_res.headers.get("Connection"), "close")
            finally:
                busy_engine.lock.release()

            service.app.state.in_flight_transcriptions = 1
            try:
                inflight_res = client.post(
                    "/v1/contrast-scores",
                    files={"file": ("clip.wav", wav_bytes(tone(1.0)), "audio/wav")},
                    data={"candidates": json.dumps(["lón lá", "nón lá"])},
                )
                self.assertEqual(inflight_res.status_code, 503)
                self.assertEqual(inflight_res.json()["code"], "MODEL_BUSY")
                self.assertEqual(inflight_res.headers.get("Connection"), "close")
            finally:
                service.app.state.in_flight_transcriptions = 0
        finally:
            service.app.state.engine = prev_engine
            service.app.state.in_flight_transcriptions = prev_inflight

    def test_fast_partial_skips_generate_returns_word_log_probs_and_keeps_decode_passes_zero(self):
        from fastapi.testclient import TestClient

        import app as service
        from engine import _slice_word_log_probs

        generate_calls = []
        align_calls = []

        class SubwordTokenizer:
            def __init__(self, hf_tok, multilingual, task=None, language=None):
                self.sot_sequence = [50258, 50278, 50359]
                self.sot_sequence_including_notimestamps = [50258, 50278, 50359, 50363]
                self.eot = 50257

            def encode(self, text):
                word_map = {
                    "con": [11, 12],
                    "chào": [21],
                    "mẹ": [31, 32],
                    "còn": [41, 42],
                }
                toks = []
                for w in text.strip().split():
                    toks.extend(word_map.get(w, [99]))
                return toks

            def decode(self, ids):
                return "con chào mẹ"

        class StubCt2Model:
            is_multilingual = True

            def generate(self, enc, prompts, **kwargs):
                generate_calls.append(kwargs)
                return [SimpleNamespace(sequences_ids=[[11, 12, 21, 31, 32, 50257]])]

            def align(self, enc, sot_sequence, text_tokens, num_frames):
                align_calls.append((len(text_tokens), num_frames))
                out = []
                for seq in text_tokens:
                    if seq[0] == 11:
                        out.append(SimpleNamespace(text_token_probs=[0.90, 0.80, 0.70, 0.01, 0.02]))
                    else:
                        out.append(SimpleNamespace(text_token_probs=[0.05, 0.04, 0.65, 0.01, 0.02]))
                return out

        class StubFeatureExtractor:
            nb_max_frames = 3000

            def __call__(self, samples):
                return np.zeros((80, 160), dtype=np.float32)

        class StubWhisper:
            hf_tokenizer = object()
            model = StubCt2Model()
            feature_extractor = StubFeatureExtractor()

            def encode(self, padded_feats):
                return "encoded-view"

        eng = object.__new__(SpeechEngine)
        eng.model = StubWhisper()
        eng._align_tokenizers = {}
        SpeechPipeline.__init__(
            eng,
            asr=lambda *a, **k: (_ for _ in ()).throw(AssertionError("ASR transcribe must not run")),
            vad=FakeVad(SPEECH),
            policy=SpeechPolicy(),
            provenance=PROVENANCE,
            aligner=eng._faster_whisper_align,
        )

        with patch("faster_whisper.tokenizer.Tokenizer", SubwordTokenizer):
            fast_res = eng.score_candidates(
                wav_bytes(tone(1.0)),
                ["con chào mẹ", "còn chào mẹ"],
                fast_partial=True,
            )
            full_res = eng.score_candidates(
                wav_bytes(tone(1.0)),
                ["con chào mẹ", "còn chào mẹ"],
                fast_partial=False,
            )

        # fast_partial=True skips generate() completely and keeps decodePasses == 0
        self.assertEqual(len(generate_calls), 1)
        self.assertEqual(generate_calls[0]["max_length"], 13)  # min(32, max(12, 5 + 8))
        self.assertEqual(fast_res["rawSignals"]["decodePasses"], 0)
        self.assertTrue(fast_res["rawSignals"].get("fastPartial"))
        self.assertIsNone(fast_res["transcript"])
        self.assertEqual(fast_res["asrOutcome"], "EMPTY")

        target_cand = fast_res["candidates"][0]
        foil_cand = fast_res["candidates"][1]
        self.assertEqual(len(target_cand["wordLogProbs"]), 3)
        self.assertEqual(len(foil_cand["wordLogProbs"]), 3)
        self.assertAlmostEqual(
            target_cand["wordLogProbs"][0],
            round(float(np.mean(np.log([0.90, 0.80]))), 4),
        )
        self.assertAlmostEqual(
            target_cand["wordLogProbs"][1],
            round(float(np.log(0.70)), 4),
        )
        self.assertAlmostEqual(
            target_cand["wordLogProbs"][2],
            round(float(np.mean(np.log([0.01, 0.02]))), 4),
        )
        self.assertGreater(target_cand["wordLogProbs"][0], foil_cand["wordLogProbs"][0])

        # fast_partial=False runs generate(), sets decodePasses == 1, and always includes wordLogProbs
        self.assertEqual(full_res["rawSignals"]["decodePasses"], 1)
        self.assertEqual(full_res["transcript"], "con chào mẹ")
        self.assertIn("wordLogProbs", full_res["candidates"][0])
        self.assertEqual(len(full_res["candidates"][0]["wordLogProbs"]), 3)
        self.assertEqual(full_res["candidates"][0]["wordLogProbs"], target_cand["wordLogProbs"])

        # Fallback proportional split when StubTokenizer token counts do not match 1:1
        class MismatchedStubTok:
            def encode(self, _t):
                return [1, 2, 3, 4]

        fallback_lps = _slice_word_log_probs(
            MismatchedStubTok(),
            "nón lá",
            [1, 2],
            np.array([-0.4, -1.2], dtype=np.float64),
        )
        self.assertEqual(fallback_lps, [-0.4, -1.2])

        # HTTP /v1/contrast-scores form fast_partial=1 skips FakeAsr and returns wordLogProbs
        prev_engine = getattr(service.app.state, "engine", None)
        client = TestClient(service.app)
        try:
            fake_asr = FakeAsr(["nón lá"])
            aligner, _ = self._make_fake_aligner({"lón lá": [0.02, 0.8], "nón lá": [0.92, 0.95]})
            service.app.state.engine = SpeechPipeline(
                asr=fake_asr,
                vad=FakeVad(SPEECH),
                policy=SpeechPolicy(),
                provenance=PROVENANCE,
                aligner=aligner,
            )
            http_res = client.post(
                "/v1/contrast-scores",
                files={"file": ("clip.wav", wav_bytes(tone(1.0)), "audio/wav")},
                data={
                    "candidates": json.dumps(["lón lá", "nón lá"], ensure_ascii=False),
                    "fast_partial": "1",
                },
            )
            self.assertEqual(http_res.status_code, 200)
            http_body = http_res.json()
            self.assertEqual(fake_asr.calls, [])
            self.assertEqual(http_body["rawSignals"]["decodePasses"], 0)
            self.assertTrue(http_body["rawSignals"]["fastPartial"])
            self.assertTrue(all(len(c["wordLogProbs"]) == 2 for c in http_body["candidates"]))
        finally:
            service.app.state.engine = prev_engine

    def test_v42_short_clip_beam2_without_timestamps_and_child_vtln_f0_normalization(self):
        import time

        captured_calls = []

        class CapturingWhisperModel:
            def transcribe(self, samples, **kwargs):
                captured_calls.append({"len": int(samples.shape[0]), **kwargs})
                return iter([segment("nón lá")]), SimpleNamespace(language_probability=0.99)

        eng = object.__new__(SpeechEngine)
        eng.model = CapturingWhisperModel()

        # 1. Short clip (<= 5s) with SPEECH_BEAM_SIZE unset uses effective beam_size=2 and without_timestamps=True
        with patch.dict("os.environ", {"SPEECH_BEAM_SIZE": ""}, clear=False):
            eng._faster_whisper_asr(
                np.zeros(2 * RATE, dtype=np.float32),
                language="vi",
                beam_size=5,
                vad_filter=False,
                vad_parameters=None,
            )
            self.assertEqual(captured_calls[-1]["beam_size"], 2)
            self.assertTrue(captured_calls[-1]["without_timestamps"])

            # Long clip (> 5s) preserves requested beam_size=5
            eng._faster_whisper_asr(
                np.zeros(6 * RATE, dtype=np.float32),
                language="vi",
                beam_size=5,
                vad_filter=False,
                vad_parameters=None,
            )
            self.assertEqual(captured_calls[-1]["beam_size"], 5)

        # Explicit SPEECH_BEAM_SIZE in environment overrides adaptive short-clip beam clamping
        with patch.dict("os.environ", {"SPEECH_BEAM_SIZE": "4"}, clear=False):
            eng._faster_whisper_asr(
                np.zeros(2 * RATE, dtype=np.float32),
                language="vi",
                beam_size=4,
                vad_filter=False,
                vad_parameters=None,
            )
            self.assertEqual(captured_calls[-1]["beam_size"], 4)

        # 2. Vectorized voiced F0 estimator & child-VTLN acoustic normalizer
        def harmonic_vowel(f0_hz: float, seconds: float = 1.2) -> np.ndarray:
            t = np.arange(int(seconds * RATE), dtype=np.float32) / float(RATE)
            sig = (
                0.55 * np.sin(2.0 * np.pi * f0_hz * t)
                + 0.30 * np.sin(2.0 * np.pi * 2.0 * f0_hz * t)
                + 0.18 * np.sin(2.0 * np.pi * 3.0 * f0_hz * t)
                + 0.10 * np.sin(2.0 * np.pi * 4.0 * f0_hz * t)
            )
            return (sig * 0.22).astype(np.float32)

        self.assertEqual(estimate_voiced_f0_hz_fast(np.zeros(RATE, dtype=np.float32)), 0.0)
        self.assertEqual(estimate_voiced_f0_hz_fast(np.zeros(128, dtype=np.float32)), 0.0)

        adult_male = harmonic_vowel(145.0)
        adult_female = harmonic_vowel(210.0)
        child_high = harmonic_vowel(305.0)

        f0_male = estimate_voiced_f0_hz_fast(adult_male)
        f0_female = estimate_voiced_f0_hz_fast(adult_female)
        t0 = time.perf_counter()
        f0_child = estimate_voiced_f0_hz_fast(child_high)
        norm_child = normalize_high_pitch_child_audio(child_high, f0_child)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        self.assertAlmostEqual(f0_male, 145.0, delta=2.0)
        self.assertAlmostEqual(f0_female, 210.0, delta=2.5)
        self.assertAlmostEqual(f0_child, 305.0, delta=3.0)
        self.assertLess(f0_female, CHILD_F0_THRESHOLD_HZ)
        self.assertGreaterEqual(f0_child, CHILD_F0_THRESHOLD_HZ)

        # Adult signals (< 252 Hz) incur zero modification
        untouched_female = normalize_high_pitch_child_audio(adult_female, f0_female)
        self.assertTrue(np.array_equal(untouched_female, adult_female))

        # High-pitch child signal (>= 252 Hz) shifts F0 down to ~CHILD_TARGET_F0_HZ (236 Hz) in < 10 ms
        f0_after = estimate_voiced_f0_hz_fast(norm_child)
        self.assertAlmostEqual(f0_after, CHILD_TARGET_F0_HZ, delta=4.0)
        self.assertLess(f0_after, CHILD_F0_THRESHOLD_HZ)
        self.assertEqual(norm_child.dtype, np.float32)
        self.assertLess(elapsed_ms, 15.0)

        # Pure 440 Hz narrowband test tone stays untouched inside SpeechEngine._prepare_acoustic_view,
        # whereas multi-harmonic child vowel is normalized
        pure_440 = (tone(1.0, amplitude=8000, frequency=440) / 32768.0).astype(np.float32)
        self.assertTrue(np.array_equal(SpeechEngine._prepare_acoustic_view(pure_440), pure_440))
        prepared_child = SpeechEngine._prepare_acoustic_view(child_high)
        self.assertGreater(prepared_child.shape[0], child_high.shape[0])
        self.assertAlmostEqual(estimate_voiced_f0_hz_fast(prepared_child), CHILD_TARGET_F0_HZ, delta=4.0)

    def test_v42_r1_borderline_248hz_child_480hz_octave_guard_and_raw_signals_telemetry(self):
        from fastapi.testclient import TestClient

        import app as service

        self.assertEqual(CHILD_F0_THRESHOLD_HZ, 245.0)
        self.assertEqual(CHILD_TARGET_F0_HZ, 232.0)

        def harmonic_voice(f0_hz: float, seconds: float = 1.2, subharmonic: float = 0.0) -> np.ndarray:
            t = np.arange(int(seconds * RATE), dtype=np.float32) / float(RATE)
            sig = (
                0.55 * np.sin(2.0 * np.pi * f0_hz * t)
                + 0.30 * np.sin(2.0 * np.pi * 2.0 * f0_hz * t)
                + 0.18 * np.sin(2.0 * np.pi * 3.0 * f0_hz * t)
                + 0.10 * np.sin(2.0 * np.pi * 4.0 * f0_hz * t)
            )
            if subharmonic > 0.0:
                sig = sig + subharmonic * np.sin(2.0 * np.pi * 0.5 * f0_hz * t)
            return (sig * 0.22).astype(np.float32)

        # 1. Borderline child voice at 248 Hz (previously missed under 252 Hz threshold) normalizes to ~232 Hz
        child_248 = harmonic_voice(248.0)
        f0_248 = estimate_voiced_f0_hz_fast(child_248)
        self.assertAlmostEqual(f0_248, 248.0, delta=2.5)
        self.assertGreaterEqual(f0_248, CHILD_F0_THRESHOLD_HZ)
        norm_248 = SpeechEngine._prepare_acoustic_view(child_248)
        self.assertGreater(norm_248.shape[0], child_248.shape[0])
        f0_248_after = estimate_voiced_f0_hz_fast(norm_248)
        self.assertAlmostEqual(f0_248_after, CHILD_TARGET_F0_HZ, delta=4.0)
        self.assertLess(f0_248_after, CHILD_F0_THRESHOLD_HZ)

        # 2. High-child Vietnamese Sắc / Ngã tone at 480 Hz (clean & glottal subharmonic shimmer) never octave-halves to 240 Hz
        for sub_amp in (0.0, 0.14):
            child_480 = harmonic_voice(480.0, subharmonic=sub_amp)
            f0_480 = estimate_voiced_f0_hz_fast(child_480)
            self.assertAlmostEqual(f0_480, 480.0, delta=4.0)
            self.assertGreaterEqual(f0_480, CHILD_F0_THRESHOLD_HZ)
            norm_480 = SpeechEngine._prepare_acoustic_view(child_480)
            self.assertGreater(norm_480.shape[0], child_480.shape[0])

        # 3. Adult female 210 Hz stays untouched; pure 440 Hz sine wave stays bypassed
        adult_210 = harmonic_voice(210.0)
        self.assertTrue(np.array_equal(SpeechEngine._prepare_acoustic_view(adult_210), adult_210))

        # 4. Transparent acoustic traceability in rawSignals across /v1/transcriptions and /v1/contrast-scores
        class StubTokenizer:
            def __init__(self, hf_tok, multilingual, task=None, language=None):
                self.sot_sequence = [50258, 50278, 50359]
                self.sot_sequence_including_notimestamps = [50258, 50278, 50359, 50363]
                self.eot = 50257

            def encode(self, text):
                return [11, 12] if "sắc" in text else [21, 22]

            def decode(self, ids):
                return "cầm sách"

        class StubCt2Model:
            is_multilingual = True

            def generate(self, enc, prompts, **kwargs):
                return [SimpleNamespace(sequences_ids=[[11, 12, 50257]])]

            def align(self, enc, sot_sequence, text_tokens, num_frames):
                return [SimpleNamespace(text_token_probs=[0.91, 0.88]) for _ in text_tokens]

        class StubFeatureExtractor:
            nb_max_frames = 3000

            def __call__(self, samples):
                return np.zeros((80, 140), dtype=np.float32)

        class StubWhisperModel:
            hf_tokenizer = object()
            model = StubCt2Model()
            feature_extractor = StubFeatureExtractor()

            def encode(self, padded_feats):
                return "encoded-view"

            def transcribe(self, samples, **kwargs):
                return iter([segment("cầm sách")]), SimpleNamespace(language_probability=0.98)

        eng = object.__new__(SpeechEngine)
        eng.model = StubWhisperModel()
        eng._align_tokenizers = {}
        SpeechPipeline.__init__(
            eng,
            asr=eng._faster_whisper_asr,
            vad=FakeVad(SPEECH),
            policy=SpeechPolicy(),
            provenance=PROVENANCE,
            aligner=eng._faster_whisper_align,
        )
        expected_preproc = eng.preprocessing_version
        self.assertTrue(expected_preproc.startswith("decode-mono16k-quality-v2;gain="))

        adult_wav = wav_bytes((adult_210 * 32767.0).astype("<i2"))
        child_248_wav = wav_bytes((child_248 * 32767.0).astype("<i2"))
        child_480_wav = wav_bytes((harmonic_voice(480.0, subharmonic=0.14) * 32767.0).astype("<i2"))
        silence_wav = wav_bytes(np.zeros(RATE, dtype="<i2"))

        prev_engine = getattr(service.app.state, "engine", None)
        client = TestClient(service.app)
        try:
            service.app.state.engine = eng
            with patch("faster_whisper.tokenizer.Tokenizer", StubTokenizer):
                # /v1/transcriptions on adult 210 Hz -> childPitchNormalized: False
                tr_adult = client.post(
                    "/v1/transcriptions",
                    files={"file": ("adult.wav", adult_wav, "audio/wav")},
                )
                self.assertEqual(tr_adult.status_code, 200)
                tr_adult_body = tr_adult.json()
                self.assertEqual(tr_adult_body["provenance"]["preprocessingVersion"], expected_preproc)
                self.assertFalse(tr_adult_body["rawSignals"]["childPitchNormalized"])
                self.assertAlmostEqual(tr_adult_body["rawSignals"]["estimatedVoicedF0Hz"], 210.0, delta=3.0)

                # /v1/transcriptions on borderline 248 Hz child -> childPitchNormalized: True
                tr_248 = client.post(
                    "/v1/transcriptions",
                    files={"file": ("child248.wav", child_248_wav, "audio/wav")},
                )
                self.assertEqual(tr_248.status_code, 200)
                tr_248_body = tr_248.json()
                self.assertEqual(tr_248_body["provenance"]["preprocessingVersion"], expected_preproc)
                self.assertTrue(tr_248_body["rawSignals"]["childPitchNormalized"])
                self.assertAlmostEqual(tr_248_body["rawSignals"]["estimatedVoicedF0Hz"], 248.0, delta=3.0)

                # /v1/contrast-scores on 480 Hz high-child Sắc tone (both full & fast_partial) -> childPitchNormalized: True
                for fast_flag in ("0", "1"):
                    cs_480 = client.post(
                        "/v1/contrast-scores",
                        files={"file": ("child480.wav", child_480_wav, "audio/wav")},
                        data={
                            "candidates": json.dumps(["cầm sách", "cằm sách"], ensure_ascii=False),
                            "fast_partial": fast_flag,
                        },
                    )
                    self.assertEqual(cs_480.status_code, 200)
                    cs_480_body = cs_480.json()
                    self.assertEqual(cs_480_body["provenance"]["preprocessingVersion"], expected_preproc)
                    self.assertTrue(cs_480_body["rawSignals"]["childPitchNormalized"])
                    self.assertAlmostEqual(cs_480_body["rawSignals"]["estimatedVoicedF0Hz"], 480.0, delta=4.5)

                # Silence / SKIPPED_QUALITY -> estimatedVoicedF0Hz: None, childPitchNormalized: False
                tr_sil = client.post(
                    "/v1/transcriptions",
                    files={"file": ("silence.wav", silence_wav, "audio/wav")},
                )
                self.assertEqual(tr_sil.status_code, 200)
                tr_sil_body = tr_sil.json()
                self.assertIsNone(tr_sil_body["rawSignals"]["estimatedVoicedF0Hz"])
                self.assertFalse(tr_sil_body["rawSignals"]["childPitchNormalized"])
        finally:
            service.app.state.engine = prev_engine

    def test_pronunciation_pre_multipart_concurrency_guard_and_vps_resource_limits(self):
        import asyncio
        from fastapi.testclient import TestClient

        import app as service

        prev_engine = getattr(service.app.state, "engine", None)
        prev_pron_scorer = getattr(service.app.state, "pron_scorer", None)
        prev_inflight_tr = getattr(service.app.state, "in_flight_transcriptions", 0)
        prev_inflight_pron = getattr(service.app.state, "in_flight_pronunciations", 0)
        client = TestClient(service.app)

        observed_inflight_during_score = []
        observed_quick_max_durs = []

        class StubPronScorer:
            model_id = "wav2vec2-vi-north-pron-v2"
            thresholds = SimpleNamespace(calibrated=True)

            def __init__(self, should_fail: bool = False):
                self.should_fail = should_fail

            def score_payload(self, payload, target_text, profile):
                observed_inflight_during_score.append(int(getattr(service.app.state, "in_flight_pronunciations", 0)))
                if self.should_fail:
                    raise RuntimeError("simulated-onnx-error")
                return {
                    "targetText": target_text,
                    "learnerProfile": profile,
                    "overallVerdict": "CORRECT",
                    "coachingHint": "Con đọc rõ tiếng rồi!",
                    "syllables": [],
                    "latencyMs": 12.5,
                    "modelId": self.model_id,
                    "calibrated": True,
                }

            def score_quick_payload(self, payload, norm_target, cand_list, profile, max_dur):
                observed_inflight_during_score.append(int(getattr(service.app.state, "in_flight_pronunciations", 0)))
                observed_quick_max_durs.append(max_dur)
                if self.should_fail:
                    raise RuntimeError("simulated-onnx-error")
                eval_target = norm_target or (cand_list[0] if cand_list else "nón")
                return {
                    "matchedText": eval_target,
                    "matchedIndex": 0,
                    "targetText": eval_target,
                    "verdict": "CORRECT",
                    "syllables": [],
                    "coachingHint": "Con đọc rõ tiếng rồi!",
                    "latencyMs": 10.2,
                    "modelId": self.model_id,
                    "calibrated": True,
                }

        try:
            service.app.state.engine = pipeline(FakeAsr(["nón lá"]), FakeVad(SPEECH))
            service.app.state.pron_scorer = StubPronScorer()
            service.app.state.in_flight_transcriptions = 0
            service.app.state.in_flight_pronunciations = 0

            # 1. Normal execution claims slot (=1 during call) and resets cleanly to 0 in finally
            ok_score = client.post(
                "/pronunciation/score",
                files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                data={"target_text": "nón lá", "learner_profile": "NORTH_STANDARD"},
            )
            self.assertEqual(ok_score.status_code, 200)
            self.assertEqual(observed_inflight_during_score[-1], 1)
            self.assertEqual(service.app.state.in_flight_pronunciations, 0)

            ok_quick = client.post(
                "/pronunciation/quick",
                files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                data={"candidates": json.dumps(["nón", "lón"], ensure_ascii=False)},
            )
            self.assertEqual(ok_quick.status_code, 200)
            self.assertEqual(observed_inflight_during_score[-1], 1)
            self.assertAlmostEqual(observed_quick_max_durs[-1], 1.5, places=3)
            self.assertIn("audioQuality", ok_quick.json())
            self.assertIn("audioQuality", ok_score.json())
            self.assertEqual(service.app.state.in_flight_pronunciations, 0)

            # Verify max_duration_seconds clamping [0.4, 15.0] and 400 INVALID_REQUEST on NaN
            for raw_val, expected_clamped in (("4.5", 4.5), ("25.0", 15.0), ("0.1", 0.4)):
                flex_q = client.post(
                    "/pronunciation/quick",
                    files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                    data={"target_text": "nón lá", "max_duration_seconds": raw_val},
                )
                self.assertEqual(flex_q.status_code, 200)
                self.assertAlmostEqual(observed_quick_max_durs[-1], expected_clamped, places=3)

            bad_nan_q = client.post(
                "/pronunciation/quick",
                files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                data={"target_text": "nón lá", "max_duration_seconds": "nan"},
            )
            self.assertEqual(bad_nan_q.status_code, 400)
            self.assertEqual(bad_nan_q.json()["code"], "INVALID_REQUEST")
            self.assertEqual(service.app.state.in_flight_pronunciations, 0)

            # Reset in finally even when downstream scorer raises an exception (500 MODEL_ERROR)
            service.app.state.pron_scorer = StubPronScorer(should_fail=True)
            err_score = client.post(
                "/pronunciation/score",
                files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                data={"target_text": "nón lá"},
            )
            self.assertEqual(err_score.status_code, 500)
            self.assertEqual(service.app.state.in_flight_pronunciations, 0)
            service.app.state.pron_scorer = StubPronScorer(should_fail=False)

            # 2. Default SPEECH_MAX_INFLIGHT_PRON=2: in_flight_pronunciations == 2 rejects both /pronunciation/score and /pronunciation/quick with 503 MODEL_BUSY
            service.app.state.in_flight_pronunciations = 2
            for path, form_data in (
                ("/pronunciation/score", {"target_text": "nón lá"}),
                ("/pronunciation/quick", {"candidates": json.dumps(["nón", "lón"], ensure_ascii=False)}),
            ):
                busy_res = client.post(
                    path,
                    files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                    data=form_data,
                )
                self.assertEqual(busy_res.status_code, 503, path)
                self.assertEqual(busy_res.json()["code"], "MODEL_BUSY", path)
                self.assertEqual(busy_res.headers.get("Connection"), "close", path)
                self.assertEqual(service.app.state.in_flight_pronunciations, 2, path)

            # 3. Direct ASGI proof that PayloadLimitMiddleware rejects BEFORE reading any multipart body bytes
            async def verify_pre_body_rejection(path: str):
                sent_messages = []

                async def fail_receive():
                    raise AssertionError("Multipart body receive() must NOT be called when MODEL_BUSY")

                async def capture_send(msg):
                    sent_messages.append(msg)

                mw = service.PayloadLimitMiddleware(
                    lambda *a, **k: (_ for _ in ()).throw(AssertionError("Downstream app must not run")),
                    max_bytes=service.MAX_PAYLOAD_BYTES + service.MULTIPART_OVERHEAD_BYTES,
                )
                scope = {
                    "type": "http",
                    "method": "POST",
                    "path": path,
                    "headers": [
                        (b"content-type", b"multipart/form-data; boundary=----testboundary"),
                        (b"content-length", b"4096"),
                    ],
                    "app": service.app,
                }
                await mw(scope, fail_receive, capture_send)
                self.assertEqual(sent_messages[0]["status"], 503)
                body_bytes = b"".join(m.get("body", b"") for m in sent_messages if m["type"] == "http.response.body")
                parsed = json.loads(body_bytes.decode("utf-8"))
                self.assertEqual(parsed["code"], "MODEL_BUSY")

            asyncio.run(verify_pre_body_rejection("/pronunciation/score"))
            asyncio.run(verify_pre_body_rejection("/pronunciation/quick"))

            # 4. SPEECH_MAX_INFLIGHT_PRON=1 enforces single-slot limit
            service.app.state.in_flight_pronunciations = 1
            with patch.dict("os.environ", {"SPEECH_MAX_INFLIGHT_PRON": "1"}, clear=False):
                for path, form_data in (
                    ("/pronunciation/score", {"target_text": "nón lá"}),
                    ("/pronunciation/quick", {"candidates": json.dumps(["nón", "lón"], ensure_ascii=False)}),
                ):
                    one_slot_busy = client.post(
                        path,
                        files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                        data=form_data,
                    )
                    self.assertEqual(one_slot_busy.status_code, 503, path)
                    self.assertEqual(one_slot_busy.json()["code"], "MODEL_BUSY", path)
            service.app.state.in_flight_pronunciations = 0

            # 5. SPEECH_FALLBACK_WHISPER=1 checks Whisper engine_lock and in_flight_transcriptions >= 1
            with patch.dict("os.environ", {"SPEECH_FALLBACK_WHISPER": "1"}, clear=False):
                service.app.state.in_flight_transcriptions = 1
                try:
                    fb_busy_res = client.post(
                        "/pronunciation/score",
                        files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                        data={"target_text": "nón lá"},
                    )
                    self.assertEqual(fb_busy_res.status_code, 503)
                    self.assertEqual(fb_busy_res.json()["code"], "MODEL_BUSY")
                finally:
                    service.app.state.in_flight_transcriptions = 0

                service.app.state.engine.lock.acquire()
                try:
                    fb_lock_res = client.post(
                        "/pronunciation/quick",
                        files={"file": ("clip.wav", wav_bytes(tone(0.6)), "audio/wav")},
                        data={"candidates": json.dumps(["nón", "lón"], ensure_ascii=False)},
                    )
                    self.assertEqual(fb_lock_res.status_code, 503)
                    self.assertEqual(fb_lock_res.json()["code"], "MODEL_BUSY")
                finally:
                    service.app.state.engine.lock.release()
                self.assertEqual(service.app.state.in_flight_pronunciations, 0)

            # 6. VPS resource compose pins SPEECH_MAX_INFLIGHT_PRON="1" and SPEECH_PRON_THREADS="2"
            vps_compose = (ROOT / "infra" / "vps" / "docker-compose.resources.yml").read_text(encoding="utf-8")
            self.assertIn('SPEECH_MAX_INFLIGHT_PRON: "1"', vps_compose)
            self.assertIn('SPEECH_PRON_THREADS: "2"', vps_compose)
        finally:
            service.app.state.engine = prev_engine
            service.app.state.pron_scorer = prev_pron_scorer
            service.app.state.in_flight_transcriptions = prev_inflight_tr
            service.app.state.in_flight_pronunciations = prev_inflight_pron


if __name__ == "__main__":
    unittest.main()
