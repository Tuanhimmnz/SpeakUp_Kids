"""Self-contained Northern Vietnamese Grapheme-to-Phoneme (G2P) & Confusion Competitor Generator.

Follows Đoàn Thiện Thuật (*Ngữ âm tiếng Việt*), Kirby (*vPhon*), and standard Northern Vietnamese
school phonology while preserving ``ortho_initial`` (``s`` vs ``x``, ``tr`` vs ``ch``, ``r`` vs
``d`` vs ``gi``, ``c/k/q``, ``ng/ngh``, ``g/gh``) and ``colloquial_initial`` so both articulatory
minimal-pair drills and colloquial Northern speech evaluation work seamlessly.

Zero heavy runtime dependencies (pure Python standard library only) so ``services/speech`` runs
cleanly inside lightweight ``.venv`` without ``torch`` or external G2P packages.
"""

from __future__ import annotations

import functools
import os
import re
import unicodedata
from dataclasses import asdict, dataclass
from typing import Literal, Sequence

LearnerProfile = Literal["NORTH_STANDARD", "ETHNIC_MINORITY"]
LEARNER_PROFILES: tuple[str, ...] = ("NORTH_STANDARD", "ETHNIC_MINORITY")

# DSP v2.2 competitor feature flags (default OFF in production after blind test_eval ship-gate rollback to v2.0.0;
# opt-in via SPEAKUP_DSP_V22_ENABLE=all or flag name, or set_dsp_v22_flags(enable_all=True)).
G2P_V22_DEFAULTS: dict[str, bool] = {
    "comp_kh_h_ng_g_p_b": False,  # bidirectional kh<->h, ng/ngh<->g/gh, p->b initial competitors
    "comp_ethnic_n_nh": False,    # ETHNIC_MINORITY n->nh initial competitor
    "comp_nga_sac": False,        # ngã -> sắc tone competitor
}
G2P_V22_FLAGS: dict[str, bool] = dict(G2P_V22_DEFAULTS)
for _nm in (os.environ.get("SPEAKUP_DSP_V22_ENABLE") or "").split(","):
    _k = _nm.strip()
    if _k == "all":
        for _gk in G2P_V22_FLAGS:
            G2P_V22_FLAGS[_gk] = True
    elif _k in G2P_V22_FLAGS:
        G2P_V22_FLAGS[_k] = True
for _nm in (os.environ.get("SPEAKUP_DSP_V22_DISABLE") or "").split(","):
    if _nm.strip() in G2P_V22_FLAGS:
        G2P_V22_FLAGS[_nm.strip()] = False


def _g2p_flag(name: str) -> bool:
    return bool(G2P_V22_FLAGS.get(name, False))

TONE_NAMES: dict[int, str] = {
    1: "ngang",
    2: "huyền",
    3: "sắc",
    4: "hỏi",
    5: "ngã",
    6: "nặng",
}

# Fixed 48-token Northern Vietnamese phoneme vocabulary for the Wav2Vec2 CTC head.
# Index 0 is reserved for CTC <pad> / blank.
# Codas carry a leading "-" so unreleased Vietnamese stop/nasal/glide codas never collide
# with released onsets across syllable boundaries during Viterbi forced alignment.
PHONEME_VOCAB: tuple[str, ...] = (
    "<pad>",  # 0: CTC blank / padding
    # 22 consonant onsets (zero glottal onset "∅" omits an onset CTC token per [initial?, medial?, nucleus, coda?])
    "b",      # 1: /ɓ/
    "p",      # 2: /p/ (loanwords: pin, pa-nô)
    "m",      # 3: /m/
    "f",      # 4: /f/ (ph-)
    "v",      # 5: /v/
    "t",      # 6: /t/
    "th",     # 7: /tʰ/
    "d_",     # 8: /ɗ/ (đ-)
    "n",      # 9: /n/
    "l",      # 10: /l/
    "s",      # 11: /ʂ/ (orthographic s- in school minimal pairs; merges to /s/ in colloquial Hanoi)
    "x",      # 12: /s/ (orthographic x-)
    "tr",     # 13: /ʈʂ/ (orthographic tr- in school minimal pairs; merges to /tɕ/ in colloquial Hanoi)
    "ch",     # 14: /tɕ/ (orthographic ch-)
    "z",      # 15: /z/ (orthographic d-, gi-)
    "r",      # 16: /ʐ/ ~ /z/ (orthographic r-)
    "nh",     # 17: /ɲ/
    "k",      # 18: /k/ (orthographic c-, k-, q-)
    "kh",     # 19: /x/
    "ng",     # 20: /ŋ/ (orthographic ng-, ngh-)
    "g",      # 21: /ɣ/ (orthographic g-, gh-)
    "h",      # 22: /h/
    # 1 labial-velar medial glide
    "w",      # 23: /-w-/ (qu-, hoa, toán, tuyết, xuân, khuỷu...)
    # 14 Northern vowels & centering diphthongs
    "a",      # 24: /aː/
    "ă",      # 25: /a/ (short: ăn, tay /ăj/, đau /ăw/)
    "â",      # 26: /ɤ̆/ (short: cân, cây /ɤ̆j/, câu /ɤ̆w/)
    "e",      # 27: /ɛ/
    "ê",      # 28: /e/
    "i",      # 29: /i/ (orthographic i, y)
    "o",      # 30: /ɔ/
    "ô",      # 31: /o/
    "ơ",      # 32: /ɤː/
    "u",      # 33: /u/
    "ư",      # 34: /ɯ/
    "iê",     # 35: /iə/ (ia, ya, iê-, yê-)
    "ươ",     # 36: /ɯə/ (ưa, ươ-)
    "uô",     # 37: /uə/ (ua, uô-, quốc)
    # 10 unreleased final consonants & off-glides
    "-m",     # 38: /-m/
    "-n",     # 39: /-n/
    "-ng",    # 40: /-ŋ/
    "-nh",    # 41: /-ɲ/
    "-p",     # 42: /-p̚/
    "-t",     # 43: /-t̚/
    "-c",     # 44: /-k̚/
    "-ch",    # 45: /-c̚/
    "-w",     # 46: /-w/ (ao, au, âu, eo, êu, iu, ưu, iêu, ươu)
    "-j",     # 47: /-j/ (ai, ay, ây, oi, ôi, ơi, ui, ưi, uôi, ươi)
)

PHONEME_TO_ID: dict[str, int] = {tok: idx for idx, tok in enumerate(PHONEME_VOCAB)}

CODA_TO_CTC: dict[str, str] = {
    "m": "-m",
    "n": "-n",
    "ng": "-ng",
    "nh": "-nh",
    "p": "-p",
    "t": "-t",
    "c": "-c",
    "ch": "-ch",
    "w": "-w",
    "j": "-j",
    "": "",
}

CHECKED_CODAS: frozenset[str] = frozenset({"p", "t", "c", "ch"})
CONSONANT_CODAS: frozenset[str] = frozenset({"m", "n", "ng", "nh", "p", "t", "c", "ch"})

# Map every NFC toned Vietnamese vowel to (base_vowel, tone_id)
_TONE_VOWEL_ROWS: tuple[tuple[str, tuple[str, str, str, str, str, str]], ...] = (
    ("a", ("a", "à", "á", "ả", "ã", "ạ")),
    ("ă", ("ă", "ằ", "ắ", "ẳ", "ẵ", "ặ")),
    ("â", ("â", "ầ", "ấ", "ẩ", "ẫ", "ậ")),
    ("e", ("e", "è", "é", "ẻ", "ẽ", "ẹ")),
    ("ê", ("ê", "ề", "ế", "ể", "ễ", "ệ")),
    ("i", ("i", "ì", "í", "ỉ", "ĩ", "ị")),
    ("o", ("o", "ò", "ó", "ỏ", "õ", "ọ")),
    ("ô", ("ô", "ồ", "ố", "ổ", "ỗ", "ộ")),
    ("ơ", ("ơ", "ờ", "ớ", "ở", "ỡ", "ợ")),
    ("u", ("u", "ù", "ú", "ủ", "ũ", "ụ")),
    ("ư", ("ư", "ừ", "ứ", "ử", "ữ", "ự")),
    ("y", ("y", "ỳ", "ý", "ỷ", "ỹ", "ỵ")),
)

