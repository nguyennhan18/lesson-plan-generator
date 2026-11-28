"""
Mô-đun LLM Gateway Đa Nhà Cung Cấp & Tự Động Chuyển Mạch Dự Phòng (Auto-Fallback)

Kiến trúc & Tối ưu hóa:
- Đảm bảo tính sẵn sàng cao (High Availability), triệt tiêu điểm nghẽn đơn lẻ (Zero SPOF).
- Hỗ trợ đa nhà cung cấp: Google Gemini, Groq Cloud LPU.
- Model cố định theo nhà cung cấp (không dò động): Google `gemini-3.8-flash` (dự phòng `gemini-4-hydrogen`), Groq `openai/gpt-oss-120b`.
- Cơ chế Exponential Backoff khi chạm trần 429 / RESOURCE_EXHAUSTED (nghỉ 4s -> 8s).
- Tương thích Pydantic V2 BaseModel, tự động làm sạch Markdown và sửa lỗi escape LaTeX.
"""

import os
import re
import json
import logging
import time
from dataclasses import dataclass, field
from typing import Type, TypeVar, Optional, List, Dict, Any
from pydantic import BaseModel
from dotenv import load_dotenv
from pathlib import Path

from lessonai.core.config import BACKEND_DIR
from lessonai.llm import tracing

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

# Model cố định theo nhà cung cấp. Groq chỉ 1 model duy nhất.
# Đo thật ngày 2026-11-28: gemini-3.8-flash trả 503 "high demand" / 429 quota không ổn định trên
# free-tier (khớp phép đo cũ 2026-11-24, xem GRAPHIFY/memory demo-free-tier-only); gemini-4-hydrogen ổn
# định hơn trong các lượt đo đó. Theo quyết định của chủ dự án: cả hai bước liên tiếp của luồng bài
# giảng (ADR 0014) — làm giàu nội dung (GEMINI_DEEPEN_MODEL) và dựng sản phẩm cuối (GEMINI_BUILD_MODEL)
# — tạm thời dùng CHUNG gemini-4-hydrogen, CHẤP NHẬN ngoại lệ với luật "khác Model" của ADR 0010 để ưu
# tiên độ ổn định trên free-tier; xem ghi chú ngoại lệ trong ADR 0014.
GEMINI_DEEPEN_MODEL = "gemini-4-hydrogen"
GEMINI_BUILD_MODEL = "gemini-4-hydrogen"
_FIXED_GOOGLE_MODELS: List[str] = ["gemini-4-hydrogen", "gemini-3.8-flash"]
_FIXED_GROQ_MODELS: List[str] = ["openai/gpt-oss-120b"]

# Hệ thống chỉ dẫn cho lượt gọi nghiên cứu nguồn ngoài qua Grounding with Google Search (ADR 0013).
# Tách khỏi mọi system_prompt sinh nội dung có response_schema: Gemini không nhận đồng thời
# tool Google Search và response_schema ép JSON trong cùng một lệnh gọi.
_WEB_RESEARCH_SYSTEM_PROMPT = (
    "Bạn là trợ lý nghiên cứu cho giáo viên Toán THPT Việt Nam. Dùng Google Search để tìm thông tin "
    "chính xác, đúng chuẩn SGK/Chương trình GDPT 2018 liên quan trực tiếp đến yêu cầu. Trả lời ngắn gọn "
    "bằng tiếng Việt, có thể nêu định nghĩa/công thức/số liệu xác thực tìm được. Không bịa đặt khi không "
    "tìm thấy; cứ nói rõ là không tìm thấy."
)

# Regex tìm và sửa lỗi thiếu escape cho các lệnh LaTeX phổ biến trong toán THPT
_LATEX_CMDS = r'(?:sqrt|frac|vec|mathbf|perp|alpha|beta|gamma|Delta|pi|approx|le|ge|neq|in|subset|cap|cup|times)'
_FIX_PATTERN = re.compile(r'(?<!\\)\\(?=' + _LATEX_CMDS + r'\b)')

