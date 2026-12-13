"""Offline Multi-Task Vietnamese 10k Brain runtime (pure numpy, SHA-256 verified).

Loads the pre-trained weights in `services/ai/models/vi_10k_brain_v1.npz` after
verifying its exact pinned SHA-256 digest and using `np.load(..., allow_pickle=False)`.
Never invokes cloud APIs and degrades cleanly (`available=False`) when disabled
or if the weights archive is missing/tampered.
"""

from __future__ import annotations

import hashlib
import os
import re
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np

BRAIN_MODEL_ID = "speakup-vi-10k-brain-v1"
BRAIN_REVISION = "1bbeee2ff4af09da44539cd3966700e6a9bdb78c"
BRAIN_NPZ_SHA256 = "1bbeee2ff4af09da44539cd3966700e6a9bdb78c58bb85f82f4761ed73b92a5a"

DEFAULT_MODEL_DIR = Path(__file__).resolve().parent / "models"
DEFAULT_NPZ_PATH = DEFAULT_MODEL_DIR / "vi_10k_brain_v1.npz"

TOPIC_LABELS: tuple[str, ...] = (
    "con vật",
    "côn trùng",
    "chim",
    "cá và biển",
    "trái cây",
    "rau củ",
    "thức ăn",
    "đồ uống",
    "màu sắc",
    "hình khối",
    "số đếm",
    "gia đình",
    "cơ thể",
    "quần áo",
    "đồ dùng học tập",
    "đồ chơi",
    "nhà cửa",
    "đồ bếp",
    "phương tiện",
    "thời tiết",
    "thiên nhiên",
    "mùa và lễ Tết",
    "cảm xúc",
    "hành động",
    "nghề nghiệp",
    "trường học",
    "vị trí và phương hướng",
    "thời gian",
    "chào hỏi và lễ phép",
    "an toàn",
)

TOPIC_VI_TO_CODE: dict[str, str] = {
    "con vật": "animal",
    "côn trùng": "insect",
    "chim": "bird",
    "cá và biển": "sea",
    "trái cây": "fruit",
    "rau củ": "vegetable",
    "thức ăn": "food",
    "đồ uống": "drink",
    "màu sắc": "color",
    "hình khối": "shape",
    "số đếm": "number",
    "gia đình": "family",
    "cơ thể": "body",
    "quần áo": "clothing",
    "đồ dùng học tập": "school-supply",
    "đồ chơi": "toy",
    "nhà cửa": "house",
    "đồ bếp": "kitchen",
    "phương tiện": "vehicle",
    "thời tiết": "weather",
    "thiên nhiên": "nature",
    "mùa và lễ Tết": "festival",
    "cảm xúc": "emotion",
    "hành động": "action",
    "nghề nghiệp": "job",
    "trường học": "school",
    "vị trí và phương hướng": "direction",
    "thời gian": "time",
    "chào hỏi và lễ phép": "greeting",
    "an toàn": "safety",
}

UNIT_LABELS = ("NONE", "WORD", "PHRASE", "SENTENCE")
TONE_LABELS = ("NONE", "ngang", "huyền", "sắc", "hỏi", "ngã", "nặng")
PAIR_LABELS = ("NONE", "l/n", "tr/ch", "s/x", "r/d/gi", "ng/ngh", "c/k/q", "hỏi/ngã")
STAGE_LABELS = (
    "NONE",
    "STAGE_1_ARTICULATION",
    "STAGE_2_SYLLABLE_TONE",
    "STAGE_3_WORD_POSITION",
    "STAGE_4_PHRASE_CARRIER",
    "STAGE_5_DIALOGUE_STORY",
)
PAIR_DEFAULT_INITIAL: dict[str, str] = {
    "l/n": "l",
    "tr/ch": "tr",
    "s/x": "s",
    "r/d/gi": "r",
    "ng/ngh": "ng",
    "c/k/q": "c",
}
INTENT_LABELS = (
    "consent_revoke",
    "schedule_reminder",
    "mic_practice",
    "specialist_review",
    "progress_report",
    "curriculum_10k",
    "voice_samples",
    "phonological_pairs",
    "parent_gate_otp",
    "offline_local_ai",
    "speech_games",
    "safety_refusal_medical",
    "safety_refusal_injection",
    "curriculum_5stage",
)

TONE_CHAR_MAP: dict[str, str] = {}
for _tone_name, _chars in (
    ("huyền", "àằầèềìòồờùừỳ"),
    ("sắc", "áắấéếíóốớúứý"),
    ("hỏi", "ảẳẩẻểỉỏổởủửỷ"),
    ("ngã", "ãẵẫẽễĩõỗỡũữỹ"),
    ("nặng", "ạặậẹệịọộợụựỵ"),
):
    for _ch in _chars:
        TONE_CHAR_MAP[_ch] = _tone_name