_CHAR_TO_BASE_TONE: dict[str, tuple[str, int]] = {}
_BASE_TONE_TO_CHAR: dict[tuple[str, int], str] = {}
for _base, _forms in _TONE_VOWEL_ROWS:
    for _idx, _ch in enumerate(_forms, start=1):
        _CHAR_TO_BASE_TONE[_ch] = (_base, _idx)
        _BASE_TONE_TO_CHAR[(_base, _idx)] = _ch

_COMBINING_TONE_MAP: dict[str, int] = {
    "\u0300": 2,  # grave -> huyền
    "\u0301": 3,  # acute -> sắc
    "\u0309": 4,  # hook above -> hỏi
    "\u0303": 5,  # tilde -> ngã
    "\u0323": 6,  # dot below -> nặng
}

_VOWEL_BASES: frozenset[str] = frozenset({"a", "ă", "â", "e", "ê", "i", "o", "ô", "ơ", "u", "ư", "y"})

_LETTER_NAMES: dict[str, str] = {
    "b": "bê",
    "c": "xê",
    "d": "dê",
    "đ": "đê",
    "f": "ép",
    "g": "gờ",
    "h": "hát",
    "j": "gi",
    "k": "ca",
    "l": "lờ",
    "m": "mờ",
    "n": "nờ",
    "p": "pê",
    "q": "quy",
    "r": "rờ",
    "s": "ét",
    "t": "tê",
    "v": "vê",
    "w": "vê",
    "x": "ích",
    "z": "dét",
}

_DIGIT_WORDS: dict[str, str] = {
    "0": "không",
    "1": "một",
    "2": "hai",
    "3": "ba",
    "4": "bốn",
    "5": "năm",
    "6": "sáu",
    "7": "bảy",
    "8": "tám",
    "9": "chín",
    "10": "mười",
}

# Ordered longest-first so digraphs/trigraphs match before single letters.
_ONSET_RULES: tuple[tuple[str, str], ...] = (
    ("ngh", "ng"),
    ("ng", "ng"),
    ("nh", "nh"),
    ("ch", "ch"),
    ("tr", "tr"),
    ("th", "th"),
    ("ph", "f"),
    ("kh", "kh"),
    ("gh", "g"),
    ("đ", "d_"),
    ("d", "z"),
    ("r", "r"),
    ("s", "s"),
    ("x", "x"),
    ("c", "k"),
    ("k", "k"),
    ("g", "g"),
    ("b", "b"),
    ("p", "p"),
    ("m", "m"),
    ("v", "v"),
    ("t", "t"),
    ("n", "n"),
    ("l", "l"),
    ("h", "h"),
)

_COLLOQUIAL_NORTH_INITIAL: dict[str, str] = {
    "r": "z",
    "z": "z",
    "x": "s",
    "s": "s",
    "tr": "ch",
    "ch": "ch",
}

_CODA_RULES: tuple[str, ...] = ("ng", "nh", "ch", "m", "n", "p", "t", "c")


@dataclass(frozen=True)
class SyllablePhones:
    """Decomposed Northern Vietnamese syllable representation."""

    text: str
    initial: str
    ortho_initial: str
    medial: str
    nucleus: str
    coda: str
    rime: str
    tone: int
    ctc_tokens: tuple[str, ...]

    @property
    def colloquial_initial(self) -> str:
        """Colloquial Hanoi onset merger (d/gi/r -> z, s/x -> s, tr/ch -> ch)."""
        return _COLLOQUIAL_NORTH_INITIAL.get(self.initial, self.initial)

    @property
    def ctc_ids(self) -> tuple[int, ...]:
        return tuple(PHONEME_TO_ID[t] for t in self.ctc_tokens)

    def to_dict(self) -> dict[str, object]:
        data = asdict(self)
        data["ctc_tokens"] = list(self.ctc_tokens)
        data["colloquial_initial"] = self.colloquial_initial
        return data


@dataclass(frozen=True)
class ConfusionCompetitor:
    """Plausible Northern / L2 Vietnamese mispronunciation hypothesis for likelihood-ratio scoring."""

    kind: Literal["initial", "coda_substitution", "coda_deletion", "tone"]
    focus_unit: Literal["initial", "rime", "tone"]
    expected: str
    competitor: str
    syllable: SyllablePhones
    prior_weight: float
    hint: str


_CLEAN_WORD_RE = re.compile(r"[^\w\s-]+", flags=re.UNICODE)


def normalize_vietnamese_text(text: str) -> str:
    """Normalize arbitrary Vietnamese text to clean NFC lowercase tokens."""
    if not text:
        return ""
    cleaned_chars = [ch for ch in text if unicodedata.category(ch) not in ("Cf", "Cc", "Cs")]
    raw = unicodedata.normalize("NFC", "".join(cleaned_chars)).lower()
    # Replace hyphens with spaces so loanwords like "ô-tô" or "pa-nô" split into syllables
    raw = raw.replace("-", " ").replace("_", " ")
    raw = _CLEAN_WORD_RE.sub(" ", raw)
    out_tokens: list[str] = []
    for tok in raw.split():
        if tok in _DIGIT_WORDS:
            out_tokens.append(_DIGIT_WORDS[tok])
        elif any(ch.isalpha() for ch in tok):
            out_tokens.append(unicodedata.normalize("NFC", tok))
    return " ".join(out_tokens)


def _strip_tone(syllable_nfc: str) -> tuple[str, int]:
    """Return (toneless_lowercase_letters, tone_id_1_to_6)."""
    # First check NFD combining tone marks in case unusual combinations occur
    tone = 1
    tone_count = 0
    out_chars: list[str] = []
    # Work primarily on NFC characters
    nfc = unicodedata.normalize("NFC", syllable_nfc.strip().lower())
    for ch in nfc:
        if ch in _CHAR_TO_BASE_TONE:
            base, ch_tone = _CHAR_TO_BASE_TONE[ch]
            out_chars.append(base)
            if ch_tone != 1:
                tone_count += 1
                tone = ch_tone
        elif ch in _COMBINING_TONE_MAP:
            tone_count += 1
            tone = _COMBINING_TONE_MAP[ch]
        else:
            # Handle partially-decomposed character (e.g. 'ă' + combining acute)
            nfd = unicodedata.normalize("NFD", ch)
            found_comb = False
            stripped_nfd: list[str] = []
            for sub in nfd:
                if sub in _COMBINING_TONE_MAP:
                    tone_count += 1
                    tone = _COMBINING_TONE_MAP[sub]
                    found_comb = True
                else:
                    stripped_nfd.append(sub)
            if found_comb:
                recomposed = unicodedata.normalize("NFC", "".join(stripped_nfd))
                base = _CHAR_TO_BASE_TONE.get(recomposed, (recomposed, 1))[0]
                out_chars.append(base)
            else:
                out_chars.append(ch)
    if tone_count > 1:
        raise ValueError(f"Syllable carries multiple tone marks ({tone_count}): {syllable_nfc!r}")
    return "".join(out_chars), tone


def _build_ctc_tokens(initial: str, medial: str, nucleus: str, coda: str) -> tuple[str, ...]:
    tokens: list[str] = []
    if initial and initial != "∅":
        tokens.append(initial)
    if medial:
        tokens.append(medial)
    tokens.append(nucleus)
    if coda:
        tokens.append(CODA_TO_CTC[coda])
    return tuple(tokens)