def fix_latex_backslashes(raw_text: str) -> str:
    r"""
    Tự động chuyển đổi các dấu gạch chéo ngược đơn (\sqrt) thành dấu thoát kép (\\sqrt)
    trong chuỗi JSON để bảo vệ trình phân tích cú pháp json.loads không bị ném ngoại lệ.
    """
    return _FIX_PATTERN.sub(r'\\\\', raw_text)


def format_research_block(research_text: str) -> str:
    """
    Bọc văn bản nghiên cứu nguồn ngoài (từ `LLMGateway.research_sources`) vào khối đánh dấu
    mà các RolePromptSpec trong `prompts/roles.py` được chỉ dẫn nhận biết. Trả về chuỗi rỗng
    khi không có nghiên cứu (không tạo khối rỗng gây nhiễu prompt).
    """
    if not research_text:
        return ""
    return f"\n\n[NGHIÊN CỨU NGUỒN NGOÀI] (tự động qua Google Search, giáo viên tự kiểm chứng trước khi dùng):\n{research_text}"


def strip_markdown_json_fence(text: str) -> str:
    """
    Làm sạch các khối suy luận <think>...</think> và đoạn bọc markdown ```json ... ```
    do một số LLMs (như Qwen, DeepSeek, Gemini) tự ý thêm vào.
    """
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()

    # Trích xuất đối tượng JSON ngoài cùng nếu còn sót văn bản dẫn nhập/kết luận
    first_brace = text.find("{")
    last_brace = text.rfind("}")
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        text = text[first_brace : last_brace + 1]
    return text.strip()


def _clean_gemini_schema_node(node: Any) -> Any:
    if isinstance(node, list):
        return [_clean_gemini_schema_node(item) for item in node]
    if not isinstance(node, dict):
        return node
    cleaned: Dict[str, Any] = {}
    for key, value in node.items():
        if key in ("additionalProperties", "additional_properties", "discriminator"):
            continue
        if key == "oneOf":
            cleaned_one_of = _clean_gemini_schema_node(value)
            if "anyOf" in cleaned and isinstance(cleaned["anyOf"], list) and isinstance(cleaned_one_of, list):
                cleaned["anyOf"] = cleaned["anyOf"] + cleaned_one_of
            else:
                cleaned["anyOf"] = cleaned_one_of
        elif key == "anyOf":
            cleaned_any_of = _clean_gemini_schema_node(value)
            if "anyOf" in cleaned and isinstance(cleaned["anyOf"], list) and isinstance(cleaned_any_of, list):
                cleaned["anyOf"] = cleaned_any_of + cleaned["anyOf"]
            else:
                cleaned["anyOf"] = cleaned_any_of
        else:
            cleaned[key] = _clean_gemini_schema_node(value)
    return cleaned