VI_WORD_RE = re.compile(
    r"[a-zA-Z0-9àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]+"
)
INITIALS_ORDERED = (
    "ngh", "ng", "nh", "ch", "tr", "th", "kh", "ph", "gh", "gi", "qu",
    "b", "c", "d", "đ", "g", "h", "k", "l", "m", "n", "p", "r", "s", "t", "v", "x",
)


def is_brain_enabled(env: dict[str, str] | os._Environ[str] | None = None) -> bool:
    source = os.environ if env is None else env
    raw = source.get("AI_BRAIN_ENABLED")
    if raw is None or not raw.strip():
        return True
    return raw.strip().lower() not in {"0", "false", "no", "off"}


def _normalize_nfc(text: str) -> str:
    cleaned = "".join(ch for ch in unicodedata.normalize("NFC", text) if unicodedata.category(ch) != "Cf")
    return re.sub(r"\s+", " ", cleaned).strip()


def _strip_vi(text: str) -> str:
    lowered = _normalize_nfc(text).lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", lowered)
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


CLASSIFIER_HEADS = frozenset({
    "con", "quả", "trái", "cái", "chiếc", "bông", "ngôi", "cốc", "ly", "ổ",
    "chú", "củ", "tờ", "quyển", "cuốn", "đôi", "bức", "hạt", "viên", "tấm",
})
SUBJECT_HEADS = frozenset({
    "bé", "em", "mẹ", "bố", "ba", "cô", "thầy", "ông", "bà", "anh", "chị",
    "bạn", "cháu", "nhà", "trời", "chim", "cá", "chú", "con", "mình", "tớ", "chúng",
})
VERB_HEADS = frozenset({
    "ăn", "uống", "đi", "chạy", "nhảy", "đọc", "viết", "vẽ", "mặc", "đội",
    "rửa", "đánh", "ngủ", "ngồi", "đứng", "mở", "đóng", "chơi", "hát", "tập",
    "xem", "nghe", "nhìn", "gọi", "chào", "cảm", "xin", "giúp", "chia", "nhường",
    "thấy", "biết", "chỉ", "dạy", "nói", "yêu", "quý", "ngắm", "giữ", "nhận",
    "kể", "cười", "xếp", "trồng", "tưới", "quét", "cất", "mời", "thăm", "chúc",
    "tặng", "đón", "làm", "chăm", "bắt", "hái", "nhặt", "mang", "cầm", "đeo", "rủ",
})
QUERY_PREFIX_HEADS = frozenset({
    "tìm", "lọc", "gợi", "cho", "xem", "chọn", "luyện", "tập", "mở", "tổng", "danh", "liệt", "nội", "bài", "bộ", "kho",
    "tim", "loc", "goi", "chon", "luyen", "tap", "mo", "tong", "noi", "bai", "bo", "cách", "cach", "hỏi", "hoi", "tư", "tu", "xin",
})
QUERY_FRAMING_WORDS = frozenset({
    "tìm", "lọc", "gợi", "ý", "cho", "xem", "chọn", "mở", "tổng", "hợp", "danh", "mục", "liệt", "kê",
    "nội", "dung", "bài", "tập", "từ", "vựng", "kho", "luyện", "nói", "chủ", "đề", "về", "bộ", "phù",
    "dành", "bé", "của", "không", "dấu", "có", "âm", "đầu", "cặp", "thanh", "tiếng", "ví", "dụ",
    "tim", "loc", "goi", "chon", "mo", "tong", "hop", "muc", "bai", "tap", "tu", "vung",
    "luyen", "noi", "chu", "de", "ve", "bo", "phu", "be", "khong", "dau", "co", "am", "cap", "tieng",
})
SENTENCE_PARTICLES = frozenset({"ạ", "nhé", "nhỉ", "ơi", "vâng", "dạ"})
QUANTIFIER_HEADS = frozenset({
    "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín", "mười",
    "nhiều", "các", "những", "mấy", "mọi", "từng", "vài", "mỗi",
})
DEGREE_WORDS = frozenset({"rất", "thật", "quá", "hơi", "khá", "cực", "lắm"})
PHRASE_VERB_BIGRAMS = frozenset({
    "cùng_xem", "yêu_quý", "nói_về", "nhìn_ngắm", "nhận_biết", "giữ_gìn",
    "chăm_sóc", "chia_sẻ", "lắng_nghe", "tìm_hiểu", "vui_chơi", "giúp_đỡ",
})