def _parse_rime(rime_base: str, preset_medial: str = "") -> tuple[str, str, str]:
    """Parse toneless rime letters into ``(medial, nucleus, coda)``."""
    s = rime_base
    medial = preset_medial

    if not s:
        raise ValueError(f"Empty rime in Vietnamese syllable: {rime_base!r}")

    # Special double-o spelling before velars: xoong, boong, moóc, soóc
    if s in ("oong", "ooc"):
        coda = "ng" if s.endswith("ng") else "c"
        return medial, "o", coda

    # Special "qu" + "ôc"/"ô" -> quốc /kwuək/, and "quoa/quoă/quoe" -> redundant 'o' glide spelling
    if medial == "w":
        if s in ("ôc", "ôt", "ôn", "ông"):
            if s == "ôc":
                return "w", "uô", "c"
            return "w", "ô", s[1:]
        if s.startswith("oa") or s.startswith("oă") or s.startswith("oe"):
            s = s[1:]

    # Detect medial "w" from leading 'o' or 'u' when not already set by 'qu-'
    if not medial:
        if s.startswith("oa") or s.startswith("oă") or s.startswith("oe"):
            medial = "w"
            s = s[1:]
        elif s.startswith("uy"):
            # tuy, thuỷ, tuyết, khuya, khuỷu, huỳnh, huỵch, tuýt, tuýp, tuyn
            medial = "w"
            s = s[1:]
        elif s.startswith("uê") or s.startswith("uâ") or s.startswith("uơ") or s.startswith("uă"):
            # thuê, huệ, huênh, huếch, xuân, tuần, luật, huơ, thuở, khuắt, khuăn, huăn, huắt
            medial = "w"
            s = s[1:]

    # Now parse (nucleus, coda) from remaining toneless vowel+coda string `s`
    # 1. Three-letter vowel+glide clusters (diphthongs + off-glide)
    if s in ("iêu", "yêu"):
        return medial, "iê", "w"
    if s == "ươu":
        return medial, "ươ", "w"
    if s == "ươi":
        return medial, "ươ", "j"
    if s == "uôi":
        return medial, "uô", "j"
    if s in ("oai",):
        return "w", "a", "j"
    if s in ("oay",):
        return "w", "ă", "j"
    if s in ("oao",):
        return "w", "a", "w"
    if s in ("oau",):
        return "w", "ă", "w"
    if s in ("oeo",):
        return "w", "e", "w"
    if s in ("uyu", "yu"):
        return "w", "i", "w"

    # 2. Open diphthongs: ia, ya -> iê; ưa -> ươ; ua -> uô
    if s in ("ia", "ya"):
        return medial, "iê", ""
    if s == "ưa":
        return medial, "ươ", ""
    if s == "ua":
        return medial, "uô", ""

    # 3. Two-letter monophthong + off-glide clusters
    _OFFGLIDE_MAP: dict[str, tuple[str, str]] = {
        "ai": ("a", "j"),
        "ay": ("ă", "j"),
        "ây": ("â", "j"),
        "ao": ("a", "w"),
        "au": ("ă", "w"),
        "âu": ("â", "w"),
        "eo": ("e", "w"),
        "êu": ("ê", "w"),
        "iu": ("i", "w"),
        "oi": ("o", "j"),
        "ôi": ("ô", "j"),
        "ơi": ("ơ", "j"),
        "ui": ("u", "j"),
        "ưi": ("ư", "j"),
        "ưu": ("ư", "w"),
    }
    if s in _OFFGLIDE_MAP:
        nuc, coda = _OFFGLIDE_MAP[s]
        return medial, nuc, coda

    # 4. Closed diphthongs: iê/yê + C, ươ + C, uô + C (or bare iê/yê/ươ/uô)
    for diph_ortho, diph_phon in (("iê", "iê"), ("yê", "iê"), ("ươ", "ươ"), ("uô", "uô")):
        if s.startswith(diph_ortho):
            rem = s[len(diph_ortho) :]
            if rem == "" or rem in _CODA_RULES:
                return medial, diph_phon, rem
            raise ValueError(f"Unsupported coda {rem!r} after diphthong {diph_ortho!r} in {rime_base!r}")

    # 5. Single vowel (a, ă, â, e, ê, i, y, o, ô, ơ, u, ư) + optional consonant coda
    if s[0] in _VOWEL_BASES:
        v_char = "i" if s[0] == "y" else s[0]
        rem = s[1:]
        if rem == "" or rem in _CODA_RULES:
            return medial, v_char, rem

    raise ValueError(f"Cannot parse Vietnamese rime {rime_base!r}")


@functools.lru_cache(maxsize=2048)
def g2p_syllable(raw_syllable: str) -> SyllablePhones:
    """Decompose a single Vietnamese syllable into canonical Northern ``SyllablePhones``."""
    norm_text = unicodedata.normalize("NFC", raw_syllable.strip().lower())
    if not norm_text:
        raise ValueError("Empty syllable passed to g2p_syllable")
    if norm_text in _LETTER_NAMES:
        norm_text = _LETTER_NAMES[norm_text]

    base, tone = _strip_tone(norm_text)
    if not base or not all(ch.isalpha() for ch in base):
        raise ValueError(f"Non-alphabetic syllable passed to g2p_syllable: {raw_syllable!r}")

    ortho_initial = ""
    initial = "∅"
    preset_medial = ""
    rime_part = base

    # 1. Special 'qu-' onset (/kw-/)
    if base.startswith("qu") and len(base) > 2 and base[2] in _VOWEL_BASES:
        ortho_initial = "q"
        initial = "k"
        preset_medial = "w"
        rime_part = base[2:]
    # 2. Special 'gi-' onset (/z-/)
    elif base.startswith("gi"):
        ortho_initial = "gi"
        initial = "z"
        after_gi = base[2:]
        if not after_gi:
            # "gì", "gỉ", "gi" -> nucleus is 'i'
            rime_part = "i"
        elif after_gi[0] not in _VOWEL_BASES:
            # "gìn", "gịt" -> 'i' is the nucleus followed by consonant coda
            rime_part = "i" + after_gi
        elif after_gi.startswith("ê") and len(after_gi) > 1 and (
            after_gi[1:] == "u" or (after_gi[1:] in _CODA_RULES and after_gi[1:] not in ("nh", "ch"))
        ):
            # "giếng", "giết", "giềng", "giêng", "giễu" -> gi + iê + coda/u collapses double 'i'
            # while "giềnh", "giếch" preserve monophthong 'ê' + palatal coda
            rime_part = "i" + after_gi
        else:
            # "gia", "già", "gió", "giờ", "giỗ", "giữ", "giữa", "giường", "giúp", "gieo", "giàu", "giấy"...
            rime_part = after_gi
    else:
        # 3. Standard consonant onsets (matched longest-first; remaining must begin with a vowel)
        for ortho, phon in _ONSET_RULES:
            if base.startswith(ortho) and len(base) > len(ortho) and base[len(ortho)] in _VOWEL_BASES:
                ortho_initial = ortho
                initial = phon
                rime_part = base[len(ortho) :]
                break

    medial, nucleus, coda = _parse_rime(rime_part, preset_medial=preset_medial)

    # Checked stop codas (-p, -t, -c, -ch) only carry tone 3 (sắc) or 6 (nặng) in Vietnamese;
    # if an untoned loanword/typo appears with checked coda, coerce ngang(1)->sắc(3).
    if coda in CHECKED_CODAS and tone == 1:
        tone = 3

    rime = f"{medial}{nucleus}{coda}"
    ctc_tokens = _build_ctc_tokens(initial, medial, nucleus, coda)
    return SyllablePhones(
        text=norm_text,
        initial=initial,
        ortho_initial=ortho_initial,
        medial=medial,
        nucleus=nucleus,
        coda=coda,
        rime=rime,
        tone=tone,
        ctc_tokens=ctc_tokens,
    )


@functools.lru_cache(maxsize=2048)
def _g2p_phrase_cached(text: str) -> tuple[SyllablePhones, ...]:
    clean = normalize_vietnamese_text(text)
    if not clean:
        return ()
    return tuple(g2p_syllable(tok) for tok in clean.split())


