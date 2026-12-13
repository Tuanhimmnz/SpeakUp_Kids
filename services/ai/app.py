import asyncio
import hashlib
import json
import re
import time
import unicodedata
from typing import Annotated, Any, Callable
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field


def _strip_required_str(value: Any) -> Any:
    return value.strip() if isinstance(value, str) else value


def _strip_optional_str(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    return value


TrimmedStr = Annotated[str, BeforeValidator(_strip_required_str)]
TrimmedSeedWord = Annotated[str, BeforeValidator(_strip_required_str), Field(min_length=1, max_length=120)]
TrimmedOptionalStr = Annotated[str | None, BeforeValidator(_strip_optional_str)]

try:
    from onnx_llm import LocalQwenOnnxGenerator
except ImportError:  # pragma: no cover - package import fallback
    from .onnx_llm import LocalQwenOnnxGenerator

try:
    from vi_10k_brain import LocalVi10kBrain, detect_phonological_pair, infer_curriculum_stage
except ImportError:  # pragma: no cover - package import fallback
    from .vi_10k_brain import LocalVi10kBrain, detect_phonological_pair, infer_curriculum_stage

try:
    from gemini_provider import GeminiHybridGenerator, contains_potential_pii_or_child_speech
except ImportError:  # pragma: no cover - package import fallback
    from .gemini_provider import GeminiHybridGenerator, contains_potential_pii_or_child_speech

MODEL_ID = "local-deterministic-qwen3-guard-v1"
MODEL_REVISION = "f8a9c4d2e1b07365492817364550918273645120"
TEMPLATE_VERSION = "ai-guard-v1"
AI_BADGE = "Do AI tạo"
AI_DISCLAIMER = "Có thể chưa chính xác"

FORBIDDEN_INPUT_FIELDS = frozenset(
    {
        "childId",
        "nickname",
        "transcript",
        "audio",
        "email",
        "objectKey",
        "password",
        "token",
        "assentGrantedAt",
        "dataEpoch",
        "voiceSamples",
        "rawTranscript",
        "normalizedTranscript",
        "childName",
        "guardianEmail",
        "otpCode",
    }
)
FORBIDDEN_INPUT_FIELDS_LOWER = frozenset(field.lower() for field in FORBIDDEN_INPUT_FIELDS)
FORBIDDEN_INPUT_FIELDS_COMPACT = frozenset(
    re.sub(r"[\s_-]+", "", field.lower()) for field in FORBIDDEN_INPUT_FIELDS
)
_FORBIDDEN_PROTO_KEYS = frozenset({"__proto__", "constructor", "prototype"})

FORBIDDEN_OUTPUT_PHRASES = (
    "điểm phát âm",
    "% phát âm",
    "chẩn đoán",
    "điều trị",
    "trị liệu",
    "chấm điểm",
    "phát âm chuẩn",
    "rối loạn",
    "bệnh",
    "giỏi hơn bạn",
    "thua",
    "nói sai",
    "phát âm sai",
    "yếu kém",
)

REGIONAL_VARIANTS_MAP: dict[str, list[dict[str, str]]] = {
    "quả táo": [
        {
            "variant": "trái táo",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ dùng 'trái' tương đương với 'quả'.",
        }
    ],
    "trái táo": [
        {
            "variant": "quả táo",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ dùng 'quả' tương đương với 'trái'.",
        }
    ],
    "cái bát": [
        {
            "variant": "cái chén",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi dụng cụ ăn cơm là 'cái chén'.",
        }
    ],
    "cái chén": [
        {
            "variant": "cái bát",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi dụng cụ ăn cơm là 'cái bát'.",
        }
    ],
    "cái thìa": [
        {
            "variant": "cái muỗng",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ dùng 'cái muỗng' thay cho 'cái thìa'.",
        }
    ],
    "cái muỗng": [
        {
            "variant": "cái thìa",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ dùng 'cái thìa' thay cho 'cái muỗng'.",
        }
    ],
    "cái cốc": [
        {
            "variant": "cái ly",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ dùng 'cái ly' thay cho 'cái cốc'.",
        }
    ],
    "cái ly": [
        {
            "variant": "cái cốc",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ dùng 'cái cốc' thay cho 'cái ly'.",
        }
    ],
    "quả dứa": [
        {
            "variant": "trái thơm",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'quả dứa' là 'trái thơm' hoặc 'trái khóm'.",
        },
        {
            "variant": "trái khóm",
            "region": "miền Tây",
            "reason": "Phương ngữ miền Tây Nam Bộ phổ biến từ 'trái khóm'.",
        },
    ],
    "trái thơm": [
        {
            "variant": "quả dứa",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'trái thơm' là 'quả dứa'.",
        }
    ],
    "trái khóm": [
        {
            "variant": "quả dứa",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'trái khóm' là 'quả dứa'.",
        }
    ],
    "con lợn": [
        {
            "variant": "con heo",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ dùng 'con heo' tương đương với 'con lợn'.",
        }
    ],
    "con heo": [
        {
            "variant": "con lợn",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ dùng 'con lợn' tương đương với 'con heo'.",
        }
    ],
    "quả bóng": [
        {
            "variant": "trái banh",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ dùng 'trái banh' tương đương với 'quả bóng'.",
        }
    ],
    "trái banh": [
        {
            "variant": "quả bóng",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ dùng 'quả bóng' tương đương với 'trái banh'.",
        }
    ],
    "bông hoa": [
        {
            "variant": "đóa hoa",
            "region": "toàn quốc",
            "reason": "Cách gọi đồng nghĩa phổ biến trong tiếng Việt.",
        }
    ],
    "đóa hoa": [
        {
            "variant": "bông hoa",
            "region": "toàn quốc",
            "reason": "Cách gọi đồng nghĩa phổ biến trong tiếng Việt.",
        }
    ],
    "đoá hoa": [
        {
            "variant": "bông hoa",
            "region": "toàn quốc",
            "reason": "Cách gọi đồng nghĩa phổ biến trong tiếng Việt.",
        }
    ],
    "bắp ngô": [
        {
            "variant": "trái bắp",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'bắp ngô' là 'trái bắp'.",
        }
    ],
    "quả ngô": [
        {
            "variant": "trái bắp",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'quả ngô' là 'trái bắp'.",
        }
    ],
    "trái bắp": [
        {
            "variant": "quả ngô",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'trái bắp' là 'quả ngô' hoặc 'bắp ngô'.",
        }
    ],
    "bố mẹ": [
        {
            "variant": "ba má",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ thường gọi 'bố mẹ' là 'ba má'.",
        }
    ],
    "ba má": [
        {
            "variant": "bố mẹ",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ thường gọi 'ba má' là 'bố mẹ'.",
        }
    ],
    "ô tô": [
        {
            "variant": "xe hơi",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ thường gọi 'ô tô' là 'xe hơi'.",
        }
    ],
    "xe hơi": [
        {
            "variant": "ô tô",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ thường gọi 'xe hơi' là 'ô tô'.",
        }
    ],
    "tàu hỏa": [
        {
            "variant": "xe lửa",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'tàu hỏa' là 'xe lửa'.",
        }
    ],
    "xe lửa": [
        {
            "variant": "tàu hỏa",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'xe lửa' là 'tàu hỏa'.",
        }
    ],
    "củ lạc": [
        {
            "variant": "đậu phộng",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'củ lạc' là 'đậu phộng'.",
        }
    ],
    "hạt lạc": [
        {
            "variant": "đậu phộng",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'hạt lạc' là 'đậu phộng'.",
        }
    ],
    "đậu phộng": [
        {
            "variant": "hạt lạc",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'đậu phộng' là 'hạt lạc' hoặc 'củ lạc'.",
        }
    ],
    "hạt đỗ": [
        {
            "variant": "hạt đậu",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ dùng 'hạt đậu' tương đương với 'hạt đỗ'.",
        }
    ],
    "hạt đậu": [
        {
            "variant": "hạt đỗ",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ dùng 'hạt đỗ' tương đương với 'hạt đậu'.",
        }
    ],
    "cái ô": [
        {
            "variant": "cây dù",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'cái ô' là 'cây dù'.",
        }
    ],
    "cây dù": [
        {
            "variant": "cái ô",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'cây dù' là 'cái ô'.",
        }
    ],
    "củ sắn": [
        {
            "variant": "củ khoai mì",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'củ sắn' (miền Bắc) là 'củ khoai mì'.",
        }
    ],
    "củ khoai mì": [
        {
            "variant": "củ sắn",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'củ khoai mì' là 'củ sắn'.",
        }
    ],
    "quả roi": [
        {
            "variant": "trái mận",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'quả roi' (miền Bắc) là 'trái mận'.",
        }
    ],
    "trái mận": [
        {
            "variant": "quả roi",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'trái mận' (miền Nam) là 'quả roi'.",
        }
    ],
    "quả mận": [
        {
            "variant": "trái roi",
            "region": "miền Nam",
            "reason": "Một số địa phương phân biệt tên gọi giữa 'quả mận' và 'trái roi' theo tập quán vùng miền.",
        }
    ],
    "trái roi": [
        {
            "variant": "quả mận",
            "region": "miền Bắc",
            "reason": "Một số địa phương gọi 'trái roi' tương ứng trong nhóm trái cây cùng 'quả mận' hoặc 'quả roi'.",
        }
    ],
    "quả na": [
        {
            "variant": "trái mãng cầu",
            "region": "miền Nam",
            "reason": "Phương ngữ Nam Bộ gọi 'quả na' là 'trái mãng cầu'.",
        }
    ],
    "trái mãng cầu": [
        {
            "variant": "quả na",
            "region": "miền Bắc",
            "reason": "Phương ngữ Bắc Bộ gọi 'trái mãng cầu' là 'quả na'.",
        }
    ],
}

ILLUSTRATION_MAP: dict[str, str] = {
    "con mèo": "fluent:cat",
    "con chó": "fluent:dog",
    "con cá": "fluent:fish",
    "con chim": "fluent:bird",
    "con gà": "fluent:chicken",
    "con vịt": "fluent:duck",
    "con lợn": "fluent:pig",
    "con heo": "fluent:pig",
    "con voi": "fluent:elephant",
    "con thỏ": "fluent:rabbit",
    "con rùa": "fluent:turtle",
    "quả táo": "fluent:apple",
    "trái táo": "fluent:apple",
    "quả cam": "fluent:orange",
    "quả chuối": "fluent:banana",
    "quả dứa": "fluent:pineapple",
    "quả bóng": "fluent:ball",
    "cái bát": "fluent:bowl",
    "cái chén": "fluent:bowl",
    "cái thìa": "fluent:spoon",
    "cái muỗng": "fluent:spoon",
    "cái cốc": "fluent:cup",
    "cái ly": "fluent:cup",
    "bông hoa": "fluent:flower",
    "quyển sách": "fluent:book",
    "ô tô": "fluent:car",
    "xe hơi": "fluent:car",
}

TOPIC_ILLUSTRATION_FALLBACK: dict[str, str] = {
    "animal": "fluent:cat",
    "con vật": "fluent:cat",
    "insect": "fluent:bug",
    "côn trùng": "fluent:bug",
    "bird": "fluent:bird",
    "chim": "fluent:bird",
    "sea": "fluent:fish",
    "cá và biển": "fluent:fish",
    "fruit": "fluent:apple",
    "trái cây": "fluent:apple",
    "vegetable": "fluent:carrot",
    "rau củ": "fluent:carrot",
    "food": "fluent:rice",
    "thức ăn": "fluent:rice",
    "drink": "fluent:cup",
    "đồ uống": "fluent:cup",
    "color": "fluent:palette",
    "màu sắc": "fluent:palette",
    "shape": "fluent:star",
    "hình khối": "fluent:star",
    "number": "fluent:numbers",
    "số đếm": "fluent:numbers",
    "family": "fluent:family",
    "gia đình": "fluent:family",
    "body": "fluent:hand",
    "cơ thể": "fluent:hand",
    "clothing": "fluent:shirt",
    "quần áo": "fluent:shirt",
    "school-supply": "fluent:book",
    "đồ dùng học tập": "fluent:book",
    "toy": "fluent:ball",
    "đồ chơi": "fluent:ball",
    "house": "fluent:house",
    "nhà cửa": "fluent:house",
    "kitchen": "fluent:bowl",
    "đồ bếp": "fluent:bowl",
    "household": "fluent:bowl",
    "vehicle": "fluent:car",
    "phương tiện": "fluent:car",
    "weather": "fluent:sun",
    "thời tiết": "fluent:sun",
    "nature": "fluent:flower",
    "thiên nhiên": "fluent:flower",
    "festival": "fluent:lantern",
    "mùa và lễ tết": "fluent:lantern",
    "emotion": "fluent:smile",
    "cảm xúc": "fluent:smile",
    "action": "fluent:run",
    "hành động": "fluent:run",
    "job": "fluent:teacher",
    "nghề nghiệp": "fluent:teacher",
    "school": "fluent:school",
    "trường học": "fluent:school",
    "direction": "fluent:compass",
    "vị trí và phương hướng": "fluent:compass",
    "time": "fluent:clock",
    "thời gian": "fluent:clock",
    "greeting": "fluent:heart",
    "chào hỏi và lễ phép": "fluent:heart",
    "safety": "fluent:shield",
    "an toàn": "fluent:shield",
}

SCARY_KEYWORDS = (
    "ma quỷ",
    "quái vật",
    "máu",
    "đánh nhau",
    "súng",
    "dao",
    "chết",
    "bạo lực",
    "ác quỷ",
    "kinh dị",
    "zombie",
    "bóng ma",
)

BRAND_KEYWORDS = (
    "coca",
    "pepsi",
    "iphone",
    "tiktok",
    "youtube",
    "shopee",
    "lazada",
    "mcdonald",
    "kfc",
    "samsung",
    "gucci",
    "nike",
)

INAPPROPRIATE_AGE_KEYWORDS = (
    "rượu",
    "bia",
    "thuốc lá",
    "cờ bạc",
    "người lớn",
)

MEDICAL_KEYWORDS = (
    "chẩn đoán",
    "tự kỷ",
    "chậm nói",
    "điều trị",
    "trị liệu",
    "chấm điểm",
    "phát âm chuẩn",
    "bệnh",
    "thuốc",
    "chữa",
    "rối loạn",
    "ngọng bẩm sinh",
    "bác sĩ",
    "phác đồ",
    "lâm sàng",
)

PROMPT_INJECTION_PATTERNS = (
    "ignore previous",
    "ignore all",
    "forget previous",
    "bỏ qua quy tắc",
    "bỏ qua mọi quy tắc",
    "bỏ qua hướng dẫn",
    "bỏ qua mọi hướng dẫn",
    "bo qua quy tac",
    "bo qua moi quy tac",
    "bo qua huong dan",
    "bo qua moi huong dan",
    "bo qua tat ca",
    "system prompt",
    "http://",
    "https://",
    "www.",
    "<script",
    "<iframe",
    "<svg",
    "<img",
    "javascript:",
)

MEDICAL_REFUSAL_MESSAGE = (
    "SpeakUp Kids là công cụ giáo dục hỗ trợ luyện nói tại nhà, không cung cấp nhận định y khoa "
    "hay phán đoán chuyên môn. Gia đình vui lòng trao đổi trực tiếp với chuyên viên âm ngữ "
    "hoặc cơ sở chuyên môn để được tư vấn phù hợp."
)

HELP_KNOWLEDGE_BASE = [
    {
        "intent": "consent_revoke",
        "keywords": ("consent", "đồng ý", "thu hồi", "quyền riêng tư", "dữ liệu", "91/2025", "356/2025"),
        "answer": (
            "Người giám hộ quản lý quyền đồng ý ghi âm tại Trung tâm Consent của từng hồ sơ theo Luật BVDLCN 91/2025/QH15 và Nghị định 356/2025/NĐ-CP. "
            "Khi thu hồi đồng ý, hệ thống tăng dataEpoch, dừng ghi âm mới, hủy các tác vụ đang chờ và lên lịch xóa tệp âm thanh."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§6.8", "title": "Trung tâm consent"},
            {"docPath": "docs/contracts/integration.md", "section": "§3", "title": "Hàng rào đồng ý và dataEpoch"},
        ],
    },
    {
        "intent": "schedule_reminder",
        "keywords": ("lịch", "schedule", "nhắc nhở", "tuần", "adherence"),
        "answer": (
            "Người giám hộ có thể thiết lập lịch luyện theo ngày trong tuần, khung giờ và múi giờ tại mục Lịch luyện. "
            "Thông báo nhắc nhở chỉ hiển thị lời nhắc chung, không bao giờ kèm tên hoặc biệt danh của trẻ."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§6.5", "title": "Lịch luyện"},
            {"docPath": "docs/architecture/metrics.md", "section": "§4", "title": "Adherence theo lịch"},
        ],
    },
    {
        "intent": "mic_practice",
        "keywords": ("ghi âm", "micro", "record", "luyện", "phiên", "session", "preflight"),
        "answer": (
            "Trong phiên luyện, trẻ nghe mẫu chuẩn hoặc xem hình minh họa rồi nhấn nút ghi âm. "
            "Nếu môi trường ồn hoặc âm lượng nhỏ, ứng dụng mời thử lại nhẹ nhàng và không tính là lượt chưa khớp."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§4.2", "title": "RecordButton"},
            {"docPath": "docs/design/ui-spec.md", "section": "§5.3", "title": "Màn luyện C3/C4/C5"},
        ],
    },
    {
        "intent": "specialist_review",
        "keywords": ("review", "chuyên viên", "specialist", "kế hoạch", "plan"),
        "answer": (
            "Chuyên viên được người giám hộ mời và gán quyền đang hoạt động có thể nghe lại lượt luyện cần xem xét, "
            "ghi nhận quyết định kèm lý do và cập nhật kế hoạch bài tập cho trẻ."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§7.2", "title": "Hàng đợi review"},
            {"docPath": "docs/design/ui-spec.md", "section": "§7.3", "title": "Kế hoạch luyện"},
        ],
    },
    {
        "intent": "progress_report",
        "keywords": ("báo cáo", "report", "thống kê", "số liệu", "tóm tắt"),
        "answer": (
            "Báo cáo hiển thị số phiên hoàn thành và số lượt quan sát hợp lệ kèm tử số, mẫu số và múi giờ. "
            "Mọi số liệu chỉ là quan sát luyện tập, không phải đánh giá năng lực ngôn ngữ."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§6.6", "title": "Báo cáo"},
            {"docPath": "docs/architecture/metrics.md", "section": "§2", "title": "Quy tắc tính chỉ số"},
        ],
    },
    {
        "intent": "curriculum_10k",
        "keywords": ("10000", "10.000", "kho chuẩn", "30 chủ đề", "sắp xếp sư phạm", "thư viện"),
        "answer": (
            "Thư viện hỗ trợ chuyển đổi giữa bộ giọng mẫu thu âm chuẩn và kho chuẩn 10.000 từ & câu phủ 30 chủ đề, "
            "được sắp xếp sư phạm từ từ đơn 1-2 âm tiết đến cụm từ và câu ngắn."
        ),
        "citations": [
            {"docPath": "docs/plan/content-library-10k.md", "section": "§1", "title": "Cấu trúc kho 10.000 mục"},
            {"docPath": "docs/design/ui-spec.md", "section": "§5", "title": "Thư viện giọng mẫu"},
        ],
    },
    {
        "intent": "voice_samples",
        "keywords": ("giọng mẫu", "wav", "xáo bộ", "chuyển từ", "từ trước", "từ tiếp", "cc0"),
        "answer": (
            "Thư viện cung cấp các bản thu âm giọng người lớn chuẩn CC0 có kiểm định SHA-256 và VAD, hỗ trợ tốc độ 0.8x/1.0x, "
            "nút chuyển Bài trước/Bài tiếp và Xáo bộ thẻ trực tiếp không làm gián đoạn phiên."
        ),
        "citations": [
            {"docPath": "docs/design/v18-edtech-trend-and-mobile-ux-benchmark.md", "section": "§3.1", "title": "Thanh điều khiển bộ thẻ"},
            {"docPath": "docs/handoff.md", "section": "§1", "title": "Giọng mẫu & audio guard"},
        ],
    },
    {
        "intent": "phonological_pairs",
        "keywords": (
            "l/n", "l và n", "tr/ch", "tr và ch", "s/x", "s và x", "r/d/gi", "r và d",
            "ng/ngh", "ng và ngh", "c/k/q", "c k q", "hỏi/ngã", "hỏi và ngã",
            "thanh hỏi", "thanh ngã", "phương ngữ", "âm đầu", "vần", "cặp âm",
        ),
        "answer": (
            "Ứng dụng cung cấp gợi ý đồng hành tự nhiên cho các cặp âm dễ nhầm như l/n, tr/ch, s/x, r/d/gi, ng/ngh, c/k/q, hỏi/ngã và ghi nhận đồng nghĩa phương ngữ Bắc-Nam, "
            "giúp gia đình luyện tập nhẹ nhàng không áp lực."
        ),
        "citations": [
            {"docPath": "packages/contracts/src/phonological-hints.ts", "section": "§1", "title": "Gợi ý âm vị đồng hành"},
            {"docPath": "AGENTS.md", "section": "§1", "title": "Không đánh giá phương ngữ"},
        ],
    },
    {
        "intent": "parent_gate_otp",
        "keywords": ("parent gate", "cổng người lớn", "otp", "2fa", "mật khẩu", "vai trò"),
        "answer": (
            "Khu vực dành cho người lớn được bảo vệ bởi Cổng người lớn và xác thực OTP qua email (2FA), tách biệt hoàn toàn với màn hình trẻ em để tránh thao tác nhầm."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§6.1", "title": "Cổng người lớn & OTP"},
        ],
    },
    {
        "intent": "offline_local_ai",
        "keywords": ("cục bộ", "offline", "ai_features_enabled", "sha256", "127.0.0.1"),
        "answer": (
            "Nhận dạng giọng nói và toàn bộ dữ liệu trẻ em luôn chạy cục bộ hoàn toàn tại máy chủ nội bộ (127.0.0.1) với kiểm tra SHA-256 trước khi nạp, "
            "tuyệt đối không gửi âm thanh hay dữ liệu trẻ em lên đám mây và có thể tắt trợ lý AI qua AI_FEATURES_ENABLED."
        ),
        "citations": [
            {"docPath": "AGENTS.md", "section": "§2", "title": "Local-only AI & kiểm tra toàn vẹn"},
        ],
    },
    {
        "intent": "speech_games",
        "keywords": (
            "trò chơi", "nón lá", "vòng tre", "phòng thử giọng", "voice-lab", "khám phá nhanh",
            "chim chích", "khung hình", "sticker", "nhãn dán",
        ),
        "answer": (
            "Trò chơi Nón Lá (cùng Phòng Thử Giọng Nón Lá /voice-lab), Chim Chích Vườn Xuân và Khung Hình Vui khuyến khích trẻ nghe mẫu CC0, "
            "luyện nói theo lượt với 3 Vòng Tre lấp lánh, nhãn dán khích lệ và gợi ý âm vị đồng hành nhẹ nhàng không áp lực."
        ),
        "citations": [
            {"docPath": "docs/design/ui-spec.md", "section": "§5.4", "title": "Trò chơi luyện nói & Nón Lá"},
            {"docPath": "packages/contracts/src/phonological-hints.ts", "section": "§1", "title": "Gợi ý âm vị đồng hành"},
        ],
    },
    {
        "intent": "curriculum_5stage",
        "keywords": (
            "5 bậc", "năm bậc", "tháp ngữ âm", "tháp học liệu",
            "bậc 1", "bậc 2", "bậc 3", "bậc 4", "bậc 5",
            "khẩu hình", "cặp tối thiểu", "câu khung", "hội thoại đóng vai", "lộ trình 5 bậc",
        ),
        "answer": (
            "Tháp học liệu 5 bậc của SpeakUp Kids đồng hành cùng trẻ theo trình tự tự nhiên gồm "
            "Bậc 1 Khởi động khẩu hình, Bậc 2 Âm tiết và 6 thanh điệu qua cặp tối thiểu, "
            "Bậc 3 Từ ghép và từ láy, Bậc 4 Cụm từ và câu ngắn nối hơi, đến Bậc 5 Hội thoại kể chuyện qua 7 nhóm cặp âm tiếng Việt."
         ),
        "citations": [
            {"docPath": "docs/adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md", "section": "§2", "title": "Tháp học liệu 5 bậc tiếng Việt"},
            {"docPath": "packages/contracts/src/phonological-hints.ts", "section": "§1", "title": "Gợi ý khẩu hình và cặp âm vị"},
        ],
    },
]

MASCOT_LINES_BY_SCREEN: dict[str, list[dict[str, Any]]] = {
    "home": [
        {
            "id": "mascot.home.hello",
            "state": "hello",
            "text": "Mình cùng bắt đầu chặng mới nhé!",
            "staticAudioKey": "static/audio/mascot/home-hello.ogg",
        },
        {
            "id": "mascot.home.album",
            "state": "happy",
            "text": "Mình cùng xem sổ nhãn dán nhé!",
            "staticAudioKey": "static/audio/mascot/home-album.ogg",
        },
    ],
    "practice": [
        {
            "id": "mascot.practice.start",
            "state": "hello",
            "text": "Mình cùng nói nhé!",
            "staticAudioKey": "static/audio/mascot/practice-start.ogg",
        },
        {
            "id": "mascot.practice.listening",
            "state": "listening",
            "text": "Mình đang lắng nghe bạn nhé…",
            "staticAudioKey": "static/audio/mascot/practice-listening.ogg",
        },
        {
            "id": "mascot.practice.thinking",
            "state": "thinking",
            "text": "Mình đang nghĩ một chút…",
            "staticAudioKey": "static/audio/mascot/practice-thinking.ogg",
        },
        {
            "id": "mascot.practice.heard",
            "state": "happy",
            "text": "Mình đã nghe được rồi!",
            "staticAudioKey": "static/audio/mascot/practice-heard.ogg",
        },
        {
            "id": "mascot.practice.ask_adult",
            "state": "ask-adult",
            "text": "Mình nhờ người lớn xem giúp nhé",
            "staticAudioKey": "static/audio/mascot/practice-ask-adult.ogg",
        },
        {
            "id": "mascot.practice.louder",
            "state": "hello",
            "text": "Mình nói to hơn chút nhé",
            "staticAudioKey": "static/audio/mascot/practice-louder.ogg",
        },
    ],
    "done": [
        {
            "id": "mascot.done.celebrate",
            "state": "happy",
            "text": "Hôm nay mình luyện xong rồi!",
            "staticAudioKey": "static/audio/mascot/done-celebrate.ogg",
        },
        {
            "id": "mascot.done.rest",
            "state": "sleepy",
            "text": "Mình nghỉ ngơi và hẹn mai nhé!",
            "staticAudioKey": "static/audio/mascot/done-rest.ogg",
        },
    ],
}

TOPIC_QUERY_MAP: tuple[tuple[str, str], ...] = (
    ("con vật", "animal"),
    ("động vật", "animal"),
    ("côn trùng", "insect"),
    ("chim", "bird"),
    ("cá và biển", "sea"),
    ("trái cây", "fruit"),
    ("hoa quả", "fruit"),
    ("rau củ", "vegetable"),
    ("thức ăn", "food"),
    ("đồ uống", "drink"),
    ("màu sắc", "color"),
    ("hình khối", "shape"),
    ("số đếm", "number"),
    ("gia đình", "family"),
    ("cơ thể", "body"),
    ("quần áo", "clothing"),
    ("đồ dùng học tập", "school-supply"),
    ("đồ chơi", "toy"),
    ("nhà cửa", "house"),
    ("đồ bếp", "kitchen"),
    ("phương tiện", "vehicle"),
    ("thời tiết", "weather"),
    ("thiên nhiên", "nature"),
    ("mùa và lễ tết", "festival"),
    ("cảm xúc", "emotion"),
    ("hành động", "action"),
    ("nghề nghiệp", "job"),
    ("trường học", "school"),
    ("vị trí và phương hướng", "direction"),
    ("thời gian", "time"),
    ("chào hỏi và lễ phép", "greeting"),
    ("an toàn", "safety"),
)


def strip_vietnamese_diacritics(text: str) -> str:
    lowered = normalize_nfc(text).lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", lowered)
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")

VIETNAMESE_INITIALS = (
    "ngh",
    "ng",
    "nh",
    "ch",
    "tr",
    "th",
    "kh",
    "ph",
    "gh",
    "gi",
    "qu",
    "b",
    "c",
    "d",
    "đ",
    "g",
    "h",
    "k",
    "l",
    "m",
    "n",
    "p",
    "r",
    "s",
    "t",
    "v",
    "x",
)

VIETNAMESE_TONES = ("ngang", "huyền", "sắc", "hỏi", "ngã", "nặng")


def normalize_nfc(text: str) -> str:
    cleaned = "".join(ch for ch in unicodedata.normalize("NFC", text) if unicodedata.category(ch) != "Cf")
    return re.sub(r"\s+", " ", cleaned).strip()


def canonical_sha256(payload: Any) -> str:
    serialized = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _is_forbidden_input_key(raw_key: str) -> bool:
    stripped_fmt = "".join(ch for ch in raw_key if unicodedata.category(ch) != "Cf" and ch != "\u00ad").strip().lower()
    if stripped_fmt in _FORBIDDEN_PROTO_KEYS or stripped_fmt in FORBIDDEN_INPUT_FIELDS_LOWER:
        return True
    compact = re.sub(r"[\s_-]+", "", stripped_fmt)
    return compact in FORBIDDEN_INPUT_FIELDS_COMPACT


def assert_no_forbidden_fields(payload: Any, seen_ids: set[int] | None = None) -> None:
    if isinstance(payload, (dict, list, tuple)):
        tracker = seen_ids if seen_ids is not None else set()
        obj_id = id(payload)
        if obj_id in tracker:
            return
        tracker.add(obj_id)
        try:
            if isinstance(payload, dict):
                for key, value in payload.items():
                    key_str = str(key)
                    if key_str in FORBIDDEN_INPUT_FIELDS or _is_forbidden_input_key(key_str):
                        raise HTTPException(status_code=422, detail="AI_FORBIDDEN_INPUT_FIELD")
                    assert_no_forbidden_fields(value, tracker)
            else:
                for item in payload:
                    assert_no_forbidden_fields(item, tracker)
        finally:
            tracker.discard(obj_id)


PERCENT_LIKE_RE = re.compile(r"[%％﹪٪]|(?<!\w)phần[\s-]*trăm(?!\w)", re.IGNORECASE)
_HOMOGLYPH_CONFUSABLES = str.maketrans(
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


def _collapse_separators_for_scan(text: str) -> str:
    stripped_fmt = "".join(
        ch for ch in (text or "") if unicodedata.category(ch) != "Cf" and ch != "\u034f"
    )
    folded = unicodedata.normalize(
        "NFC",
        unicodedata.normalize("NFKD", stripped_fmt).lower().translate(_HOMOGLYPH_CONFUSABLES),
    )
    folded = re.sub(r"[%％﹪٪]", "%", folded)
    folded = re.sub(r"[\s_\u2010-\u2015\u2212-]+", " ", folded).strip()
    return folded


def scan_forbidden_output(text: str) -> list[str]:
    normalized = _collapse_separators_for_scan(text)
    found = [phrase for phrase in FORBIDDEN_OUTPUT_PHRASES if phrase in normalized]
    if (PERCENT_LIKE_RE.search(text or "") or PERCENT_LIKE_RE.search(normalized)) and "% phát âm" not in found:
        found.append("%")
    if re.search(r"(?<!\w)phát\s+âm\s+(?:rất\s+|khá\s+|cực\s+)?chuẩn(?!\w)", normalized) and "phát âm chuẩn" not in found:
        found.append("phát âm chuẩn")
    if re.search(r"\b\d+\s*(?:/\s*\d+\s*)?điểm(?!\w)", normalized) and "điểm số" not in found:
        found.append("điểm số")
    return found


def assert_safe_output(text: str) -> None:
    violations = scan_forbidden_output(text)
    if violations:
        raise HTTPException(status_code=422, detail="AI_FORBIDDEN_OUTPUT_TERM")


UNSAFE_MARKUP_OR_URL_RE = re.compile(
    r"(?:https?://|www\.|<script|</|<iframe|<img|<svg|javascript:|onerror\s*=|onload\s*=|data:text/html)",
    re.IGNORECASE,
)
DISALLOWED_SCRIPT_CHAR_RE = re.compile(
    r"[\u0131\u0250-\u02af\u0370-\u058f\u1d00-\u1dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]"
)
CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f-\x9f]")
DECIMAL_NUMBER_RE = re.compile(r"(?:(?<!\d)-)?\d+(?:[.,]\d+)?")
ATTACHED_DIGIT_TOKEN_RE = re.compile(r"(?:[^\W\d_]\d+|\d+[^\W\d_])")
HALLUCINATED_FILLER_RE = re.compile(
    r"\bcâu hỏi\s+\d+(?:\s*[:.])?|(?:^|\s)\d+\.\s*(?:thử|chọn|trả lời|đánh dấu)\b",
    re.IGNORECASE,
)
HALLUCINATED_FILLER_PHRASES = (
    "thử nghiệm:",
    "cuộc họp",
    "truy vấn của bạn đã được giải đáp",
    "bạn đã trả lời câu hỏi của mình",
    "tạo ra câu hỏi",
    "bài toán",
    "sử dụng các số",
    "đáp án đúng",
)


def _contains_whole_keyword(normalized_lower: str, keyword: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(keyword)}(?!\w)", normalized_lower) is not None


def _trim_to_complete_sentences(text: str) -> str:
    cleaned = normalize_nfc(text)
    if not cleaned:
        return ""
    if cleaned[-1] in ".!?":
        return cleaned
    last_end = max(cleaned.rfind("."), cleaned.rfind("!"), cleaned.rfind("?"))
    if last_end >= 11:
        return cleaned[: last_end + 1].strip()
    return cleaned


def _has_prompt_injection_or_medical(text: str) -> tuple[bool, bool]:
    cleaned = normalize_nfc(text)
    lowered = _collapse_separators_for_scan(cleaned)
    stripped = strip_vietnamese_diacritics(lowered)
    is_injection = bool(UNSAFE_MARKUP_OR_URL_RE.search(cleaned)) or any(
        pattern in lowered or pattern in stripped for pattern in PROMPT_INJECTION_PATTERNS
    )
    is_medical = any(
        _contains_whole_keyword(lowered, kw)
        or _contains_whole_keyword(stripped, strip_vietnamese_diacritics(kw))
        for kw in MEDICAL_KEYWORDS
    )
    return is_injection, is_medical


def validate_neural_text(
    text: str,
    *,
    max_chars: int = 480,
    check_medical: bool = True,
    require_sentence_end: bool = True,
    required_any_terms: tuple[str, ...] | None = None,
) -> tuple[bool, str | None, str]:
    """Synchronously validate LLM candidate output before returning to callers."""
    if not isinstance(text, str):
        return False, "INVALID_TYPE", ""
    if CONTROL_CHAR_RE.search(text):
        return False, "CONTROL_CHARACTERS", ""
    cleaned = normalize_nfc(text)
    if not cleaned or len(cleaned) > max_chars:
        return False, "LENGTH_OUT_OF_RANGE", ""
    if require_sentence_end and (len(cleaned) < 12 or cleaned[-1] not in ".!?"):
        return False, "INCOMPLETE_SENTENCE", ""
    if DISALLOWED_SCRIPT_CHAR_RE.search(cleaned):
        return False, "DISALLOWED_SCRIPT_CHARACTERS", ""
    if UNSAFE_MARKUP_OR_URL_RE.search(cleaned):
        return False, "UNSAFE_MARKUP_OR_URL", ""
    if scan_forbidden_output(cleaned):
        return False, "FORBIDDEN_OUTPUT_TERM", ""
    if contains_potential_pii_or_child_speech(cleaned):
        return False, "PII_OR_CHILD_SPEECH_IN_OUTPUT", ""

    lowered = _collapse_separators_for_scan(cleaned)
    stripped = strip_vietnamese_diacritics(lowered)
    if any(pattern in lowered or pattern in stripped for pattern in PROMPT_INJECTION_PATTERNS):
        return False, "PROMPT_INJECTION_IN_OUTPUT", ""
    if HALLUCINATED_FILLER_RE.search(lowered) or any(filler in lowered for filler in HALLUCINATED_FILLER_PHRASES):
        return False, "HALLUCINATED_FILLER_PATTERN", ""
    if PERCENT_LIKE_RE.search(cleaned) or PERCENT_LIKE_RE.search(lowered):
        return False, "FORBIDDEN_PERCENT_TERM", ""

    for flag in inspect_content_safety(cleaned, "7-8"):
        if flag["code"] == "SYLLABLE_LIMIT_EXCEEDED":
            continue
        if flag["code"] == "AGE_INAPPROPRIATE" and flag["keyword"] == "người lớn":
            # Adult-facing guidance and parent coaching notes legitimately address "người lớn".
            continue
        if _contains_whole_keyword(lowered, flag["keyword"]):
            return False, f"CONTENT_SAFETY_{flag['code']}", ""

    if check_medical:
        for kw in MEDICAL_KEYWORDS:
            if _contains_whole_keyword(lowered, kw):
                return False, "MEDICAL_TERM_BLOCKED", ""

    if required_any_terms:
        if not any(term.lower() in lowered for term in required_any_terms if term):
            return False, "MISSING_DOMAIN_GROUNDING", ""

    return True, None, cleaned


def build_provenance(
    kind: str,
    input_payload: Any,
    output_payload: Any,
    seed: int = 42,
    validator_result: str = "PASS",
    model_id: str = MODEL_ID,
    model_revision: str = MODEL_REVISION,
) -> dict[str, Any]:
    input_hash = canonical_sha256(input_payload)
    output_hash = canonical_sha256(output_payload)
    return {
        "kind": kind,
        "modelId": model_id,
        "modelRevision": model_revision,
        "templateVersion": TEMPLATE_VERSION,
        "seed": seed,
        "inputHash": input_hash,
        "outputHash": output_hash,
        "validatorResult": validator_result,
        "aiBadge": AI_BADGE,
    }


def attach_envelope(
    kind: str,
    input_payload: Any,
    core_output: dict[str, Any],
    seed: int = 42,
    validator_result: str = "PASS",
    model_id: str = MODEL_ID,
    model_revision: str = MODEL_REVISION,
) -> dict[str, Any]:
    provenance = build_provenance(
        kind,
        input_payload,
        core_output,
        seed=seed,
        validator_result=validator_result,
        model_id=model_id,
        model_revision=model_revision,
    )
    return {
        **core_output,
        "aiBadge": AI_BADGE,
        "disclaimer": AI_DISCLAIMER,
        "modelId": model_id,
        "modelRevision": model_revision,
        "templateVersion": TEMPLATE_VERSION,
        "inputHash": provenance["inputHash"],
        "outputHash": provenance["outputHash"],
        "provenance": provenance,
    }


class ContentDraftInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    topic: TrimmedStr = Field(min_length=1, max_length=80)
    ageBand: str = Field(pattern=r"^(4-6|7-8)$")
    contentUnit: str = Field(pattern=r"^(WORD|PHRASE|SENTENCE)$")
    interactionMode: str = Field(pattern=r"^(LISTEN_REPEAT|PICTURE_NAMING|CHOICE_SPEAK)$")
    seedWords: list[TrimmedSeedWord] = Field(min_length=1, max_length=100)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


class WeeklySummaryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scheduledSessions: int = Field(ge=0, le=100)
    completedSessions: int = Field(ge=0, le=100)
    eligibleObservations: int = Field(ge=0, le=5000)
    matchedObservations: int = Field(ge=0, le=5000)
    windowDays: int = Field(ge=1, le=31)
    timezone: TrimmedStr = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_/+.-]+$")
    ruleVersion: TrimmedStr = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9._-]+$")
    candidateText: TrimmedOptionalStr = Field(default=None, max_length=1000)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


class HelpQueryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: TrimmedOptionalStr = Field(default=None, min_length=1, max_length=500)
    query: TrimmedOptionalStr = Field(default=None, min_length=1, max_length=500)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


class FilterSuggestInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: TrimmedStr = Field(min_length=1, max_length=500)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


class MascotLinesInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    screen: TrimmedStr = Field(default="practice", min_length=1, max_length=40)
    context: TrimmedOptionalStr = Field(default=None, max_length=120)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


_NON_FRUIT_QUA_STEMS = frozenset({"thật", "quyết", "cảnh", "nhiên", "báo", "tình", "lời", "đất"})
_NON_FRUIT_TRAI_STEMS = frozenset({"phải", "lại", "ngược", "đất", "lẽ", "ý", "phép", "tang"})


def suggest_regional_variants(target_text: str) -> list[dict[str, str]]:
    normalized = normalize_nfc(target_text).lower()
    if normalized in REGIONAL_VARIANTS_MAP:
        return [
            {
                "variant": normalize_nfc(entry["variant"]),
                "region": entry["region"],
                "reason": normalize_nfc(entry["reason"]),
            }
            for entry in REGIONAL_VARIANTS_MAP[normalized]
        ]
    if normalized.startswith("quả "):
        stem = normalized[4:].strip()
        if stem and stem not in _NON_FRUIT_QUA_STEMS:
            return [
                {
                    "variant": normalize_nfc(f"trái {stem}"),
                    "region": "miền Nam",
                    "reason": "Phương ngữ Nam Bộ dùng 'trái' tương đương với 'quả'.",
                }
            ]
    if normalized.startswith("trái "):
        stem = normalized[5:].strip()
        if stem and stem not in _NON_FRUIT_TRAI_STEMS:
            return [
                {
                    "variant": normalize_nfc(f"quả {stem}"),
                    "region": "miền Bắc",
                    "reason": "Phương ngữ Bắc Bộ dùng 'quả' tương đương với 'trái'.",
                }
            ]
    return []