def _extract_features(text: str) -> Counter[str]:
    norm = _normalize_nfc(text).lower()
    stripped = _strip_vi(norm)
    feats: Counter[str] = Counter()

    words = VI_WORD_RE.findall(norm)
    uwords = re.findall(r"[a-z0-9]+", stripped)

    wc = len(words)
    if wc == 0:
        return feats
    if wc <= 2:
        feats["meta:len=short"] += 1.8
    elif wc == 3:
        feats["meta:len=tri"] += 1.7
    elif wc <= 5:
        feats["meta:len=mid"] += 1.6
    else:
        feats["meta:len=long"] += 1.8
    feats[f"ctok:{min(wc, 8)}"] += 1.6

    is_query_frame = words[0] in QUERY_PREFIX_HEADS or any(
        marker in stripped
        for marker in (
            "chu de", "tu vung", "bai tap", "tong hop", "chon bai", "tim bai", "loc bai",
            "goi y", "am dau", "khong dau", "luyen noi ve", "luyen quy tac", "phan biet",
            "tim noi dung", "bo bai ve", "danh muc", "danh sach", "khong yeu cau",
            "cho be 4", "cho be 7", "mam non 4", "lop 1 lop 2", "nang cao 7", "moi do tuoi",
            "bac 1", "bac 2", "bac 3", "bac 4", "bac 5",
            "stage 1", "stage 2", "stage 3", "stage 4", "stage 5",
            "stage_1", "stage_2", "stage_3", "stage_4", "stage_5",
            "5 bac", "nam bac", "thap ngu am", "thap hoc lieu",
        )
    )
    if is_query_frame:
        feats["meta:frame=query"] += 2.2
        feats[f"meta:qctok={min(wc, 8)}"] += 1.6
        has_word_cue = any(m in stripped for m in ("tu don", "tu ngan", "1 2 tieng", " word")) or "1-2 tieng" in stripped or stripped.startswith("word ")
        has_phrase_cue = any(m in stripped for m in ("cum tu", "cum danh tu", "cum 2", "phrase"))
        has_sent_cue = any(m in stripped for m in ("cau ngan", "cau giao tiep", "cau day du", "sentence"))
        if has_word_cue:
            feats["meta:qunit=word"] += 2.4
        elif has_phrase_cue:
            feats["meta:qunit=phrase"] += 2.4
        elif has_sent_cue:
            feats["meta:qunit=sentence"] += 2.4
        else:
            feats["meta:qunit=none"] += 2.2

        has_tone_cue = (
            any(m in stripped for m in ("thanh ngang", "thanh huyen", "thanh sac", "thanh hoi", "thanh nga", "thanh nang"))
            or any(m in stripped for m in ("dau ngang", "dau huyen", "dau sac", "dau hoi", "dau nga", "dau nang"))
        ) and "dau hoi nga" not in stripped
        if not has_tone_cue or "khong yeu cau thanh dieu" in stripped:
            feats["meta:qtone=none"] += 2.0

        if any(m in stripped for m in ("bac 1", "stage 1", "stage_1", "khau hinh", "khoi dong khau hinh", "am goc")):
            feats["meta:qstage=s1"] += 2.6
        elif any(m in stripped for m in ("bac 2", "stage 2", "stage_2", "cap toi thieu", "6 thanh dieu", "sau thanh")):
            feats["meta:qstage=s2"] += 2.6
        elif any(m in stripped for m in ("bac 3", "stage 3", "stage_3", "tu ghep", "tu lay", "vi tri tu")):
            feats["meta:qstage=s3"] += 2.6
        elif any(m in stripped for m in ("bac 4", "stage 4", "stage_4", "cau khung", "noi hoi", "cum tu mang")):
            feats["meta:qstage=s4"] += 2.6
        elif any(m in stripped for m in ("bac 5", "stage 5", "stage_5", "hoi thoai", "ke chuyen", "dong vai", "truyen ke")):
            feats["meta:qstage=s5"] += 2.6
        else:
            feats["meta:qstage=none"] += 2.2

    feats[f"firstw:{words[0]}"] += 1.6
    feats[f"lastw:{words[-1]}"] += 1.3
    if wc >= 2:
        feats[f"secondw:{words[1]}"] += 1.2
    if uwords:
        feats[f"firstuw:{uwords[0]}"] += 1.4
        feats[f"lastuw:{uwords[-1]}"] += 1.1
    if not is_query_frame:
        feats["meta:frame=item"] += 2.2
        feats[f"meta:ictok={min(wc, 8)}"] += 2.2
        if wc == 1:
            feats["meta:ilen=1"] += 2.4
        elif wc == 2:
            feats["meta:ilen=2"] += 2.2
        elif wc <= 5:
            feats["meta:ilen=3_5"] += 2.0
        else:
            feats["meta:ilen=6p"] += 2.4
        if wc <= 3 and words[0] in CLASSIFIER_HEADS:
            feats["meta:head=classifier"] += 1.8
        if 2 <= wc <= 5 and words[0] in QUANTIFIER_HEADS:
            feats["meta:head=quantifier"] += 2.2
        if wc >= 3 and any(w in DEGREE_WORDS for w in words[1:]):
            feats["meta:mod=degree"] += 2.1
        if wc >= 2 and f"{words[0]}_{words[1]}" in PHRASE_VERB_BIGRAMS:
            feats["meta:head=vp_compound"] += 2.4
        if 2 <= wc <= 4 and words[0] in VERB_HEADS and words[0] not in QUERY_PREFIX_HEADS:
            feats["meta:head=verb"] += 1.7
        if (
            wc >= 3
            and (words[0] in SUBJECT_HEADS or (words[0] == "cả" and words[1] == "nhà"))
            and (words[1] in VERB_HEADS or (wc >= 4 and words[2] in VERB_HEADS))
            and (wc == 2 or f"{words[0]}_{words[1]}" not in PHRASE_VERB_BIGRAMS)
        ):
            feats["meta:clause=subj_verb"] += 2.4
        if wc >= 6 or (wc >= 3 and any(w in SENTENCE_PARTICLES for w in words)):
            feats["meta:frame=sentence"] += 2.0
        if (
            wc == 2
            and (
                words[0] == words[1]
                or (len(words[0]) >= 2 and len(words[1]) >= 2 and words[0][:1] == words[1][:1] and words[0] not in CLASSIFIER_HEADS)
            )
        ):
            feats["meta:redup"] += 1.5

    for w in words:
        feats[f"w:{w}"] += 1.6
        suppress_lexical_meta = is_query_frame and w in QUERY_FRAMING_WORDS
        if not suppress_lexical_meta:
            for cand in INITIALS_ORDERED:
                if w.startswith(cand):
                    feats[f"init:{cand}"] += 1.2
                    break
            for ch in w:
                if ch in TONE_CHAR_MAP:
                    feats[f"tonech:{TONE_CHAR_MAP[ch]}"] += 1.4
    for i in range(len(words) - 1):
        feats[f"wb:{words[i]}_{words[i + 1]}"] += 1.5
    for w in uwords:
        feats[f"uw:{w}"] += 1.3
    for i in range(len(uwords) - 1):
        feats[f"uwb:{uwords[i]}_{uwords[i + 1]}"] += 1.2

    padded = f" {norm} "
    for n in (3, 4):
        for i in range(max(0, len(padded) - n + 1)):
            feats[f"c:{padded[i : i + n]}"] += 0.55

    upadded = f" {stripped} "
    for i in range(max(0, len(upadded) - 3 + 1)):
        feats[f"uc:{upadded[i : i + 3]}"] += 0.45
    return feats


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


