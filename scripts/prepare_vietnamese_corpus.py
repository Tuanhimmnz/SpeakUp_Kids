"""Prepare a speaker-disjoint Vietnamese CC0-1.0 audio corpus from Wikimedia Commons.

Evidence class: REAL-MODEL SMOKE / OPEN-LICENSE VIETNAMESE CORPUS (Lingua Libre CC0-1.0).
This is NOT a child-speech dataset; zero child audio or personal child data is used.

Queries MediaWiki API on ``commons.wikimedia.org`` for recordings in
``Category:Lingua_Libre_pronunciation-vie``, verifies ``LicenseShortName == "CC0"``,
normalizes each clip to 16-bit PCM 16 kHz mono WAV inside ``.cache/fixtures/vi-corpus/``,
and adds deterministic synthetic negative boundary clips.

Honest upstream metadata rule (A4.1-A4.6):
- A ``CC0`` license on Wikimedia Commons proves copyright permission ONLY; it does NOT
  automatically prove contributor age or human-listener transcript verification.
- Unless an explicit attestation map (``--attestations <json>`` / ``attestation_map``) is supplied,
  records default to ``ageGroup="UNKNOWN_UPSTREAM_AGE"``,
  ``speakerAgeAttestation="UNVERIFIED_WIKIMEDIA_CONTRIBUTOR"``,
  ``promptTranscript=word``, ``humanVerifiedTranscript=None``, and
  ``transcriptVerificationStatus="UPSTREAM_FILENAME_PROMPT_ONLY"``.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import sys
from typing import Any
import unicodedata
import urllib.parse
import urllib.request
import wave

import av
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.speech_training.text_norm import normalize_vi_keep_tones  # noqa: E402
CORPUS_DIR = ROOT / ".cache" / "fixtures" / "vi-corpus"
RAW_DIR = CORPUS_DIR / "raw"
DEFAULT_MANIFEST_PATH = ROOT / "docs" / "evidence" / "vietnamese-benchmark-manifest.json"

COMMONS_API_URL = "https://commons.wikimedia.org/w/api.php"
LINGUA_LIBRE_CATEGORY = "Category:Lingua Libre pronunciation-vie"
USER_AGENT = "SpeakUpKidsBenchmark/1.0 (https://commons.wikimedia.org; academic-thesis-cc0-verification)"
ALLOWED_COMMONS_HOSTS = frozenset({"commons.wikimedia.org", "upload.wikimedia.org"})
MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024
SAMPLE_RATE = 16000
MIN_CLIP_SECONDS = 0.45
PAD_TARGET_SECONDS = 0.50
MAX_CLIP_SECONDS = 14.50

# Speaker A (dev split) and Speaker B (holdout split) are strictly disjoint Lingua Libre contributors.
SPEAKER_A_COMMONS = "Jessica Nguyen (Pamputt)"
SPEAKER_A_PSEUDONYM = "vi-adult-cc0-spkA"

SPEAKER_B_COMMONS = "Penn Zero MSSJ"
SPEAKER_B_PSEUDONYM = "vi-adult-cc0-spkB"

DEV_WORDS: tuple[tuple[str, str], ...] = (
    ("con_cho", "con chó"),
    ("ngoi_sao", "ngôi sao"),
    ("mat_troi", "mặt trời"),
    ("mat_trang", "mặt trăng"),
    ("gia_dinh", "gia đình"),
    ("buoi_sang", "buổi sáng"),
    ("anh_em", "anh em"),
    ("may_bay", "máy bay"),
    ("meo", "mèo"),
    ("ca", "cá"),
    ("tao", "táo"),
    ("hoa", "hoa"),
    ("nha", "nhà"),
    ("sua", "sữa"),
)

DEV_MISMATCH_CASES: tuple[dict[str, object], ...] = (
    {
        "id": "vi-dev-mismatch-lexical-cho-vs-meo",
        "sourceSlug": "con_cho",
        "targetText": "con mèo",
        "acceptedAnswers": ["con mèo"],
        "note": "Lexical mismatch: speaker says 'con chó' against target 'con mèo'",
    },
    {
        "id": "vi-dev-mismatch-negation-ngoi-sao",
        "sourceSlug": "ngoi_sao",
        "targetText": "không phải ngôi sao",
        "acceptedAnswers": ["không phải ngôi sao"],
        "note": "Negation mismatch: speaker says 'ngôi sao' against 'không phải ngôi sao'",
    },
    {
        "id": "vi-dev-mismatch-tone-meo-vs-meo-sac",
        "sourceSlug": "meo",
        "targetText": "méo",
        "acceptedAnswers": ["méo"],
        "note": "Vietnamese tone minimal pair: 'mèo' (huyền) vs 'méo' (sắc)",
    },
    {
        "id": "vi-dev-mismatch-extra-words-buoi-sang",
        "sourceSlug": "buoi_sang",
        "targetText": "chào buổi sáng ạ",
        "acceptedAnswers": ["chào buổi sáng ạ"],
        "note": "Phrase completeness boundary: 'buổi sáng' vs 'chào buổi sáng ạ'",
    },
)

HOLDOUT_WORDS: tuple[tuple[str, str], ...] = (
    ("meo", "mèo"),
    ("cho", "chó"),
    ("ca", "cá"),
    ("tao", "táo"),
    ("hoa", "hoa"),
    ("bong", "bóng"),
    ("nha", "nhà"),
    ("xe_dap", "xe đạp"),
    ("thanh_pho", "thành phố"),
    ("ban", "bàn"),
    ("cay", "cây"),
    ("nuoc", "nước"),
    ("sua", "sữa"),
    ("vo", "vở"),
)

HOLDOUT_MISMATCH_CASES: tuple[dict[str, object], ...] = (
    {
        "id": "vi-holdout-mismatch-lexical-cho-vs-meo",
        "sourceSlug": "cho",
        "targetText": "con mèo",
        "acceptedAnswers": ["con mèo"],
        "note": "Lexical mismatch on disjoint speaker: 'chó' against 'con mèo'",
    },
    {
        "id": "vi-holdout-mismatch-negation-xe-dap",
        "sourceSlug": "xe_dap",
        "targetText": "không phải xe đạp",
        "acceptedAnswers": ["không phải xe đạp"],
        "note": "Negation mismatch on disjoint speaker: 'xe đạp' against 'không phải xe đạp'",
    },
    {
        "id": "vi-holdout-mismatch-tone-sua-nga-vs-hoi",
        "sourceSlug": "sua",
        "targetText": "sửa",
        "acceptedAnswers": ["sửa"],
        "note": "Vietnamese tone minimal pair: 'sữa' (ngã) vs 'sửa' (hỏi)",
    },
    {
        "id": "vi-holdout-mismatch-extra-words-nha",
        "sourceSlug": "nha",
        "targetText": "ngôi nhà của bé",
        "acceptedAnswers": ["ngôi nhà của bé"],
        "note": "Phrase completeness boundary: 'nhà' vs 'ngôi nhà của bé'",
    },
)


def validate_wikimedia_url(url: str, *, require_upload_commons: bool = False) -> str:
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https":
        raise ValueError(f"UNSAFE_URL_SCHEME:{url}")
    if parsed.username is not None or parsed.password is not None or parsed.port is not None:
        raise ValueError(f"UNSAFE_URL_AUTHORITY:{url}")
    if parsed.hostname not in ALLOWED_COMMONS_HOSTS:
        raise ValueError(f"UNSAFE_URL_HOST:{url}")
    raw_path = parsed.path or ""
    unquoted_path = urllib.parse.unquote(raw_path)
    for candidate_path in (raw_path, unquoted_path):
        if "/.." in candidate_path or "\\.." in candidate_path or candidate_path.endswith(".."):
            raise ValueError(f"UNSAFE_URL_PATH:{url}")
    if require_upload_commons:
        if parsed.hostname != "upload.wikimedia.org" or not raw_path.startswith("/wikipedia/commons/"):
            raise ValueError(f"UNSAFE_AUDIO_DOWNLOAD_URL:{url}")
    return url


def _atomic_write_bytes(path: Path, payload: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.parent / f".{path.name}.tmp-{os.getpid()}"
    try:
        tmp_path.write_bytes(payload)
        os.replace(tmp_path, path)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


_ORIG_URLOPEN = urllib.request.urlopen
MAX_REDIRECT_HOPS = 5


def _ensure_cli_path_inside_root(target: Path, label: str = "CLI_PATH") -> Path:
    root_resolved = ROOT.resolve()
    candidate = target.resolve() if target.is_absolute() else (root_resolved / target).resolve()
    try:
        candidate.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"{label}_OUTSIDE_WORKSPACE:{target}") from exc
    return candidate


class _SafeWikimediaRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, *, require_upload_commons: bool = False, max_hops: int = MAX_REDIRECT_HOPS) -> None:
        super().__init__()
        self._require_upload_commons = require_upload_commons
        self._max_hops = max_hops
        self._hops = 0

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self._hops += 1
        if self._hops > self._max_hops:
            raise ValueError("TOO_MANY_REDIRECTS")
        resolved_target = urllib.parse.urljoin(req.full_url, newurl)
        validate_wikimedia_url(resolved_target, require_upload_commons=self._require_upload_commons)
        return super().redirect_request(req, fp, code, msg, headers, resolved_target)


def _http_get_bytes(
    url: str,
    *,
    require_upload_commons: bool = False,
    max_bytes: int = MAX_DOWNLOAD_BYTES,
) -> bytes:
    validate_wikimedia_url(url, require_upload_commons=require_upload_commons)
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    if urllib.request.urlopen is not _ORIG_URLOPEN:
        open_ctx = urllib.request.urlopen(request, timeout=30)
    else:
        opener = urllib.request.build_opener(
            _SafeWikimediaRedirectHandler(require_upload_commons=require_upload_commons)
        )
        open_ctx = opener.open(request, timeout=30)
    with open_ctx as response:
        final_url = response.geturl() if hasattr(response, "geturl") else None
        if final_url:
            validate_wikimedia_url(final_url, require_upload_commons=require_upload_commons)
        data = response.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError("DOWNLOAD_TOO_LARGE")
    return data


def query_commons_metadata(file_titles: list[str]) -> dict[str, dict]:
    resolved: dict[str, dict] = {}
    for index in range(0, len(file_titles), 25):
        batch = file_titles[index : index + 25]
        params = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": "|".join(batch),
                "prop": "imageinfo|categories",
                "cllimit": "max",
                "clcategories": LINGUA_LIBRE_CATEGORY,
                "iiprop": "url|size|sha1|extmetadata",
                "format": "json",
            }
        )
        payload = json.loads(_http_get_bytes(f"{COMMONS_API_URL}?{params}").decode("utf-8"))
        pages = payload.get("query", {}).get("pages", {})
        for page in pages.values():
            title = page.get("title", "")
            imageinfo_list = page.get("imageinfo") or []
            if not imageinfo_list:
                raise RuntimeError(f"COMMONS_FILE_MISSING:{title}")
            info = imageinfo_list[0]
            categories = {cat.get("title") for cat in (page.get("categories") or [])}
            if LINGUA_LIBRE_CATEGORY not in categories:
                raise RuntimeError(f"COMMONS_CATEGORY_MISMATCH:{title}:{categories}")
            ext = info.get("extmetadata") or {}
            license_short = (ext.get("LicenseShortName") or {}).get("value", "").strip()
            if license_short != "CC0":
                raise RuntimeError(f"LICENSE_NOT_CC0:{title}:{license_short}")
            file_size = int(info["size"])
            if file_size > MAX_DOWNLOAD_BYTES:
                raise ValueError("DOWNLOAD_TOO_LARGE")
            download_url = validate_wikimedia_url(info["url"], require_upload_commons=True)
            description_raw = info.get("descriptionurl", download_url)
            description_url = validate_wikimedia_url(description_raw, require_upload_commons=False)
            resolved[title] = {
                "title": title,
                "downloadUrl": download_url,
                "descriptionUrl": description_url,
                "size": file_size,
                "sha1": info["sha1"],
                "licenseShortName": license_short,
            }
    return resolved


def decode_to_mono16k_int16(raw_bytes: bytes) -> tuple[np.ndarray, float, int]:
    """Decode arbitrary container bytes to 16-bit PCM 16 kHz mono, padding silence ONLY if < 0.45s."""
    with av.open(io.BytesIO(raw_bytes)) as container:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError("NO_AUDIO_STREAM")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
        chunks: list[np.ndarray] = []
        for frame in container.decode(stream):
            for converted in resampler.resample(frame):
                chunks.append(converted.to_ndarray().reshape(-1).astype(np.int16))
        for converted in resampler.resample(None):
            chunks.append(converted.to_ndarray().reshape(-1).astype(np.int16))
    samples = np.concatenate(chunks) if chunks else np.empty(0, dtype=np.int16)
    raw_duration = samples.size / float(SAMPLE_RATE)
    padded_ms = 0
    if raw_duration < MIN_CLIP_SECONDS:
        target_samples = int(round(PAD_TARGET_SECONDS * SAMPLE_RATE))
        deficit = max(0, target_samples - samples.size)
        pad_left = deficit // 2
        pad_right = deficit - pad_left
        samples = np.pad(samples, (pad_left, pad_right), mode="constant", constant_values=0)
        padded_ms = int(round((deficit / float(SAMPLE_RATE)) * 1000.0))
    final_duration = samples.size / float(SAMPLE_RATE)
    if not (MIN_CLIP_SECONDS <= final_duration <= MAX_CLIP_SECONDS):
        raise ValueError(f"CLIP_DURATION_OUT_OF_RANGE:{final_duration:.3f}s")
    return samples, final_duration, padded_ms


def write_wav_mono16k(path: Path, samples: np.ndarray) -> str:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(SAMPLE_RATE)
        writer.writeframes(samples.astype("<i2").tobytes())
    wav_bytes = buf.getvalue()
    _atomic_write_bytes(path, wav_bytes)
    return hashlib.sha256(wav_bytes).hexdigest()


def _scale_to_rms_int16(signal: np.ndarray, target_rms: float) -> np.ndarray:
    rms = float(np.sqrt(np.mean(signal ** 2)))
    scaled = signal * (target_rms / rms) if rms > 0 else signal
    clipped = np.clip(scaled, -0.95, 0.95)
    return (clipped * 32767.0).astype(np.int16)


def _safe_relative_posix(path: Path) -> str:
    try:
        return path.resolve().relative_to(ROOT.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def load_attestation_map(attestations_path: Path) -> dict[str, dict[str, Any]]:
    raw = json.loads(Path(attestations_path).read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        if isinstance(raw.get("attestations"), dict):
            return {
                str(k): dict(v)
                for k, v in raw["attestations"].items()
                if isinstance(v, dict)
            }
        if isinstance(raw.get("items"), list):
            mapped: dict[str, dict[str, Any]] = {}
            for item in raw["items"]:
                if isinstance(item, dict):
                    key = str(
                        item.get("key")
                        or item.get("id")
                        or item.get("wikimediaTitle")
                        or item.get("slug")
                        or ""
                    ).strip()
                    if key:
                        mapped[key] = dict(item)
            return mapped
        return {str(k): dict(v) for k, v in raw.items() if isinstance(v, dict)}
    raise ValueError("INVALID_ATTESTATION_MAP_JSON")


def format_curated_cc0_speaker_alias(idx: int) -> str:
    """Formats `CURATED_CC0` speaker aliases as `vi-cc0-{idx:03d}` (`BE-STD-12`)."""
    return f"vi-cc0-{int(idx):03d}"


def _entry_matches_clip_digest(
    candidate: dict[str, Any],
    *,
    upstream_sha1: str | None = None,
    upstream_sha256: str | None = None,
    wav_sha256: str | None = None,
) -> bool:
    """Requires exact digest binding whenever `audio_sha256` / `wavSha256` / `upstreamSha256` / `upstreamSha1` is specified (`BE-STD-08`)."""
    actual_digests = {
        str(d).strip().lower()
        for d in (upstream_sha1, upstream_sha256, wav_sha256)
        if isinstance(d, str) and d.strip()
    }
    declared_single = (
        candidate.get("audio_sha256")
        or candidate.get("wavSha256")
        or candidate.get("upstreamSha256")
        or candidate.get("upstreamSha1")
    )
    if declared_single is not None:
        if not actual_digests or str(declared_single).strip().lower() not in actual_digests:
            return False
    declared_list = candidate.get("audio_sha256_list") or candidate.get("allowedAudioSha256")
    if isinstance(declared_list, (list, tuple, set)):
        normalized_list = {str(x).strip().lower() for x in declared_list if str(x).strip()}
        if not actual_digests or not (actual_digests & normalized_list):
            return False
    return True


def resolve_clip_attestation(
    *,
    word: str,
    split_name: str,
    slug: str,
    speaker_pseudonym: str,
    wikimedia_title: str,
    upstream_sha1: str | None = None,
    upstream_sha256: str | None = None,
    wav_sha256: str | None = None,
    attestation_map: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    prompt_text = unicodedata.normalize("NFC", word.strip())
    entry: dict[str, Any] | None = None

    if attestation_map:
        candidate_keys = [
            f"{split_name}:{slug}",
            f"vi-{split_name}-{slug}-matched",
            wikimedia_title,
            f"{speaker_pseudonym}:{slug}",
        ]
        for digest in (upstream_sha1, upstream_sha256, wav_sha256):
            if digest:
                candidate_keys.append(digest)
        candidate_keys.append(slug)

        for key in candidate_keys:
            candidate = attestation_map.get(key)
            if isinstance(candidate, dict):
                declared_speaker = (
                    candidate.get("speakerPseudonym")
                    if candidate.get("speakerPseudonym") is not None
                    else candidate.get("speaker_alias")
                )
                if declared_speaker is not None and str(declared_speaker) != speaker_pseudonym:
                    continue
                if not _entry_matches_clip_digest(
                    candidate,
                    upstream_sha1=upstream_sha1,
                    upstream_sha256=upstream_sha256,
                    wav_sha256=wav_sha256,
                ):
                    continue
                entry = candidate
                break

    if entry is not None:
        if (
            entry.get("isChildSpeech") is True
            or entry.get("childSpeakerDetected") is True
            or str(entry.get("ageGroup") or "").strip().upper() == "CHILD"
        ):
            raise ValueError(f"CHILD_SPEECH_FORBIDDEN_IN_OPEN_CORPUS:{wikimedia_title}")

    adult_verified = bool(entry is not None and entry.get("adultSpeakerVerified") is True)
    raw_verified_transcript = entry.get("humanVerifiedTranscript") if entry is not None else None
    verified_text_nfc = (
        unicodedata.normalize("NFC", raw_verified_transcript.strip())
        if isinstance(raw_verified_transcript, str) and raw_verified_transcript.strip()
        else None
    )
    transcript_attested = bool(
        verified_text_nfc is not None
        and normalize_vi_keep_tones(verified_text_nfc) == normalize_vi_keep_tones(prompt_text)
    )

    if adult_verified:
        age_group = "ADULT"
        speaker_age_attestation = "ATTESTED_ADULT_CONTRIBUTOR"
        consent_ref = "PUBLIC_CC0_WIKIMEDIA_LINGUA_LIBRE_ADULT_NO_CHILD_DATA"
    else:
        age_group = "UNKNOWN_UPSTREAM_AGE"
        speaker_age_attestation = "UNVERIFIED_WIKIMEDIA_CONTRIBUTOR"
        consent_ref = "PUBLIC_CC0_WIKIMEDIA_LINGUA_LIBRE_UNVERIFIED_CONTRIBUTOR_AGE"

    if transcript_attested and verified_text_nfc is not None:
        human_verified_transcript: str | None = verified_text_nfc
        ground_truth_transcript: str | None = verified_text_nfc
        transcript_verification_status = "HUMAN_LISTENER_ATTESTED"
    else:
        human_verified_transcript = None
        ground_truth_transcript = None
        transcript_verification_status = "UPSTREAM_FILENAME_PROMPT_ONLY"

    return {
        "ageGroup": age_group,
        "speakerAgeAttestation": speaker_age_attestation,
        "promptTranscript": prompt_text,
        "groundTruthTranscript": ground_truth_transcript,
        "humanVerifiedTranscript": human_verified_transcript,
        "transcriptVerificationStatus": transcript_verification_status,
        "transcript_source": "CATALOG_TARGET_TEXT_HEURISTIC",
        "consentReference": consent_ref,
        "isFullyAttested": bool(adult_verified and transcript_attested),
    }


def build_negative_records(corpus_dir: Path = CORPUS_DIR) -> list[dict]:
    rng = np.random.default_rng(20261029)
    specs = []

    # 1. Digital silence (1.5s)
    silence_samples = np.zeros(int(1.5 * SAMPLE_RATE), dtype=np.int16)
    specs.append(
        (
            "vi-neg-silence-16k",
            "silence_16k.wav",
            silence_samples,
            "NO_SPEECH",
            "Deterministic 1.5s 16kHz mono zero-sample digital silence",
        )
    )

    # 2. Fan / ambient brown noise (2.0s, RMS ~0.025 -> passes raw RMS gate, blocked by Silero VAD)
    count_2s = int(2.0 * SAMPLE_RATE)
    brown = np.cumsum(rng.standard_normal(count_2s))
    brown = brown - np.convolve(brown, np.ones(801) / 801.0, mode="same")
    fan_samples = _scale_to_rms_int16(brown, 0.025)
    specs.append(
        (
            "vi-neg-fan-ambient-16k",
            "fan_ambient_16k.wav",
            fan_samples,
            "NO_SPEECH",
            "Deterministic 2.0s synthetic brown fan noise (RMS=0.025, seed=20261029) testing Silero VAD gate",
        )
    )

    # 3. Taps / clicks (2.0s, RMS ~0.015 -> transient impulses blocked by Silero VAD)
    taps = np.zeros(count_2s, dtype=np.float64)
    for start in rng.integers(0, count_2s - 400, 14):
        taps[start : start + 400] += np.exp(-np.arange(400) / 35.0) * rng.standard_normal(400)
    taps_samples = _scale_to_rms_int16(taps, 0.015)
    specs.append(
        (
            "vi-neg-taps-clicks-16k",
            "taps_clicks_16k.wav",
            taps_samples,
            "NO_SPEECH",
            "Deterministic 2.0s synthetic desk/mic tap transients (RMS=0.015, seed=20261029) testing Silero VAD gate",
        )
    )

    # 4. Pure 440 Hz tone (1.5s, RMS ~0.05 -> non-speech sinusoid blocked by Silero VAD)
    count_15s = int(1.5 * SAMPLE_RATE)
    t = np.arange(count_15s) / float(SAMPLE_RATE)
    sine_samples = _scale_to_rms_int16(np.sin(2.0 * np.pi * 440.0 * t), 0.05)
    specs.append(
        (
            "vi-neg-pure-tone-440hz-16k",
            "pure_tone_440hz_16k.wav",
            sine_samples,
            "NO_SPEECH",
            "Deterministic 1.5s 440Hz pure sine tone (RMS=0.05) testing Silero VAD gate",
        )
    )

    # 5. Clipped waveform (1.0s saturated full-scale)
    clipped_samples = np.full(SAMPLE_RATE, 32767, dtype=np.int16)
    specs.append(
        (
            "vi-neg-clipped-16k",
            "clipped_16k.wav",
            clipped_samples,
            "CLIPPED",
            "Deterministic 1.0s saturated full-scale clipped waveform (clippingRatio=1.0)",
        )
    )

    records: list[dict] = []
    for sample_id, filename, samples, expected_quality, provenance_note in specs:
        out_path = corpus_dir / filename
        wav_sha256 = write_wav_mono16k(out_path, samples)
        rel_path = _safe_relative_posix(out_path)
        records.append(
            {
                "id": sample_id,
                "split": "negative",
                "recordKind": "negative_synthetic",
                "includeInAccuracyMetrics": False,
                "relativePath": rel_path,
                "sha256": wav_sha256,
                "wavSha256": wav_sha256,
                "upstreamSha256": None,
                "durationSeconds": round(samples.size / float(SAMPLE_RATE), 3),
                "speakerPseudonym": "SYNTHETIC_NON_SPEECH",
                "language": "vi",
                "accent": None,
                "ageGroup": "SYNTHETIC",
                "speakerAgeAttestation": "SYNTHETIC_SIGNAL_NO_HUMAN_SPEAKER",
                "promptTranscript": "",
                "groundTruthTranscript": "",
                "humanVerifiedTranscript": None,
                "transcriptVerificationStatus": "SYNTHETIC_NON_SPEECH",
                "transcript_source": "CATALOG_TARGET_TEXT_HEURISTIC",
                "targetText": "con mèo",
                "acceptedAnswers": ["con mèo"],
                "expectedQualityCode": expected_quality,
                "expectedOutcome": "RECORD_AGAIN",
                "sourceUrl": f"local://synthetic/{filename}",
                "commonsPageUrl": None,
                "license": "CC0-1.0",
                "consentReference": "SYNTHETIC_AUDIO_NO_HUMAN_SPEAKER",
                "provenance": provenance_note,
            }
        )
    return records


def _prepare_speaker_split(
    *,
    split_name: str,
    commons_speaker: str,
    speaker_pseudonym: str,
    word_entries: tuple[tuple[str, str], ...],
    mismatch_cases: tuple[dict[str, object], ...],
    attestation_map: dict[str, dict[str, Any]] | None = None,
    corpus_dir: Path = CORPUS_DIR,
) -> list[dict]:
    raw_dir = RAW_DIR if corpus_dir == CORPUS_DIR else (corpus_dir / "raw")
    raw_dir.mkdir(parents=True, exist_ok=True)
    title_by_slug = {
        slug: f"File:LL-Q9199 (vie)-{commons_speaker}-{word}.wav"
        for slug, word in word_entries
    }
    metadata_by_title = query_commons_metadata(list(title_by_slug.values()))

    clip_artifacts: dict[str, dict] = {}
    records: list[dict] = []
    speaker_alias_idx = 1 if split_name == "dev" else 2
    cc0_speaker_alias = format_curated_cc0_speaker_alias(speaker_alias_idx)

    for slug, word in word_entries:
        title = title_by_slug[slug]
        meta = metadata_by_title[title]
        raw_cache_file = raw_dir / f"{split_name}_{speaker_pseudonym}_{slug}.orig.wav"
        if raw_cache_file.is_file():
            raw_bytes = raw_cache_file.read_bytes()
        else:
            raw_bytes = _http_get_bytes(meta["downloadUrl"], require_upload_commons=True)
            _atomic_write_bytes(raw_cache_file, raw_bytes)

        upstream_sha256 = hashlib.sha256(raw_bytes).hexdigest()
        upstream_sha1 = hashlib.sha1(raw_bytes).hexdigest()
        if upstream_sha1 != meta["sha1"]:
            raise RuntimeError(f"UPSTREAM_SHA1_MISMATCH:{title}:{upstream_sha1}!={meta['sha1']}")

        samples, duration_s, padded_ms = decode_to_mono16k_int16(raw_bytes)
        wav_path = corpus_dir / f"{split_name}_{speaker_pseudonym}_{slug}.wav"
        wav_sha256 = write_wav_mono16k(wav_path, samples)
        rel_path = _safe_relative_posix(wav_path)

        pad_note = (
            f"padded {padded_ms}ms digital silence to meet >=0.45s minimum"
            if padded_ms > 0
            else "natural unpadded duration"
        )
        provenance = (
            f"Wikimedia Commons {LINGUA_LIBRE_CATEGORY} (verified LicenseShortName=CC0), "
            f"resampled to 16kHz mono 16-bit PCM WAV ({pad_note})"
        )

        # Redact raw contributor display name into URL-encoded canonical Special:FilePath URI
        encoded_filename = urllib.parse.quote(title.removeprefix("File:").replace(" ", "_"))
        canonical_url = f"https://commons.wikimedia.org/wiki/Special:FilePath/{encoded_filename}"
        commons_page_url = f"https://commons.wikimedia.org/wiki/File:{encoded_filename}"

        attestation = resolve_clip_attestation(
            word=word,
            split_name=split_name,
            slug=slug,
            speaker_pseudonym=speaker_pseudonym,
            wikimedia_title=title,
            upstream_sha1=upstream_sha1,
            upstream_sha256=upstream_sha256,
            wav_sha256=wav_sha256,
            attestation_map=attestation_map,
        )

        artifact = {
            "slug": slug,
            "word": word,
            "relativePath": rel_path,
            "wavSha256": wav_sha256,
            "upstreamSha256": upstream_sha256,
            "durationSeconds": round(duration_s, 3),
            "paddedSilenceMs": padded_ms,
            "sourceUrl": canonical_url,
            "commonsPageUrl": commons_page_url,
            "provenance": provenance,
            "attestation": attestation,
        }
        clip_artifacts[slug] = artifact

        records.append(
            {
                "id": f"vi-{split_name}-{slug}-matched",
                "split": split_name,
                "recordKind": "positive_target",
                "includeInAccuracyMetrics": bool(
                    attestation["humanVerifiedTranscript"] is not None
                ),
                "relativePath": rel_path,
                "sha256": wav_sha256,
                "wavSha256": wav_sha256,
                "upstreamSha256": upstream_sha256,
                "durationSeconds": artifact["durationSeconds"],
                "speakerPseudonym": speaker_pseudonym,
                "speaker_alias": cc0_speaker_alias,
                "language": "vi",
                "accent": "vi-VN",
                "ageGroup": attestation["ageGroup"],
                "speakerAgeAttestation": attestation["speakerAgeAttestation"],
                "promptTranscript": attestation["promptTranscript"],
                "groundTruthTranscript": attestation["groundTruthTranscript"],
                "humanVerifiedTranscript": attestation["humanVerifiedTranscript"],
                "transcriptVerificationStatus": attestation["transcriptVerificationStatus"],
                "transcript_source": "CATALOG_TARGET_TEXT_HEURISTIC",
                "targetText": word,
                "acceptedAnswers": [word],
                "expectedQualityCode": "OK",
                "expectedOutcome": "TARGET_MATCHED",
                "sourceUrl": canonical_url,
                "commonsPageUrl": commons_page_url,
                "license": "CC0-1.0",
                "consentReference": attestation["consentReference"],
                "provenance": provenance,
            }
        )

    for mismatch in mismatch_cases:
        src = clip_artifacts[str(mismatch["sourceSlug"])]
        src_att = src["attestation"]
        records.append(
            {
                "id": str(mismatch["id"]),
                "split": split_name,
                "recordKind": "mismatch_target",
                "includeInAccuracyMetrics": False,
                "relativePath": src["relativePath"],
                "sha256": src["wavSha256"],
                "wavSha256": src["wavSha256"],
                "upstreamSha256": src["upstreamSha256"],
                "durationSeconds": src["durationSeconds"],
                "speakerPseudonym": speaker_pseudonym,
                "speaker_alias": cc0_speaker_alias,
                "language": "vi",
                "accent": "vi-VN",
                "ageGroup": src_att["ageGroup"],
                "speakerAgeAttestation": src_att["speakerAgeAttestation"],
                "promptTranscript": src_att["promptTranscript"],
                "groundTruthTranscript": src_att["groundTruthTranscript"],
                "humanVerifiedTranscript": src_att["humanVerifiedTranscript"],
                "transcriptVerificationStatus": src_att["transcriptVerificationStatus"],
                "transcript_source": "CATALOG_TARGET_TEXT_HEURISTIC",
                "targetText": str(mismatch["targetText"]),
                "acceptedAnswers": list(mismatch["acceptedAnswers"]),
                "expectedQualityCode": "OK",
                "expectedOutcome": "NEEDS_REVIEW",
                "sourceUrl": src["sourceUrl"],
                "commonsPageUrl": src["commonsPageUrl"],
                "license": "CC0-1.0",
                "consentReference": src_att["consentReference"],
                "provenance": f"{src['provenance']}; {mismatch['note']}",
            }
        )

    return records


def build_vietnamese_manifest(
    manifest_path: Path = DEFAULT_MANIFEST_PATH,
    overwrite: bool = False,
    attestation_map: dict[str, dict[str, Any]] | None = None,
    corpus_dir: Path = CORPUS_DIR,
) -> dict:
    if manifest_path.exists() and not overwrite:
        raise FileExistsError(f"REFUSING_TO_OVERWRITE_EVIDENCE:{manifest_path}")

    corpus_dir.mkdir(parents=True, exist_ok=True)
    dev_records = _prepare_speaker_split(
        split_name="dev",
        commons_speaker=SPEAKER_A_COMMONS,
        speaker_pseudonym=SPEAKER_A_PSEUDONYM,
        word_entries=DEV_WORDS,
        mismatch_cases=DEV_MISMATCH_CASES,
        attestation_map=attestation_map,
        corpus_dir=corpus_dir,
    )
    holdout_records = _prepare_speaker_split(
        split_name="holdout",
        commons_speaker=SPEAKER_B_COMMONS,
        speaker_pseudonym=SPEAKER_B_PSEUDONYM,
        word_entries=HOLDOUT_WORDS,
        mismatch_cases=HOLDOUT_MISMATCH_CASES,
        attestation_map=attestation_map,
        corpus_dir=corpus_dir,
    )
    negative_records = build_negative_records(corpus_dir=corpus_dir)
    speech_records = dev_records + holdout_records
    all_records = speech_records + negative_records

    # Verify strict speaker disjointness between dev and holdout
    dev_speakers = {r["speakerPseudonym"] for r in dev_records}
    holdout_speakers = {r["speakerPseudonym"] for r in holdout_records}
    if dev_speakers & holdout_speakers:
        raise RuntimeError(f"SPEAKER_LEAKAGE_DETECTED:{dev_speakers & holdout_speakers}")

    fully_attested = bool(speech_records) and all(
        r["ageGroup"] == "ADULT"
        and r["transcriptVerificationStatus"] == "HUMAN_LISTENER_ATTESTED"
        for r in speech_records
    )
    dataset_status = (
        "ADULT_VIETNAMESE_CC0_OPEN_CORPUS"
        if fully_attested
        else "OPEN_VIETNAMESE_CC0_UNATTESTED_UPSTREAM"
    )
    corpus_status = (
        "VERIFIED_ADULT_CC0_LINGUA_LIBRE_SPEAKER_DISJOINT"
        if fully_attested
        else "UNATTESTED_WIKIMEDIA_CC0_REQUIRES_HUMAN_VERIFICATION"
    )

    manifest = {
        "schemaVersion": 2,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "datasetStatus": dataset_status,
        "vietnameseCorpusStatus": corpus_status,
        "childBenchmarkStatus": "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET",
        "attestationMode": "HUMAN_ATTESTED" if fully_attested else "UNATTESTED_UPSTREAM_METADATA_ONLY",
        "license": "CC0-1.0",
        "upstreamCategory": LINGUA_LIBRE_CATEGORY,
        "normalizationVersion": "vi-cfstrip-nfc-lower-jsws-keep-tones-v2",
        "matchingRuleVersion": "transcript-exact-v1",
        "speakerSplitPolicy": (
            "Speaker-disjoint CC0-1.0 Lingua Libre Vietnamese recordings: "
            "dev uses vi-adult-cc0-spkA (14 positive clips + 4 mismatch/tone/negation targets); "
            "holdout uses vi-adult-cc0-spkB (14 positive clips + 4 mismatch/tone/negation targets); "
            "negative uses 5 deterministic synthetic non-speech/clipped boundary signals. "
            "Speaker age and human transcript verification require an explicit attestation map; "
            "no TTS audio and no child speech data."
        ),
        "splitSummary": {
            "dev": {
                "speakerPseudonym": SPEAKER_A_PSEUDONYM,
                "totalRecords": len(dev_records),
                "uniqueSpeechClips": len(DEV_WORDS),
                "mismatchTargetCases": len(DEV_MISMATCH_CASES),
            },
            "holdout": {
                "speakerPseudonym": SPEAKER_B_PSEUDONYM,
                "totalRecords": len(holdout_records),
                "uniqueSpeechClips": len(HOLDOUT_WORDS),
                "mismatchTargetCases": len(HOLDOUT_MISMATCH_CASES),
            },
            "negative": {
                "speakerPseudonym": "SYNTHETIC_NON_SPEECH",
                "totalRecords": len(negative_records),
            },
        },
        "records": all_records,
    }
    _atomic_write_bytes(
        manifest_path,
        json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"),
    )
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare CC0-1.0 speaker-disjoint Vietnamese benchmark corpus.")
    parser.add_argument("--out", default=str(DEFAULT_MANIFEST_PATH))
    parser.add_argument(
        "--attestations",
        help="Optional path to JSON map attesting adult speaker status and human-verified transcripts.",
    )
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args()
    out_resolved = _ensure_cli_path_inside_root(Path(args.out), "OUT_MANIFEST")
    attestation_map = (
        load_attestation_map(_ensure_cli_path_inside_root(Path(args.attestations), "ATTESTATIONS_FILE"))
        if args.attestations
        else None
    )
    manifest = build_vietnamese_manifest(
        out_resolved,
        overwrite=args.overwrite,
        attestation_map=attestation_map,
    )
    print(
        json.dumps(
            {
                "status": "OK",
                "manifest": str(args.out),
                "datasetStatus": manifest["datasetStatus"],
                "attestationMode": manifest["attestationMode"],
                "totalRecords": len(manifest["records"]),
                "splitSummary": manifest["splitSummary"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