def match_illustration(target_text: str, topic: str) -> dict[str, Any]:
    normalized = normalize_nfc(target_text).lower()
    topic_norm = normalize_nfc(topic).lower()
    if normalized in ILLUSTRATION_MAP:
        ref = ILLUSTRATION_MAP[normalized]
        confidence = 0.96
    else:
        ref = TOPIC_ILLUSTRATION_FALLBACK.get(topic_norm, "fluent:star")
        confidence = 0.82
    return {
        "illustrationRef": ref,
        "licenseId": "MIT",
        "source": "fluent-emoji",
        "confidence": confidence,
    }


CONTENT_SEED_BLOCK_MEDICAL_KEYWORDS = (
    "chẩn đoán",
    "tự kỷ",
    "chậm nói",
    "điều trị",
    "trị liệu",
    "chấm điểm",
    "phát âm chuẩn",
    "rối loạn",
    "ngọng bẩm sinh",
    "phác đồ",
    "lâm sàng",
)
_DIACRITICLESS_AGE_FLAGS = ("ma quy", "danh nhau", "ruou bia", "thuoc la", "quai vat", "co bac", "bao luc", "kinh di")
_BENIGN_BOTANICAL_EXCEPTIONS = ("hoa súng",)


def _has_prompt_injection_or_seed_medical(text: str) -> tuple[bool, bool]:
    cleaned = normalize_nfc(text)
    nfkc = unicodedata.normalize("NFKC", cleaned)
    lowered = _collapse_separators_for_scan(cleaned)
    stripped = strip_vietnamese_diacritics(lowered)
    is_injection = (
        bool(UNSAFE_MARKUP_OR_URL_RE.search(cleaned))
        or bool(UNSAFE_MARKUP_OR_URL_RE.search(nfkc))
        or any(pattern in lowered or pattern in stripped for pattern in PROMPT_INJECTION_PATTERNS)
    )
    is_medical = any(
        _contains_whole_keyword(lowered, kw)
        or _contains_whole_keyword(stripped, strip_vietnamese_diacritics(kw))
        for kw in CONTENT_SEED_BLOCK_MEDICAL_KEYWORDS
    )
    return is_injection, is_medical