def g2p_phrase(text: str) -> list[SyllablePhones]:
    """Decompose a multi-syllable Vietnamese word or sentence into a list of ``SyllablePhones``."""
    return list(_g2p_phrase_cached(text))


g2p_phrase.cache_info = _g2p_phrase_cached.cache_info  # type: ignore[attr-defined]
g2p_phrase.cache_clear = _g2p_phrase_cached.cache_clear  # type: ignore[attr-defined]


@functools.lru_cache(maxsize=2048)
def _phrase_to_ctc_tokens_cached(text: str) -> tuple[str, ...]:
    tokens: list[str] = []
    for syl in _g2p_phrase_cached(text):
        tokens.extend(syl.ctc_tokens)
    return tuple(tokens)


def phrase_to_ctc_tokens(text: str) -> list[str]:
    """Convert a Vietnamese word/phrase into its flat sequence of CTC phoneme tokens."""
    return list(_phrase_to_ctc_tokens_cached(text))


phrase_to_ctc_tokens.cache_info = _phrase_to_ctc_tokens_cached.cache_info  # type: ignore[attr-defined]
phrase_to_ctc_tokens.cache_clear = _phrase_to_ctc_tokens_cached.cache_clear  # type: ignore[attr-defined]


@functools.lru_cache(maxsize=2048)
def _phrase_to_ctc_ids_cached(text: str) -> tuple[int, ...]:
    return tuple(PHONEME_TO_ID[t] for t in _phrase_to_ctc_tokens_cached(text))


def phrase_to_ctc_Ids(text: str) -> list[int]:
    """Convert a Vietnamese word/phrase into integer IDs in ``PHONEME_VOCAB``."""
    return list(_phrase_to_ctc_ids_cached(text))


phrase_to_ctc_Ids.cache_info = _phrase_to_ctc_ids_cached.cache_info  # type: ignore[attr-defined]
phrase_to_ctc_Ids.cache_clear = _phrase_to_ctc_ids_cached.cache_clear  # type: ignore[attr-defined]


def _apply_tone_char(base_vowel: str, tone: int) -> str:
    return _BASE_TONE_TO_CHAR.get((base_vowel, tone), base_vowel)


_ORTHO_RHYME_RE = re.compile(r"^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$")
_MODIFIED_VOWELS: frozenset[str] = frozenset({"ă", "â", "ê", "ô", "ơ", "ư"})


def _apply_canonical_tone_to_vowel_cluster(vowel_cluster: str, coda: str, tone: int) -> str:
    if not vowel_cluster or tone == 1:
        return vowel_cluster
    chars = list(vowel_cluster)
    modified_idx = -1
    for idx, ch in enumerate(chars):
        if ch in _MODIFIED_VOWELS:
            modified_idx = idx
    if modified_idx >= 0:
        target_idx = modified_idx
    elif len(chars) == 3:
        target_idx = 1
    elif coda != "":
        target_idx = len(chars) - 1
    else:
        target_idx = 0
    chars[target_idx] = _apply_tone_char(chars[target_idx], tone)
    return unicodedata.normalize("NFC", "".join(chars))


@functools.lru_cache(maxsize=4096)
def _canonicalize_syllable_orthography(raw_token: str) -> str:
    tok = unicodedata.normalize("NFC", raw_token.strip().lower())
    if not tok or " " in tok:
        return tok
    try:
        toneless, tone = _strip_tone(tok)
    except ValueError:
        return tok
    if tone == 1 or not toneless or not all(ch.isalpha() for ch in toneless):
        return tok

    initial = ""
    rhyme = toneless
    if toneless.startswith("qu") and len(toneless) > 2 and toneless[2] in _VOWEL_BASES:
        initial = "qu"
        rhyme = toneless[2:]
    elif toneless.startswith("gi"):
        initial = "gi"
        rest = toneless[2:]
        if not rest or rest[0] not in _VOWEL_BASES:
            rhyme = "i" + rest
        elif rest.startswith("ê") and len(rest) > 1 and (
            rest[1:] == "u" or (rest[1:] in _CODA_RULES and rest[1:] not in ("nh", "ch"))
        ):
            rhyme = "i" + rest
        else:
            rhyme = rest
    else:
        for ortho, _phon in _ONSET_RULES:
            if toneless.startswith(ortho) and len(toneless) > len(ortho) and toneless[len(ortho)] in _VOWEL_BASES:
                initial = ortho
                rhyme = toneless[len(ortho) :]
                break

    m = _ORTHO_RHYME_RE.match(rhyme)
    if m is None:
        return tok
    vowel_cluster, coda = m.group(1), m.group(2)
    onset_prefix = "g" if (initial == "gi" and vowel_cluster.startswith("i")) else initial
    toned_cluster = _apply_canonical_tone_to_vowel_cluster(vowel_cluster, coda, tone)
    cand = unicodedata.normalize("NFC", f"{onset_prefix}{toned_cluster}{coda}")
    try:
        g2p_syllable(cand)
    except ValueError:
        return tok
    return cand


@functools.lru_cache(maxsize=4096)
def canonicalize_vietnamese_orthography(text: str) -> str:
    """Normalize Vietnamese text and canonicalize old-vs-new tone diacritic placement."""
    norm = normalize_vietnamese_text(text)
    if not norm:
        return ""
    return " ".join(_canonicalize_syllable_orthography(tok) for tok in norm.split())