GENERIC_QUERY_ONLY_WORDS = frozenset({
    "tìm", "lọc", "gợi", "ý", "xem", "chọn", "mở", "bài", "tập", "từ", "vựng",
    "kho", "học", "nói", "luyện", "cho", "bé", "của", "về",
    "tim", "loc", "goi", "y", "chon", "mo", "bai", "tap", "tu", "vung",
    "hoc", "noi", "luyen", "be", "cua", "ve",
})


def detect_phonological_pair(text: str) -> str | None:
    lowered = _normalize_nfc(text).lower()
    inits: set[str] = set()
    for tok in VI_WORD_RE.findall(lowered):
        for cand in INITIALS_ORDERED:
            if tok.startswith(cand):
                inits.add(cand)
                break
    if "l" in inits or "n" in inits:
        return "l/n"
    if "tr" in inits or "ch" in inits:
        return "tr/ch"
    if "s" in inits or "x" in inits:
        return "s/x"
    if "r" in inits or "d" in inits or "gi" in inits:
        return "r/d/gi"
    if "ngh" in inits or "ng" in inits:
        return "ng/ngh"
    if any(TONE_CHAR_MAP.get(c) in ("hỏi", "ngã") for c in lowered):
        return "hỏi/ngã"
    if "c" in inits or "k" in inits or "qu" in inits:
        return "c/k/q"
    return None


def infer_curriculum_stage(
    target_text: str,
    content_unit: str = "WORD",
    minimal_pair: str | None = None,
    dialogue_prompt: str | None = None,
) -> str:
    if dialogue_prompt and dialogue_prompt.strip():
        return "STAGE_5_DIALOGUE_STORY"
    if minimal_pair and minimal_pair.strip():
        return "STAGE_2_SYLLABLE_TONE"
    words = VI_WORD_RE.findall(_normalize_nfc(target_text).lower())
    wc = len(words)
    if content_unit == "SENTENCE" and (wc >= 6 or any(w in SENTENCE_PARTICLES for w in words)):
        return "STAGE_5_DIALOGUE_STORY"
    if content_unit in ("PHRASE", "SENTENCE") or wc >= 3:
        return "STAGE_4_PHRASE_CARRIER"
    if wc <= 1:
        return "STAGE_1_ARTICULATION"
    return "STAGE_3_WORD_POSITION"


