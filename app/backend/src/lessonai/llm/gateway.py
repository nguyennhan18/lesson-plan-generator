"""
Mô-đun LLM Gateway Đa Nhà Cung Cấp & Tự Động Chuyển Mạch Dự Phòng (Auto-Fallback)

Kiến trúc & Tối ưu hóa:
- Đảm bảo tính sẵn sàng cao (High Availability), triệt tiêu điểm nghẽn đơn lẻ (Zero SPOF).
- Hỗ trợ đa nhà cung cấp: Google Gemini, Groq Cloud LPU.
- Model cố định theo nhà cung cấp (không dò động): Google `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, riêng bước dựng bài dùng `gemini-4-hydrogen` trước; Groq `openai/gpt-oss-120b`.
- Tương thích Pydantic V2 BaseModel, tự động làm sạch Markdown và sửa lỗi escape LaTeX.
"""

import os
import re
import json
import logging
import time
from typing import Type, TypeVar, Optional, List, Dict, Any
from pydantic import BaseModel
from dotenv import load_dotenv
from pathlib import Path

from lessonai.core.config import BACKEND_DIR
from lessonai.llm import tracing
from lessonai.core.provider_catalog import KEY_ENV
from lessonai.llm.adapters.gemini import call_gemini, to_gemini_response_schema  # noqa: F401  Re-exported for compat.
from lessonai.llm.text_cleanup import fix_latex_backslashes, strip_markdown_json_fence  # noqa: F401  Re-exported for compat.

# Nạp OpenAI Client cho Groq
try:
    from openai import OpenAI
except ImportError:
    OpenAI = None

# Nạp Google GenAI Client chính thức
try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:
    genai = None
    genai_types = None

T = TypeVar("T", bound=BaseModel)

logger = logging.getLogger("lessonai.llm")

# Model cố định theo nhà cung cấp cho các tác vụ không có tuyến riêng bên dưới. Groq chỉ 1 model duy nhất.
# Đo thật 2026-12-23 trên free-tier bằng bước Dàn ý: gemini-3.1-flash-lite 5/5 lượt (2-3 giây),
# gemini-3.5-flash-lite 4/5 (3-5 giây); gemini-3.8-flash hết hạn 44 giây, gemini-4-hydrogen 0/2 (503).
# Không đưa hydrogen vào đây: 20 lượt/ngày của nó dành cho bước dựng.
_FIXED_GOOGLE_MODELS: List[str] = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]
_FIXED_GROQ_MODELS: List[str] = ["openai/gpt-oss-120b"]
# Hai bước Gemini của luồng bài giảng (ADR 0014), mỗi bước một model chính và một model dự phòng.
# Đo thật 2026-11-29 trên free-tier: gemini-4-hydrogen chỉ có 20 lượt/ngày, hay trả 503 "high demand"
# và dựng cả Bộ slide có lúc quá 45 giây; gemini-3.1-flash-lite (không suy luận) 4/4 lượt thành công;
# gemini-3.8-flash 0/12. Vì vậy hydrogen dành cho bước dựng (ảnh hưởng chất lượng nhiều nhất), bước làm
# giàu chạy flash-lite trước. Hai bước dùng hai model khác nhau đúng luật của ADR 0010; chỉ khi một bước
# rơi xuống tuyến dự phòng thì hai bước mới có thể trùng model.
GEMINI_DEEPEN_MODEL = "gemini-3.1-flash-lite"
GEMINI_DEEPEN_FALLBACK_MODEL = "gemini-4-hydrogen"
GEMINI_BUILD_MODEL = "gemini-4-hydrogen"
GEMINI_BUILD_FALLBACK_MODEL = "gemini-3.1-flash-lite"
_GEMINI_STEP_ROUTES: Dict[str, tuple[str, str]] = {
    "content_deepen": (GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL),
    "content_build": (GEMINI_BUILD_MODEL, GEMINI_BUILD_FALLBACK_MODEL),
}
# Hai bước của luồng tự học (Dàn ý tự học, Cảnh) có task riêng: Groq trước, vì `openai/gpt-oss-120b` là model miễn phí
# duy nhất đã trả Cảnh hợp lệ (đo 2026-12-03, 2,6–5,4 s mỗi lượt); rồi gemini-3.1-flash-lite làm dự phòng: không suy
# luận nên nhanh, và không tiêu hạn mức 20 lượt/ngày của gemini-4-hydrogen mà bước dựng của Bàn làm việc cần.
# `text_routes` của Tự học giữ đúng hai tuyến đầu và ghim từng lượt vào một tuyến (`pin_strict`).
SELF_STUDY_TASKS = ("self_study_outline", "self_study_scenes")
SELF_STUDY_GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite"
# Model Gemini có suy luận trả lời thành công sau tới ~37 giây trong cùng phép đo; giới hạn 20 giây cũ tự
# hủy cả lượt đang trả lời. Thời hạn tổng đủ cho một lần thử lại hoặc một tuyến dự phòng sau lượt chậm.
GEMINI_CALL_TIMEOUT_SEC = 45
GENERATION_DEADLINE_SEC = 90
# Tuyến còn tuyến dự phòng phía sau phải chừa lại chừng này giây cho tuyến đó. flash-lite dựng Bộ slide hay Kế hoạch
# bài dạy trong 3,5–4,6 giây (đo 2027-01-02). Trước đây hai lượt hydrogen hết giờ (45 + 4 + 41 giây) ăn hết 90 giây,
# nên chế độ Tự động báo lỗi mà model dự phòng chưa hề được gọi.
FALLBACK_RESERVE_SEC = 30