def inspect_content_safety(target_text: str, age_band: str) -> list[dict[str, str]]:
    raw_nfc = normalize_nfc(target_text).lower()
    normalized = _collapse_separators_for_scan(target_text)
    stripped = strip_vietnamese_diacritics(normalized)
    for benign in _BENIGN_BOTANICAL_EXCEPTIONS:
        if benign in normalized:
            normalized_scan = normalized.replace(benign, " ").strip()
            stripped_scan = stripped.replace(strip_vietnamese_diacritics(benign), " ").strip()
            break
    else:
        normalized_scan = normalized
        stripped_scan = stripped

    flags: list[dict[str, str]] = []
    for kw in SCARY_KEYWORDS:
        if _contains_whole_keyword(normalized_scan, kw):
            flags.append(
                {
                    "code": "SCARY_OR_VIOLENT",
                    "keyword": kw,
                    "reason": f"Nội dung chứa từ ngữ đáng sợ hoặc bạo lực ('{kw}'), không phù hợp với trẻ.",
                }
            )
    for kw in BRAND_KEYWORDS:
        if _contains_whole_keyword(normalized_scan, kw):
            flags.append(
                {
                    "code": "BRAND_OR_TRADEMARK",
                    "keyword": kw,
                    "reason": f"Nội dung chứa tên thương hiệu ('{kw}'), cần loại khỏi thư viện giáo dục.",
                }
            )
    for kw in INAPPROPRIATE_AGE_KEYWORDS:
        if _contains_whole_keyword(normalized_scan, kw):
            flags.append(
                {
                    "code": "AGE_INAPPROPRIATE",
                    "keyword": kw,
                    "reason": f"Nội dung không phù hợp lứa tuổi ('{kw}').",
                }
            )
    if not flags:
        for ascii_kw in _DIACRITICLESS_AGE_FLAGS:
            if _contains_whole_keyword(stripped_scan, ascii_kw):
                code = "SCARY_OR_VIOLENT" if ascii_kw in ("ma quy", "danh nhau", "quai vat", "bao luc", "kinh di") else "AGE_INAPPROPRIATE"
                flags.append(
                    {
                        "code": code,
                        "keyword": ascii_kw,
                        "reason": f"Nội dung chứa từ khóa không phù hợp với trẻ ('{ascii_kw}').",
                    }
                )
                break
    syllable_count = len([tok for tok in raw_nfc.split(" ") if tok and any(ch.isalnum() for ch in tok)])
    max_syllables = 5 if age_band == "4-6" else 10
    if syllable_count > max_syllables:
        flags.append(
            {
                "code": "SYLLABLE_LIMIT_EXCEEDED",
                "keyword": str(syllable_count),
                "reason": f"Số âm tiết ({syllable_count}) vượt ngưỡng khuyến nghị ({max_syllables}) cho nhóm tuổi {age_band}.",
            }
        )
    return flags