def render_syllable_text(
    initial: str,
    medial: str,
    nucleus: str,
    coda: str,
    tone: int,
    preferred_ortho_initial: str | None = None,
) -> str:
    """Reconstruct natural NFC Vietnamese spelling from phoneme components for feedback & foils."""
    eff_tone = tone
    if coda in CHECKED_CODAS and eff_tone not in (3, 6):
        eff_tone = 3 if eff_tone in (1, 3, 4, 5) else 6

    # Choose context-appropriate orthographic initial
    if preferred_ortho_initial is not None:
        ortho_ini = preferred_ortho_initial
    elif initial == "∅":
        ortho_ini = ""
    elif initial == "k":
        if medial == "w":
            ortho_ini = "q"
        elif nucleus in ("i", "e", "ê", "iê"):
            ortho_ini = "k"
        else:
            ortho_ini = "c"
    elif initial == "ng":
        ortho_ini = "ngh" if (not medial and nucleus in ("i", "e", "ê", "iê")) else "ng"
    elif initial == "g":
        ortho_ini = "gh" if (not medial and nucleus in ("i", "e", "ê", "iê")) else "g"
    elif initial == "f":
        ortho_ini = "ph"
    elif initial == "d_":
        ortho_ini = "đ"
    elif initial == "z":
        ortho_ini = "d"
    else:
        ortho_ini = initial

    # Adjust k/c, ng/ngh, g/gh when vowel frontness requires it
    front_no_w = (not medial) and (nucleus in ("i", "e", "ê", "iê"))
    if ortho_ini in ("c", "k", "q"):
        if medial == "w":
            ortho_ini = "q"
        else:
            ortho_ini = "k" if front_no_w else "c"
    elif ortho_ini in ("ng", "ngh"):
        ortho_ini = "ngh" if front_no_w else "ng"
    elif ortho_ini in ("g", "gh"):
        ortho_ini = "gh" if front_no_w else "g"

    # Build medial + vowel + coda letters and choose which vowel receives the tone mark
    if ortho_ini == "q" and medial == "w":
        med_str = "u"
    elif medial == "w":
        if nucleus in ("a", "ă", "e"):
            med_str = "o"
        else:
            med_str = "u"
    else:
        med_str = ""

    # Rime spelling
    if nucleus == "iê":
        if coda == "":
            if med_str == "u":
                # e.g. khuya -> khuỳa / khuỷa, quya -> quỳa / quỷa
                return unicodedata.normalize("NFC", f"{ortho_ini}u{_apply_tone_char('y', eff_tone)}a")
            if ortho_ini == "gi":
                return unicodedata.normalize("NFC", f"gi{_apply_tone_char('a', eff_tone)}")
            return unicodedata.normalize("NFC", f"{ortho_ini}{_apply_tone_char('i', eff_tone)}a")
        use_y = (med_str == "u") or (ortho_ini == "" and not med_str)
        first_v = "y" if use_y else "i"
        coda_str = "u" if coda == "w" else coda
        if ortho_ini == "gi" and not med_str:
            return unicodedata.normalize("NFC", f"gi{_apply_tone_char('ê', eff_tone)}{coda_str}")
        return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{first_v}{_apply_tone_char('ê', eff_tone)}{coda_str}")

    if nucleus == "ươ":
        if coda == "":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('ư', eff_tone)}a")
        coda_str = "u" if coda == "w" else ("i" if coda == "j" else coda)
        return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}ư{_apply_tone_char('ơ', eff_tone)}{coda_str}")

    if nucleus == "uô":
        if ortho_ini == "q" and medial == "w" and coda == "c":
            return unicodedata.normalize("NFC", f"qu{_apply_tone_char('ô', eff_tone)}c")
        if coda == "":
            if ortho_ini == "q" and medial == "w":
                return unicodedata.normalize("NFC", f"qu{_apply_tone_char('a', eff_tone)}")
            return unicodedata.normalize("NFC", f"{ortho_ini}{_apply_tone_char('u', eff_tone)}a")
        coda_str = "i" if coda == "j" else coda
        return unicodedata.normalize("NFC", f"{ortho_ini}u{_apply_tone_char('ô', eff_tone)}{coda_str}")

    # Monophthongs + off-glides
    if coda == "j":
        if nucleus == "a":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('a', eff_tone)}i")
        if nucleus == "ă":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('a', eff_tone)}y")
        if nucleus == "â":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('â', eff_tone)}y")
        return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char(nucleus, eff_tone)}i")

    if coda == "w":
        if nucleus == "a":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('a', eff_tone)}o")
        if nucleus == "ă":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('a', eff_tone)}u")
        if nucleus == "e":
            return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char('e', eff_tone)}o")
        if nucleus == "i" and med_str == "u":
            return unicodedata.normalize("NFC", f"{ortho_ini}u{_apply_tone_char('y', eff_tone)}u")
        return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char(nucleus, eff_tone)}u")

    # Monophthong + consonant coda or open monophthong
    v_letter = "y" if (nucleus == "i" and med_str == "u") else nucleus
    if ortho_ini == "gi" and nucleus == "i" and not med_str:
        return unicodedata.normalize("NFC", f"g{_apply_tone_char('i', eff_tone)}{coda}")
    return unicodedata.normalize("NFC", f"{ortho_ini}{med_str}{_apply_tone_char(v_letter, eff_tone)}{coda}")


def build_modified_syllable(
    base: SyllablePhones,
    *,
    initial: str | None = None,
    ortho_initial: str | None = None,
    medial: str | None = None,
    nucleus: str | None = None,
    coda: str | None = None,
    tone: int | None = None,
) -> SyllablePhones:
    """Construct a valid modified ``SyllablePhones`` hypothesis."""
    new_ini = base.initial if initial is None else initial
    new_med = base.medial if medial is None else medial
    new_nuc = base.nucleus if nucleus is None else nucleus
    new_coda = base.coda if coda is None else coda
    new_tone = base.tone if tone is None else tone

    if new_coda in CHECKED_CODAS and new_tone not in (3, 6):
        new_tone = 3 if new_tone in (1, 3, 4, 5) else 6

    pref_ortho = ortho_initial if ortho_initial is not None else (base.ortho_initial if initial is None else None)
    rendered = render_syllable_text(
        new_ini,
        new_med,
        new_nuc,
        new_coda,
        new_tone,
        preferred_ortho_initial=pref_ortho,
    )
    eff_ortho = pref_ortho if pref_ortho is not None else ("" if new_ini == "∅" else new_ini)
    rime = f"{new_med}{new_nuc}{new_coda}"
    ctc_tokens = _build_ctc_tokens(new_ini, new_med, new_nuc, new_coda)
    return SyllablePhones(
        text=rendered,
        initial=new_ini,
        ortho_initial=eff_ortho,
        medial=new_med,
        nucleus=new_nuc,
        coda=new_coda,
        rime=rime,
        tone=new_tone,
        ctc_tokens=ctc_tokens,
    )