# Hết hạn mức theo NGÀY (429 với quotaId "...PerDay...") khác hẳn quá tốc độ theo phút: thử lại sau vài
# giây chắc chắn hỏng tiếp. Model đó bị bỏ qua tới lúc Google báo mở lại (retryDelay), không biết thì 1 giờ.
_DAILY_QUOTA_MARKERS = ("perday", "per day")
_RETRY_DELAY_PATTERN = re.compile(r"retrydelay['\"]?\s*:\s*['\"]?(\d+(?:\.\d+)?)s")
DAILY_QUOTA_DEFAULT_COOLDOWN_SEC = 3600


def daily_quota_retry_after(error_text: str) -> Optional[float]:
    """Số giây tới lúc hạn mức ngày mở lại nếu lỗi là 429 hết hạn mức NGÀY; None nếu là lỗi khác."""
    lower = error_text.lower()
    if not any(term in lower for term in ("429", "resource_exhausted")):
        return None
    if not any(marker in lower for marker in _DAILY_QUOTA_MARKERS):
        return None
    match = _RETRY_DELAY_PATTERN.search(lower)
    return float(match.group(1)) if match else float(DAILY_QUOTA_DEFAULT_COOLDOWN_SEC)


def describe_llm_error(error: BaseException) -> str:
    """Tên lỗi kèm mã HTTP cho log, ví dụ 'ServerError 503 UNAVAILABLE' hay 'RateLimitError 429'.

    google-genai để mã ở `.code` (số) và `.status` (chữ); openai/Groq để ở `.status_code`.
    Lỗi không mang mã HTTP (hết giờ chờ, lỗi mạng, JSON hỏng) chỉ còn tên lỗi.
    """
    parts = [type(error).__name__]
    code = getattr(error, "status_code", None)
    if not isinstance(code, int):
        code = getattr(error, "code", None)
    if isinstance(code, int):
        parts.append(str(code))
    status = getattr(error, "status", None)
    if isinstance(status, str) and status:
        parts.append(status)
    if daily_quota_retry_after(str(error)) is not None:
        parts.append("(hết hạn mức ngày)")
    return " ".join(parts)


class DailyQuotaExhaustedError(RuntimeError):
    """Mọi model của tác vụ đều đã hết hạn mức ngày; retry_after_sec là số giây tới lúc model sớm nhất mở lại."""

    def __init__(self, message: str, retry_after_sec: float):
        super().__init__(message)
        self.retry_after_sec = retry_after_sec

def _collect_exception_chain(error: BaseException) -> List[BaseException]:
    chain: List[BaseException] = []
    seen: set[int] = set()
    queue: List[Optional[BaseException]] = [error]
    while queue:
        current = queue.pop(0)
        if current is None or id(current) in seen:
            continue
        seen.add(id(current))
        chain.append(current)
        if current.__cause__ is not None:
            queue.append(current.__cause__)
        if current.__context__ is not None:
            queue.append(current.__context__)
    return chain