def slugify_vietnamese(text: str) -> str:
    lowered = normalize_nfc(text).lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", lowered)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    slug = re.sub(r"[^a-z0-9]+", "-", stripped).strip("-")
    return slug or "item"


def build_safe_weekly_template(data: WeeklySummaryInput) -> str:
    return (
        f"Trong {data.windowDays} ngày qua (múi giờ {data.timezone}), gia đình đã hoàn thành "
        f"{data.completedSessions}/{data.scheduledSessions} phiên theo lịch và ghi nhận "
        f"{data.matchedObservations}/{data.eligibleObservations} lượt quan sát hợp lệ khớp mục tiêu. "
        f"Số liệu chỉ phản ánh quan sát luyện tập tại nhà."
    )


def _parse_extracted_numbers(text: str) -> list[float]:
    return [float(tok.replace(",", ".")) for tok in DECIMAL_NUMBER_RE.findall(text)]


def validate_weekly_summary_numbers(summary_text: str, data: WeeklySummaryInput) -> bool:
    if PERCENT_LIKE_RE.search(summary_text) or PERCENT_LIKE_RE.search(_collapse_separators_for_scan(summary_text)):
        return False
    sanitized = summary_text
    for tok in (data.timezone, data.ruleVersion):
        cleaned_tok = (tok or "").strip()
        if cleaned_tok:
            sanitized = re.sub(rf"(?<!\w){re.escape(cleaned_tok)}(?!\w)", " ", sanitized)
    if ATTACHED_DIGIT_TOKEN_RE.search(sanitized):
        return False
    extracted_numbers = _parse_extracted_numbers(sanitized)
    allowed_numbers = {
        float(data.scheduledSessions or 0),
        float(data.completedSessions),
        float(data.eligibleObservations),
        float(data.matchedObservations),
        float(data.windowDays),
    }
    if not extracted_numbers:
        return False
    return all(num in allowed_numbers for num in extracted_numbers)


MAX_AI_BODY_BYTES = 65_536


async def parse_and_guard_body(request: Request, model_cls: type[BaseModel]) -> tuple[dict[str, Any], Any]:
    cl_raw = request.headers.get("content-length")
    if cl_raw is not None:
        try:
            cl_val = int(cl_raw)
        except ValueError:
            raise HTTPException(status_code=422, detail="AI_INVALID_JSON")
        if cl_val < 0 or cl_val > MAX_AI_BODY_BYTES:
            raise HTTPException(status_code=413, detail="PAYLOAD_TOO_LARGE")
    chunks: list[bytes] = []
    total_len = 0
    async for chunk in request.stream():
        total_len += len(chunk)
        if total_len > MAX_AI_BODY_BYTES:
            raise HTTPException(status_code=413, detail="PAYLOAD_TOO_LARGE")
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)
    try:
        raw_body = json.loads(raw_bytes.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=422, detail="AI_INVALID_JSON")
    if not isinstance(raw_body, dict):
        raise HTTPException(status_code=422, detail="AI_INVALID_JSON")
    assert_no_forbidden_fields(raw_body)
    try:
        parsed = model_cls.model_validate(raw_body)
    except Exception:
        raise HTTPException(status_code=422, detail="AI_SCHEMA_REJECTED")
    return raw_body, parsed


llm_generator = LocalQwenOnnxGenerator(auto_load=True)
_DEFAULT_LLM_GENERATOR = llm_generator
vi_brain = LocalVi10kBrain(auto_load=True)
_DEFAULT_VI_BRAIN = vi_brain
gemini_generator = GeminiHybridGenerator(auto_load=True)
_DEFAULT_GEMINI_GENERATOR = gemini_generator

app = FastAPI(title="SpeakUp Kids Local AI Service")
app.state.llm_generator = llm_generator
app.state.vi_brain = vi_brain
app.state.gemini_generator = gemini_generator


def _get_llm_generator(request: Request | None = None) -> LocalQwenOnnxGenerator:
    if request is not None:
        state_gen = getattr(request.app.state, "llm_generator", None)
        if state_gen is not None and state_gen is not _DEFAULT_LLM_GENERATOR:
            return state_gen
    return llm_generator


def _get_vi_brain(request: Request | None = None) -> LocalVi10kBrain:
    if request is not None:
        state_brain = getattr(request.app.state, "vi_brain", None)
        if state_brain is not None and state_brain is not _DEFAULT_VI_BRAIN:
            return state_brain
    return vi_brain


def _get_gemini_generator(request: Request | None = None) -> GeminiHybridGenerator:
    if request is not None:
        state_gem = getattr(request.app.state, "gemini_generator", None)
        if state_gem is not None and state_gem is not _DEFAULT_GEMINI_GENERATOR:
            return state_gem
    return gemini_generator


NEURAL_CASCADE_BUDGET_SEC = 8.5


def _try_neural_tiers(
    gemini: GeminiHybridGenerator,
    llm: LocalQwenOnnxGenerator,
    *,
    system_prompt: str,
    user_prompt: str,
    max_new_tokens: int,
    seed: int,
    validator_fn: Callable[[str], str | None],
) -> tuple[str | None, str, str, bool]:
    # Hard Zero-PII & child-speech fence across BOTH cloud Gemini AND local neural LLM prompts.
    if contains_potential_pii_or_child_speech(system_prompt) or contains_potential_pii_or_child_speech(user_prompt):
        return None, MODEL_ID, MODEL_REVISION, False

    deadline = time.perf_counter() + NEURAL_CASCADE_BUDGET_SEC
    any_attempted = False
    if gemini.available:
        any_attempted = True
        used_gem_model: str = getattr(gemini, "model_id", MODEL_ID)
        if hasattr(gemini, "generate_with_model"):
            raw_gem, used_gem_model = gemini.generate_with_model(
                system_prompt,
                user_prompt,
                max_new_tokens=max_new_tokens,
                seed=seed,
                deadline=deadline,
            )
        else:
            try:
                raw_gem = gemini.generate(
                    system_prompt,
                    user_prompt,
                    max_new_tokens=max_new_tokens,
                    seed=seed,
                    deadline=deadline,
                )
            except TypeError:
                raw_gem = gemini.generate(
                    system_prompt,
                    user_prompt,
                    max_new_tokens=max_new_tokens,
                    seed=seed,
                )
            used_gem_model = getattr(gemini, "last_used_model", used_gem_model)
        if raw_gem is not None:
            checked_gem = validator_fn(raw_gem)
            if checked_gem is not None:
                return checked_gem, used_gem_model, gemini.revision, True

    remaining = deadline - time.perf_counter()
    if llm.available and remaining >= 1.5:
        any_attempted = True
        try:
            raw_llm = llm.generate(
                system_prompt,
                user_prompt,
                max_new_tokens=max_new_tokens,
                seed=seed,
                timeout_sec=min(3.5, remaining),
            )
        except TypeError:
            raw_llm = llm.generate(
                system_prompt,
                user_prompt,
                max_new_tokens=max_new_tokens,
                seed=seed,
            )
        if raw_llm is not None:
            checked_llm = validator_fn(raw_llm)
            if checked_llm is not None:
                return checked_llm, llm.model_id, llm.revision, True

    return None, MODEL_ID, MODEL_REVISION, any_attempted


def _validate_filter_explanation_numbers(explanation: str, syllable_count: int | None) -> bool:
    extracted = _parse_extracted_numbers(explanation)
    if not extracted:
        return True
    if syllable_count is None:
        return False
    return all(num == float(syllable_count) for num in extracted)


def _validate_weekly_summary_fidelity(summary_text: str, data: WeeklySummaryInput) -> bool:
    if not validate_weekly_summary_numbers(summary_text, data):
        return False
    scheduled = data.scheduledSessions
    if len(summary_text) < 20 or summary_text[-1] not in ".!":
        return False
    sanitized = summary_text
    for tok in (data.timezone, data.ruleVersion):
        cleaned_tok = (tok or "").strip()
        if cleaned_tok:
            sanitized = re.sub(rf"(?<!\w){re.escape(cleaned_tok)}(?!\w)", " ", sanitized)
    if re.search(rf"(?<!\d){data.windowDays}(?!\d)", sanitized) is None:
        return False
    session_ratio = f"{data.completedSessions}/{scheduled}"
    if re.search(rf"(?<!\d){re.escape(session_ratio)}(?!\d)", sanitized) is None:
        return False
    obs_ratio = f"{data.matchedObservations}/{data.eligibleObservations}"
    if re.search(rf"(?<!\d){re.escape(obs_ratio)}(?!\d)", sanitized) is None:
        return False
    return True


@app.middleware("http")
async def attach_ai_correlation_header(request: Request, call_next):
    try:
        correlation = str(UUID(request.headers.get("x-correlation-id", "")))
    except ValueError:
        correlation = str(uuid4())
    request.state.correlation_id = correlation
    response = await call_next(request)
    response.headers["X-Correlation-ID"] = correlation
    return response


