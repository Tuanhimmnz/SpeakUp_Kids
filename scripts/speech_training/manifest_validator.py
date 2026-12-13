"""Manifest validator and Ethical Training Firewall for Vietnamese ASR fine-tuning.

Enforces SpeakUp Kids hard boundaries (AGENTS.md §1, §3, §4; docs/ai/benchmark-plan.md):
1. Unicode NFC normalization preserving all 6 Vietnamese tones (ngang, huyền, sắc, hỏi, ngã, nặng).
2. Strict workspace containment for all audio paths (no path traversal or external host reads).
3. Zero speaker leakage (`speakerId` pairwise disjoint across `train`, `dev`, and `holdout`).
4. Explicit open-source license allowlist (`CC0-1.0`, `CC-BY-4.0`, `BSD-3-Clause`, `MIT`, `Apache-2.0`).
5. `EthicalTrainingFirewall` blocking unapproved child speech (`isChildSpeech=True`), child PII,
   pronunciation scoring labels (`pronunciationScore`, `gopScore`, `%`), and clinical/diagnostic labels.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path
import re
from typing import Any, Iterable, Mapping, Sequence
import unicodedata

from .text_norm import JS_WHITESPACE, normalize_vi_keep_tones, strip_unicode_format_chars

ALLOWED_SPLITS: frozenset[str] = frozenset({"train", "dev", "holdout"})

ALLOWED_TRAINING_LICENSES: frozenset[str] = frozenset(
    {
        "CC0-1.0",
        "CC-BY-4.0",
        "BSD-3-Clause",
        "MIT",
        "Apache-2.0",
    }
)

ALLOWED_AUDIO_EXTENSIONS: frozenset[str] = frozenset(
    {".wav", ".flac", ".ogg", ".opus", ".mp3", ".m4a", ".webm"}
)

VIETNAMESE_TONE_CHARS: Mapping[str, str] = {
    **dict.fromkeys("àằầèềìòồờùừỳ", "huyền"),
    **dict.fromkeys("áắấéếíóốớúứý", "sắc"),
    **dict.fromkeys("ảẳẩẻểỉỏổởủửỷ", "hỏi"),
    **dict.fromkeys("ãẵẫẽễĩõỗỡũữỹ", "ngã"),
    **dict.fromkeys("ạặậẹệịọộợụựỵ", "nặng"),
}

FORBIDDEN_CLINICAL_OR_SCORING_KEYS: frozenset[str] = frozenset(
    {
        "pronunciationscore",
        "gopscore",
        "goodnessofpronunciation",
        "accuracypercent",
        "pronunciationpercent",
        "correctpercent",
        "phonemescore",
        "fluencyscore",
        "prosodyscore",
        "completenessscore",
        "diagnosis",
        "clinicaldiagnosis",
        "clinicallabel",
        "disordertype",
        "speechdisorder",
        "severityscore",
        "pathologygrade",
        "therapyoutcome",
    }
)

FORBIDDEN_CHILD_PII_KEYS: frozenset[str] = frozenset(
    {
        "childid",
        "childnickname",
        "childfullname",
        "studentname",
        "guardianemail",
        "guardianphone",
        "dateofbirth",
    }
)

_FIREWALL_HOMOGLYPH_MAP = str.maketrans(
    {
        "\u0131": "i",
        "а": "a", "А": "a", "е": "e", "Е": "e", "і": "i", "І": "i",
        "о": "o", "О": "o", "р": "p", "Р": "p", "с": "c", "С": "c",
        "у": "u", "У": "u", "х": "x", "Х": "x", "м": "m", "М": "m",
        "н": "n", "Н": "n", "к": "k", "К": "k", "т": "t", "Т": "t",
        "в": "b", "В": "b", "ј": "j", "Ј": "j", "ѕ": "s", "Ѕ": "s",
        "ɑ": "a", "ɡ": "g", "ɩ": "i", "ɴ": "n", "ʀ": "r", "ʏ": "y", "ʙ": "b", "ʜ": "h", "ʟ": "l",
        "ᴀ": "a", "ᴄ": "c", "ᴅ": "d", "ᴇ": "e", "ꜰ": "f", "ɢ": "g", "ɪ": "i", "ᴊ": "j", "ᴋ": "k",
        "ᴍ": "m", "ᴏ": "o", "ᴘ": "p", "ᴛ": "t", "ᴜ": "u", "ᴠ": "v", "ᴡ": "w", "ᴢ": "z",
        "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m",
        "ν": "n", "ο": "o", "ρ": "p", "ς": "s", "σ": "s", "τ": "t", "υ": "u", "χ": "x", "ω": "o",
        "Α": "a", "Β": "b", "Ε": "e", "Ζ": "z", "Η": "h", "Ι": "i", "Κ": "k", "Μ": "m",
        "Ν": "n", "Ο": "o", "Ρ": "p", "Τ": "t", "Υ": "u", "Χ": "x",
        "ա": "a", "ե": "e", "ի": "i", "հ": "h", "կ": "k", "մ": "m", "ն": "n", "ո": "n",
        "օ": "o", "պ": "p", "ս": "u", "տ": "t", "ց": "c", "ք": "q",
        "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
    }
)

_FIREWALL_EMAIL_RE = re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_FIREWALL_PHONE_RE = re.compile(r"(?<!\d)(?:\(\+?84\)|\+?84|0)(?:[\s.()-]?\d){8,11}(?!\d)")
_FIREWALL_DOB_RE = re.compile(
    r"(?:\b(?:sinh\s+ngày|ngay\s+sinh|ngày\s+sinh|dob)\s*[:=]?\s*\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b"
    r"|\b\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}\b)",
    re.IGNORECASE,
)
_FIREWALL_CHILD_PROPER_NAME_RE = re.compile(
    r"(?<![\wÀ-ỹĐđ])(?i:bé|be|con|cháu|chau|em|bạn|ban|trẻ|tre)"
    r"(?:\s+(?i:trai|gái|gai|nhỏ|nho))?\s+"
    r"([A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ][A-Za-zÀ-ỹĐđ]*)(?![\wÀ-ỹĐđ])"
)
_FIREWALL_SAFE_NON_NAME_WORDS = frozenset(
    {
        "mèo", "meo", "chó", "cho", "cá", "ca", "chim", "gà", "ga", "vịt", "vit",
        "lợn", "lon", "heo", "voi", "thỏ", "tho", "rùa", "rua", "ong", "bướm", "buom",
        "kiến", "kien", "cua", "tôm", "tom", "ốc", "oc", "gấu", "gau", "hổ", "ho",
        "khỉ", "khi", "ngựa", "ngua", "bò", "bo", "trâu", "trau", "dê", "de",
        "cừu", "cuu", "sóc", "soc", "nhím", "nhim", "ếch", "ech", "đường", "duong",
        "thuyền", "thuyen", "tàu", "tau", "sông", "song", "suối", "suoi", "số", "so",
        "quay", "diều", "dieu", "lật", "lat", "mắt", "mat", "người", "nguoi", "vật", "vat",
        "cò", "co", "sâu", "sau", "cáo", "cao", "nai", "hươu", "huou", "rắn", "ran",
        "mực", "muc", "vẹt", "vet", "công", "cong", "sư", "su",
        "bé", "be", "nhỏ", "nho", "trai", "gái", "gai", "em", "bè", "thân", "than",
        "tập", "tap", "luyện", "luyen", "nói", "noi", "đọc", "doc", "nghe", "chơi", "choi", "học", "hoc",
    }
)


def normalize_for_ethical_scan(val: str) -> str:
    cleaned = strip_unicode_format_chars(val).replace("\u034f", "")
    folded = unicodedata.normalize(
        "NFC",
        unicodedata.normalize("NFKD", cleaned).lower().translate(_FIREWALL_HOMOGLYPH_MAP),
    )
    return re.sub(r"\s+", " ", folded).strip()


FORBIDDEN_TEXT_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "PERCENT_SCORE",
        re.compile(
            r"\d+(?:[.,]\d+)?\s*[%％﹪٪]|[%％﹪٪]\s*phát[\s_\u2010-\u2015-]*âm|(?<!\w)phần[\s_\u2010-\u2015-]*trăm(?!\w)",
            re.IGNORECASE,
        ),
    ),
    ("PRONUNCIATION_SCORE_TERM", re.compile(r"(?<![\w])(?:điểm[\s_\u2010-\u2015-]*phát[\s_\u2010-\u2015-]*âm|chấm[\s_\u2010-\u2015-]*điểm)(?![\w])", re.IGNORECASE)),
    ("NORMATIVE_STANDARD_SPEECH", re.compile(r"(?<![\w])phát[\s_\u2010-\u2015-]*âm[\s_\u2010-\u2015-]*chuẩn(?![\w])", re.IGNORECASE)),
    ("CLINICAL_DIAGNOSIS_TERM", re.compile(r"(?<![\w])chẩn[\s_\u2010-\u2015-]*đoán(?![\w])", re.IGNORECASE)),
    ("CLINICAL_TREATMENT_TERM", re.compile(r"(?<![\w])(?:điều[\s_\u2010-\u2015-]*trị|trị[\s_\u2010-\u2015-]*liệu)(?![\w])", re.IGNORECASE)),
    ("CLINICAL_DISORDER_TERM", re.compile(r"(?<![\w])rối[\s_\u2010-\u2015-]*loạn(?![\w])", re.IGNORECASE)),
    ("SHAMING_WRONG_SPEECH", re.compile(r"(?<![\w])(?:phát[\s_\u2010-\u2015-]*âm[\s_\u2010-\u2015-]*sai|nói[\s_\u2010-\u2015-]*sai)(?![\w])", re.IGNORECASE)),
)


class ManifestValidationError(ValueError):
    """Base error raised when a speech training manifest violates safety or schema rules."""

    def __init__(self, code: str, message: str):
        super().__init__(f"{code}: {message}")
        self.code = code
        self.detail = message


class EthicalFirewallViolationError(ManifestValidationError):
    """Raised when child data, PII, pronunciation scores, or clinical labels appear in training data."""


class SpeakerLeakageError(ManifestValidationError):
    """Raised when the same `speakerId` appears in more than one split (`train`/`dev`/`holdout`)."""


class TranscriptLeakageError(ManifestValidationError):
    """Raised when normalized `train` transcripts intersect `dev`, `holdout`, or `forbidden_train_transcripts`."""


class UnapprovedLicenseError(ManifestValidationError):
    """Raised when a training sample uses a non-allowlisted or non-commercial license."""


class WorkspaceBoundaryError(ManifestValidationError):
    """Raised when an `audioPath` escapes the repository workspace."""


def _normalize_key(raw_key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", raw_key.lower())


ALLOWED_CC_WHITESPACE: frozenset[str] = frozenset({"\t", "\n", "\x0b", "\x0c", "\r", "\u0085"})


def normalize_vietnamese_transcript(text: str) -> str:
    """Normalizes Vietnamese text to Unicode NFC while preserving all 6 tones and vowel marks."""
    if not isinstance(text, str):
        raise ManifestValidationError("INVALID_TRANSCRIPT_TYPE", "Transcript must be a string.")
    cleaned = strip_unicode_format_chars(text)
    if any(unicodedata.category(ch) == "Cc" and ch not in ALLOWED_CC_WHITESPACE for ch in cleaned):
        raise ManifestValidationError("CONTROL_CHAR_IN_TRANSCRIPT", "Transcript contains control characters.")
    nfc = unicodedata.normalize("NFC", cleaned)
    ws_normalized = "".join(" " if (ch in JS_WHITESPACE or ch.isspace()) else ch for ch in nfc)
    collapsed = re.sub(r" +", " ", ws_normalized).strip(" ")
    if not collapsed or not any(unicodedata.category(ch).startswith("L") for ch in collapsed):
        raise ManifestValidationError("EMPTY_TRANSCRIPT", "Transcript must contain at least one Vietnamese letter.")
    return unicodedata.normalize("NFC", collapsed)


def extract_vietnamese_tones(text: str) -> list[str]:
    """Returns the tone class (`ngang`, `huyền`, `sắc`, `hỏi`, `ngã`, `nặng`) for each lexical token."""
    normalized = normalize_vietnamese_transcript(text).lower()
    separated = "".join(
        ch if unicodedata.category(ch).startswith(("L", "N", "M")) else " "
        for ch in normalized
    )
    tones: list[str] = []
    for raw_token in separated.split():
        token_nfc = unicodedata.normalize("NFC", raw_token)
        clean_tok = "".join(ch for ch in token_nfc if unicodedata.category(ch).startswith("L"))
        if not clean_tok:
            continue
        detected = "ngang"
        for ch in clean_tok:
            if ch in VIETNAMESE_TONE_CHARS:
                detected = VIETNAMESE_TONE_CHARS[ch]
                break
        tones.append(detected)
    return tones


@dataclass(frozen=True)
class EthicalTrainingFirewall:
    """Blocks child speech without IRB/training consent, child PII, pronunciation scores, and clinical labels."""

    allow_irb_approved_child_speech: bool = False

    def inspect_record(self, record: Mapping[str, Any], index: int) -> None:
        self._scan_keys_recursive(record, index)

        if "isChildSpeech" not in record or not isinstance(record["isChildSpeech"], bool):
            raise EthicalFirewallViolationError(
                "MISSING_IS_CHILD_SPEECH_FLAG",
                f"Record #{index} must explicitly declare boolean `isChildSpeech`.",
            )

        if record["isChildSpeech"]:
            irb_ref = str(record.get("irbApprovalRef") or "").strip()
            consent_ref = str(record.get("guardianTrainingConsentRef") or "").strip()
            if not self.allow_irb_approved_child_speech or not irb_ref or not consent_ref:
                raise EthicalFirewallViolationError(
                    "CHILD_SPEECH_BLOCKED",
                    f"Record #{index} has `isChildSpeech=True` without explicit IRB + guardian training consent approval.",
                )

        for text_field in (
            "transcript",
            "targetText",
            "notes",
            "description",
            "category",
            "label",
            "title",
            "prompt",
        ):
            val = record.get(text_field)
            if isinstance(val, str) and val.strip():
                self._assert_safe_text_value(val, text_field, index)
            elif isinstance(val, Sequence) and not isinstance(val, (str, bytes, bytearray)):
                for elem in val:
                    if isinstance(elem, str) and elem.strip():
                        self._assert_safe_text_value(elem, text_field, index)

    @staticmethod
    def _assert_safe_text_value(val: str, text_field: str, index: int) -> None:
        folded = normalize_for_ethical_scan(val)
        for rule_code, pattern in FORBIDDEN_TEXT_PATTERNS:
            if pattern.search(folded):
                raise EthicalFirewallViolationError(
                    f"FORBIDDEN_CLINICAL_OR_SCORE_TEXT_{rule_code}",
                    f"Record #{index} field `{text_field}` contains forbidden scoring/clinical pattern ({rule_code}).",
                )
        cased_clean = unicodedata.normalize(
            "NFC",
            unicodedata.normalize("NFKD", strip_unicode_format_chars(val).replace("\u034f", "")),
        )
        if _FIREWALL_EMAIL_RE.search(folded) or _FIREWALL_PHONE_RE.search(folded) or _FIREWALL_DOB_RE.search(folded):
            raise EthicalFirewallViolationError(
                "CHILD_OR_GUARDIAN_PII_IN_TEXT",
                f"Record #{index} field `{text_field}` contains email, phone, or birth-date PII.",
            )
        for match in _FIREWALL_CHILD_PROPER_NAME_RE.finditer(cased_clean):
            cand = match.group(1).lower()
            if cand not in _FIREWALL_SAFE_NON_NAME_WORDS:
                raise EthicalFirewallViolationError(
                    "CHILD_OR_GUARDIAN_PII_IN_TEXT",
                    f"Record #{index} field `{text_field}` contains a potential child proper name.",
                )

    def _scan_keys_recursive(self, obj: Any, index: int) -> None:
        if isinstance(obj, Mapping):
            for key, value in obj.items():
                norm_key = _normalize_key(str(key))
                if norm_key in FORBIDDEN_CLINICAL_OR_SCORING_KEYS:
                    raise EthicalFirewallViolationError(
                        "FORBIDDEN_SCORING_OR_CLINICAL_FIELD",
                        f"Record #{index} contains prohibited scoring/clinical field `{key}`.",
                    )
                if norm_key in FORBIDDEN_CHILD_PII_KEYS:
                    raise EthicalFirewallViolationError(
                        "FORBIDDEN_CHILD_PII_FIELD",
                        f"Record #{index} contains prohibited child/guardian PII field `{key}`.",
                    )
                if "%" in str(key):
                    raise EthicalFirewallViolationError(
                        "FORBIDDEN_PERCENT_KEY",
                        f"Record #{index} contains percentage key `{key}`.",
                    )
                self._scan_keys_recursive(value, index)
        elif isinstance(obj, Sequence) and not isinstance(obj, (str, bytes, bytearray)):
            for elem in obj:
                self._scan_keys_recursive(elem, index)


@dataclass(frozen=True)
class ValidatedTrainingSample:
    sample_id: str
    audio_path: Path
    relative_audio_path: str
    transcript: str
    tones: tuple[str, ...]
    speaker_id: str
    split: str
    license_id: str
    is_child_speech: bool
    sha256: str | None = None
    duration_seconds: float | None = None
    source_url: str | None = None


@dataclass(frozen=True)
class ValidatedManifestReport:
    samples: tuple[ValidatedTrainingSample, ...]
    counts_by_split: Mapping[str, int]
    speakers_by_split: Mapping[str, tuple[str, ...]]
    tone_counts: Mapping[str, int]
    licenses_used: tuple[str, ...] = field(default_factory=tuple)

    def samples_for_split(self, split: str) -> list[ValidatedTrainingSample]:
        return [s for s in self.samples if s.split == split]


def resolve_workspace_audio_path(raw_audio_path: str, workspace_root: Path) -> tuple[Path, str]:
    if not isinstance(raw_audio_path, str) or not raw_audio_path.strip():
        raise WorkspaceBoundaryError("INVALID_AUDIO_PATH", "Audio path must be a non-empty string.")
    ws_resolved = workspace_root.resolve()
    candidate = Path(raw_audio_path)
    resolved = candidate.resolve() if candidate.is_absolute() else (ws_resolved / candidate).resolve()
    try:
        rel = resolved.relative_to(ws_resolved)
    except ValueError as error:
        raise WorkspaceBoundaryError(
            "AUDIO_PATH_OUTSIDE_WORKSPACE",
            f"Audio path `{raw_audio_path}` escapes workspace root.",
        ) from error

    rel_posix = rel.as_posix()
    if rel_posix.startswith(".git/") or "/node_modules/" in f"/{rel_posix}/":
        raise WorkspaceBoundaryError(
            "FORBIDDEN_WORKSPACE_SUBPATH",
            f"Audio path `{rel_posix}` points to a restricted directory.",
        )
    if resolved.suffix.lower() not in ALLOWED_AUDIO_EXTENSIONS:
        raise WorkspaceBoundaryError(
            "UNSUPPORTED_AUDIO_EXTENSION",
            f"Audio path `{rel_posix}` must have a supported audio extension.",
        )
    return resolved, rel_posix


def load_raw_manifest_records(manifest_path: Path) -> list[dict[str, Any]]:
    resolved = Path(manifest_path).resolve()
    text = resolved.read_text(encoding="utf-8")
    if resolved.suffix.lower() == ".jsonl":
        records: list[dict[str, Any]] = []
        for line_no, raw_line in enumerate(text.splitlines(), start=1):
            stripped = raw_line.strip()
            if not stripped:
                continue
            parsed = json.loads(stripped)
            if not isinstance(parsed, dict):
                raise ManifestValidationError("INVALID_JSONL_ROW", f"Line {line_no} is not a JSON object.")
            records.append(parsed)
        return records

    parsed_json = json.loads(text)
    if isinstance(parsed_json, list):
        return parsed_json
    if isinstance(parsed_json, dict):
        for list_key in ("items", "records", "samples"):
            if isinstance(parsed_json.get(list_key), list):
                return list(parsed_json[list_key])
    raise ManifestValidationError("INVALID_MANIFEST_ROOT", "Manifest must be a JSON array, JSONL, or object with `items`/`records`/`samples`.")


def validate_training_records(
    records: Iterable[Mapping[str, Any]],
    *,
    workspace_root: Path,
    firewall: EthicalTrainingFirewall | None = None,
    check_audio_files: bool = True,
    allowed_licenses: frozenset[str] = ALLOWED_TRAINING_LICENSES,
    enforce_transcript_disjointness: bool = False,
    forbidden_train_transcripts: set[str] | None = None,
) -> ValidatedManifestReport:
    if not isinstance(enforce_transcript_disjointness, bool):
        raise ManifestValidationError(
            "INVALID_TRANSCRIPT_DISJOINTNESS_FLAG",
            "`enforce_transcript_disjointness` must be a boolean.",
        )

    normalized_forbidden: set[str] = set()
    if forbidden_train_transcripts is not None:
        for raw_forbidden in forbidden_train_transcripts:
            if not isinstance(raw_forbidden, str):
                raise ManifestValidationError(
                    "INVALID_FORBIDDEN_TRANSCRIPT",
                    "`forbidden_train_transcripts` entries must be strings.",
                )
            norm_forbidden = normalize_vi_keep_tones(raw_forbidden)
            if norm_forbidden:
                normalized_forbidden.add(norm_forbidden)

    active_firewall = firewall or EthicalTrainingFirewall()
    ws_root = Path(workspace_root).resolve()

    validated: list[ValidatedTrainingSample] = []
    seen_ids: set[str] = set()
    speakers_by_split: dict[str, set[str]] = {sp: set() for sp in ALLOWED_SPLITS}
    audio_hashes_by_split: dict[str, set[str]] = {sp: set() for sp in ALLOWED_SPLITS}
    audio_paths_by_split: dict[str, set[str]] = {sp: set() for sp in ALLOWED_SPLITS}
    norm_transcripts_by_split: dict[str, set[str]] = {sp: set() for sp in ALLOWED_SPLITS}
    counts_by_split: dict[str, int] = {sp: 0 for sp in ALLOWED_SPLITS}
    tone_counts: dict[str, int] = {
        "ngang": 0,
        "huyền": 0,
        "sắc": 0,
        "hỏi": 0,
        "ngã": 0,
        "nặng": 0,
    }
    licenses_used: set[str] = set()

    record_list = list(records)
    if not record_list:
        raise ManifestValidationError("EMPTY_MANIFEST", "Training manifest contains zero records.")

    for idx, rec in enumerate(record_list):
        if not isinstance(rec, Mapping):
            raise ManifestValidationError("INVALID_RECORD", f"Record #{idx} must be a mapping.")

        active_firewall.inspect_record(rec, idx)

        sample_id = str(rec.get("id") or f"sample-{idx:05d}").strip()
        if not sample_id or sample_id in seen_ids:
            raise ManifestValidationError("DUPLICATE_OR_EMPTY_ID", f"Record #{idx} has duplicate or empty id `{sample_id}`.")
        seen_ids.add(sample_id)

        split = str(rec.get("split") or "").strip().lower()
        if split not in ALLOWED_SPLITS:
            raise ManifestValidationError(
                "INVALID_SPLIT",
                f"Record `{sample_id}` has invalid split `{split}`; expected one of {sorted(ALLOWED_SPLITS)}.",
            )

        speaker_id = str(rec.get("speakerId") or "").strip()
        if not speaker_id or len(speaker_id) < 2:
            raise ManifestValidationError("MISSING_SPEAKER_ID", f"Record `{sample_id}` is missing a valid `speakerId`.")

        license_id = str(rec.get("license") or rec.get("mediaLicense") or "").strip()
        if license_id not in allowed_licenses:
            raise UnapprovedLicenseError(
                "UNAPPROVED_DATASET_LICENSE",
                f"Record `{sample_id}` license `{license_id}` is not in allowlist {sorted(allowed_licenses)}.",
            )

        raw_transcript = rec.get("transcript") if "transcript" in rec else rec.get("targetText")
        transcript = normalize_vietnamese_transcript(raw_transcript)  # type: ignore[arg-type]
        tones = tuple(extract_vietnamese_tones(transcript))
        for t in tones:
            tone_counts[t] = tone_counts.get(t, 0) + 1

        raw_audio = rec.get("audioPath")
        audio_abs, audio_rel = resolve_workspace_audio_path(raw_audio, ws_root)  # type: ignore[arg-type]
        canonical_audio_path = os.path.normcase(str(audio_abs.resolve()))

        expected_sha256_raw = rec.get("sha256") or rec.get("wavSha256")
        expected_sha256 = str(expected_sha256_raw).strip().lower() if expected_sha256_raw else None
        if expected_sha256 is not None and not re.fullmatch(r"[0-9a-f]{64}", expected_sha256):
            raise ManifestValidationError("INVALID_SHA256_FORMAT", f"Record `{sample_id}` has malformed sha256.")

        effective_sha256: str | None = expected_sha256
        if expected_sha256 is not None:
            audio_hashes_by_split[split].add(expected_sha256)

        if check_audio_files:
            if not audio_abs.is_file() or audio_abs.stat().st_size <= 44:
                raise ManifestValidationError(
                    "AUDIO_FILE_MISSING_OR_EMPTY",
                    f"Record `{sample_id}` audio file `{audio_rel}` does not exist or is empty.",
                )
            actual_sha256 = hashlib.sha256(audio_abs.read_bytes()).hexdigest()
            if expected_sha256 is not None and actual_sha256 != expected_sha256:
                raise ManifestValidationError(
                    "AUDIO_SHA256_MISMATCH",
                    f"Record `{sample_id}` sha256 mismatch on `{audio_rel}`.",
                )
            audio_hashes_by_split[split].add(actual_sha256)
            effective_sha256 = actual_sha256

        duration_val = rec.get("durationSeconds")
        duration_sec: float | None = None
        if duration_val is not None:
            duration_sec = float(duration_val)
            if duration_sec < 0.4 or duration_sec > 30.0:
                raise ManifestValidationError(
                    "AUDIO_DURATION_OUT_OF_BOUNDS",
                    f"Record `{sample_id}` durationSeconds={duration_sec} outside [0.4, 30.0].",
                )

        speakers_by_split[split].add(speaker_id)
        audio_paths_by_split[split].add(canonical_audio_path)
        norm_transcript_key = normalize_vi_keep_tones(transcript)
        if norm_transcript_key:
            norm_transcripts_by_split[split].add(norm_transcript_key)
        counts_by_split[split] += 1
        licenses_used.add(license_id)

        validated.append(
            ValidatedTrainingSample(
                sample_id=sample_id,
                audio_path=audio_abs,
                relative_audio_path=audio_rel,
                transcript=transcript,
                tones=tones,
                speaker_id=speaker_id,
                split=split,
                license_id=license_id,
                is_child_speech=bool(rec["isChildSpeech"]),
                sha256=effective_sha256,
                duration_seconds=duration_sec,
                source_url=str(rec["sourceUrl"]).strip() if rec.get("sourceUrl") else None,
            )
        )

    # Enforce strict pairwise speaker and audio disjointness across train / dev / holdout
    split_pairs = (("train", "dev"), ("train", "holdout"), ("dev", "holdout"))
    leaked_messages: list[str] = []
    for split_a, split_b in split_pairs:
        overlap = sorted(speakers_by_split[split_a] & speakers_by_split[split_b])
        if overlap:
            leaked_messages.append(f"{split_a}∩{split_b}={overlap}")
    if leaked_messages:
        raise SpeakerLeakageError(
            "SPEAKER_LEAKAGE_DETECTED",
            "Speaker overlap across splits is strictly forbidden: " + "; ".join(leaked_messages),
        )

    audio_leak_messages: list[str] = []
    for split_a, split_b in split_pairs:
        shared_paths = sorted(audio_paths_by_split[split_a] & audio_paths_by_split[split_b])
        if shared_paths:
            audio_leak_messages.append(f"paths({split_a}∩{split_b})={len(shared_paths)}")
        shared_hashes = sorted(audio_hashes_by_split[split_a] & audio_hashes_by_split[split_b])
        if shared_hashes:
            audio_leak_messages.append(
                f"sha256({split_a}∩{split_b})={[digest[:16] for digest in shared_hashes]}"
            )
    if audio_leak_messages:
        raise SpeakerLeakageError(
            "CROSS_SPLIT_AUDIO_LEAKAGE",
            "Duplicate audio path or sha256 across splits is strictly forbidden: "
            + "; ".join(audio_leak_messages),
        )

    transcript_leak_messages: list[str] = []
    train_norm_transcripts = norm_transcripts_by_split["train"]
    if enforce_transcript_disjointness:
        for eval_split in ("dev", "holdout"):
            shared_transcripts = sorted(train_norm_transcripts & norm_transcripts_by_split[eval_split])
            if shared_transcripts:
                transcript_leak_messages.append(
                    f"train∩{eval_split}({len(shared_transcripts)})={shared_transcripts[:8]}"
                )
    if normalized_forbidden:
        shared_forbidden = sorted(train_norm_transcripts & normalized_forbidden)
        if shared_forbidden:
            transcript_leak_messages.append(
                f"train∩forbidden_train_transcripts({len(shared_forbidden)})={shared_forbidden[:8]}"
            )
    if transcript_leak_messages:
        raise TranscriptLeakageError(
            "TRANSCRIPT_LEAKAGE_DETECTED",
            "Normalized train transcript overlap with evaluation splits or forbidden targets is strictly forbidden: "
            + "; ".join(transcript_leak_messages),
        )

    return ValidatedManifestReport(
        samples=tuple(validated),
        counts_by_split=dict(counts_by_split),
        speakers_by_split={k: tuple(sorted(v)) for k, v in speakers_by_split.items()},
        tone_counts=dict(tone_counts),
        licenses_used=tuple(sorted(licenses_used)),
    )


def validate_manifest_file(
    manifest_path: Path,
    *,
    workspace_root: Path,
    firewall: EthicalTrainingFirewall | None = None,
    check_audio_files: bool = True,
    enforce_transcript_disjointness: bool = False,
    forbidden_train_transcripts: set[str] | None = None,
) -> ValidatedManifestReport:
    ws_resolved = Path(workspace_root).resolve()
    manifest_resolved = Path(manifest_path).resolve()
    try:
        manifest_resolved.relative_to(ws_resolved)
    except ValueError as error:
        raise WorkspaceBoundaryError(
            "MANIFEST_OUTSIDE_WORKSPACE",
            f"Manifest `{manifest_path}` must reside inside workspace root.",
        ) from error
    raw_records = load_raw_manifest_records(manifest_resolved)
    return validate_training_records(
        raw_records,
        workspace_root=ws_resolved,
        firewall=firewall,
        check_audio_files=check_audio_files,
        enforce_transcript_disjointness=enforce_transcript_disjointness,
        forbidden_train_transcripts=forbidden_train_transcripts,
    )