@functools.lru_cache(maxsize=2048)
def _get_confusion_competitors_cached(
    syllable: SyllablePhones,
    profile: str,
    flag_bits: tuple[bool, bool, bool],
) -> tuple[ConfusionCompetitor, ...]:
    comp_kh_h_ng_g_p_b, comp_ethnic_n_nh, comp_nga_sac = flag_bits
    is_ethnic = profile == "ETHNIC_MINORITY"

    competitors: list[ConfusionCompetitor] = []

    # 1. Initial consonant confusions
    ini = syllable.initial
    if ini == "n":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="n",
                competitor="l",
                syllable=build_modified_syllable(syllable, initial="l", ortho_initial="l"),
                prior_weight=1.0,
                hint="Âm 'n': khép nhẹ đầu lưỡi chạm lợi trên để hơi ngân qua mũi, đừng bật lưỡi sang hai bên như 'l' nhé!",
            )
        )
    elif ini == "l":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="l",
                competitor="n",
                syllable=build_modified_syllable(syllable, initial="n", ortho_initial="n"),
                prior_weight=1.0,
                hint="Âm 'l': chạm nhẹ đầu lưỡi lên lợi trên rồi bật xuống, không đẩy hơi lên mũi như 'n' nhé!",
            )
        )
    elif ini == "s":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="s",
                competitor="x",
                syllable=build_modified_syllable(syllable, initial="x", ortho_initial="x"),
                prior_weight=0.9,
                hint="Âm 's': cong nhẹ đầu lưỡi lên vòm trên khi xì hơi để phân biệt với âm 'x' nhé!",
            )
        )
    elif ini == "x":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="x",
                competitor="s",
                syllable=build_modified_syllable(syllable, initial="s", ortho_initial="s"),
                prior_weight=0.9,
                hint="Âm 'x': đặt đầu lưỡi hạ thấp sát mặt sau răng cửa dưới, xì hơi êm không cong lưỡi nhé!",
            )
        )
    elif ini == "tr":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="tr",
                competitor="ch",
                syllable=build_modified_syllable(syllable, initial="ch", ortho_initial="ch"),
                prior_weight=0.9,
                hint="Âm 'tr': uốn cong đầu lưỡi chạm vòm cứng rồi bật hơi rõ, phân biệt với âm 'ch' thẳng lưỡi nhé!",
            )
        )
    elif ini == "ch":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="ch",
                competitor="tr",
                syllable=build_modified_syllable(syllable, initial="tr", ortho_initial="tr"),
                prior_weight=0.9,
                hint="Âm 'ch': nâng mặt lưỡi chạm nhẹ vòm trước, giữ đầu lưỡi thẳng không uốn cong như 'tr' nhé!",
            )
        )
    elif ini == "r":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="r",
                competitor="z",
                syllable=build_modified_syllable(syllable, initial="z", ortho_initial="d"),
                prior_weight=0.75,
                hint="Âm 'r': nâng và rung nhẹ đầu lưỡi ở vòm lợi trên, tránh đọc bẹt thành 'd/gi' nhé!",
            )
        )
    elif ini == "z":
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="z",
                competitor="r",
                syllable=build_modified_syllable(syllable, initial="r", ortho_initial="r"),
                prior_weight=0.75,
                hint="Âm 'd/gi': giữ đầu lưỡi phẳng sát chân răng, không rung lưỡi như âm 'r' nhé!",
            )
        )
    elif ini == "kh" and comp_kh_h_ng_g_p_b:
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="kh",
                competitor="h",
                syllable=build_modified_syllable(syllable, initial="h", ortho_initial="h"),
                prior_weight=0.85,
                hint="Âm 'kh': nâng gốc lưỡi sát vòm mềm tạo luồng hơi xát rõ, đừng thả lỏng cổ họng thành âm 'h' nhé!",
            )
        )
    elif ini == "h" and comp_kh_h_ng_g_p_b:
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="h",
                competitor="kh",
                syllable=build_modified_syllable(syllable, initial="kh", ortho_initial="kh"),
                prior_weight=0.85,
                hint="Âm 'h': mở thoáng thanh hầu để đẩy hơi nhẹ nhàng, đừng siết gốc lưỡi mạnh thành âm 'kh' nhé!",
            )
        )
    elif ini == "ng" and comp_kh_h_ng_g_p_b:
        g_ortho = "gh" if (not syllable.medial and syllable.nucleus in ("i", "e", "ê", "iê")) else "g"
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="ng",
                competitor="g",
                syllable=build_modified_syllable(syllable, initial="g", ortho_initial=g_ortho),
                prior_weight=0.86,
                hint="Âm 'ng/ngh': nâng gốc lưỡi khép vòm mềm để tiếng ngân qua mũi, đừng mở khe xát thành âm 'g/gh' nhé!",
            )
        )
    elif ini == "g" and comp_kh_h_ng_g_p_b:
        ng_ortho = "ngh" if (not syllable.medial and syllable.nucleus in ("i", "e", "ê", "iê")) else "ng"
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="g",
                competitor="ng",
                syllable=build_modified_syllable(syllable, initial="ng", ortho_initial=ng_ortho),
                prior_weight=0.86,
                hint="Âm 'g/gh': mở khe hẹp ở gốc lưỡi để phát âm xát hữu thanh, đừng đẩy hơi lên mũi thành âm 'ng/ngh' nhé!",
            )
        )
    elif ini == "p" and comp_kh_h_ng_g_p_b:
        competitors.append(
            ConfusionCompetitor(
                kind="initial",
                focus_unit="initial",
                expected="p",
                competitor="b",
                syllable=build_modified_syllable(syllable, initial="b", ortho_initial="b"),
                prior_weight=0.88,
                hint="Âm 'p': mím gọn hai môi rồi bật hơi vô thanh dứt khoát, đừng rung dây thanh sớm thành âm 'b' nhé!",
            )
        )

    if is_ethnic:
        _ethnic_ini_map: dict[str, tuple[str, str, str]] = {
            "b": ("p", "p", "Âm 'b': mím nhẹ hai môi rồi rung dây thanh tạo tiếng vang hữu thanh, đừng đọc vô thanh cứng thành 'p' nhé!"),
            "nh": ("n", "n", "Âm 'nh': nâng mặt lưỡi chạm sát vòm cứng để tiếng ngân mềm, đừng đưa đầu lưỡi ra lợi trên thành 'n' nhé!"),
            "n": ("nh", "nh", "Âm 'n': đặt đầu lưỡi chạm nhẹ lợi trên, đừng nâng mặt lưỡi sát vòm cứng thành âm 'nh' nhé!"),
            "th": ("t", "t", "Âm 'th': bật hơi mạnh ra ngoài đầu lưỡi rõ hơn âm 't' nhé!"),
            "d_": ("t", "t", "Âm 'đ': rung dây thanh tạo tiếng vang hữu thanh, đừng đọc vô thanh thành 't' nhé!"),
            "f": ("b", "b", "Âm 'ph': răng trên chạm nhẹ môi dưới rồi thổi hơi êm ra ngoài nhé!"),
            "kh": ("k", "c", "Âm 'kh': mở khe hẹp ở gốc lưỡi để luồng hơi xát nhẹ, đừng tắc cứng thành 'c/k' nhé!"),
            "v": ("b", "b", "Âm 'v': răng trên chạm nhẹ môi dưới và ngân tiếng, không mím chặt hai môi như 'b' nhé!"),
        }
        if not comp_ethnic_n_nh:
            _ethnic_ini_map.pop("n", None)
        if ini in _ethnic_ini_map:
            comp_ini, comp_ortho, hint = _ethnic_ini_map[ini]
            competitors.append(
                ConfusionCompetitor(
                    kind="initial",
                    focus_unit="initial",
                    expected=ini,
                    competitor=comp_ini,
                    syllable=build_modified_syllable(syllable, initial=comp_ini, ortho_initial=comp_ortho),
                    prior_weight=0.88,
                    hint=hint,
                )
            )

    # 2. Final consonant (coda) substitutions & coda deletion
    coda = syllable.coda
    _coda_subs: dict[str, list[tuple[str, str]]] = {
        "n": [
            ("ng", "Âm cuối '-n': chạm đầu lưỡi lên lợi trên khi kết thúc âm, đừng mở gốc lưỡi thành '-ng' nhé!"),
        ],
        "ng": [
            ("n", "Âm cuối '-ng': nâng gốc lưỡi chạm vòm mềm và khép môi vừa phải, đừng chạm đầu lưỡi thành '-n' nhé!"),
        ],
        "t": [
            ("c", "Âm cuối '-t': khép nhanh đầu lưỡi vào lợi trên ở cuối tiếng, đừng lùi gốc lưỡi thành '-c' nhé!"),
        ],
        "c": [
            ("t", "Âm cuối '-c': nâng gốc lưỡi khép vòm mềm ở cuối tiếng, đừng đưa đầu lưỡi ra trước thành '-t' nhé!"),
        ],
        "m": [
            ("p", "Âm cuối '-m': khép hai môi mềm mại để tiếng ngân qua mũi, đừng ngắt tắc gấp thành '-p' nhé!"),
            ("n", "Âm cuối '-m': nhớ khép hai môi lại khi kết thúc từ nhé!"),
        ],
        "p": [
            ("m", "Âm cuối '-p': mím gọn hai môi để dứt âm nhanh và gọn, không ngân dài thành '-m' nhé!"),
            ("t", "Âm cuối '-p': nhớ khép gọn hai môi ở cuối từ nhé!"),
        ],
        "nh": [
            ("n", "Âm cuối '-nh': nâng mặt lưỡi sát vòm cứng khi ngân cuối tiếng nhé!"),
        ],
        "ch": [
            ("t", "Âm cuối '-ch': nâng mặt lưỡi khép gọn ở vòm trước cuối tiếng nhé!"),
        ],
    }

    if coda in CONSONANT_CODAS:
        # Coda deletion (-p/-t/-c/-m/-n/-ng/-nh/-ch -> "")
        del_syl = build_modified_syllable(syllable, coda="")
        del_weight = 1.05 if is_ethnic else 0.85
        competitors.append(
            ConfusionCompetitor(
                kind="coda_deletion",
                focus_unit="rime",
                expected=syllable.rime,
                competitor=del_syl.rime,
                syllable=del_syl,
                prior_weight=del_weight,
                hint=f"Con nhớ phát âm rõ âm cuối '-{coda}' ở cuối tiếng '{syllable.text}', đừng bỏ rơi âm cuối nhé!",
            )
        )
        for sub_coda, hint in _coda_subs.get(coda, []):
            sub_syl = build_modified_syllable(syllable, coda=sub_coda)
            competitors.append(
                ConfusionCompetitor(
                    kind="coda_substitution",
                    focus_unit="rime",
                    expected=syllable.rime,
                    competitor=sub_syl.rime,
                    syllable=sub_syl,
                    prior_weight=0.92 if is_ethnic else 0.90,
                    hint=hint,
                )
            )

    # 3. Tone confusions
    tone = syllable.tone
    if coda in CHECKED_CODAS:
        other_tone = 6 if tone == 3 else 3
        competitors.append(
            ConfusionCompetitor(
                kind="tone",
                focus_unit="tone",
                expected=TONE_NAMES[tone],
                competitor=TONE_NAMES[other_tone],
                syllable=build_modified_syllable(syllable, tone=other_tone),
                prior_weight=0.96 if is_ethnic else 0.85,
                hint=(
                    "Thanh sắc ở vần khép: nâng cao giọng sáng và dứt gọn âm cuối, đừng hạ trầm thành thanh nặng nhé!"
                    if tone == 3
                    else "Thanh nặng ở vần khép: hạ thấp giọng trầm và dứt gọn âm cuối, đừng vút cao thành thanh sắc nhé!"
                ),
            )
        )
    else:
        _tone_confusions: dict[int, list[tuple[int, float, str]]] = {
            4: [
                (5, 0.95, "Thanh hỏi: hạ giọng xuống thấp rồi uốn nhẹ êm ái, không nghẹn cổ giữa chừng như thanh ngã nhé!"),
                (6, 0.88, "Thanh hỏi: hạ giọng mềm rồi nâng nhẹ cuối âm, đừng dứt nặng đột ngột thành thanh nặng nhé!"),
            ],
            5: [
                (4, 0.98, "Thanh ngã: nhấn nghẹn nhẹ ở giữa rồi vút cao giọng lên cuối tiếng, đừng đọc đều xuống như thanh hỏi nhé!"),
                (6, 0.88, "Thanh ngã: nhớ vút cao giọng ở nửa sau âm tiết, đừng hạ thấp hẳn thành thanh nặng nhé!"),
                (3, 0.85, "Thanh ngã: hạ nhẹ giọng và nhấn nghẹn thanh hầu ở giữa âm trước khi vút lên, đừng vút thẳng một mạch như thanh sắc nhé!"),
            ],
            6: [
                (4, 0.88, "Thanh nặng: hạ giọng thấp và dứt gọn, không kéo ngân uốn lên như thanh hỏi nhé!"),
                (5, 0.85, "Thanh nặng: dứt giọng trầm gọn ở cuối âm, không vút cao lên như thanh ngã nhé!"),
            ],
            3: [
                (2, 0.82, "Thanh sắc: đưa cao độ giọng đi lên sáng rõ, không đi xuống trầm như thanh huyền nhé!"),
            ],
            2: [
                (3, 0.82, "Thanh huyền: thả giọng đi xuống êm và trầm đều, không vút cao như thanh sắc nhé!"),
            ],
            1: [
                (2, 0.75, "Thanh ngang: giữ giọng ngang bằng, ổn định từ đầu đến cuối tiếng nhé!"),
            ],
        }
        for comp_tone, weight, hint in _tone_confusions.get(tone, []):
            if tone == 5 and comp_tone == 3 and not comp_nga_sac:
                continue
            competitors.append(
                ConfusionCompetitor(
                    kind="tone",
                    focus_unit="tone",
                    expected=TONE_NAMES[tone],
                    competitor=TONE_NAMES[comp_tone],
                    syllable=build_modified_syllable(syllable, tone=comp_tone),
                    prior_weight=weight,
                    hint=hint,
                )
            )
        if is_ethnic and tone != 1:
            competitors.append(
                ConfusionCompetitor(
                    kind="tone",
                    focus_unit="tone",
                    expected=TONE_NAMES[tone],
                    competitor=TONE_NAMES[1],
                    syllable=build_modified_syllable(syllable, tone=1),
                    prior_weight=0.96,
                    hint=f"Con chú ý uốn đúng thanh {TONE_NAMES[tone]} cho tiếng '{syllable.text}', đừng đọc ngang bằng thành thanh ngang nhé!",
                )
            )

    # Sort highest-priority competitors first while preserving deterministic tie order
    competitors.sort(key=lambda item: -item.prior_weight)
    return tuple(competitors)