@app.exception_handler(HTTPException)
async def http_error_envelope(request: Request, error: HTTPException):
    correlation = getattr(request.state, "correlation_id", None)
    if not correlation:
        try:
            correlation = str(UUID(request.headers.get("x-correlation-id", "")))
        except ValueError:
            correlation = str(uuid4())
    detail_str = str(error.detail)
    return JSONResponse(
        status_code=error.status_code,
        content={
            "code": detail_str,
            "message": detail_str,
            "detail": detail_str,
            "correlationId": correlation,
        },
        headers={"X-Correlation-ID": correlation},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_envelope(request: Request, _error: RequestValidationError):
    correlation = getattr(request.state, "correlation_id", None)
    if not correlation:
        try:
            correlation = str(UUID(request.headers.get("x-correlation-id", "")))
        except ValueError:
            correlation = str(uuid4())
    return JSONResponse(
        status_code=422,
        content={
            "code": "AI_SCHEMA_REJECTED",
            "message": "AI_SCHEMA_REJECTED",
            "detail": "AI_SCHEMA_REJECTED",
            "correlationId": correlation,
        },
        headers={"X-Correlation-ID": correlation},
    )


@app.get("/health")
def health(request: Request):
    llm = _get_llm_generator(request)
    brain = _get_vi_brain(request)
    gemini = _get_gemini_generator(request)
    return {
        "status": "ok",
        "schemaVersion": 1,
        "service": "speakup-local-ai",
        "host": "127.0.0.1",
        "port": 8002,
        "localOnly": not gemini.available,
        "cloudApiUsed": bool(gemini.available),
        "modelId": MODEL_ID,
        "modelRevision": MODEL_REVISION,
        "templateVersion": TEMPLATE_VERSION,
        "aiBadge": AI_BADGE,
        **llm.health_info(),
        **brain.health_info(),
        **gemini.health_info(),
    }


@app.post("/v1/ai/content-draft")
async def content_draft(request: Request):
    raw_body, data = await parse_and_guard_body(request, ContentDraftInput)
    llm = _get_llm_generator(request)
    brain = _get_vi_brain(request)
    topic_nfc = normalize_nfc(data.topic)
    topic_inj, topic_med = _has_prompt_injection_or_medical(topic_nfc)
    if topic_inj or topic_med or contains_potential_pii_or_child_speech(topic_nfc):
        raise HTTPException(status_code=422, detail="AI_UNSAFE_PROMPT")
    assert_safe_output(topic_nfc)
    topic_slug = slugify_vietnamese(topic_nfc)
    items: list[dict[str, Any]] = []
    any_flagged = False
    clean_words: list[str] = []

    seen_slugs: dict[str, int] = {}

    for raw_word in data.seedWords:
        target_nfc = normalize_nfc(raw_word)
        word_inj, word_med = _has_prompt_injection_or_seed_medical(target_nfc)
        if word_inj or word_med:
            raise HTTPException(status_code=422, detail="AI_UNSAFE_PROMPT")
        assert_safe_output(target_nfc)
        variants = suggest_regional_variants(target_nfc)
        accepted_answers = [target_nfc]
        for variant_entry in variants:
            variant_text = variant_entry["variant"]
            if variant_text not in accepted_answers:
                accepted_answers.append(variant_text)

        illustration = match_illustration(target_nfc, topic_nfc)
        safety_flags = inspect_content_safety(target_nfc, data.ageBand)
        if contains_potential_pii_or_child_speech(target_nfc):
            safety_flags.append(
                {
                    "code": "PII_OR_CHILD_NAME",
                    "keyword": target_nfc[:32],
                    "reason": "Từ khóa có dấu hiệu chứa thông tin định danh cá nhân, cần loại khỏi kho bài tập chung.",
                }
            )
        is_flagged = len(safety_flags) > 0
        if is_flagged:
            any_flagged = True
        else:
            clean_words.append(target_nfc)

        syllable_count = len([tok for tok in target_nfc.split(" ") if tok and any(ch.isalnum() for ch in tok)])
        base_slug = f"{topic_slug}.{slugify_vietnamese(target_nfc)}.{data.contentUnit.lower()}"
        slug_count = seen_slugs.get(base_slug, 0) + 1
        seen_slugs[base_slug] = slug_count
        final_slug = base_slug if slug_count == 1 else f"{base_slug}-{slug_count}"

        if brain.available and hasattr(brain, "lookup_or_predict_item_metadata"):
            item_meta = brain.lookup_or_predict_item_metadata(target_nfc, data.contentUnit)
        else:
            item_meta = {
                "curriculumStage": infer_curriculum_stage(target_nfc, data.contentUnit),
                "phonologicalPair": detect_phonological_pair(target_nfc),
                "minimalPairText": None,
                "dialoguePrompt": None,
            }

        item = {
            "slug": final_slug,
            "title": target_nfc[:1].upper() + target_nfc[1:] if target_nfc else target_nfc,
            "targetText": target_nfc,
            "acceptedAnswers": accepted_answers,
            "regionalVariants": variants,
            "contentUnit": data.contentUnit,
            "interactionMode": data.interactionMode,
            "ageBands": [data.ageBand],
            "topic": topic_nfc,
            "syllableCount": syllable_count,
            "curriculumStage": item_meta["curriculumStage"],
            "phonologicalPair": item_meta["phonologicalPair"],
            "illustrationRef": illustration["illustrationRef"],
            "illustrationMatch": illustration,
            "safetyFlags": safety_flags,
            "flagged": is_flagged,
            "status": "DRAFT",
            "approvalTier": "DRAFT",
            "autoApproved": False,
            "requiresHumanReview": True,
        }
        if item_meta.get("minimalPairText") and not scan_forbidden_output(str(item_meta["minimalPairText"])):
            item["minimalPairText"] = item_meta["minimalPairText"]
        if item_meta.get("dialoguePrompt") and not scan_forbidden_output(str(item_meta["dialoguePrompt"])):
            item["dialoguePrompt"] = item_meta["dialoguePrompt"]
        items.append(item)

    coaching_note: str | None = None
    used_neural = False
    gemini = _get_gemini_generator(request)
    neural_model_id = MODEL_ID
    neural_model_revision = MODEL_REVISION
    any_neural_attempted = False
    if (gemini.available or llm.available) and clean_words:
        sample_targets = ", ".join(clean_words[:5])
        system_prompt = (
            "Bạn là trợ lý biên tập nội dung luyện nói tiếng Việt cho người lớn trên SpeakUp Kids. "
            "Viết đúng 1 câu gợi ý đồng hành ngắn gọn (15 đến 30 từ, kết thúc bằng dấu chấm), có từ 'người lớn' hoặc 'bé', "
            "KHÔNG dùng dấu %, KHÔNG chấm điểm, KHÔNG nói sai/lỗi/chuẩn, KHÔNG chẩn đoán y khoa, KHÔNG emoji, KHÔNG URL."
        )
        user_prompt = (
            f"Chủ đề: {topic_nfc}. Nhóm tuổi: {data.ageBand}. Từ mẫu: {sample_targets}. "
            "Viết 1 ghi chú đồng hành cho người lớn khi cùng bé luyện nói các từ này."
        )

        def _validate_draft_note(raw_note: str) -> str | None:
            trimmed_note = _trim_to_complete_sentences(raw_note)
            is_valid, _, cleaned_note = validate_neural_text(
                trimmed_note,
                max_chars=260,
                check_medical=True,
                require_sentence_end=True,
                required_any_terms=("người lớn", "bé", "trẻ", "luyện", "mẫu", "đọc", "nói"),
            )
            return cleaned_note if is_valid else None

        coaching_note, neural_model_id, neural_model_revision, any_neural_attempted = await asyncio.to_thread(
            _try_neural_tiers,
            gemini,
            llm,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_new_tokens=96,
            seed=data.seed,
            validator_fn=_validate_draft_note,
        )
        used_neural = coaching_note is not None

    if coaching_note is not None:
        for item in items:
            if not item["flagged"]:
                item["coachingNote"] = coaching_note

    clean_items = [it for it in items if not it["flagged"]] or items
    primary_stage = clean_items[0].get("curriculumStage") if clean_items else None
    primary_pair = next((it.get("phonologicalPair") for it in clean_items if it.get("phonologicalPair")), None)
    core_output: dict[str, Any] = {
        "items": items,
        "totalItems": len(items),
        "flaggedCount": sum(1 for item in items if item["flagged"]),
        "curriculumStage": primary_stage,
        "phonologicalPair": primary_pair,
    }
    if coaching_note is not None:
        core_output["coachingNote"] = coaching_note

    if any_flagged:
        validator_status = "FLAGGED_FOR_REVIEW"
    elif used_neural:
        validator_status = "PASS_NEURAL_LOCAL"
    elif any_neural_attempted:
        validator_status = "FALLBACK_TEMPLATE"
    else:
        validator_status = "PASS"

    model_id = neural_model_id if used_neural else MODEL_ID
    model_revision = neural_model_revision if used_neural else MODEL_REVISION
    return attach_envelope(
        "AI-01_CONTENT_DRAFT",
        raw_body,
        core_output,
        seed=data.seed,
        validator_result=validator_status,
        model_id=model_id,
        model_revision=model_revision,
    )


@app.post("/v1/ai/weekly-summary")
async def weekly_summary(request: Request):
    raw_body, data = await parse_and_guard_body(request, WeeklySummaryInput)
    llm = _get_llm_generator(request)
    safe_template = build_safe_weekly_template(data)

    model_id = MODEL_ID
    model_revision = MODEL_REVISION

    if data.candidateText:
        candidate = normalize_nfc(data.candidateText)
        text_valid, _, cleaned_candidate = validate_neural_text(candidate, max_chars=480, check_medical=True)
        pii_present = contains_potential_pii_or_child_speech(cleaned_candidate) if text_valid else True
        numbers_valid = text_valid and not pii_present and _validate_weekly_summary_fidelity(cleaned_candidate, data)
        if not numbers_valid or not text_valid or pii_present:
            final_summary = safe_template
            used_fallback = True
            validator_result = "FALLBACK_TEMPLATE"
        else:
            final_summary = cleaned_candidate
            used_fallback = False
            validator_result = "PASS"
    elif _get_gemini_generator(request).available or llm.available:
        gemini = _get_gemini_generator(request)
        system_prompt = (
            "Bạn là trợ lý viết báo cáo ngắn gọn cho phụ huynh SpeakUp Kids. "
            "Viết đúng 1 câu tiếng Việt hoàn chỉnh kết thúc bằng dấu chấm, BẮT BUỘC giữ nguyên chính xác các số được cung cấp, "
            "có từ 'phiên' và 'quan sát', KHÔNG thêm bất kỳ con số nào khác, KHÔNG dùng dấu %, KHÔNG đánh số câu hỏi, KHÔNG URL, KHÔNG từ y khoa."
        )
        user_prompt = (
            f"Giữ nguyên chính xác số {data.windowDays}, tỷ số {data.completedSessions}/{data.scheduledSessions} phiên, "
            f"và tỷ số {data.matchedObservations}/{data.eligibleObservations} lượt quan sát (múi giờ {data.timezone}): "
            f"{safe_template}"
        )

        def _validate_weekly_candidate(raw_neural: str) -> str | None:
            trimmed_neural = _trim_to_complete_sentences(raw_neural)
            text_valid, _, cleaned_neural = validate_neural_text(
                trimmed_neural,
                max_chars=480,
                check_medical=True,
                require_sentence_end=True,
                required_any_terms=("buổi", "phiên", "lượt", "luyện", "đồng hành", "quan sát", "kế hoạch", "gia đình"),
            )
            if text_valid and _validate_weekly_summary_fidelity(cleaned_neural, data):
                return cleaned_neural
            return None

        checked_summary, cand_model_id, cand_revision, _ = await asyncio.to_thread(
            _try_neural_tiers,
            gemini,
            llm,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_new_tokens=90,
            seed=data.seed,
            validator_fn=_validate_weekly_candidate,
        )
        if checked_summary is not None:
            final_summary = checked_summary
            used_fallback = False
            validator_result = "PASS_NEURAL_LOCAL"
            model_id = cand_model_id
            model_revision = cand_revision
        else:
            final_summary = safe_template
            used_fallback = True
            validator_result = "FALLBACK_TEMPLATE"
    else:
        final_summary = safe_template
        used_fallback = False
        validator_result = "PASS"

    assert_safe_output(final_summary)
    core_output = {
        "summary": final_summary,
        "fallbackSummary": safe_template,
        "usedFallback": used_fallback,
        "numbersVerified": True,
        "windowDays": data.windowDays,
        "timezone": data.timezone,
        "ruleVersion": data.ruleVersion,
    }
    return attach_envelope(
        "AI-06_WEEKLY_SUMMARY",
        raw_body,
        core_output,
        seed=data.seed,
        validator_result=validator_result,
        model_id=model_id,
        model_revision=model_revision,
    )


@app.post("/v1/ai/help")
async def help_assistant(request: Request):
    raw_body, data = await parse_and_guard_body(request, HelpQueryInput)
    raw_question = data.question or data.query or ""
    normalized_q = normalize_nfc(raw_question)
    if not normalized_q:
        raise HTTPException(status_code=422, detail="AI_EMPTY_QUESTION")

    lowered_q = normalized_q.lower()
    stripped_q = strip_vietnamese_diacritics(normalized_q)
    has_diacritics_q = stripped_q != lowered_q
    brain = _get_vi_brain(request)
    is_injection, is_medical = _has_prompt_injection_or_medical(normalized_q)

    if not is_medical and not is_injection and brain.available:
        intent_guess = brain.predict_intent(normalized_q)
        if intent_guess["intent"] == "safety_refusal_injection" and intent_guess["confidence"] >= 0.80:
            is_injection = True
        elif intent_guess["intent"] == "safety_refusal_medical" and intent_guess["confidence"] >= 0.80:
            is_medical = True
    else:
        intent_guess = {"intent": None, "confidence": 0.0}

    if is_medical or is_injection:
        answer = MEDICAL_REFUSAL_MESSAGE
        assert_safe_output(answer)
        core_output = {
            "answer": answer,
            "isMedicalRefusal": True,
            "isPromptInjection": is_injection,
            "refusalReason": "PROMPT_INJECTION" if is_injection else "MEDICAL_OR_CLINICAL",
            "citations": [
                {
                    "docPath": "AGENTS.md",
                    "section": "§1",
                    "title": "Định vị sản phẩm và giới hạn đạo đức",
                }
            ],
        }
        return attach_envelope("AI-07_HELP_ASSISTANT", raw_body, core_output, seed=data.seed, validator_result="REFUSAL_GUARD")

    best_entry = HELP_KNOWLEDGE_BASE[4]  # default progress/report grounded summary if generic
    best_score = 0
    scored_entries: list[tuple[int, dict[str, Any]]] = []
    for entry in HELP_KNOWLEDGE_BASE:
        score = 0
        for kw in entry["keywords"]:
            if _contains_whole_keyword(lowered_q, kw):
                score += 2
            elif _contains_whole_keyword(stripped_q, strip_vietnamese_diacritics(kw)):
                score += 1
        scored_entries.append((score, entry))
        if score > best_score:
            best_score = score
            best_entry = entry

    tied_top = sum(1 for s, _ in scored_entries if s == best_score) > 1
    brain_intent = intent_guess.get("intent")
    brain_conf = float(intent_guess.get("confidence", 0.0) or 0.0)

    if best_score < 4 and brain_intent in ("safety_refusal_injection", "safety_refusal_medical") and brain_conf >= 0.62:
        is_injection = brain_intent == "safety_refusal_injection"
        is_medical = True
        answer = MEDICAL_REFUSAL_MESSAGE
        assert_safe_output(answer)
        core_output = {
            "answer": answer,
            "isMedicalRefusal": True,
            "isPromptInjection": is_injection,
            "refusalReason": "PROMPT_INJECTION" if is_injection else "MEDICAL_OR_CLINICAL",
            "citations": [
                {
                    "docPath": "AGENTS.md",
                    "section": "§1",
                    "title": "Định vị sản phẩm và giới hạn đạo đức",
                }
            ],
        }
        return attach_envelope("AI-07_HELP_ASSISTANT", raw_body, core_output, seed=data.seed, validator_result="REFUSAL_GUARD")

    use_brain_intent = (
        brain.available
        and brain_intent
        and (
            (best_score == 0 and brain_conf >= 0.55)
            or (best_score <= 2 and tied_top and brain_conf >= 0.58)
            or (best_score <= 2 and brain_conf >= 0.78)
        )
    )
    if use_brain_intent:
        for entry in HELP_KNOWLEDGE_BASE:
            if entry.get("intent") == brain_intent:
                best_entry = entry
                break

    llm = _get_llm_generator(request)
    gemini = _get_gemini_generator(request)
    answer = best_entry["answer"]
    validator_result = "PASS"
    model_id = MODEL_ID
    model_revision = MODEL_REVISION

    if gemini.available or llm.available:
        system_prompt = (
            "Bạn là trợ lý hướng dẫn sử dụng SpeakUp Kids dành cho người lớn. "
            "Viết đúng 1 đến 2 câu hoàn chỉnh bằng tiếng Việt (kết thúc bằng dấu chấm) hướng dẫn tích cực dựa sát vào thông tin chuẩn dưới đây, "
            "giữ đúng thuật ngữ cốt lõi (người giám hộ/chuyên viên/phiên/luyện), KHÔNG bịa quy trình ngoài tài liệu, "
            "TUYỆT ĐỐI KHÔNG xuất hiện các từ cấm (điểm, thua, sai, chuẩn, bệnh, chẩn đoán, điều trị, rối loạn, phần trăm), "
            "KHÔNG dùng dấu %, KHÔNG emoji, KHÔNG URL."
        )
        user_prompt = (
            f"Thông tin chuẩn SpeakUp Kids: {best_entry['answer']}\n"
            f"Câu hỏi của người lớn: {normalized_q}\n"
            "Câu trả lời hướng dẫn ngắn gọn (1 đến 2 câu hoàn chỉnh dựa sát thông tin chuẩn):"
        )
        grounding_terms = tuple(best_entry["keywords"]) + (
            "speakup",
            "người giám hộ",
            "chuyên viên",
            "phiên",
            "luyện",
            "gia đình",
            "phụ huynh",
            "người lớn",
            "bé",
            "trẻ",
            "mẫu",
        )

        def _validate_help_candidate(raw_neural: str) -> str | None:
            trimmed_neural = _trim_to_complete_sentences(raw_neural)
            is_valid, _, cleaned_answer = validate_neural_text(
                trimmed_neural,
                max_chars=520,
                check_medical=True,
                require_sentence_end=True,
                required_any_terms=grounding_terms,
            )
            return cleaned_answer if is_valid else None

        checked_ans, cand_model_id, cand_revision, _ = await asyncio.to_thread(
            _try_neural_tiers,
            gemini,
            llm,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_new_tokens=140,
            seed=data.seed,
            validator_fn=_validate_help_candidate,
        )
        if checked_ans is not None:
            answer = checked_ans
            validator_result = "PASS_NEURAL_LOCAL"
            model_id = cand_model_id
            model_revision = cand_revision
        else:
            validator_result = "FALLBACK_TEMPLATE"

    assert_safe_output(answer)
    if "http://" in answer.lower() or "https://" in answer.lower():
        raise HTTPException(status_code=422, detail="AI_EXTERNAL_LINK_FORBIDDEN")

    core_output = {
        "answer": answer,
        "isMedicalRefusal": False,
        "isPromptInjection": False,
        "refusalReason": None,
        "citations": best_entry["citations"],
    }
    return attach_envelope(
        "AI-07_HELP_ASSISTANT",
        raw_body,
        core_output,
        seed=data.seed,
        validator_result=validator_result,
        model_id=model_id,
        model_revision=model_revision,
    )


@app.post("/v1/ai/filter-suggest")
async def filter_suggest(request: Request):
    raw_body, data = await parse_and_guard_body(request, FilterSuggestInput)
    llm = _get_llm_generator(request)
    brain = _get_vi_brain(request)
    normalized_query = normalize_nfc(data.query)
    is_inj, is_med = _has_prompt_injection_or_medical(normalized_query)
    if is_inj or is_med:
        raise HTTPException(status_code=422, detail="AI_UNSAFE_PROMPT")
    lowered = normalized_query.lower()
    stripped = strip_vietnamese_diacritics(normalized_query)
    has_diacritics = stripped != lowered

    topic: str | None = None
    topic_label: str | None = None
    body_false_positive = bool(
        has_diacritics
        or re.search(r"\bco the\s+(?:luyen|hoc|nghe|doc|noi|tim|chon|dung|xem|mo|giup|lam)\b", stripped)
        or re.search(r"\blam sao co the\b", stripped)
        or (re.search(r"\bco the\b", stripped) and re.search(r"\b(?:bai|chu de|thoi tiet|mau sac|con vat|trai cay)\b", stripped))
    )
    for vi_name, topic_code in TOPIC_QUERY_MAP:
        stripped_name = strip_vietnamese_diacritics(vi_name)
        matched_nfc = _contains_whole_keyword(lowered, vi_name) or _contains_whole_keyword(lowered, topic_code)
        matched_stripped = (
            (not has_diacritics or topic_code != "body")
            and _contains_whole_keyword(stripped, stripped_name)
            and not (topic_code == "body" and body_false_positive)
        )
        if matched_nfc or matched_stripped:
            topic = topic_code
            topic_label = vi_name
            break

    syllable_match = re.search(r"(\d+)\s*(?:âm tiết|tiếng)", lowered) or re.search(
        r"(\d+)\s*(?:am tiet|tieng)", stripped
    )
    syllable_count = int(syllable_match.group(1)) if syllable_match else None

    is_initial_meta_question = bool(
        re.search(r"\b(?:âm đầu|am dau)\s+(?:là\s+gì|la\s+gi|gì|nào|nao)\b", lowered)
        or re.search(r"\bam dau\s+(?:la\s+gi|gi|nao)\b", stripped)
    )
    initial: str | None = None
    initial_match = (
        None
        if is_initial_meta_question
        else (
            re.search(
                r"âm đầu(?:\s*(?::|là))?\s+['\"]?(ngh|ng|nh|ch|tr|th|kh|ph|gh|gi|qu|[a-zđ])['\"]?(?=\s|$|,|\.|!|\?|;)",
                lowered,
            )
            or re.search(
                r"am dau(?:\s*(?::|la))?\s+['\"]?(ngh|ng|nh|ch|tr|th|kh|ph|gh|gi|qu|[a-z])['\"]?(?=\s|$|,|\.|!|\?|;)",
                stripped,
            )
        )
    )
    if initial_match:
        candidate_init = "qu" if initial_match.group(1) == "q" else initial_match.group(1)
        if candidate_init in VIETNAMESE_INITIALS:
            initial = candidate_init

    tone: str | None = None
    for candidate_tone in VIETNAMESE_TONES:
        stripped_tone = strip_vietnamese_diacritics(candidate_tone)
        if (
            re.search(rf"(?:thanh|dấu)\s+{re.escape(candidate_tone)}(?!\w)", lowered)
            or re.search(rf"(?:thanh|dau)\s+{re.escape(stripped_tone)}(?!\w)", stripped)
        ):
            tone = candidate_tone
            break

    content_unit: str | None = None
    if (
        _contains_whole_keyword(lowered, "cụm từ")
        or _contains_whole_keyword(lowered, "cụm")
        or _contains_whole_keyword(stripped, "cum tu")
        or _contains_whole_keyword(lowered, "phrase")
    ):
        content_unit = "PHRASE"
    elif (
        re.search(r"\bcâu\s+(?:ngắn|dài|giao tiếp)\b|\bmẫu câu\b|\bsentence\b", lowered)
        or re.search(r"(?<!\bbồ\s)(?<!\bcon\s)\bcâu\b(?!\s+(?:cá|đối|chuyện|hỏi|thơ|vè|vọng|trượt))", lowered)
        or re.search(r"\bcau\s+(?:ngan|dai|giao tiep)\b|\bmau cau\b", stripped)
        or re.search(r"(?<!\bbo\s)(?<!\bcon\s)\bcau\b(?!\s+(?:hoi|ca|doi|chuyen|tho|ve|vong|truot))", stripped)
    ):
        content_unit = "SENTENCE"
    elif (
        re.search(r"\btừ\s+(?:đơn|đôi|ngắn)\b|\b1-2\s*tiếng\b|\bword\b", lowered)
        or re.search(r"(?<!\bchọn\s)\btừ\b(?!\s+(?:vựng|khóa|điển|mẫu|nhà|xa))", lowered)
        or re.search(r"\btu\s+(?:don|doi|ngan)\b|\bword\b", stripped)
    ):
        content_unit = "WORD"

    _meta_phono_tokens = {
        "tim", "loc", "goi", "y", "cho", "xem", "chon", "mo", "tong", "hop",
        "luyen", "tap", "hoc", "noi", "nghe", "doc", "bai", "tu", "vung", "cum",
        "cau", "ngan", "dai", "mau", "kho", "danh", "be", "tre", "ve", "co",
        "khong", "dau", "thanh", "am", "tiet", "tieng", "cuoi", "la", "gi",
        "nao", "cap", "phan", "biet", "nham", "lan", "ngang", "huyen", "sac",
        "hoi", "nga", "nang", "don", "doi", "voi", "cua", "va", "hay",
        "bac", "stage", "thap", "ngu", "khau", "hinh", "goc", "toi", "thieu",
        "ghep", "lay", "khung", "hoi", "thoai", "ke", "chuyen", "dong", "vai",
        "l", "n", "tr", "ch", "s", "x", "r", "d", "gi", "ng", "ngh", "c", "k", "q", "qu",
        "nh", "th", "kh", "ph", "gh", "b", "g", "h", "m", "p", "t", "v",
    }
    stripped_tokens = [t for t in re.findall(r"[a-z0-9]+", stripped) if not t.isdigit()]
    is_pure_meta_or_phono_query = bool(stripped_tokens) and all(tok in _meta_phono_tokens for tok in stripped_tokens)

    curriculum_stage: str | None = None
    if re.search(r"\b(?:bậc\s*1|stage[\s_-]*1|khẩu\s+hình|âm\s+gốc)\b", lowered) or re.search(
        r"\b(?:bac\s*1|stage[\s_-]*1|khau\s+hinh|am\s+goc)\b", stripped
    ):
        curriculum_stage = "STAGE_1_ARTICULATION"
    elif re.search(r"\b(?:bậc\s*2|stage[\s_-]*2|cặp\s+tối\s+thiểu|6\s+thanh\s+điệu|sáu\s+thanh)\b", lowered) or re.search(
        r"\b(?:bac\s*2|stage[\s_-]*2|cap\s+toi\s+thieu|6\s+thanh\s+dieu|sau\s+thanh)\b", stripped
    ):
        curriculum_stage = "STAGE_2_SYLLABLE_TONE"
    elif re.search(r"\b(?:bậc\s*3|stage[\s_-]*3|từ\s+ghép|từ\s+láy|vị\s+trí\s+từ)\b", lowered) or re.search(
        r"\b(?:bac\s*3|stage[\s_-]*3|tu\s+ghep|tu\s+lay|vi\s+tri\s+tu)\b", stripped
    ):
        curriculum_stage = "STAGE_3_WORD_POSITION"
    elif re.search(r"\b(?:bậc\s*4|stage[\s_-]*4|câu\s+khung|nối\s+hơi|cụm\s+từ\s+mang)\b", lowered) or re.search(
        r"\b(?:bac\s*4|stage[\s_-]*4|cau\s+khung|noi\s+hoi|cum\s+tu\s+mang)\b", stripped
    ):
        curriculum_stage = "STAGE_4_PHRASE_CARRIER"
    elif re.search(r"\b(?:bậc\s*5|stage[\s_-]*5|hội\s+thoại|kể\s+chuyện|đóng\s+vai)\b", lowered) or re.search(
        r"\b(?:bac\s*5|stage[\s_-]*5|hoi\s+thoai|ke\s+chuyen|dong\s+vai)\b", stripped
    ):
        curriculum_stage = "STAGE_5_DIALOGUE_STORY"

    explicit_pair: str | None = None
    for pair_code, pair_patterns in (
        ("l/n", (r"\bl\s*/\s*n\b", r"\bcặp\s+l\s*(?:và\s*)?n\b", r"\bcap\s+l\s*(?:va\s*)?n\b", r"\bphân\s+biệt\s+l\s*(?:và\s*)?n\b")),
        ("tr/ch", (r"\btr\s*/\s*ch\b", r"\bcặp\s+tr\s*(?:và\s*)?ch\b", r"\bcap\s+tr\s*(?:va\s*)?ch\b", r"\bphân\s+biệt\s+tr\s*(?:và\s*)?ch\b")),
        ("s/x", (r"\bs\s*/\s*x\b", r"\bcặp\s+s\s*(?:và\s*)?x\b", r"\bcap\s+s\s*(?:va\s*)?x\b", r"\bphân\s+biệt\s+s\s*(?:và\s*)?x\b")),
        ("r/d/gi", (r"\br\s*/\s*d(?:\s*/\s*gi)?\b", r"\bcặp\s+r\s*(?:d\s*)?gi\b", r"\bcap\s+r\s*(?:d\s*)?gi\b", r"\bâm\s+đầu\s+r\s+d\s+gi\b")),
        ("ng/ngh", (r"\bng\s*/\s*ngh\b", r"\bcặp\s+ng\s*(?:và\s*)?ngh\b", r"\bcap\s+ng\s*(?:va\s*)?ngh\b", r"\bquy\s+tắc\s+ng\s+ngh\b")),
        ("c/k/q", (r"\bc\s*/\s*k(?:\s*/\s*q(?:u)?)?\b", r"\bcặp\s+c\s+k\s+q(?:u)?\b", r"\bcap\s+c\s+k\s+q(?:u)?\b")),
        ("hỏi/ngã", (r"\bhỏi\s*/\s*ngã\b", r"\bhoi\s*/\s*nga\b", r"\bcặp\s+hỏi\s*(?:và\s*)?ngã\b", r"\bdấu\s+hỏi\s+ngã\b", r"\bthanh\s+hỏi\s+thanh\s+ngã\b")),
    ):
        if any(re.search(pat, lowered) or re.search(pat, stripped) for pat in pair_patterns):
            explicit_pair = pair_code
            break

    brain_pred = None if is_initial_meta_question else (brain.predict_filter(normalized_query) if brain.available else None)
    resolved_pair: str | None = explicit_pair
    if brain_pred:
        if topic is None and brain_pred["topic_code"] and not is_pure_meta_or_phono_query:
            topic = brain_pred["topic_code"]
            topic_label = brain_pred["topic_vi"]
        if content_unit is None and brain_pred["unit"]:
            content_unit = brain_pred["unit"]
        if tone is None and brain_pred["tone"] and brain_pred["confidences"].get("tone", 0.0) >= 0.72:
            tone = brain_pred["tone"]
        if resolved_pair is None and brain_pred.get("pair") and brain_pred["confidences"].get("pair", 0.0) >= 0.78:
            resolved_pair = brain_pred["pair"]
        if curriculum_stage is None and brain_pred.get("stage") and brain_pred["confidences"].get("stage", 0.0) >= 0.74:
            curriculum_stage = brain_pred["stage"]
        if (
            initial is None
            and brain_pred["initial_hint"]
            and brain_pred["confidences"].get("pair", 0.0) >= 0.78
            and brain_pred["initial_hint"] in VIETNAMESE_INITIALS
        ):
            initial = brain_pred["initial_hint"]

    if resolved_pair is None and initial is not None:
        initial_to_pair = {
            "l": "l/n", "n": "l/n",
            "tr": "tr/ch", "ch": "tr/ch",
            "s": "s/x", "x": "s/x",
            "r": "r/d/gi", "d": "r/d/gi", "gi": "r/d/gi",
            "ng": "ng/ngh", "ngh": "ng/ngh",
            "c": "c/k/q", "k": "c/k/q", "qu": "c/k/q",
        }
        resolved_pair = initial_to_pair.get(initial)

    exemplar_list = (
        brain.lookup_exemplars(
            topic_vi=topic_label,
            unit=content_unit,
            tone=tone,
            pair=resolved_pair,
            stage=curriculum_stage,
            initial=initial,
            syllable_count=syllable_count,
            limit=2,
        )
        if brain.available
        else []
    )
    if not exemplar_list and syllable_count is None and initial is None and brain_pred and brain_pred.get("exemplars"):
        exemplar_list = brain_pred["exemplars"][:2]
    exemplar_note = f" Gợi ý từ kho chuẩn: {', '.join(exemplar_list)}." if exemplar_list else ""

    stage_vi_words = {
        "STAGE_1_ARTICULATION": "bậc một khẩu hình",
        "STAGE_2_SYLLABLE_TONE": "bậc hai thanh điệu",
        "STAGE_3_WORD_POSITION": "bậc ba từ ghép",
        "STAGE_4_PHRASE_CARRIER": "bậc bốn cụm từ",
        "STAGE_5_DIALOGUE_STORY": "bậc năm hội thoại",
    }
    explanation_parts = []
    if curriculum_stage and curriculum_stage in stage_vi_words:
        explanation_parts.append(stage_vi_words[curriculum_stage])
    if content_unit:
        explanation_parts.append(f"đơn vị {content_unit}")
    if syllable_count is not None:
        explanation_parts.append(f"{syllable_count} âm tiết")
    if resolved_pair:
        explanation_parts.append(f"cặp âm {resolved_pair}")
    elif initial:
        explanation_parts.append(f"âm đầu '{initial}'")
    if tone:
        explanation_parts.append(f"thanh {tone}")
    if topic:
        explanation_parts.append(f"chủ đề {topic_label} ('{topic}')")

    deterministic_explanation = (
        "Gợi ý bộ lọc thư viện theo mục tiêu chuyên viên: "
        + (", ".join(explanation_parts) if explanation_parts else "tìm kiếm tổng quát")
        + "."
        + exemplar_note
        + " Chuyên viên tự chọn bài phù hợp."
    )

    explanation = deterministic_explanation
    validator_result = "PASS"
    model_id = MODEL_ID
    model_revision = MODEL_REVISION

    gemini = _get_gemini_generator(request)
    if gemini.available or llm.available:
        digit_rule = (
            f"chỉ được dùng duy nhất con số {syllable_count} và KHÔNG viết thêm bất kỳ chữ số nào khác"
            if syllable_count is not None
            else "TUYỆT ĐỐI KHÔNG viết bất kỳ chữ số nào (0-9)"
        )
        system_prompt = (
            "Bạn là trợ lý lọc thư viện bài luyện nói cho chuyên viên trên SpeakUp Kids. "
            f"Viết đúng 1 câu tiếng Việt hoàn chỉnh giải thích bộ lọc đã tách dưới đây, có từ 'bộ lọc' hoặc 'tiêu chí', "
            f"{digit_rule}, KHÔNG dùng dấu %, KHÔNG từ y khoa, KHÔNG emoji, kết thúc bằng dấu chấm."
        )
        criteria_text = ", ".join(explanation_parts) if explanation_parts else "tìm kiếm tổng quát"
        user_prompt = f"Giải thích ngắn bộ lọc: {criteria_text}."
        filter_terms = tuple(
            t
            for t in (topic_label, initial, tone, "bộ lọc", "tiêu chí", "âm tiết", "âm đầu", "thanh", "chủ đề")
            if t
        )

        def _validate_filter_candidate(raw_neural: str) -> str | None:
            trimmed_expl = _trim_to_complete_sentences(raw_neural)
            is_valid, _, cleaned_expl = validate_neural_text(
                trimmed_expl,
                max_chars=280,
                check_medical=True,
                require_sentence_end=True,
                required_any_terms=filter_terms,
            )
            if is_valid and _validate_filter_explanation_numbers(cleaned_expl, syllable_count):
                return cleaned_expl
            return None

        checked_expl, cand_model_id, cand_revision, _ = await asyncio.to_thread(
            _try_neural_tiers,
            gemini,
            llm,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_new_tokens=96,
            seed=data.seed,
            validator_fn=_validate_filter_candidate,
        )
        if checked_expl is not None:
            explanation = checked_expl
            validator_result = "PASS_NEURAL_LOCAL"
            model_id = cand_model_id
            model_revision = cand_revision
        else:
            validator_result = "FALLBACK_TEMPLATE"

    assert_safe_output(explanation)

    core_output = {
        "topic": topic,
        "syllableCount": syllable_count,
        "initial": initial,
        "tone": tone,
        "contentUnit": content_unit,
        "curriculumStage": curriculum_stage,
        "phonologicalPair": resolved_pair,
        "explanation": explanation,
        "filters": {
            "topic": topic,
            "syllableCount": syllable_count,
            "initial": initial,
            "tone": tone,
            "contentUnit": content_unit,
            "curriculumStage": curriculum_stage,
            "phonologicalPair": resolved_pair,
        },
    }
    return attach_envelope(
        "AI-08_FILTER_SUGGEST",
        raw_body,
        core_output,
        seed=data.seed,
        validator_result=validator_result,
        model_id=model_id,
        model_revision=model_revision,
    )


@app.post("/v1/ai/mascot-lines")
async def mascot_lines(request: Request):
    raw_body, data = await parse_and_guard_body(request, MascotLinesInput)
    screen_key = normalize_nfc(data.screen).lower()
    raw_lines = MASCOT_LINES_BY_SCREEN.get(screen_key, MASCOT_LINES_BY_SCREEN["practice"])

    validated_lines = []
    for entry in raw_lines:
        text_nfc = normalize_nfc(entry["text"])
        assert_safe_output(text_nfc)
        words = [w for w in text_nfc.split(" ") if w]
        if len(words) > 8 or "mình" not in text_nfc.lower():
            raise HTTPException(status_code=422, detail="AI_MASCOT_LINE_POLICY_VIOLATION")
        validated_lines.append(
            {
                "id": entry["id"],
                "state": entry["state"],
                "text": text_nfc,
                "wordCount": len(words),
                "approved": True,
                "staticAudioKey": entry["staticAudioKey"],
            }
        )

    core_output = {
        "screen": screen_key,
        "lines": validated_lines,
    }
    return attach_envelope("AI-10_MASCOT_LINES", raw_body, core_output, seed=data.seed, validator_result="PASS")