def classify_generation_error(error: BaseException, target: str) -> Dict[str, str]:
    """
    Phân loại lỗi sinh nội dung theo thứ tự ưu tiên nghiêm ngặt trên toàn chuỗi nhân quả:
    0. `DailyQuotaExhaustedError` (mọi model đều hết hạn mức ngày) -> `generation_quota_exhausted`, kèm giờ mở lại.
    1. Kiểm tra `isinstance(exc, (ValidationError, json.JSONDecodeError))` trên toàn chuỗi trước tiên -> `invalid_ai_output`.
    2. Kiểm tra các điều kiện của `llm_configuration_error` (không có tuyến khả dụng, 401/403/API key, lỗi SDK từ chối schema).
    3. Kiểm tra `ValueError` do lệch hợp đồng dàn ý/slide/block/RAG -> `invalid_ai_output`.
    4. Fallback mặc định về `generation_unavailable`.
    """
    from pydantic import ValidationError

    # Ghi nguyên loại exception, thông điệp và traceback phía server; giáo viên chỉ thấy thông báo tiếng Việt.
    logger.error("Sinh %s thất bại: %s: %s", target, type(error).__name__, error, exc_info=error)

    chain = _collect_exception_chain(error)

    # Bước 0: MỌI model của tác vụ đều hết hạn mức ngày -> nói rõ giờ mở lại thay vì "tạm thời gián đoạn".
    # Chỉ một model hết hạn mức còn model khác quá tải thì vẫn là lỗi tạm thời (Bước 4), thử lại sớm có thể được.
    for exc in chain:
        if isinstance(exc, DailyQuotaExhaustedError):
            from datetime import datetime, timedelta
            reopen = (datetime.now() + timedelta(seconds=exc.retry_after_sec)).strftime("%H:%M")
            return {
                "code": "generation_quota_exhausted",
                "message": f"Đã hết hạn mức AI miễn phí trong ngày khi tạo {target}. Bản soạn được giữ nguyên; hạn mức mở lại vào khoảng {reopen}, hãy thử lại sau giờ đó.",
            }

    # Bước 1: Kiểm tra ValidationError hoặc JSONDecodeError trên toàn chuỗi trước tiên
    for exc in chain:
        # Groq's own JSON check rejected what the model wrote (HTTP 400): the model's malformed output, not an outage.
        if isinstance(exc, json.JSONDecodeError) or "json_validate_failed" in str(exc):
            return {
                "code": "invalid_ai_output",
                "message": f"Đầu ra AI không đúng định dạng JSON khi tạo {target}. Bản soạn được giữ nguyên; cần thử lại hoặc điều chỉnh dàn ý.",
            }
        if isinstance(exc, ValidationError):
            return {
                "code": "invalid_ai_output",
                "message": f"Đầu ra AI không khớp cấu trúc dữ liệu khi tạo {target}. Bản soạn được giữ nguyên; cần thử lại hoặc điều chỉnh dàn ý.",
            }

    # Bước 2: Kiểm tra các dấu hiệu lỗi cấu hình / khóa API / không có tuyến LLM / lỗi SDK từ chối schema
    config_markers = (
        "không tìm thấy tuyến llm khả dụng",
        "additionalproperties is only supported",
        "unsupported schema",
        "api_key_invalid",
        "invalid api key",
        "permission_denied",
        "unauthorized",
    )

    def auth_status(exc):
        # 401/403 as a status, never as digits inside a message (a 429 token count such as "Used 7401" is not a bad key)
        status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
        return status in (401, 403) or re.match(r"\s*(?:error code:\s*)?(401|403)\b", str(exc), re.IGNORECASE) is not None

    for exc in chain:
        msg_lower = str(exc).lower()
        if auth_status(exc) or any(marker in msg_lower for marker in config_markers):
            return {
                "code": "llm_configuration_error",
                "message": f"Lỗi cấu hình hoặc schema kết nối AI khi tạo {target}. Bản soạn được giữ nguyên; hãy kiểm tra khóa API và cấu hình model.",
            }

    # Bước 3: Kiểm tra ValueError sinh ra từ các hàm hậu kiểm hợp đồng dàn ý / slide / block / nguồn RAG
    for exc in chain:
        if isinstance(exc, ValueError):
            return {
                "code": "invalid_ai_output",
                "message": f"Đầu ra AI không đúng định dạng hoặc lệch dàn ý khi tạo {target}. Bản soạn được giữ nguyên; cần thử lại hoặc điều chỉnh dàn ý.",
            }

    # Bước 4: Các lỗi mạng, timeout, 429, 5xx và lỗi runtime còn lại
    return {
        "code": "generation_unavailable",
        "message": f"Không tạo được {target} do dịch vụ AI tạm thời gián đoạn. Bản soạn được giữ nguyên; hãy kiểm tra nhà cung cấp và thử lại.",
    }



class ProviderRoute:
    """
    Đại diện cho một tuyến gọi LLM cụ thể (Provider + Model + Endpoint).
    """
    def __init__(
        self,
        provider_id: str,
        model_name: str,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None
    ):
        self.provider_id = provider_id      # "google", "groq"
        self.model_name = model_name        # Tên model cụ thể
        self.base_url = base_url            # Endpoint OpenAI-compatible nếu dùng
        self.api_key = api_key              # API Key tương ứng

    def __repr__(self) -> str:
        return f"<ProviderRoute [{self.provider_id.upper()}]: {self.model_name}>"