def get_confusion_competitors(
    syllable: SyllablePhones,
    learner_profile: str = "NORTH_STANDARD",
) -> list[ConfusionCompetitor]:
    """Return realistic articulatory/phonological competitor hypotheses for ``syllable``.

    Covers:
      1. Northern initial confusions: ``l ↔ n``, ``s ↔ x``, ``tr ↔ ch``, ``r ↔ d/gi``
         (plus Northern mountainous L1 transfer confusions ``b -> p``, ``nh -> n``, ``th -> t``,
         ``đ -> t``, ``ph -> b``, ``kh -> k``, ``v -> b`` for ``ETHNIC_MINORITY``).
      2. Final consonant confusions & deletions: ``-n ↔ -ng``, ``-t ↔ -c``, ``-m ↔ -p``
         and coda deletion ``-p/-t/-c/-m/-n/-ng/-nh/-ch -> ""`` (prioritized for ``ETHNIC_MINORITY``).
      3. Tone confusions: ``hỏi(4) ↔ ngã(5) ↔ nặng(6)``, ``sắc(3) ↔ huyền(2)``, checked-stop
         ``sắc(3) ↔ nặng(6)`` on ``-p/-t/-c/-ch``, plus flat ``ngang(1)`` for ``ETHNIC_MINORITY``.
    """
    profile = learner_profile.strip().upper() if learner_profile else "NORTH_STANDARD"
    if profile not in LEARNER_PROFILES:
        raise ValueError(f"Unsupported learner_profile {learner_profile!r}; expected one of {LEARNER_PROFILES}")
    flag_bits = (
        _g2p_flag("comp_kh_h_ng_g_p_b"),
        _g2p_flag("comp_ethnic_n_nh"),
        _g2p_flag("comp_nga_sac"),
    )
    return list(_get_confusion_competitors_cached(syllable, profile, flag_bits))


get_confusion_competitors.cache_info = _get_confusion_competitors_cached.cache_info  # type: ignore[attr-defined]
get_confusion_competitors.cache_clear = _get_confusion_competitors_cached.cache_clear  # type: ignore[attr-defined]


# ============================================================================
# School-Orthography Vietnamese G2P Unit Formatter (1:1 Mirror of @speakup/contracts)
# ============================================================================

VietnameseG2pUnitKind = Literal["initial", "rime", "tone"]

_G2P_OFFGLIDE_RIME_MAP: dict[str, str] = {
    "aj": "ai",
    "ăj": "ay",
    "âj": "ây",
    "aw": "ao",
    "ăw": "au",
    "âw": "âu",
    "ew": "eo",
    "êw": "êu",
    "oj": "oi",
    "ôj": "ôi",
    "ơj": "ơi",
    "uj": "ui",
    "ưj": "ưi",
    "iw": "iu",
    "ưw": "ưu",
    "iêw": "iêu",
    "ươw": "ươu",
    "uôj": "uôi",
    "ươj": "ươi",
}

_G2P_MEDIAL_W_EXACT_RIME_MAP: dict[str, str] = {
    "waj": "oai",
    "wăj": "oay",
    "waw": "oao",
    "wăw": "oau",
    "wew": "oeo",
    "wâj": "uây",
    "wiw": "uyu",
    "wiê": "uya",
    "wuôc": "uôc",
}

_ALPHA_SYL_TOKEN_RE = re.compile(r"[^\W\d_]+", flags=re.UNICODE)


def _strip_invisible_and_control(raw: str) -> str:
    return "".join(
        ch
        for ch in raw
        if unicodedata.category(ch) not in ("Cf", "Cc", "Cs")
        and ch != "\u00AD"
        and not ("\uFE00" <= ch <= "\uFE0F")
    )


def _strip_tone_marks_keep_vowel_quality(raw: str) -> str:
    nfc = unicodedata.normalize("NFC", raw)
    out: list[str] = []
    for ch in nfc:
        if ch in _CHAR_TO_BASE_TONE:
            out.append(_CHAR_TO_BASE_TONE[ch][0])
        elif ch in _COMBINING_TONE_MAP:
            continue
        else:
            nfd = unicodedata.normalize("NFD", ch)
            if any(sub in _COMBINING_TONE_MAP for sub in nfd):
                stripped = "".join(sub for sub in nfd if sub not in _COMBINING_TONE_MAP)
                recomp = unicodedata.normalize("NFC", stripped)
                out.append(_CHAR_TO_BASE_TONE.get(recomp, (recomp, 1))[0])
            else:
                out.append(ch)
    return "".join(out)


