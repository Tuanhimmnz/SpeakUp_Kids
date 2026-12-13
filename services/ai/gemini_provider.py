"""Zero-PII Adult Hybrid Gemini Provider for SpeakUp Kids (services/ai).

Strictly adheres to AGENTS.md §3 & VN-Law 91/2025/QH15 + 134/2025/QH15:
- Invoked ONLY after assert_no_forbidden_fields(), PII/proper-name scrubbing, and safety pre-gates.
- Zero child PII, zero audio bytes, zero ASR transcripts ever enter services/ai or cloud calls.
- Sends API key exclusively via HTTP header `x-goog-api-key` over a no-redirect HTTPS opener.
- Enforces hermetic isolation at both initialization and call time under unittest/pytest.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import ssl
import sys
import threading
import time
from typing import Any, Callable
import unicodedata
import urllib.error
import urllib.request

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
DEFAULT_FALLBACK_MODELS: tuple[str, ...] = (
    "gemini-3.1-flash-lite",
)
GEMINI_PROVIDER_REVISION = "gemini-ai-studio-zero-pii-v1"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
MAX_GEMINI_RESPONSE_BYTES = 65_536

_ALLOWED_DOTENV_KEYS = frozenset(
    {
        "AI_GEMINI_ENABLED",
        "GEMINI_API_KEY",
        "AI_GEMINI_MODEL",
        "AI_GEMINI_TIMEOUT_SEC",
    }
)

_SAFE_MODEL_ID_RE = re.compile(r"^[A-Za-z0-9._-]{2,80}$")
_EMOJI_OR_PICTOGRAPH_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]+")
_MARKDOWN_DECORATION_RE = re.compile(r"(\*\*|__|``|`|^#+\s*)", re.MULTILINE)
_LEADING_BULLET_RE = re.compile(r"^\s*[-*•]+\s*", re.MULTILINE)

_EMAIL_OR_HANDLE_RE = re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_PHONE_RE = re.compile(r"(?<!\d)(?:\(\+?84\)|\+?84|0)(?:[\s.()-]?\d){8,11}(?!\d)")
_UUID_RE = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b")
_DOB_RE = re.compile(
    r"(?:\b(?:sinh\s+ngày|ngay\s+sinh|ngày\s+sinh|dob)\s*[:=]?\s*\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b"
    r"|\b\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}\b)",
    re.IGNORECASE,
)
_CHILD_PROPER_NAME_RE = re.compile(
    r"(?<![\wÀ-ỹĐđ])(?i:bé|be|con|cháu|chau|em|bạn|ban|trẻ|tre)"
    r"(?:\s+(?i:trai|gái|gai|nhỏ|nho|yêu|yeu|cưng|cung))?\s+"
    r"([A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ][A-Za-zÀ-ỹĐđ]*)(?![\wÀ-ỹĐđ])"
)
_CHILD_LOWERCASE_NAME_CANDIDATE_RE = re.compile(
    r"(?<![\wÀ-ỹĐđ])(bé|be|cháu|chau|con|em|bạn|ban|trẻ|tre)"
    r"(?:\s+(?:trai|gái|gai|nhỏ|nho|yêu|yeu|cưng|cung))?\s+"
    r"([a-zà-ỹđ]{2,15})(?![\wÀ-ỹĐđ])",
    re.IGNORECASE,
)
_CHILD_NAMED_PHRASE_RE = re.compile(
    r"(?<![\wÀ-ỹĐđ])(?:tên\s+là|ten\s+la|biệt\s+danh(?:\s+là)?|biet\s+danh(?:\s+la)?|"
    r"bé\s+tên|be\s+ten|con\s+tên|con\s+ten|nhà\s+ở\s+số|địa\s+chỉ\s+nhà|dia\s+chi\s+nha|"
    r"trường\s+mầm\s+non|truong\s+mam\s+non)\s+[A-Za-zÀ-ỹĐđ0-9]{1,25}\b",
    re.IGNORECASE,
)
_QUOTED_CHILD_SPEECH_RE = re.compile(
    r"(?:(?<![\wÀ-ỹĐđ])(?:bé|be|con|cháu|chau|trẻ|tre)\s+(?:vừa\s+|hay\s+|đang\s+|toàn\s+)?(?:nói|noi|đọc|doc|phát\s+âm|phat\s+am)\s*(?:là|la|:)?\s*[\"'“‘«]"
    r"|[\"'“‘«]\s*(?:bé|be|con|cháu|chau|em)\s+(?:vừa\s+|hay\s+|đang\s+)?(?:nói|noi|đọc|doc|phát\s+âm|phat\s+am)\b"
    r"|(?<![\wÀ-ỹĐđ])(?:bé|be|con|cháu|chau|trẻ|tre)\s+(?:vừa\s+|hay\s+|đang\s+|toàn\s+)?(?:nói\s+ngọng|noi\s+ngong|đọc\s+thành|doc\s+thanh|nói\s+thành|noi\s+thanh|phát\s+âm\s+thành|phat\s+am\s+thanh)\b)",
    re.IGNORECASE,
)
_COMMON_CON_NOUNS = frozenset(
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
    }
)
_COMMON_VN_GIVEN_NAMES_LOWER = frozenset(
    {
        "an", "anh", "ánh", "bách", "bach", "bảo", "bao", "bình", "binh", "bông", "bong",
        "bắp", "bap", "châu", "chau", "chi", "cường", "cuong", "dũng", "dung", "duy",
        "dương", "duong", "đạt", "dat", "đậu", "dau", "đức", "duc", "giang", "hà", "ha",
        "hải", "hai", "hân", "han", "hằng", "hang", "hiếu", "hieu", "hoàng", "hoang",
        "hùng", "hung", "hương", "huong", "huy", "huyền", "huyen", "khang", "khánh", "khanh",
        "khoa", "khôi", "khoi", "kiên", "kien", "kỳ", "ky", "lam", "lan", "linh", "long",
        "ly", "mai", "mạnh", "manh", "minh", "my", "na", "nam", "nấm", "nam", "ngân", "ngan",
        "nghĩa", "nghia", "ngọc", "ngoc", "nguyên", "nguyen", "nhân", "nhan", "nhi", "nhím",
        "nhung", "như", "nhu", "oanh", "phát", "phat", "phong", "phúc", "phuc", "phương",
        "phuong", "quân", "quan", "quang", "quốc", "quoc", "quỳnh", "quynh", "sơn", "son",
        "sữa", "sua", "tâm", "tam", "tân", "tan", "thắng", "thang", "thanh", "thành",
        "thảo", "thao", "thịnh", "thinh", "thư", "thu", "thủy", "thuy", "tiến", "tien",
        "tín", "tin", "toàn", "toan", "trang", "trâm", "tram", "trí", "tri", "trinh",
        "trúc", "truc", "trung", "trường", "truong", "tú", "tu", "tuấn", "tuan", "tùng",
        "tung", "uyên", "uyen", "vân", "van", "việt", "viet", "vinh", "vũ", "vu", "vy",
        "xoài", "xoai", "xuân", "xuan", "yến", "yen", "nhật", "nhat", "khải", "khai", "lâm",
    }
)
_SAFE_FOLLOWING_GRAMMAR_WORDS = frozenset(
    {
        "luyện", "luyen", "tập", "tap", "nói", "noi", "đọc", "doc", "nghe", "chơi", "choi",
        "học", "hoc", "xem", "cùng", "cung", "tự", "tu", "đang", "dang", "vừa", "vua",
        "hay", "chưa", "chua", "không", "khong", "được", "duoc", "sẵn", "san", "nhỏ", "nho",
        "lớn", "lon", "yêu", "yeu", "thử", "thu", "làm", "lam", "chọn", "chon", "nhắc", "nhac",
        "gọi", "goi", "mới", "moi", "cần", "can", "muốn", "muon", "thích", "thich", "sợ", "so",
        "ngại", "ngai", "bấm", "bam", "nhìn", "nhin", "mở", "mo", "nghỉ", "nghi", "vui",
        "trai", "gái", "gai", "nhà", "nha", "em", "trẻ", "tre", "mầm", "mam",
        "bé", "be", "bè", "thân", "than", "lớp", "lop",
    }
)

TransportCallable = Callable[[str, bytes, dict[str, str], float], dict[str, Any]]


def is_hermetic_test_runtime() -> bool:
    return (
        "unittest" in sys.modules
        or "pytest" in sys.modules
        or os.getenv("AI_HERMETIC_TEST") == "1"
    )


_PII_HOMOGLYPH_MAP = str.maketrans(
    {
        "\u0131": "i",
        "а": "a", "А": "A", "е": "e", "Е": "E", "і": "i", "І": "I",
        "о": "o", "О": "O", "р": "p", "Р": "P", "с": "c", "С": "C",
        "у": "u", "У": "U", "х": "x", "Х": "X", "м": "m", "М": "M",
        "н": "n", "Н": "N", "к": "k", "К": "K", "т": "t", "Т": "T",
        "в": "b", "В": "B", "ј": "j", "Ј": "J", "ѕ": "s", "Ѕ": "S",
        "ɑ": "a", "ɡ": "g", "ɩ": "i", "ɴ": "n", "ʀ": "r", "ʏ": "y", "ʙ": "b", "ʜ": "h", "ʟ": "l",
        "ᴀ": "a", "ᴄ": "c", "ᴅ": "d", "ᴇ": "e", "ꜰ": "f", "ɢ": "g", "ɪ": "i", "ᴊ": "j", "ᴋ": "k",
        "ᴍ": "m", "ᴏ": "o", "ᴘ": "p", "ᴛ": "t", "ᴜ": "u", "ᴠ": "v", "ᴡ": "w", "ᴢ": "z",
        "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m",
        "ν": "n", "ο": "o", "ρ": "p", "ς": "s", "σ": "s", "τ": "t", "υ": "u", "χ": "x", "ω": "o",
        "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M",
        "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "U", "Χ": "X",
        "ա": "a", "ե": "e", "ի": "i", "հ": "h", "կ": "k", "մ": "m", "ն": "n", "ո": "n",
        "օ": "o", "պ": "p", "ս": "u", "տ": "t", "ց": "c", "ք": "q",
        "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
    }
)


def _normalize_for_pii_scan(raw_text: str) -> str:
    stripped_fmt = "".join(
        ch for ch in (raw_text or "") if unicodedata.category(ch) != "Cf" and ch != "\u034f"
    )
    folded = unicodedata.normalize(
        "NFC",
        unicodedata.normalize("NFKD", stripped_fmt).translate(_PII_HOMOGLYPH_MAP),
    )
    return re.sub(r"\s+", " ", folded).strip()


def contains_potential_pii_or_child_speech(text: str) -> bool:
    """Reject free-text containing emails, phones, UUIDs, DOBs, child names, or child speech before neural/cloud calls."""
    cleaned = _normalize_for_pii_scan(text)
    if not cleaned:
        return False
    if _EMAIL_OR_HANDLE_RE.search(cleaned):
        return True
    if _PHONE_RE.search(cleaned):
        return True
    if _UUID_RE.search(cleaned):
        return True
    if _DOB_RE.search(cleaned):
        return True
    if _CHILD_NAMED_PHRASE_RE.search(cleaned):
        return True
    if _QUOTED_CHILD_SPEECH_RE.search(cleaned):
        return True
    for match in _CHILD_PROPER_NAME_RE.finditer(cleaned):
        parts = match.group(0).split()
        prefix = parts[0].lower() if parts else ""
        noun = match.group(1).lower()
        if prefix == "con" and len(parts) == 2 and noun in _COMMON_CON_NOUNS:
            continue
        if noun in _SAFE_FOLLOWING_GRAMMAR_WORDS:
            continue
        return True
    for match in _CHILD_LOWERCASE_NAME_CANDIDATE_RE.finditer(cleaned):
        parts = match.group(0).split()
        prefix = match.group(1).lower()
        candidate = match.group(2).lower()
        if prefix == "con" and len(parts) == 2 and candidate in _COMMON_CON_NOUNS:
            continue
        if candidate in _SAFE_FOLLOWING_GRAMMAR_WORDS:
            continue
        if candidate in _COMMON_VN_GIVEN_NAMES_LOWER:
            return True
    return False


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        raise urllib.error.HTTPError(req.full_url, code, "Redirects forbidden for API key safety", headers, fp)


_DEFAULT_SSL_CONTEXT: ssl.SSLContext | None = None
_DEFAULT_HTTPS_OPENER: urllib.request.OpenerDirector | None = None
_HTTPS_OPENER_LOCK = threading.Lock()


def _get_shared_https_opener() -> urllib.request.OpenerDirector:
    """Reuse verified SSLContext across calls to avoid ~1.8s Windows cert-store reload per request."""
    global _DEFAULT_SSL_CONTEXT, _DEFAULT_HTTPS_OPENER
    if _DEFAULT_HTTPS_OPENER is None:
        with _HTTPS_OPENER_LOCK:
            if _DEFAULT_HTTPS_OPENER is None:
                _DEFAULT_SSL_CONTEXT = ssl.create_default_context()
                _DEFAULT_HTTPS_OPENER = urllib.request.build_opener(
                    urllib.request.HTTPSHandler(context=_DEFAULT_SSL_CONTEXT),
                    _NoRedirectHandler(),
                )
    return _DEFAULT_HTTPS_OPENER


def _strip_unquoted_inline_comment(raw_val: str) -> str:
    val = raw_val.strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
        return val[1:-1]
    hash_idx = val.find(" #")
    if hash_idx >= 0:
        val = val[:hash_idx].rstrip()
    return val


def _load_repo_dotenv_if_runtime() -> None:
    if is_hermetic_test_runtime():
        return
    here = Path(__file__).resolve()
    repo_root = here.parents[2] if len(here.parents) > 2 else here.parent
    repo_env = repo_root / ".env"
    if not repo_env.is_file():
        return
    try:
        for raw_line in repo_env.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            if key not in _ALLOWED_DOTENV_KEYS:
                continue
            cleaned_val = _strip_unquoted_inline_comment(val)
            if key not in os.environ:
                os.environ[key] = cleaned_val
    except OSError:
        return


def _default_https_transport(
    url: str,
    body_bytes: bytes,
    headers: dict[str, str],
    timeout_sec: float,
) -> dict[str, Any]:
    if is_hermetic_test_runtime():
        raise RuntimeError("External HTTPS transport blocked in hermetic test runtime")
    req = urllib.request.Request(url, data=body_bytes, headers=headers, method="POST")
    opener = _get_shared_https_opener()
    with opener.open(req, timeout=timeout_sec) as resp:
        raw_bytes = resp.read(MAX_GEMINI_RESPONSE_BYTES + 1)
        if len(raw_bytes) > MAX_GEMINI_RESPONSE_BYTES:
            raise ValueError("GEMINI_RESPONSE_TOO_LARGE")
        raw = raw_bytes.decode("utf-8", errors="replace")
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("INVALID_GEMINI_JSON_ROOT")
        return parsed


def clean_gemini_candidate_text(raw_text: str) -> str:
    cleaned = unicodedata.normalize("NFC", raw_text or "")
    cleaned = "".join(ch for ch in cleaned if unicodedata.category(ch) != "Cf" and ch != "\u034f")
    cleaned = _EMOJI_OR_PICTOGRAPH_RE.sub(" ", cleaned)
    cleaned = _MARKDOWN_DECORATION_RE.sub("", cleaned)
    cleaned = _LEADING_BULLET_RE.sub("", cleaned)
    cleaned = cleaned.replace("*", "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ('"', "“", "”", "'"):
        cleaned = cleaned[1:-1].strip()
    return cleaned


class GeminiHybridGenerator:
    """Optional Tier-1 Vietnamese pedagogical wording generator backed by Google AI Studio."""

    def __init__(
        self,
        *,
        auto_load: bool = True,
        enabled: bool | None = None,
        api_key: str | None = None,
        model_id: str | None = None,
        fallback_models: tuple[str, ...] | None = None,
        timeout_sec: float | None = None,
        transport: TransportCallable | None = None,
    ) -> None:
        self._using_default_transport = transport is None
        if auto_load and self._using_default_transport:
            _load_repo_dotenv_if_runtime()

        hermetic = self._using_default_transport and is_hermetic_test_runtime()
        if enabled is None:
            env_flag = os.getenv("AI_GEMINI_ENABLED", "false").strip().lower()
            resolved_enabled = (env_flag in ("1", "true", "yes", "on")) and not hermetic
        else:
            resolved_enabled = bool(enabled) and not hermetic

        raw_key = api_key if api_key is not None else os.getenv("GEMINI_API_KEY", "")
        self._api_key: str = raw_key.strip()
        self.enabled: bool = resolved_enabled

        requested_primary = (model_id or os.getenv("AI_GEMINI_MODEL", DEFAULT_GEMINI_MODEL)).strip()
        self.model_id: str = (
            requested_primary if _SAFE_MODEL_ID_RE.match(requested_primary) else DEFAULT_GEMINI_MODEL
        )
        raw_fallbacks = fallback_models if fallback_models is not None else DEFAULT_FALLBACK_MODELS
        deduped_chain: list[str] = [self.model_id]
        for candidate in raw_fallbacks:
            c = candidate.strip()
            if c and _SAFE_MODEL_ID_RE.match(c) and c not in deduped_chain:
                deduped_chain.append(c)
        self.model_chain: tuple[str, ...] = tuple(deduped_chain)

        if timeout_sec is not None:
            self.timeout_sec = min(6.0, max(0.5, float(timeout_sec)))
        else:
            try:
                self.timeout_sec = min(6.0, max(1.0, float(os.getenv("AI_GEMINI_TIMEOUT_SEC", "4.5"))))
            except ValueError:
                self.timeout_sec = 4.5

        self._transport: TransportCallable = transport or _default_https_transport
        self.revision: str = GEMINI_PROVIDER_REVISION
        self.last_used_model: str = self.model_id

    @property
    def available(self) -> bool:
        if self._using_default_transport and is_hermetic_test_runtime():
            return False
        return bool(self.enabled and len(self._api_key) >= 16)

    def __repr__(self) -> str:
        key_state = "SET_REDACTED" if self._api_key else "EMPTY"
        return (
            f"<GeminiHybridGenerator enabled={self.enabled} available={self.available} "
            f"model_id={self.model_id!r} api_key={key_state}>"
        )

    def health_info(self) -> dict[str, Any]:
        return {
            "geminiEnabled": bool(self.enabled),
            "geminiAvailable": bool(self.available),
            "geminiModelId": self.model_id,
            "childZeroCloudTransfer": True,
        }

    def generate_with_model(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        max_new_tokens: int = 120,
        seed: int = 42,
        deadline: float | None = None,
    ) -> tuple[str | None, str]:
        if not self.available:
            return None, self.model_id
        if contains_potential_pii_or_child_speech(system_prompt) or contains_potential_pii_or_child_speech(user_prompt):
            return None, self.model_id

        del seed
        max_tokens = max(64, min(320, int(max_new_tokens) * 2))
        payload_dict: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": 0.25,
                "maxOutputTokens": max_tokens,
            },
        }
        body_bytes = json.dumps(payload_dict, ensure_ascii=False).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self._api_key,
        }

        for candidate_model in self.model_chain:
            if not _SAFE_MODEL_ID_RE.match(candidate_model):
                continue
            call_timeout = self.timeout_sec
            if deadline is not None:
                remaining = deadline - time.perf_counter()
                if remaining < 0.6:
                    break
                call_timeout = min(self.timeout_sec, remaining)
            url = f"{GEMINI_API_BASE}/{candidate_model}:generateContent"
            try:
                resp_data = self._transport(url, body_bytes, headers, call_timeout)
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError, ValueError, RuntimeError):
                continue
            except Exception:
                continue

            candidates = resp_data.get("candidates")
            if not isinstance(candidates, list) or not candidates:
                continue
            first = candidates[0]
            if not isinstance(first, dict):
                continue
            content = first.get("content")
            if not isinstance(content, dict):
                continue
            parts = content.get("parts")
            if not isinstance(parts, list) or not parts:
                continue

            text_chunks: list[str] = []
            for part in parts:
                if isinstance(part, dict) and not part.get("thought"):
                    piece = part.get("text")
                    if isinstance(piece, str) and piece.strip():
                        text_chunks.append(piece.strip())

            merged = clean_gemini_candidate_text(" ".join(text_chunks))
            if merged:
                return merged, candidate_model

        return None, self.model_id

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        max_new_tokens: int = 120,
        seed: int = 42,
        deadline: float | None = None,
    ) -> str | None:
        merged, used_model = self.generate_with_model(
            system_prompt,
            user_prompt,
            max_new_tokens=max_new_tokens,
            seed=seed,
            deadline=deadline,
        )
        if merged is not None:
            self.last_used_model = used_model
        return merged