class LLMGateway:
    """
    Bộ định tuyến và quản lý chuyển mạch LLM đa nhà cung cấp có cơ chế Auto-Fallback & Backoff.
    """
    google_client: Any = None
    groq_client: Any = None

    def __init__(self):
        self.gemini_key = os.getenv("GEMINI_API_KEY")
        self.groq_key = os.getenv("GROQ_API_KEY")

        # Lưu lại lịch sử chuyển mạch để phục vụ log và kiểm thử Chaos Testing
        self.transition_history = __import__("collections").deque(maxlen=256)
        # Danh sách đen (Blacklist) chứa các model đã bị ngừng hỗ trợ (404) hoặc không tương thích trong phiên chạy
        self._dead_models: set[str] = set()
        # Model hết hạn mức ngày -> thời điểm (time.monotonic) hạn mức mở lại; bị bỏ qua tới lúc đó
        self._exhausted_until: Dict[str, float] = {}

        # Khởi tạo Google GenAI Client
        self.google_client: Any = None
        if self.gemini_key and genai is not None:
            try:
                self.google_client = genai.Client(api_key=self.gemini_key, http_options={"timeout":20000})
            except Exception as e:
                print(f"[LLM Gateway] Cảnh báo khởi tạo Google GenAI Client: {e}")

        # Khởi tạo Groq OpenAI-compatible Client
        self.groq_client: Any = None
        if self.groq_key and OpenAI is not None:
            try:
                self.groq_client = OpenAI(
                    base_url="https://api.groq.com/openai/v1",
                    api_key=self.groq_key,
                    timeout=20.0, max_retries=0
                )
            except Exception as e:
                print(f"[LLM Gateway] Cảnh báo khởi tạo Groq Client: {e}")

    def refresh_keys(self):
        """Cập nhật lại các API Key từ biến môi trường nếu có sự thay đổi trong lúc chạy."""
        self.gemini_key = os.getenv("GEMINI_API_KEY")
        self.groq_key = os.getenv("GROQ_API_KEY")

        if self.gemini_key and genai is not None and not self.google_client:
            try:
                self.google_client = genai.Client(api_key=self.gemini_key, http_options={"timeout":20000})
            except Exception:
                pass

        if self.groq_key and OpenAI is not None and not self.groq_client:
            try:
                self.groq_client = OpenAI(base_url="https://api.groq.com/openai/v1", api_key=self.groq_key, timeout=20.0, max_retries=0)
            except Exception:
                pass

    def _unavailable(self, key: str) -> bool:
        """Model bị loại trong phiên (404) hoặc đang hết hạn mức ngày."""
        return key in self._dead_models or self._exhausted_until.get(key, 0.0) > time.monotonic()

    def _quota_retry_after(self) -> Optional[float]:
        now = time.monotonic()
        waits = [until - now for until in self._exhausted_until.values() if until > now]
        return min(waits) if waits else None

    # Chỉ các task này có thể có Assignment (ADR 0015 mục 3, thêm hai task tự học khi gộp vào main); các task_type khác (lesson_plan, slide,
    # math_code, ...) luôn dùng bảng cứng bên dưới, không đọc provider_settings.json.
    _ASSIGNABLE_TASKS = ("outline", "content_deepen", "content_build", "chat", *SELF_STUDY_TASKS)
    # Preset có dispatch thật trong generate_structured (nhánh google/groq ở dưới). Một Assignment
    # trỏ tới preset khác (ví dụ "openai") không được coi là route khả dụng — route đó sẽ bị bỏ qua
    # thay vì tạo một ProviderRoute không nhánh nào xử lý được (im lặng không làm gì tới hết deadline).
    _DISPATCHABLE_PRESETS = ("google", "groq")

    def _assigned_routes(self, task_type: str) -> Optional[List["ProviderRoute"]]:
        """`None` = không có Assignment, dùng bảng cứng như cũ. `[]`/list = Assignment đã quyết, dùng đúng nó.

        Khi Assignment tồn tại và bật nhưng không ra được route khả dụng nào (thiếu secret, preset
        chưa có dispatch), trả `[]` để `generate_structured` báo lỗi "không có tuyến" rõ ràng — không
        âm thầm rơi về bảng cứng, vì đó là model giáo viên đã chọn, không phải gợi ý.
        """
        if task_type not in self._ASSIGNABLE_TASKS:
            return None
        from lessonai.core import provider_settings as provider_config_storage

        config = provider_config_storage.read()
        assignment = next(
            (a for a in config["assignments"] if a["task"] == task_type and a.get("enabled", True)), None,
        )
        if assignment is None:
            return None

        connections = {c["id"]: c for c in config["connections"]}
        routes: List[ProviderRoute] = []
        for connection_id, model_name in (
            (assignment["primary_connection_id"], assignment["primary_model"]),
            (assignment.get("fallback_connection_id"), assignment.get("fallback_model")),
        ):
            if not connection_id or not model_name:
                continue
            connection = connections.get(connection_id)
            if connection is None or connection["preset_id"] not in self._DISPATCHABLE_PRESETS:
                continue
            api_key = os.getenv(connection["secret_ref"])
            if not api_key:
                continue
            key_env = KEY_ENV[connection["preset_id"]]
            if connection["secret_ref"] != key_env:  # lưu từ trước khi tên này bị từ chối lúc lưu
                logger.warning("[LLM Gateway] Kết nối %s ghi khóa %s nhưng lượt gọi %s luôn dùng khóa trong %s.",
                               connection_id, connection["secret_ref"], connection["preset_id"], key_env)
            route_key = f"{connection['preset_id']}:{model_name}"
            if self._unavailable(route_key):
                continue
            base_url = connection.get("base_url") or (
                "https://api.groq.com/openai/v1" if connection["preset_id"] == "groq" else None
            )
            routes.append(ProviderRoute(connection["preset_id"], model_name, base_url, api_key))
        return routes

    def get_active_routes(self, task_type: str = "lesson_plan") -> List[ProviderRoute]:
        """
        Xác định danh sách các tuyến ưu tiên (Routing Matrix) dựa theo task_type,
        model cố định của từng nhà cung cấp (`_FIXED_GOOGLE_MODELS` / `_FIXED_GROQ_MODELS`)
        và các API Key thực tế đang có sẵn trong môi trường.
        """
        self.refresh_keys()
        assigned = self._assigned_routes(task_type)
        if assigned is not None:
            return [r for r in assigned if not self._unavailable(f"{r.provider_id}:{r.model_name}")]
        routes: List[ProviderRoute] = []

        google_models = [m for m in _FIXED_GOOGLE_MODELS if not self._unavailable(f"google:{m}")]
        groq_models = [m for m in _FIXED_GROQ_MODELS if not self._unavailable(f"groq:{m}")]

        if task_type in ("lesson_plan", "lesson_architect", "lesson_author", "lesson_repair"):
            # 1. Soạn Kế hoạch bài dạy 5512 (Ưu tiên Google, sau đó Groq)
            if self.gemini_key:
                for m in google_models[:3]:
                    routes.append(ProviderRoute("google", m, api_key=self.gemini_key))
            if self.groq_key:
                for m in groq_models[:2]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))

        elif task_type in ("slide", "slide_narrative", "slide_visual_quiz", "slide_repair", "outline"):
            # 2. Sinh cấu trúc Slide bài giảng (Ưu tiên Groq LPU, sau đó Google)
            if self.groq_key:
                for m in groq_models[:2]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))
            if self.gemini_key:
                for m in google_models[:3]:
                    routes.append(ProviderRoute("google", m, api_key=self.gemini_key))

        elif task_type == "chat":
            # 3. Chat Trợ giảng Co-pilot
            if self.groq_key:
                for m in groq_models[:2]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))
            if self.gemini_key:
                for m in google_models[:2]:
                    routes.append(ProviderRoute("google", m, api_key=self.gemini_key))

        elif task_type in SELF_STUDY_TASKS:
            # Tự học: Groq trước, Gemini không suy luận làm dự phòng (xem SELF_STUDY_TASKS).
            if self.groq_key:
                for m in groq_models[:1]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))
            if self.gemini_key and not self._unavailable(f"google:{SELF_STUDY_GEMINI_FALLBACK_MODEL}"):
                routes.append(ProviderRoute("google", SELF_STUDY_GEMINI_FALLBACK_MODEL, api_key=self.gemini_key))

        elif task_type in _GEMINI_STEP_ROUTES:
            # Làm giàu nội dung và dựng Bộ slide/Kế hoạch bài dạy (ADR 0014): chỉ Gemini; model chính đứng đầu,
            # model dự phòng khi model chính quá tải (503), quá thời gian hoặc hết hạn mức.
            if self.gemini_key:
                for m in _GEMINI_STEP_ROUTES[task_type]:
                    if not self._unavailable(f"google:{m}"):
                        routes.append(ProviderRoute("google", m, api_key=self.gemini_key))

        elif task_type == "math_code":
            # 4. Sinh mã nguồn hình học / đồ thị
            if self.groq_key and groq_models:
                routes.append(ProviderRoute("groq", groq_models[0], "https://api.groq.com/openai/v1", self.groq_key))
            if self.gemini_key and google_models:
                routes.append(ProviderRoute("google", google_models[0], api_key=self.gemini_key))

        else:
            # Tuyến mặc định an toàn
            if self.gemini_key and google_models:
                routes.extend(ProviderRoute("google", m, api_key=self.gemini_key) for m in google_models[:3])
            if self.groq_key and groq_models:
                routes.append(ProviderRoute("groq", groq_models[0], "https://api.groq.com/openai/v1", self.groq_key))

        return [r for r in routes if not self._unavailable(f"{r.provider_id}:{r.model_name}")]

    def generate_structured(
        self,
        prompt: str,
        system_prompt: str,
        response_schema: Type[T],
        task_type: str = "lesson_plan",
        temperature: float = 0.7,
        model_provider: Optional[str] = None,
        model_id: Optional[str] = None,
        *,
        single_attempt: bool = False,
        pin_strict: bool = False,
        role_name: Optional[str] = None,
        prompt_name: Optional[str] = None,
        prompt_version: Optional[str] = None,
        route_used: Optional[List[Dict[str, Any]]] = None,
        usage_log: Optional[List[Dict[str, int]]] = None,
    ) -> T:
        """
        Thực thi sinh dữ liệu có cấu trúc Pydantic Schema qua chuỗi Fallback thông minh.
        Tích hợp Exponential Backoff 4s -> 8s trên Google khi gặp 429/RESOURCE_EXHAUSTED hoặc 503/504 quá tải.
        Tự động chuyển mạch tức thời sang Provider tiếp theo (Google -> Groq).
        Ghi nhận Langfuse Generation & Token Usage (input/output/total).
        Truyền `route_used=[]` để nhận lại model đã trả lời: {"provider", "model", "fallback"}.
        Truyền `usage_log=[]` để nhận số token {"input", "output", "total"} của từng câu trả lời nhà cung cấp có báo, kể cả câu bị loại vì sai khuôn.
        """
        deadline = time.monotonic() + GENERATION_DEADLINE_SEC
        routes = self.get_active_routes(task_type)
        provider = {"gemini": "google"}.get(model_provider, model_provider)
        if provider:
            routes = [route for route in routes if route.provider_id == provider]
        if model_id:
            key = {"google": self.gemini_key, "groq": self.groq_key}.get(provider)
            pinned = f"{provider}:{model_id}"
            if single_attempt and pinned in self._exhausted_until and self._unavailable(pinned):
                # Model giáo viên tự chọn đã hết hạn mức ngày: báo rõ, không lặng lẽ đổi sang model khác.
                raise DailyQuotaExhaustedError(
                    f"Model {model_id} đã hết hạn mức ngày.", self._exhausted_until[pinned] - time.monotonic()
                )
            if key and not self._unavailable(pinned):
                routes = [ProviderRoute(provider, model_id, api_key=key)] + [
                    route for route in routes if route.model_name != model_id
                ]
        if pin_strict and model_id and (not routes or routes[0].model_name != model_id):
            # The caller (self-study) records and vets exactly this model: never answer with another one.
            raise ValueError("Không tìm thấy tuyến LLM khả dụng: model đã chọn không dùng được (thiếu khóa hoặc đã bị loại).")
        if not routes and (retry_after := self._quota_retry_after()) is not None:
            raise DailyQuotaExhaustedError(f"Mọi model của tác vụ '{task_type}' đều đã hết hạn mức ngày.", retry_after)
        if not routes:
            raise ValueError(
                "Không tìm thấy tuyến LLM khả dụng. Kiểm tra API key, quyền truy cập và danh sách model."
            )

        if single_attempt:
            routes = routes[:1]
        last_error = None
        daily_quota_failures = 0
        route_errors: Dict[str, str] = {}  # "provider:model" -> lỗi cuối của tuyến đó, để log khi rơi xuống dự phòng
        start_time = time.time()
        gen_name = role_name or prompt_name or task_type

        def log_usage(response, provider_id):
            details = tracing.extract_usage_details(response, provider_id) if usage_log is not None else None
            if details:
                usage_log.append(details)

        for idx, route in enumerate(routes):
            attempt_start = time.time()
            reserve = FALLBACK_RESERVE_SEC if idx + 1 < len(routes) else 0

            # Hỗ trợ tối đa 2 lần thử nội bộ trên từng route có kèm Exponential Backoff nếu chạm trần 429
            max_route_attempts = 2 if route.provider_id == "google" and not single_attempt else 1

            for route_attempt in range(max_route_attempts):
                remaining=deadline-time.monotonic()
                if remaining<=0:raise TimeoutError(f"Tác vụ AI vượt thời hạn {GENERATION_DEADLINE_SEC} giây")
                budget = remaining - reserve  # giờ của tuyến này; phần còn lại để dành cho tuyến sau
                if budget <= 0:
                    print(f"[LLM Gateway] Hết giờ dành cho [{route.provider_id.upper()}: {route.model_name}], chuyển sang tuyến sau.")
                    break
                gen = tracing.start_generation(
                    name=gen_name,
                    provider=route.provider_id,
                    model=route.model_name,
                    system_prompt=system_prompt,
                    prompt=prompt,
                    temperature=temperature,
                    role_name=role_name,
                    prompt_name=prompt_name,
                    prompt_version=prompt_version,
                )
                try:
                    print(f"[LLM Gateway] Đang định tuyến tới [{route.provider_id.upper()}]: Model '{route.model_name}' (Tác vụ: '{gen_name}' | Lần {route_attempt + 1})...")

                    # ================= 1. XỬ LÝ QUA GOOGLE GENAI SDK (adapter: llm/adapters/gemini.py) =================
                    if route.provider_id == "google" and self.google_client is not None and genai_types is not None:
                        adapter_result = call_gemini(
                            self.google_client,
                            model_name=route.model_name,
                            prompt=prompt,
                            system_prompt=system_prompt,
                            response_schema=response_schema,
                            temperature=temperature,
                            timeout_ms=int(min(GEMINI_CALL_TIMEOUT_SEC, budget) * 1000),
                            single_attempt=single_attempt,
                            on_response=lambda response: log_usage(response, "google"),
                        )
                        raw_text = adapter_result.raw_text
                        result = adapter_result.result
                        usage = tracing.extract_usage_details(adapter_result.usage_source, route.provider_id)
                        gen.finish(output=raw_text, usage_details=usage)

                        latency = round(time.time() - attempt_start, 2)
                        self.transition_history.append({
                            "provider": route.provider_id,
                            "model": route.model_name,
                            "status": "success",
                            "latency_sec": latency
                        })
                        print(f"[LLM Gateway] Thành công với [{route.provider_id.upper()}]: '{route.model_name}' trong {latency}s")
                        self._record_success(idx, routes, gen_name, route_used, route_errors)
                        # Bind provenance to this result, never to shared transition_history.
                        if result.model_config.get("extra") == "allow":
                            import hashlib
                            metadata = {
                                "provider": route.provider_id, "model": route.model_name,
                                "task": task_type, "generated_at": int(time.time()),
                                "prompt_sha256": hashlib.sha256((system_prompt + "\n" + prompt).encode()).hexdigest(),
                                "status": "unverified_draft",
                            }
                            if "generation_metadata" in type(result).model_fields:
                                from lessonai.schemas.provenance import GenerationMetadata
                                result.generation_metadata = GenerationMetadata.model_validate(metadata)
                            else:
                                result.generation_metadata = metadata
                        return result

                    # ================= 2. XỬ LÝ QUA GROQ CLOUD LPU =================
                    elif route.provider_id == "groq" and self.groq_client is not None:
                        schema_json = json.dumps(response_schema.model_json_schema(), ensure_ascii=False)
                        messages = [
                            {
                                "role": "system",
                                "content": (
                                    f"{system_prompt}\n\nQUY TẮC BẮT BUỘC:\n"
                                    f"Chỉ trả về duy nhất chuỗi JSON hợp lệ tuân thủ chính xác Schema sau:\n{schema_json}\n"
                                    "Tuyệt đối không bọc trong ```json, không xuất thẻ <think> và không có bất kỳ ký tự nào ngoài JSON."
                                )
                            },
                            {
                                "role": "user",
                                "content": prompt
                            }
                        ]
                        try:
                            completion = self.groq_client.with_options(timeout=min(20,budget),max_retries=0).chat.completions.create(
                                model=route.model_name,
                                messages=messages,
                                response_format={"type": "json_object"},
                                temperature=temperature
                            )
                            raw_text = completion.choices[0].message.content or "{}"
                        except Exception as groq_err:
                            err_text = str(groq_err).lower()
                            if not single_attempt and any(marker in err_text for marker in (
                                "failed to generate json", "failed_generation", "json_validate_failed",
                            )):
                                print(f"[LLM Gateway] Groq json_object bị từ chối do thẻ suy luận/cú pháp, đang thử lại chế độ tự làm sạch JSON trên '{route.model_name}'...")
                                completion = self.groq_client.with_options(timeout=min(20,budget),max_retries=0).chat.completions.create(
                                    model=route.model_name,
                                    messages=messages,
                                    temperature=temperature
                                )
                                raw_text = completion.choices[0].message.content or "{}"
                            else:
                                raise groq_err

                        log_usage(completion, route.provider_id)
                        clean_text = strip_markdown_json_fence(fix_latex_backslashes(raw_text))
                        result = response_schema.model_validate_json(clean_text)
                        usage = tracing.extract_usage_details(completion, route.provider_id)
                        gen.finish(output=raw_text, usage_details=usage)

                        latency = round(time.time() - attempt_start, 2)
                        self.transition_history.append({
                            "provider": route.provider_id,
                            "model": route.model_name,
                            "status": "success",
                            "latency_sec": latency
                        })
                        print(f"[LLM Gateway] Thành công với [{route.provider_id.upper()}]: '{route.model_name}' trong {latency}s")
                        self._record_success(idx, routes, gen_name, route_used, route_errors)
                        # Bind provenance to this result, never to shared transition_history.
                        if result.model_config.get("extra") == "allow":
                            import hashlib
                            metadata = {
                                "provider": route.provider_id, "model": route.model_name,
                                "task": task_type, "generated_at": int(time.time()),
                                "prompt_sha256": hashlib.sha256((system_prompt + "\n" + prompt).encode()).hexdigest(),
                                "status": "unverified_draft",
                            }
                            if "generation_metadata" in type(result).model_fields:
                                from lessonai.schemas.provenance import GenerationMetadata
                                result.generation_metadata = GenerationMetadata.model_validate(metadata)
                            else:
                                result.generation_metadata = metadata
                        return result

                except Exception as e:
                    last_error = e
                    err_str = str(e)
                    err_desc = describe_llm_error(e)
                    route_errors[f"{route.provider_id}:{route.model_name}"] = err_desc
                    gen.fail(e)
                    err_lower = err_str.lower()
                    is_rate_limit = any(term in err_lower for term in ["429", "resource_exhausted", "ratelimit", "quota"])
                    is_dead_model = any(
                        term in err_lower
                        for term in [
                            "404", "not_found", "no longer available", "does not exist",
                            "not a valid model", "decommissioned", "model_not_found",
                        ]
                    )

                    if is_dead_model:
                        self._dead_models.add(f"{route.provider_id}:{route.model_name}")
                        print(f"[LLM Gateway] Đã tạm loại model không khả dụng trong phiên chạy [{route.provider_id.upper()}: {route.model_name}] khỏi danh sách định tuyến.")

                    daily_retry_after = daily_quota_retry_after(err_str)
                    if daily_retry_after is not None:
                        daily_quota_failures += 1
                        self._exhausted_until[f"{route.provider_id}:{route.model_name}"] = time.monotonic() + daily_retry_after
                        logger.warning(
                            "[LLM Gateway] %s:%s hết hạn mức ngày; bỏ qua model này trong %.0f giây tới.",
                            route.provider_id, route.model_name, daily_retry_after,
                        )

                    # NẾU GẶP 429 TRÊN GOOGLE: THỰC HIỆN EXPONENTIAL BACKOFF (4s -> 8s)
                    is_transient_overload = any(term in err_lower for term in ["503", "504", "unavailable", "overloaded"])
                    if (is_rate_limit or is_transient_overload) and not is_dead_model and daily_retry_after is None and route.provider_id == "google" and route_attempt < max_route_attempts - 1:
                        backoff_sec = 4.0 if route_attempt == 0 else 8.0
                        # Còn tuyến sau thì chỉ thử lại khi vẫn đủ một lượt trọn GEMINI_CALL_TIMEOUT_SEC mà không ăn
                        # vào phần giờ của tuyến sau: lượt thử lại bị cắt ngắn sẽ tự hủy đúng câu trả lời chậm mà
                        # 45 giây dành chỗ cho (ADR 0014), lại tốn một lượt trong hạn mức ngày của model.
                        if not reserve or deadline - time.monotonic() - backoff_sec - reserve >= GEMINI_CALL_TIMEOUT_SEC:
                            print(f"[LLM Gateway] Lỗi tạm thời trên [{route.model_name}]: {err_desc}. Đang thực hiện Exponential Backoff ({backoff_sec}s)...")
                            time.sleep(min(backoff_sec,max(0,deadline-time.monotonic())))
                            continue  # Thử lại trên chính model này sau khi đợi
                        print(f"[LLM Gateway] Không đủ giờ thử lại [{route.model_name}] mà vẫn chừa {FALLBACK_RESERVE_SEC}s cho tuyến dự phòng.")

                    # Nếu lỗi khác hoặc đã hết lần thử backoff: Ghi log và nhảy sang route tiếp theo
                    latency = round(time.time() - attempt_start, 2)
                    self.transition_history.append({
                        "provider": route.provider_id,
                        "model": route.model_name,
                        "status": "failed",
                        "error": type(e).__name__,
                        "latency_sec": latency
                    })
                    print(f"[LLM Gateway] Tuyến [{route.provider_id.upper()}: {route.model_name}] gặp lỗi: {err_desc}")
                    if idx + 1 < len(routes):
                        print("[LLM Gateway] Đang tự động chuyển mạch sang tuyến dự phòng kế tiếp...")
                    else:
                        print("[LLM Gateway] Đã hết tuyến khả dụng.")
                    break

        total_elapsed = round(time.time() - start_time, 2)
        if daily_quota_failures == len(routes):
            raise DailyQuotaExhaustedError(
                f"Mọi model của tác vụ '{task_type}' đều đã hết hạn mức ngày. Lỗi cuối cùng: {last_error}",
                self._quota_retry_after() or float(DAILY_QUOTA_DEFAULT_COOLDOWN_SEC),
            ) from last_error
        raise RuntimeError(
            f"Toàn bộ {len(routes)} tuyến LLM đều không phản hồi sau {total_elapsed}s. Lỗi cuối cùng: {last_error}"
        ) from last_error

    @staticmethod
    def _record_success(
        idx: int, routes: List[ProviderRoute], gen_name: str, route_used: Optional[List[Dict[str, Any]]],
        route_errors: Optional[Dict[str, str]] = None,
    ) -> None:
        if route_used is not None:
            route_used.append({"provider": routes[idx].provider_id, "model": routes[idx].model_name, "fallback": idx > 0})
        if idx > 0:
            errors = route_errors or {}
            failed = []
            for r in routes[:idx]:
                key = f"{r.provider_id}:{r.model_name}"
                failed.append(f"{key} lỗi ({errors[key]})" if key in errors else f"{key} lỗi")
            logger.warning(
                "[LLM Gateway] Tác vụ '%s' chạy bằng tuyến dự phòng %s:%s vì %s.",
                gen_name, routes[idx].provider_id, routes[idx].model_name, ", ".join(failed),
            )

    def generate_text(
        self,
        prompt: str,
        system_prompt: str,
        task_type: str = "chat",
        temperature: float = 0.6,
        *,
        role_name: Optional[str] = None,
        prompt_name: Optional[str] = None,
        prompt_version: Optional[str] = None,
    ) -> str:
        """
        Thực thi sinh văn bản tự do (Conversational / Co-pilot) qua chuỗi Fallback đa nhà cung cấp.
        Ưu tiên tốc độ phản hồi cực nhanh của Groq LPU, sau đó đến Gemini.
        """
        routes = self.get_active_routes(task_type)
        if not routes:
            raise ValueError("Không tìm thấy tuyến LLM khả dụng cho tác vụ sinh văn bản.")

        last_error = None
        gen_name = role_name or prompt_name or task_type
        with tracing.trace_span(f"generate_text:{gen_name}"):
            for route in routes:
                attempt_start = time.time()
                gen = tracing.start_generation(
                    name=gen_name,
                    provider=route.provider_id,
                    model=route.model_name,
                    system_prompt=system_prompt,
                    prompt=prompt,
                    temperature=temperature,
                    role_name=role_name,
                    prompt_name=prompt_name,
                    prompt_version=prompt_version,
                )
                try:
                    if route.provider_id == "google" and self.google_client is not None and genai_types is not None:
                        config = genai_types.GenerateContentConfig(
                            system_instruction=system_prompt,
                            temperature=temperature,
                            max_output_tokens=1000
                        )
                        res = self.google_client.models.generate_content(
                            model=route.model_name,
                            contents=prompt,
                            config=config
                        )
                        if res and res.text:
                            latency = round(time.time() - attempt_start, 2)
                            self.transition_history.append({
                                "provider": route.provider_id,
                                "model": route.model_name,
                                "status": "success",
                                "latency_sec": latency
                            })
                            usage = tracing.extract_usage_details(res, route.provider_id)
                            gen.finish(output=res.text, usage_details=usage)
                            return res.text.strip()

                    elif route.provider_id == "groq" and self.groq_client is not None:
                        completion = self.groq_client.chat.completions.create(
                            model=route.model_name,
                            messages=[
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": prompt}
                            ],
                            temperature=temperature,
                            max_tokens=1000
                        )
                        text = completion.choices[0].message.content
                        if text:
                            latency = round(time.time() - attempt_start, 2)
                            self.transition_history.append({
                                "provider": route.provider_id,
                                "model": route.model_name,
                                "status": "success",
                                "latency_sec": latency
                            })
                            usage = tracing.extract_usage_details(completion, route.provider_id)
                            gen.finish(output=text, usage_details=usage)
                            return text.strip()
                except Exception as e:
                    last_error = e
                    gen.fail(e)
                    latency = round(time.time() - attempt_start, 2)
                    self.transition_history.append({
                        "provider": route.provider_id,
                        "model": route.model_name,
                        "status": "failed",
                        "error": type(e).__name__,
                        "latency_sec": latency
                    })
                    continue

            raise RuntimeError(f"Không thể sinh văn bản phản hồi từ các tuyến LLM: {last_error}")


# Khởi tạo Singleton Gateway dùng chung cho toàn bộ ứng dụng
llm_gateway = LLMGateway()