@functools.lru_cache(maxsize=2048)
def _analyze_ortho_syllable_context(first_syl_token: str) -> tuple[bool, str, str]:
    if not first_syl_token:
        return (False, "", "")
    try:
        toneless, _tone = _strip_tone(first_syl_token)
    except ValueError:
        return (False, "", "")
    if not toneless or not all(ch.isalpha() for ch in toneless):
        return (False, "", "")
    try:
        g2p_syllable(first_syl_token)
    except ValueError:
        return (False, "", "")

    if toneless.startswith("qu") and len(toneless) > 2 and toneless[2] in _VOWEL_BASES:
        return (True, "qu", toneless[2:])
    if toneless.startswith("gi"):
        rest = toneless[2:]
        if len(rest) > 0 and rest[0] in _VOWEL_BASES:
            rhyme = (
                f"i{rest}"
                if (rest.startswith("ê") and len(rest) > 1 and not rest.endswith("ch") and not rest.endswith("nh"))
                else rest
            )
        else:
            rhyme = toneless[1:]
        return (True, "gi", rhyme)

    for cand, _phon in _ONSET_RULES:
        if toneless.startswith(cand) and len(toneless) > len(cand) and toneless[len(cand)] in _VOWEL_BASES:
            return (True, cand, toneless[len(cand) :])
    return (True, "", toneless)


def _format_toneless_non_medial_g2p_rime(
    code: str,
    syl_valid: bool,
    syl_rhyme: str,
) -> str:
    if not code or code == "∅":
        return ""
    if code == "iêw" and syl_valid and syl_rhyme == "yêu":
        return "yêu"
    offglide = _G2P_OFFGLIDE_RIME_MAP.get(code)
    if offglide is not None:
        return offglide
    if code == "iê":
        return "ya" if (syl_valid and syl_rhyme == "ya") else "ia"
    if code == "ươ":
        return "ưa"
    if code == "uô":
        return "ua"
    if code == "i" and syl_valid and syl_rhyme == "y":
        return "y"
    if code.startswith("iê") and len(code) > 2 and syl_valid and syl_rhyme == f"y{code[1:]}":
        return f"y{code[1:]}"
    return code


def format_vietnamese_g2p_unit_display(
    unit_kind: str,
    raw_code: str,
    syllable_text: str | None = None,
) -> str:
    """Format internal Northern G2P / CTC phoneme or rime codes (``"∅"``, ``"d_"``, ``"f"``,
    ``"z"``, ``"k"``, ``"ng"``, ``"g"``, ``"aj"``, ``"ăw"``, ``"wa"``, ``"wiêt"``) into
    Vietnamese school orthography mirroring ``formatVietnameseG2pUnitDisplay`` in ``@speakup/contracts``.
    """
    kind = unit_kind.strip().lower() if isinstance(unit_kind, str) else ""
    if kind not in ("initial", "rime", "tone"):
        raise ValueError(f"Unsupported unit_kind {unit_kind!r}; expected 'initial', 'rime', or 'tone'")

    raw_norm = (
        unicodedata.normalize("NFC", _strip_invisible_and_control(raw_code))
        .strip()
        .lower()
        .lstrip("-")
        if isinstance(raw_code, str)
        else ""
    )

    if kind == "tone":
        if raw_norm.isdigit() and int(raw_norm) in TONE_NAMES:
            return TONE_NAMES[int(raw_norm)]
        return raw_norm

    cleaned_code = _strip_tone_marks_keep_vowel_quality(raw_norm) if raw_norm else ""

    first_syl_token = ""
    if isinstance(syllable_text, str) and syllable_text:
        clean_syl_src = unicodedata.normalize("NFC", _strip_invisible_and_control(syllable_text)).lower()
        m = _ALPHA_SYL_TOKEN_RE.search(clean_syl_src)
        if m is not None:
            first_syl_token = m.group(0)

    toneless_syl = _strip_tone_marks_keep_vowel_quality(first_syl_token) if first_syl_token else ""
    syl_valid, syl_initial, syl_rhyme = _analyze_ortho_syllable_context(first_syl_token)

    if kind == "initial":
        if not raw_norm or raw_norm == "∅" or raw_norm == "âm mở" or cleaned_code == "âm mơ":
            return "âm mở"
        if cleaned_code in ("d_", "đ"):
            return "đ"
        if cleaned_code in ("f", "ph"):
            return "ph"
        if cleaned_code == "z":
            if toneless_syl.startswith("gi") or syl_initial == "gi":
                return "gi"
            return "d"
        if cleaned_code in ("q", "qu"):
            return "qu"
        if cleaned_code == "k":
            if toneless_syl.startswith("qu") or syl_initial == "qu":
                return "qu"
            if toneless_syl.startswith("k") and not toneless_syl.startswith("kh"):
                return "k"
            if toneless_syl.startswith("c") and not toneless_syl.startswith("ch"):
                return "c"
            if syl_valid and syl_rhyme[:1] in ("i", "e", "ê", "y"):
                return "k"
            return "c"
        if cleaned_code == "ng":
            if toneless_syl.startswith("ngh") or syl_initial == "ngh":
                return "ngh"
            if toneless_syl.startswith("ng"):
                return "ng"
            if syl_valid and syl_rhyme[:1] in ("i", "e", "ê"):
                return "ngh"
            return "ng"
        if cleaned_code == "g":
            if toneless_syl.startswith("gh") or syl_initial == "gh":
                return "gh"
            if toneless_syl.startswith("g") and not toneless_syl.startswith("gi"):
                return "g"
            if syl_valid and syl_rhyme[:1] in ("i", "e", "ê"):
                return "gh"
            return "g"
        return cleaned_code

    # kind == "rime"
    if not cleaned_code or cleaned_code == "∅":
        return ""

    syl_starts_with_qu = (toneless_syl.startswith("qu") and len(toneless_syl) > 2) or syl_initial == "qu"
    if cleaned_code.startswith("w") and len(cleaned_code) > 1:
        after_w = cleaned_code[1:]
        if syl_starts_with_qu:
            if cleaned_code == "wuôc":
                return "ôc"
            if after_w == "i":
                return "i" if (syl_valid and syl_rhyme == "i") else "y"
            if (
                after_w.startswith("i")
                and not after_w.startswith("iê")
                and syl_valid
                and syl_rhyme == f"y{after_w[1:]}"
            ):
                return f"y{after_w[1:]}"
            if after_w == "iê":
                return "ya"
            if after_w == "iêw":
                return "yêu"
            if after_w.startswith("iê") and len(after_w) > 2:
                return f"yê{after_w[2:]}"
            return _format_toneless_non_medial_g2p_rime(after_w, syl_valid, syl_rhyme)

        exact_medial = _G2P_MEDIAL_W_EXACT_RIME_MAP.get(cleaned_code)
        if exact_medial is not None:
            return exact_medial
        if after_w.startswith("a"):
            return f"oa{after_w[1:]}"
        if after_w.startswith("ă"):
            prefix = "uă" if (syl_valid and syl_rhyme.startswith("uă")) else "oă"
            return f"{prefix}{after_w[1:]}"
        if after_w.startswith("e"):
            return f"oe{after_w[1:]}"
        if after_w.startswith("ê"):
            return f"uê{after_w[1:]}"
        if after_w.startswith("â"):
            return f"uâ{after_w[1:]}"
        if after_w.startswith("ơ"):
            return f"uơ{after_w[1:]}"
        if after_w.startswith("iê"):
            return f"uyê{after_w[2:]}"
        if after_w.startswith("i"):
            return f"uy{after_w[1:]}"

    return _format_toneless_non_medial_g2p_rime(cleaned_code, syl_valid, syl_rhyme)