def to_gemini_response_schema(schema_or_model: Any) -> Any:
    """
    Chuyển đổi JSON Schema sang định dạng tương thích với Gemini Developer API (mldev):
    - Loại bỏ đệ quy `additionalProperties` / `additional_properties` và `discriminator`.
    - Chuyển đổi đệ quy `oneOf` sang `anyOf`.
    - Không làm thay đổi lớp Pydantic gốc dùng để hậu kiểm dữ liệu nội bộ.
    """
    if isinstance(schema_or_model, type) and issubclass(schema_or_model, BaseModel):
        raw_schema = schema_or_model.model_json_schema()
        return _clean_gemini_schema_node(raw_schema)
    if isinstance(schema_or_model, dict):
        return _clean_gemini_schema_node(schema_or_model)
    return schema_or_model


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
    1. Kiểm tra `isinstance(exc, (ValidationError, json.JSONDecodeError))` trên toàn chuỗi trước tiên -> `invalid_ai_output`.
    2. Kiểm tra các điều kiện của `llm_configuration_error` (không có tuyến khả dụng, 401/403/API key, lỗi SDK từ chối schema).
    3. Kiểm tra `ValueError` do lệch hợp đồng dàn ý/slide/block/RAG -> `invalid_ai_output`.
    4. Fallback mặc định về `generation_unavailable`.
    """
    from pydantic import ValidationError

    # Ghi nguyên loại exception, thông điệp và traceback phía server; giáo viên chỉ thấy thông báo tiếng Việt.
    logger.error("Sinh %s thất bại: %s: %s", target, type(error).__name__, error, exc_info=error)

    chain = _collect_exception_chain(error)

    # Bước 1: Kiểm tra ValidationError hoặc JSONDecodeError trên toàn chuỗi trước tiên
    for exc in chain:
        if isinstance(exc, json.JSONDecodeError):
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
        "401",
        "403",
        "unauthorized",
    )
    for exc in chain:
        msg_lower = str(exc).lower()
        if any(marker in msg_lower for marker in config_markers):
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



@dataclass(frozen=True)
class GroundedClaim:
    """Một đoạn văn trong câu trả lời tìm kiếm cùng các nguồn web mà Google nói đã đỡ đoạn đó (`grounding_supports`)."""
    text: str
    sources: tuple[tuple[str, str], ...]  # (url, title)


@dataclass(frozen=True)
class GroundedResearch:
    text: str
    sources: list[Dict[str, str]] = field(default_factory=list)
    claims: list[GroundedClaim] = field(default_factory=list)


def _segment_text(segment: Any, full_text: str) -> str:
    text = (getattr(segment, "text", None) or "").strip()
    if text:
        return text
    start, end = getattr(segment, "start_index", None), getattr(segment, "end_index", None)
    if start is None or end is None:
        return ""
    return full_text.encode("utf-8")[start:end].decode("utf-8", errors="ignore").strip()


def _grounded_claims(grounding: Any, full_text: str) -> List[GroundedClaim]:
    chunks = getattr(grounding, "grounding_chunks", None) or []
    claims: List[GroundedClaim] = []
    seen: set[str] = set()
    for support in (getattr(grounding, "grounding_supports", None) or []):
        text = _segment_text(getattr(support, "segment", None), full_text)
        sources: List[tuple[str, str]] = []
        for index in (getattr(support, "grounding_chunk_indices", None) or []):
            web = getattr(chunks[index], "web", None) if 0 <= index < len(chunks) else None
            uri = getattr(web, "uri", None) if web else None
            if uri and all(uri != known for known, _ in sources):
                sources.append((uri, getattr(web, "title", None) or uri))
        if text and sources and text not in seen:
            seen.add(text)
            claims.append(GroundedClaim(text=text, sources=tuple(sources)))
    return claims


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

    def get_active_routes(self, task_type: str = "lesson_plan") -> List[ProviderRoute]:
        """
        Xác định danh sách các tuyến ưu tiên (Routing Matrix) dựa theo task_type,
        model cố định của từng nhà cung cấp (`_FIXED_GOOGLE_MODELS` / `_FIXED_GROQ_MODELS`)
        và các API Key thực tế đang có sẵn trong môi trường.
        """
        self.refresh_keys()
        routes: List[ProviderRoute] = []

        google_models = [m for m in _FIXED_GOOGLE_MODELS if f"google:{m}" not in self._dead_models]
        groq_models = [m for m in _FIXED_GROQ_MODELS if f"groq:{m}" not in self._dead_models]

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

        elif task_type == "content_deepen":
            # Làm giàu nội dung giữa Dàn ý và Bộ slide/Kế hoạch bài dạy (ADR 0014): chỉ Gemini, chỉ model
            # đầu tiên, để bước dựng sản phẩm cuối dùng model khác (ADR 0010).
            if self.gemini_key and GEMINI_DEEPEN_MODEL in google_models:
                routes.append(ProviderRoute("google", GEMINI_DEEPEN_MODEL, api_key=self.gemini_key))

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

        return [r for r in routes if f"{r.provider_id}:{r.model_name}" not in self._dead_models]

    def research_grounded(
        self,
        query: str,
        *,
        role_name: Optional[str] = None,
    ) -> GroundedResearch:
        """
        Gọi Gemini kèm Grounding with Google Search và trả văn bản nghiên cứu, danh sách nguồn web thật và
        các "tuyên bố có nguồn" (`grounding_supports`: đoạn văn nào do nguồn nào đỡ) — ADR 0013, ADR 0014.
        Độc lập hoàn toàn với RAG nội bộ (`source_refs` vẫn luôn `[]`).
        Không ép `response_schema`: Gemini không nhận đồng thời tool Google Search và JSON mode ép schema.

        Ném lỗi khi KHÔNG gọi được (thiếu khóa/client, hết model khả dụng, lỗi mạng, quota, timeout...).
        Chỉ trả kết quả rỗng khi gọi THÀNH CÔNG nhưng Google Search không tìm thấy gì — đó không phải lỗi.

        Tự thử lại tối đa 2 lần (chờ 4 giây) khi gặp lỗi tạm thời (429 quota tức thời, 503/504 quá tải) —
        đo thật ngày 2026-11-28 cho thấy cùng request có lúc lỗi có lúc qua chỉ sau vài giây. Không giúp
        được khi free-tier quá tải kéo dài; chỉ tăng cơ hội qua được lỗi thoáng qua.
        """
        self.refresh_keys()
        if not self.gemini_key or self.google_client is None or genai_types is None:
            raise RuntimeError(
                "Không tìm thấy tuyến LLM khả dụng để nghiên cứu nguồn ngoài (thiếu GEMINI_API_KEY hoặc client Gemini chưa khởi tạo)."
            )
        model_name = next((m for m in _FIXED_GOOGLE_MODELS if f"google:{m}" not in self._dead_models), None)
        if not model_name:
            raise RuntimeError(
                "Không tìm thấy tuyến LLM khả dụng để nghiên cứu nguồn ngoài (mọi model Gemini đã bị loại trong phiên chạy)."
            )

        last_error: Optional[Exception] = None
        for attempt in range(2):
            gen = tracing.start_generation(
                name=role_name or "web_research",
                provider="google",
                model=model_name,
                system_prompt=_WEB_RESEARCH_SYSTEM_PROMPT,
                prompt=query,
                temperature=0.3,
                role_name=role_name,
                prompt_name="web_research",
                prompt_version="v1.0",
            )
            try:
                config = genai_types.GenerateContentConfig(
                    system_instruction=_WEB_RESEARCH_SYSTEM_PROMPT,
                    tools=[genai_types.Tool(google_search=genai_types.GoogleSearch())],
                    temperature=0.3,
                    http_options={"timeout": 15000},
                )
                res = self.google_client.models.generate_content(
                    model=model_name,
                    contents=query,
                    config=config,
                )
                text = (res.text or "").strip()
                sources: List[Dict[str, str]] = []
                candidates = getattr(res, "candidates", None) or []
                grounding = getattr(candidates[0], "grounding_metadata", None) if candidates else None
                for chunk in (getattr(grounding, "grounding_chunks", None) or []):
                    web = getattr(chunk, "web", None)
                    uri = getattr(web, "uri", None) if web else None
                    if uri:
                        sources.append({"url": uri, "title": getattr(web, "title", None) or uri})
                claims = _grounded_claims(grounding, text)
                usage = tracing.extract_usage_details(res, "google")
                gen.finish(output=text, usage_details=usage)
                return GroundedResearch(text=text, sources=sources, claims=claims)
            except Exception as e:
                last_error = e
                gen.fail(e)
                err_lower = str(e).lower()
                is_transient = any(
                    marker in err_lower
                    for marker in ("429", "resource_exhausted", "503", "504", "unavailable", "overloaded")
                )
                if is_transient and attempt == 0:
                    print(f"[LLM Gateway] Nghiên cứu nguồn ngoài gặp lỗi tạm thời, đang chờ 4s để thử lại: {type(e).__name__}: {e}")
                    time.sleep(4.0)
                    continue
                print(f"[LLM Gateway] Nghiên cứu nguồn ngoài thất bại: {type(e).__name__}: {e}")
                raise
        raise last_error  # pragma: no cover - vòng for luôn return hoặc raise trước khi tới đây

    def research_sources(
        self,
        query: str,
        *,
        role_name: Optional[str] = None,
    ) -> tuple[str, List[Dict[str, str]]]:
        """
        Dạng rút gọn của `research_grounded()` (văn bản + danh sách nguồn), cùng quy tắc lỗi: ném khi không
        gọi được, chỉ trả `("", [])` khi gọi thành công mà không có kết quả. Muốn nuốt lỗi (ADR 0013) thì
        gọi `research_sources_best_effort()`.
        """
        result = self.research_grounded(query, role_name=role_name)
        return result.text, result.sources

    def research_sources_best_effort(
        self,
        query: str,
        *,
        role_name: Optional[str] = None,
    ) -> tuple[str, List[Dict[str, str]]]:
        """
        Bọc best-effort quanh `research_sources()` cho các chuỗi sinh nội dung không bắt buộc có nguồn
        ngoài (ADR 0013, dùng ở outline/lesson_plan/slides hiện có): nuốt mọi lỗi, trả `("", [])` nếu
        thất bại, không chặn luồng sinh nội dung chính (không áp dụng ADR 0001 Zero-Fallback cho lớp bổ
        sung này). Bước content_deepen (ADR 0014) gọi thẳng `research_sources()` vì ở đó lỗi tìm nguồn
        phải chặn luồng.
        """
        try:
            return self.research_sources(query, role_name=role_name)
        except Exception as e:
            print(f"[LLM Gateway] Nghiên cứu nguồn ngoài (best-effort) bỏ qua do lỗi: {type(e).__name__}: {e}")
            return "", []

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
        role_name: Optional[str] = None,
        prompt_name: Optional[str] = None,
        prompt_version: Optional[str] = None,
    ) -> T:
        """
        Thực thi sinh dữ liệu có cấu trúc Pydantic Schema qua chuỗi Fallback thông minh.
        Tích hợp Exponential Backoff 4s -> 8s khi gặp lỗi 429/RESOURCE_EXHAUSTED.
        Tự động chuyển mạch tức thời sang Provider tiếp theo (Google -> Groq).
        Ghi nhận Langfuse Generation & Token Usage (input/output/total).
        """
        deadline = time.monotonic() + 45
        routes = self.get_active_routes(task_type)
        provider = {"gemini": "google"}.get(model_provider, model_provider)
        if provider:
            routes = [route for route in routes if route.provider_id == provider]
        if model_id:
            key = {"google": self.gemini_key, "groq": self.groq_key}.get(provider)
            if key and f"{provider}:{model_id}" not in self._dead_models:
                routes = [ProviderRoute(provider, model_id, api_key=key)] + [
                    route for route in routes if route.model_name != model_id
                ]
        if not routes:
            raise ValueError(
                "Không tìm thấy tuyến LLM khả dụng. Kiểm tra API key, quyền truy cập và danh sách model."
            )

        if single_attempt:
            routes = routes[:1]
        last_error = None
        start_time = time.time()
        gen_name = role_name or prompt_name or task_type

        for idx, route in enumerate(routes):
            attempt_start = time.time()

            # Hỗ trợ tối đa 2 lần thử nội bộ trên từng route có kèm Exponential Backoff nếu chạm trần 429
            max_route_attempts = 2 if route.provider_id == "google" and not single_attempt else 1

            for route_attempt in range(max_route_attempts):
                remaining=deadline-time.monotonic()
                if remaining<=0:raise TimeoutError("Tác vụ AI vượt thời hạn 45 giây")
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

                    # ================= 1. XỬ LÝ QUA GOOGLE GENAI SDK =================
                    if route.provider_id == "google" and self.google_client is not None and genai_types is not None:
                        config = genai_types.GenerateContentConfig(
                            system_instruction=system_prompt,
                            response_mime_type="application/json",
                            http_options={
                                "timeout": int(min(20, remaining) * 1000),
                                **({"retry_options": {"attempts": 1}} if single_attempt else {}),
                            },
                            response_schema=to_gemini_response_schema(response_schema),
                            temperature=temperature,
                            automatic_function_calling=genai_types.AutomaticFunctionCallingConfig.model_validate({"disable": True})
                        )
                        res = self.google_client.models.generate_content(
                            model=route.model_name,
                            contents=prompt,
                            config=config
                        )
                        raw_text = res.text or ""
                        clean_text = strip_markdown_json_fence(fix_latex_backslashes(raw_text))
                        result = response_schema.model_validate_json(clean_text)
                        usage = tracing.extract_usage_details(res, route.provider_id)
                        gen.finish(output=raw_text, usage_details=usage)

                        latency = round(time.time() - attempt_start, 2)
                        self.transition_history.append({
                            "provider": route.provider_id,
                            "model": route.model_name,
                            "status": "success",
                            "latency_sec": latency
                        })
                        print(f"[LLM Gateway] Thành công với [{route.provider_id.upper()}]: '{route.model_name}' trong {latency}s")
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
                            completion = self.groq_client.with_options(timeout=min(20,remaining),max_retries=0).chat.completions.create(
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
                                completion = self.groq_client.with_options(timeout=min(20,remaining),max_retries=0).chat.completions.create(
                                    model=route.model_name,
                                    messages=messages,
                                    temperature=temperature
                                )
                                raw_text = completion.choices[0].message.content or "{}"
                            else:
                                raise groq_err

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

                    # NẾU GẶP 429 TRÊN GOOGLE: THỰC HIỆN EXPONENTIAL BACKOFF (4s -> 8s)
                    if is_rate_limit and not is_dead_model and route.provider_id == "google" and route_attempt < max_route_attempts - 1:
                        backoff_sec = 4.0 if route_attempt == 0 else 8.0
                        print(f"[LLM Gateway] Phát hiện Quota Limit 429 trên [{route.model_name}]. Đang thực hiện Exponential Backoff ({backoff_sec}s)...")
                        time.sleep(min(backoff_sec,max(0,deadline-time.monotonic())))
                        continue  # Thử lại trên chính model này sau khi đợi

                    # Nếu lỗi khác hoặc đã hết lần thử backoff: Ghi log và nhảy sang route tiếp theo
                    latency = round(time.time() - attempt_start, 2)
                    self.transition_history.append({
                        "provider": route.provider_id,
                        "model": route.model_name,
                        "status": "failed",
                        "error": type(e).__name__,
                        "latency_sec": latency
                    })
                    print(f"[LLM Gateway] Tuyến [{route.provider_id.upper()}: {route.model_name}] gặp lỗi: {type(e).__name__}")
                    if idx + 1 < len(routes):
                        print("[LLM Gateway] Đang tự động chuyển mạch sang tuyến dự phòng kế tiếp...")
                    else:
                        print("[LLM Gateway] Đã hết tuyến khả dụng.")
                    break

        total_elapsed = round(time.time() - start_time, 2)
        raise RuntimeError(
            f"Toàn bộ {len(routes)} tuyến LLM đều không phản hồi sau {total_elapsed}s. Lỗi cuối cùng: {last_error}"
        ) from last_error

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
