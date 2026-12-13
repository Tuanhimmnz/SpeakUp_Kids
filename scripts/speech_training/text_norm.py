"""Canonical Vietnamese Unicode NFC normalization & workspace HF cache isolation (`[F-10]`, `[F-15]`).

Matches `packages/contracts/src/vietnamese.ts` (`stripUnicodeFormatChars` & `normalizeVietnameseText`):
- Strips all Unicode `Cf` format chars (`\\u200b`, `\\ufeff`, etc.) and soft hyphen (`\\u00ad`) before NFC so
  invisible format chars never invent word boundaries (`"con\\ufeffmèo"` -> `"conmèo"`, `"\\ufeffcon mèo"` -> `"con mèo"`).
- Normalizes to Unicode NFC and preserves all 6 Vietnamese tones and vowel diacritics.
- Centralizes default workspace `.cache/hf-models` environment isolation (`AGENTS.md` §4) in one helper.
"""

from __future__ import annotations

import os
from pathlib import Path
import re
import unicodedata

DEFAULT_WORKSPACE_ROOT = Path(__file__).resolve().parents[2]

# Excludes \ufeff because all Unicode Cf format characters are stripped first by strip_unicode_format_chars.
JS_WHITESPACE: frozenset[str] = frozenset(
    "\t\n\x0b\x0c\r \u0085\u00a0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000"
)


def ensure_default_workspace_hf_env(workspace_root: Path = DEFAULT_WORKSPACE_ROOT) -> Path:
    """Ensures HF cache env vars point inside `WORKSPACE/.cache/hf-models` before `huggingface_hub` imports."""
    hf_root = Path(workspace_root).resolve() / ".cache" / "hf-models"
    os.environ.setdefault("HF_HOME", str(hf_root))
    os.environ.setdefault("HF_HUB_CACHE", str(hf_root / "hub"))
    os.environ.setdefault("HUGGINGFACE_HUB_CACHE", str(hf_root / "hub"))
    os.environ.setdefault("HF_XET_CACHE", str(hf_root / "xet"))
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    return hf_root


def strip_unicode_format_chars(text: str) -> str:
    """Strips invisible Unicode `Cf` format chars (including `\\ufeff`, `\\u200b`) and soft hyphen (`\\u00ad`)."""
    return "".join(
        ch for ch in text if unicodedata.category(ch) != "Cf" and ch != "\u00ad"
    )


def normalize_vi_keep_tones(text: str | None) -> str:
    """Normalizes Unicode NFC, lowercases, replaces punctuation with spaces, and preserves all 6 tones."""
    if not text:
        return ""
    stripped = strip_unicode_format_chars(text)
    if not stripped:
        return ""
    normalized = unicodedata.normalize("NFC", stripped).lower()
    chars: list[str] = []
    for ch in normalized:
        if ch in JS_WHITESPACE or ch.isspace():
            chars.append(" ")
        elif unicodedata.category(ch).startswith(("L", "N", "M")):
            chars.append(ch)
        else:
            chars.append(" ")
    collapsed = re.sub(r" +", " ", "".join(chars)).strip(" ")
    return unicodedata.normalize("NFC", collapsed)