class LocalVi10kBrain:
    """Offline 6-Head Multi-Task MLP + 10k & 378 V30 5-Stage Curriculum Phonological Index."""

    def __init__(
        self,
        *,
        npz_path: Path | str | None = None,
        npz_sha256: str = BRAIN_NPZ_SHA256,
        auto_load: bool = True,
    ) -> None:
        self.npz_path = Path(npz_path) if npz_path is not None else DEFAULT_NPZ_PATH
        self.expected_sha256 = npz_sha256.strip().lower()
        self.model_id = BRAIN_MODEL_ID
        self.revision = BRAIN_REVISION
        self.enabled = is_brain_enabled()
        self.available = False
        self.status_code = "UNINITIALIZED"
        self.catalog_items = 0
        self.v30_items = 0

        self._vocab: dict[str, int] = {}
        self._idf: np.ndarray | None = None
        self._heads: dict[str, dict[str, np.ndarray]] = {}
        self._idx_targets: np.ndarray | None = None
        self._idx_topics: np.ndarray | None = None
        self._idx_units: np.ndarray | None = None
        self._idx_syllables: np.ndarray | None = None
        self._idx_tones: np.ndarray | None = None
        self._idx_pairs: np.ndarray | None = None
        self._idx_curated: np.ndarray | None = None
        self._idx_stages: np.ndarray | None = None
        self._idx_v30: np.ndarray | None = None
        self._idx_minimal_pairs: np.ndarray | None = None
        self._idx_dialogue_prompts: np.ndarray | None = None
        self._norm_target_to_idx: dict[str, int] = {}

        if auto_load:
            self.load()

    def load(self) -> bool:
        self.enabled = is_brain_enabled()
        if not self.enabled:
            self.available = False
            self.status_code = "DISABLED"
            return False

        if not self.npz_path.is_file():
            self.available = False
            self.status_code = "BRAIN_ARTIFACT_MISSING"
            return False

        actual_sha = _sha256_file(self.npz_path)
        if actual_sha != self.expected_sha256:
            self.available = False
            self.status_code = "BRAIN_SHA256_MISMATCH"
            return False

        try:
            with np.load(self.npz_path, allow_pickle=False) as archive:
                vocab_tokens = archive["vocab_tokens"]
                self._vocab = {str(tok): idx for idx, tok in enumerate(vocab_tokens)}
                self._idf = archive["idf"].astype(np.float32)

                loaded_heads: dict[str, dict[str, np.ndarray]] = {}
                expected_head_dims = {
                    "topic": len(TOPIC_LABELS),
                    "unit": len(UNIT_LABELS),
                    "tone": len(TONE_LABELS),
                    "pair": len(PAIR_LABELS),
                    "stage": len(STAGE_LABELS),
                    "intent": len(INTENT_LABELS),
                }
                vocab_len = len(self._vocab)
                for head_name, num_classes in expected_head_dims.items():
                    w1 = archive[f"{head_name}_w1"].astype(np.float32)
                    b1 = archive[f"{head_name}_b1"].astype(np.float32)
                    w2 = archive[f"{head_name}_w2"].astype(np.float32)
                    w_skip = archive[f"{head_name}_w_skip"].astype(np.float32)
                    b2 = archive[f"{head_name}_b2"].astype(np.float32)
                    if (
                        w1.ndim != 2
                        or w1.shape[0] != vocab_len
                        or b1.shape != (w1.shape[1],)
                        or w2.shape != (w1.shape[1], num_classes)
                        or w_skip.shape != (vocab_len, num_classes)
                        or b2.shape != (num_classes,)
                    ):
                        raise ValueError(f"HEAD_SHAPE_MISMATCH_{head_name}")
                    loaded_heads[head_name] = {
                        "w1": w1,
                        "b1": b1,
                        "w2": w2,
                        "w_skip": w_skip,
                        "b2": b2,
                    }
                self._heads = loaded_heads
                self._idx_targets = archive["idx_targets"]
                self._idx_topics = archive["idx_topics"]
                self._idx_units = archive["idx_units"]
                self._idx_syllables = archive["idx_syllables"] if "idx_syllables" in archive else None
                self._idx_tones = archive["idx_tones"]
                self._idx_pairs = archive["idx_pairs"]
                self._idx_curated = archive["idx_curated"]
                self._idx_stages = archive["idx_stages"]
                self._idx_v30 = archive["idx_v30"]
                self._idx_minimal_pairs = archive["idx_minimal_pairs"]
                self._idx_dialogue_prompts = archive["idx_dialogue_prompts"]
                norm_map: dict[str, int] = {}
                for i, t in enumerate(self._idx_targets):
                    norm_map.setdefault(_normalize_nfc(str(t)).lower(), i)
                self._norm_target_to_idx = norm_map
                self.indexed_exemplars = int(len(self._idx_targets))
                self.catalog_items = min(10000, self.indexed_exemplars)
                self.v30_items = int(np.sum(self._idx_v30))
        except Exception:
            self.available = False
            self.status_code = "BRAIN_LOAD_ERROR"
            return False

        self.available = True
        self.status_code = "READY"
        return True

    def health_info(self) -> dict[str, Any]:
        return {
            "brainEnabled": self.enabled,
            "brainAvailable": self.available,
            "brainModelId": self.model_id,
            "brainRevision": self.revision,
            "brainStatusCode": self.status_code,
            "brainCatalogItems": self.catalog_items,
            "brainV30Items": self.v30_items,
            "brainHeads": 6,
        }

    def _encode_query(self, text: str) -> np.ndarray | None:
        if not self.available or self._idf is None:
            return None
        x = np.zeros((1, len(self._vocab)), dtype=np.float32)
        for tok, val in _extract_features(text).items():
            col = self._vocab.get(tok)
            if col is not None:
                x[0, col] += float(val) * float(self._idf[col])
        norm = float(np.linalg.norm(x[0]))
        if norm <= 1e-8:
            return None
        x[0] /= norm
        return x

    def _head_probs(self, x: np.ndarray, head_name: str) -> np.ndarray:
        w = self._heads[head_name]
        h = np.maximum(x @ w["w1"] + w["b1"], 0.0)
        logits = (h @ w["w2"] + x @ w["w_skip"] + w["b2"])[0]
        logits = logits - float(logits.max())
        exp_l = np.exp(logits)
        return exp_l / float(exp_l.sum())

    def predict_intent(self, question: str) -> dict[str, Any]:
        x = self._encode_query(question)
        if x is None:
            return {"intent": None, "confidence": 0.0}
        probs = self._head_probs(x, "intent")
        idx = int(probs.argmax())
        return {
            "intent": INTENT_LABELS[idx],
            "confidence": round(float(probs[idx]), 4),
        }

    @staticmethod
    def _extract_word_initial(word: str) -> str:
        lowered = _normalize_nfc(word).lower()
        for cand in INITIALS_ORDERED:
            if lowered.startswith(cand):
                return "qu" if cand == "q" else cand
        return ""

    @classmethod
    def _matches_initial(cls, target: str, initial: str) -> bool:
        raw_init = initial.strip().lower()
        target_init = "qu" if raw_init == "q" else raw_init
        for word in VI_WORD_RE.findall(_normalize_nfc(target).lower()):
            if cls._extract_word_initial(word) == target_init:
                return True
        return False

    def lookup_exemplars(
        self,
        *,
        topic_vi: str | None = None,
        unit: str | None = None,
        tone: str | None = None,
        pair: str | None = None,
        stage: str | None = None,
        initial: str | None = None,
        syllable_count: int | None = None,
        limit: int = 3,
    ) -> list[str]:
        if limit <= 0 or not self.available or self._idx_targets is None:
            return []
        has_topic = bool(topic_vi and topic_vi in TOPIC_LABELS)
        has_unit = bool(unit and unit in UNIT_LABELS and unit != "NONE")
        has_tone = bool(tone and tone in TONE_LABELS and tone != "NONE")
        has_pair = bool(pair and pair in PAIR_LABELS and pair != "NONE")
        has_stage = bool(stage and stage in STAGE_LABELS and stage != "NONE" and self._idx_stages is not None)
        raw_init = initial.strip().lower() if initial else ""
        norm_initial = ("qu" if raw_init == "q" else raw_init) if raw_init else None
        has_initial = bool(norm_initial and norm_initial in INITIALS_ORDERED)
        has_syllable = syllable_count is not None and syllable_count >= 1 and self._idx_syllables is not None
        if not (has_topic or has_unit or has_tone or has_pair or has_stage or has_syllable or has_initial):
            return []
        mask = np.ones(len(self._idx_targets), dtype=bool)
        if has_topic and topic_vi is not None:
            mask &= self._idx_topics == TOPIC_LABELS.index(topic_vi)
        if has_unit and unit is not None:
            mask &= self._idx_units == UNIT_LABELS.index(unit)
        if has_stage and stage is not None and self._idx_stages is not None:
            mask &= self._idx_stages == STAGE_LABELS.index(stage)
        if has_syllable and self._idx_syllables is not None and syllable_count is not None:
            mask &= self._idx_syllables == int(syllable_count)
        if has_tone and tone is not None:
            mask &= self._idx_tones == TONE_LABELS.index(tone)
        if has_pair and pair is not None:
            mask &= self._idx_pairs == PAIR_LABELS.index(pair)

        indices = np.flatnonzero(mask)
        if has_initial and norm_initial is not None and len(indices) > 0:
            indices = np.array(
                [i for i in indices if self._matches_initial(str(self._idx_targets[int(i)]), norm_initial)],
                dtype=indices.dtype,
            )

        if len(indices) == 0 and has_pair:
            # Relax pair first while preserving topic + unit + stage + syllable_count + tone + initial
            relaxed = np.ones(len(self._idx_targets), dtype=bool)
            if has_topic and topic_vi is not None:
                relaxed &= self._idx_topics == TOPIC_LABELS.index(topic_vi)
            if has_unit and unit is not None:
                relaxed &= self._idx_units == UNIT_LABELS.index(unit)
            if has_stage and stage is not None and self._idx_stages is not None:
                relaxed &= self._idx_stages == STAGE_LABELS.index(stage)
            if has_syllable and self._idx_syllables is not None and syllable_count is not None:
                relaxed &= self._idx_syllables == int(syllable_count)
            if has_tone and tone is not None:
                relaxed &= self._idx_tones == TONE_LABELS.index(tone)
            indices = np.flatnonzero(relaxed)
            if has_initial and norm_initial is not None and len(indices) > 0:
                indices = np.array(
                    [i for i in indices if self._matches_initial(str(self._idx_targets[int(i)]), norm_initial)],
                    dtype=indices.dtype,
                )

        if len(indices) == 0 and has_tone:
            # Relax tone second while preserving topic + unit + stage + syllable_count + initial
            relaxed_unit = np.ones(len(self._idx_targets), dtype=bool)
            if has_topic and topic_vi is not None:
                relaxed_unit &= self._idx_topics == TOPIC_LABELS.index(topic_vi)
            if has_unit and unit is not None:
                relaxed_unit &= self._idx_units == UNIT_LABELS.index(unit)
            if has_stage and stage is not None and self._idx_stages is not None:
                relaxed_unit &= self._idx_stages == STAGE_LABELS.index(stage)
            if has_syllable and self._idx_syllables is not None and syllable_count is not None:
                relaxed_unit &= self._idx_syllables == int(syllable_count)
            indices = np.flatnonzero(relaxed_unit)
            if has_initial and norm_initial is not None and len(indices) > 0:
                indices = np.array(
                    [i for i in indices if self._matches_initial(str(self._idx_targets[int(i)]), norm_initial)],
                    dtype=indices.dtype,
                )

        if len(indices) == 0 and has_topic and topic_vi is not None:
            topic_mask = self._idx_topics == TOPIC_LABELS.index(topic_vi)
            if has_syllable and self._idx_syllables is not None and syllable_count is not None:
                indices = np.flatnonzero(topic_mask & (self._idx_syllables == int(syllable_count)))
            else:
                indices = np.flatnonzero(topic_mask)
            if has_initial and norm_initial is not None and len(indices) > 0:
                indices = np.array(
                    [i for i in indices if self._matches_initial(str(self._idx_targets[int(i)]), norm_initial)],
                    dtype=indices.dtype,
                )

        if len(indices) == 0 and (has_initial or has_syllable or has_stage):
            fallback_mask = np.ones(len(self._idx_targets), dtype=bool)
            if has_stage and stage is not None and self._idx_stages is not None:
                fallback_mask &= self._idx_stages == STAGE_LABELS.index(stage)
            if has_syllable and self._idx_syllables is not None and syllable_count is not None:
                fallback_mask &= self._idx_syllables == int(syllable_count)
            cand_idx = np.flatnonzero(fallback_mask)
            if has_initial and norm_initial is not None and len(cand_idx) > 0:
                cand_idx = np.array(
                    [i for i in cand_idx if self._matches_initial(str(self._idx_targets[int(i)]), norm_initial)],
                    dtype=cand_idx.dtype,
                )
            if not has_topic:
                indices = cand_idx

        if len(indices) == 0:
            return []

        if self._idx_v30 is not None and has_stage:
            v30_flags = self._idx_v30[indices]
            curated_flags = self._idx_curated[indices]
            v30_idx = indices[v30_flags == 1]
            cur_idx = indices[(v30_flags == 0) & (curated_flags == 1)]
            other_idx = indices[(v30_flags == 0) & (curated_flags == 0)]
            ordered = np.concatenate([v30_idx, cur_idx, other_idx])
        else:
            curated_flags = self._idx_curated[indices]
            curated_idx = indices[curated_flags == 1]
            other_idx = indices[curated_flags == 0]
            ordered = np.concatenate([curated_idx, other_idx])

        results: list[str] = []
        seen_norm: set[str] = set()
        for idx in ordered:
            candidate = str(self._idx_targets[int(idx)])
            if any(ch.isdigit() for ch in candidate):
                continue
            cand_norm = _normalize_nfc(candidate).lower()
            if cand_norm in seen_norm:
                continue
            seen_norm.add(cand_norm)
            results.append(candidate)
            if len(results) >= limit:
                break
        return results

    def lookup_or_predict_item_metadata(self, target_text: str, content_unit: str = "WORD") -> dict[str, Any]:
        norm_key = _normalize_nfc(target_text).lower()
        if (
            self.available
            and norm_key in self._norm_target_to_idx
            and self._idx_stages is not None
            and self._idx_pairs is not None
            and self._idx_v30 is not None
        ):
            row_i = self._norm_target_to_idx[norm_key]
            st_code = STAGE_LABELS[int(self._idx_stages[row_i])]
            pr_raw = PAIR_LABELS[int(self._idx_pairs[row_i])]
            pr_code = pr_raw if pr_raw != "NONE" else None
            mp_val = (
                str(self._idx_minimal_pairs[row_i]).strip()
                if self._idx_minimal_pairs is not None and str(self._idx_minimal_pairs[row_i]).strip()
                else None
            )
            dp_val = (
                str(self._idx_dialogue_prompts[row_i]).strip()
                if self._idx_dialogue_prompts is not None and str(self._idx_dialogue_prompts[row_i]).strip()
                else None
            )
            if int(self._idx_v30[row_i]) == 1:
                return {
                    "curriculumStage": st_code if st_code != "NONE" else infer_curriculum_stage(target_text, content_unit, mp_val, dp_val),
                    "phonologicalPair": pr_code or detect_phonological_pair(target_text),
                    "minimalPairText": mp_val,
                    "dialoguePrompt": dp_val,
                    "inV30Catalog": True,
                }

        det_pair = detect_phonological_pair(target_text)
        det_stage = infer_curriculum_stage(target_text, content_unit)
        x = self._encode_query(target_text)
        if x is not None and "stage" in self._heads and "pair" in self._heads:
            p_stage = self._head_probs(x, "stage")
            s_idx = int(p_stage.argmax())
            s_cand = STAGE_LABELS[s_idx]
            if float(p_stage[s_idx]) >= 0.65 and s_cand != "NONE":
                if content_unit == "WORD" and s_cand in ("STAGE_1_ARTICULATION", "STAGE_2_SYLLABLE_TONE", "STAGE_3_WORD_POSITION"):
                    det_stage = s_cand
                elif content_unit == "PHRASE" and s_cand == "STAGE_4_PHRASE_CARRIER":
                    det_stage = s_cand
                elif content_unit == "SENTENCE" and s_cand in ("STAGE_4_PHRASE_CARRIER", "STAGE_5_DIALOGUE_STORY"):
                    det_stage = s_cand
            if det_pair is None:
                p_pair = self._head_probs(x, "pair")
                pr_i = int(p_pair.argmax())
                if float(p_pair[pr_i]) >= 0.72 and PAIR_LABELS[pr_i] != "NONE":
                    det_pair = PAIR_LABELS[pr_i]

        return {
            "curriculumStage": det_stage,
            "phonologicalPair": det_pair,
            "minimalPairText": None,
            "dialoguePrompt": None,
            "inV30Catalog": False,
        }

    def predict_filter(self, query: str) -> dict[str, Any]:
        words = VI_WORD_RE.findall(_normalize_nfc(query).lower())
        if not words or all(w in GENERIC_QUERY_ONLY_WORDS for w in words):
            return {
                "topic_vi": None,
                "topic_code": None,
                "unit": None,
                "tone": None,
                "pair": None,
                "stage": None,
                "initial_hint": None,
                "confidences": {},
                "exemplars": [],
            }
        x = self._encode_query(query)
        if x is None:
            return {
                "topic_vi": None,
                "topic_code": None,
                "unit": None,
                "tone": None,
                "pair": None,
                "stage": None,
                "initial_hint": None,
                "confidences": {},
                "exemplars": [],
            }

        p_topic = self._head_probs(x, "topic")
        t_idx = int(p_topic.argmax())
        t_conf = float(p_topic[t_idx])
        topic_vi = TOPIC_LABELS[t_idx] if t_conf >= 0.58 else None

        p_unit = self._head_probs(x, "unit")
        u_idx = int(p_unit.argmax())
        u_conf = float(p_unit[u_idx])
        unit = UNIT_LABELS[u_idx] if u_conf >= 0.58 and UNIT_LABELS[u_idx] != "NONE" else None

        p_tone = self._head_probs(x, "tone")
        tn_idx = int(p_tone.argmax())
        tn_conf = float(p_tone[tn_idx])
        tone = TONE_LABELS[tn_idx] if tn_conf >= 0.58 and TONE_LABELS[tn_idx] != "NONE" else None

        p_pair = self._head_probs(x, "pair")
        pr_idx = int(p_pair.argmax())
        pr_conf = float(p_pair[pr_idx])
        pair = PAIR_LABELS[pr_idx] if pr_conf >= 0.58 and PAIR_LABELS[pr_idx] != "NONE" else None

        p_stage = self._head_probs(x, "stage")
        st_idx = int(p_stage.argmax())
        st_conf = float(p_stage[st_idx])
        stage = STAGE_LABELS[st_idx] if st_conf >= 0.58 and STAGE_LABELS[st_idx] != "NONE" else None

        initial_hint = PAIR_DEFAULT_INITIAL.get(pair) if pair else None
        if pair and pair != "hỏi/ngã":
            word_set = set(words)
            matched_members = [
                ("qu" if m == "q" else m)
                for m in pair.split("/")
                if m in word_set or (m == "q" and "qu" in word_set)
            ]
            if len(matched_members) == 1:
                initial_hint = matched_members[0]

        exemplars = self.lookup_exemplars(
            topic_vi=topic_vi,
            unit=unit,
            tone=tone,
            pair=pair,
            stage=stage,
            initial=initial_hint,
            limit=3,
        )

        return {
            "topic_vi": topic_vi,
            "topic_code": TOPIC_VI_TO_CODE.get(topic_vi) if topic_vi else None,
            "unit": unit,
            "tone": tone,
            "pair": pair,
            "stage": stage,
            "initial_hint": initial_hint,
            "confidences": {
                "topic": round(t_conf, 4),
                "unit": round(u_conf, 4),
                "tone": round(tn_conf, 4),
                "pair": round(pr_conf, 4),
                "stage": round(st_conf, 4),
            },
            "exemplars": exemplars,
        }
