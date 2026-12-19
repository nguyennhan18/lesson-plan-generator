"""
Mô-đun LLM Gateway Đa Nhà Cung Cấp & Tự Động Chuyển Mạch Dự Phòng (Auto-Fallback)

Kiến trúc & Tối ưu hóa:
- Đảm bảo tính sẵn sàng cao (High Availability), triệt tiêu điểm nghẽn đơn lẻ (Zero SPOF).
- Hỗ trợ đa nhà cung cấp: Google Gemini, Groq Cloud LPU, OpenRouter API.
- Chuẩn hóa Model Google: gemini-2.0-flash (Ưu tiên 1) -> gemini-1.5-flash -> gemini-1.5-pro.
- Cơ chế Exponential Backoff khi chạm trần 429 / RESOURCE_EXHAUSTED (nghỉ 4s -> 8s).
- Tương thích Pydantic V2 BaseModel, tự động làm sạch Markdown và sửa lỗi escape LaTeX.
"""

import os
import re
import json
import time
from typing import Type, TypeVar, Optional, List, Dict, Any
from pydantic import BaseModel
from dotenv import load_dotenv
from pathlib import Path

from lessonai.core.config import BACKEND_DIR
from lessonai.llm import tracing

# Nạp OpenAI Client cho Groq và OpenRouter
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

# Regex tìm và sửa lỗi thiếu escape cho các lệnh LaTeX phổ biến trong toán THPT
_LATEX_CMDS = r'(?:sqrt|frac|vec|mathbf|perp|alpha|beta|gamma|Delta|pi|approx|le|ge|neq|in|subset|cap|cup|times)'
_FIX_PATTERN = re.compile(r'(?<!\\)\\(?=' + _LATEX_CMDS + r'\b)')

# Mô hình đôi khi thoát mỗi dấu `\` hai lần: `\\\\frac` trong chuỗi JSON, giải mã còn `\\frac`, và KaTeX vẽ một dấu xuống dòng rồi chữ "frac" (DR-H1).
# Chỉ bốn dấu `\` liên tiếp đứng NGAY TRƯỚC một lệnh trong danh sách kín này bị coi là lỗi đó. Dấu xuống dòng `\\`, ô đứng ngay sau nó (`\\c`) và mọi
# chuỗi dấu `\` khác giữ nguyên; lệnh ngoài danh sách cũng giữ nguyên: không đoán.
_DOUBLED_CMDS = (
    r'(?:frac|dfrac|tfrac|sqrt|cdot|cdots|ldots|times|div|pm|mp|lim|infty|to|sin|cos|tan|cot|ln|log|exp|sum|prod|int|partial'
    r'|left|right|bigl|bigr|big|Big|begin|end|text|mathrm|mathbf|mathbb|displaystyle|quad|qquad'
    r'|le|leq|ge|geq|ne|neq|approx|equiv|in|notin|subset|subseteq|supset|cap|cup|setminus|emptyset|varnothing|forall|exists'
    r'|perp|parallel|angle|vec|overrightarrow|overline|widehat|hat|bar'
    r'|alpha|beta|gamma|delta|Delta|theta|lambda|mu|pi|sigma|omega|varphi|varepsilon|epsilon'
    r'|Rightarrow|rightarrow|Leftarrow|leftarrow|Leftrightarrow|leftrightarrow|iff|implies|mapsto)'
)
_DOUBLED_PATTERN = re.compile(r'(?<!\\)\\{4}(?=' + _DOUBLED_CMDS + r'(?![A-Za-z]))')

def fix_latex_backslashes(raw_text: str) -> str:
    r"""
    Tự động chuyển đổi các dấu gạch chéo ngược đơn (\sqrt) thành dấu thoát kép (\\sqrt)
    trong chuỗi JSON để bảo vệ trình phân tích cú pháp json.loads không bị ném ngoại lệ.
    Ngược lại, bốn dấu liên tiếp trước một lệnh LaTeX đã biết (\\\\frac, mô hình thoát hai lần) được rút về hai.
    """
    return _FIX_PATTERN.sub(r'\\\\', _DOUBLED_PATTERN.sub(r'\\\\', raw_text))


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

    chain = _collect_exception_chain(error)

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
        self.provider_id = provider_id      # "google", "groq", "openrouter"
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
    openrouter_client: Any = None

    def __init__(self):
        self.gemini_key = os.getenv("GEMINI_API_KEY")
        self.groq_key = os.getenv("GROQ_API_KEY")
        self.openrouter_key = os.getenv("OPENROUTER_API_KEY")

        # Lưu lại lịch sử chuyển mạch để phục vụ log và kiểm thử Chaos Testing
        self.transition_history = __import__("collections").deque(maxlen=256)
        self._cached_groq_models: Optional[List[str]] = None
        self._cached_google_models: Optional[List[str]] = None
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

        # Khởi tạo OpenRouter Client
        self.openrouter_client: Any = None
        if self.openrouter_key and OpenAI is not None:
            try:
                self.openrouter_client = OpenAI(
                    base_url="https://openrouter.ai/api/v1",
                    api_key=self.openrouter_key,
                    timeout=25.0, max_retries=0
                )
            except Exception as e:
                print(f"[LLM Gateway] Cảnh báo khởi tạo OpenRouter Client: {e}")

    def refresh_keys(self):
        """Cập nhật lại các API Key từ biến môi trường nếu có sự thay đổi trong lúc chạy."""
        self.gemini_key = os.getenv("GEMINI_API_KEY")
        self.groq_key = os.getenv("GROQ_API_KEY")
        self.openrouter_key = os.getenv("OPENROUTER_API_KEY")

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

        if self.openrouter_key and OpenAI is not None and not self.openrouter_client:
            try:
                self.openrouter_client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=self.openrouter_key, timeout=25.0, max_retries=0)
            except Exception:
                pass

    def get_available_groq_models(self) -> List[str]:
        """Tự động truy vấn và lọc các Text-Generation LLM thực tế từ Groq API, loại bỏ Audio/Guardrails."""
        if self._cached_groq_models is not None:
            return [m for m in self._cached_groq_models if f"groq:{m}" not in self._dead_models]
        if not self.groq_client:
            return []
        try:
            res = self.groq_client.models.list()
            excluded_keywords = (
                "guard", "whisper", "orpheus", "tts", "audio",
                "vision", "embed", "moderation", "safeguard", "playai", "allam"
            )
            models = []
            for m in getattr(res, "data", []):
                mid = getattr(m, "id", "")
                if mid and not any(kw in mid.lower() for kw in excluded_keywords):
                    models.append(mid)

            def _groq_priority(model_id: str) -> int:
                ml = model_id.lower()
                if "llama-3.3" in ml or "llama-4" in ml or "llama-3.1-70b" in ml:
                    return 0
                if "qwen" in ml:
                    return 1
                if "deepseek" in ml:
                    return 2
                if "llama" in ml:
                    return 3
                if "gemma" in ml or "mixtral" in ml:
                    return 4
                return 5

            models.sort(key=_groq_priority)
            if models:
                print(f"[LLM Gateway] Đã lọc {len(models)} model sinh văn bản Groq khả dụng: {models[:5]}")
                self._cached_groq_models = models
                return [m for m in models if f"groq:{m}" not in self._dead_models]
        except Exception:
            pass
        return []

    def get_available_google_models(self) -> List[str]:
        """Tự động truy vấn và lọc các model Gemini sinh văn bản đang hoạt động, loại bỏ model ngừng hỗ trợ (2.5) và TTS/Image."""
        if self._cached_google_models is not None:
            return [m for m in self._cached_google_models if f"google:{m}" not in self._dead_models]
        if not self.google_client:
            return []
        try:
            excluded_keywords = (
                "embedding", "aqa", "tts", "image", "imagen", "veo",
                "vision", "audio", "live", "robotics", "computer-use",
                "learnlm", "2.0-flash", "2.5-flash", "2.5-pro", "2.0-flash-exp", "1.5-", "1.0-"
            )
            models = []
            for m in self.google_client.models.list():
                raw = getattr(m, "name", "")
                clean = raw.replace("models/", "")
                if ("gemini" in clean.lower()
                        and "generateContent" in (getattr(m, "supported_actions", None) or [])
                        and not any(kw in clean.lower() for kw in excluded_keywords)):
                    models.append(clean)

            def _google_priority(model_id: str) -> int:
                ml = model_id.lower()
                if "3.8-flash" in ml:
                    return 0
                if "3.5-flash" in ml:
                    return 1
                if ml == "gemini-flash-latest":
                    return 2
                if "flash" in ml and "lite" not in ml:
                    return 3
                if "pro" in ml and "preview" not in ml:
                    return 4
                return 5

            models.sort(key=_google_priority)
            if models:
                print(f"[LLM Gateway] Đã lọc {len(models)} model sinh văn bản Google khả dụng: {models[:5]}")
                self._cached_google_models = models
                return [m for m in models if f"google:{m}" not in self._dead_models]
        except Exception:
            pass
        return []

    def get_active_routes(self, task_type: str = "lesson_plan") -> List[ProviderRoute]:
        """
        Xác định danh sách các tuyến ưu tiên (Routing Matrix) dựa theo task_type
        và các API Key thực tế đang có sẵn trong môi trường.
        """
        self.refresh_keys()
        routes: List[ProviderRoute] = []

        # Lấy danh sách model Google thực tế hoặc fallback
        google_models = self.get_available_google_models()
        if not google_models:
            google_models = [
                m for m in ["gemini-flash-latest"]
                if f"google:{m}" not in self._dead_models
            ]

        # Lấy danh sách model Groq thực tế hoặc fallback
        groq_models = self.get_available_groq_models()
        if not groq_models:
            groq_models = [
                m for m in ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768"]
                if f"groq:{m}" not in self._dead_models
            ]

        if task_type in ("lesson_plan", "lesson_architect", "lesson_author", "lesson_repair"):
            # 1. Soạn Kế hoạch bài dạy 5512 (Ưu tiên OpenRouter nếu có, sau đó Google, Groq)
            if self.openrouter_key and "openrouter:deepseek/deepseek-chat" not in self._dead_models:
                routes.append(ProviderRoute("openrouter", "deepseek/deepseek-chat", "https://openrouter.ai/api/v1", self.openrouter_key))
            if self.gemini_key:
                for m in google_models[:3]:
                    routes.append(ProviderRoute("google", m, api_key=self.gemini_key))
            if self.groq_key:
                for m in groq_models[:2]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))
            if self.openrouter_key and "openrouter:meta-llama/llama-3.3-70b-instruct" not in self._dead_models:
                routes.append(ProviderRoute("openrouter", "meta-llama/llama-3.3-70b-instruct", "https://openrouter.ai/api/v1", self.openrouter_key))

        elif task_type in ("slide", "slide_narrative", "slide_visual_quiz", "slide_repair", "outline"):
            # 2. Sinh cấu trúc Slide bài giảng (Ưu tiên OpenRouter nếu có, sau đó Groq LPU, Google)
            if self.openrouter_key and "openrouter:deepseek/deepseek-chat" not in self._dead_models:
                routes.append(ProviderRoute("openrouter", "deepseek/deepseek-chat", "https://openrouter.ai/api/v1", self.openrouter_key))
            if self.groq_key:
                for m in groq_models[:2]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))
            if self.gemini_key:
                for m in google_models[:3]:
                    routes.append(ProviderRoute("google", m, api_key=self.gemini_key))
            if self.openrouter_key and "openrouter:meta-llama/llama-3.3-70b-instruct" not in self._dead_models:
                routes.append(ProviderRoute("openrouter", "meta-llama/llama-3.3-70b-instruct", "https://openrouter.ai/api/v1", self.openrouter_key))

        elif task_type == "chat":
            # 3. Chat Trợ giảng Co-pilot
            if self.openrouter_key and "openrouter:deepseek/deepseek-chat" not in self._dead_models:
                routes.append(ProviderRoute("openrouter", "deepseek/deepseek-chat", "https://openrouter.ai/api/v1", self.openrouter_key))
            if self.groq_key:
                for m in groq_models[:2]:
                    routes.append(ProviderRoute("groq", m, "https://api.groq.com/openai/v1", self.groq_key))
            if self.gemini_key:
                for m in google_models[:2]:
                    routes.append(ProviderRoute("google", m, api_key=self.gemini_key))

        elif task_type == "math_code":
            # 4. Sinh mã nguồn hình học / đồ thị
            if self.openrouter_key and "openrouter:qwen/qwen-2.5-coder-32b-instruct" not in self._dead_models:
                routes.append(ProviderRoute("openrouter", "qwen/qwen-2.5-coder-32b-instruct", "https://openrouter.ai/api/v1", self.openrouter_key))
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
    ) -> T:
        """
        Thực thi sinh dữ liệu có cấu trúc Pydantic Schema qua chuỗi Fallback thông minh.
        Tích hợp Exponential Backoff 4s -> 8s khi gặp lỗi 429/RESOURCE_EXHAUSTED.
        Tự động chuyển mạch tức thời sang Provider tiếp theo (Google -> Groq -> OpenRouter).
        Ghi nhận Langfuse Generation & Token Usage (input/output/total).
        """
        deadline = time.monotonic() + 45
        routes = self.get_active_routes(task_type)
        provider = {"gemini": "google"}.get(model_provider, model_provider)
        if provider:
            routes = [route for route in routes if route.provider_id == provider]
        if model_id:
            key = {"google": self.gemini_key, "groq": self.groq_key,
                   "openrouter": self.openrouter_key}.get(provider)
            if key and f"{provider}:{model_id}" not in self._dead_models:
                routes = [ProviderRoute(provider, model_id, api_key=key)] + [
                    route for route in routes if route.model_name != model_id
                ]
        if pin_strict and model_id and (not routes or routes[0].model_name != model_id):
            # The caller (self-study) records and vets exactly this model: never answer with another one.
            raise ValueError("Không tìm thấy tuyến LLM khả dụng: model đã chọn không dùng được (thiếu khóa hoặc đã bị loại).")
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

                    # ================= 3. XỬ LÝ QUA OPENROUTER =================
                    elif route.provider_id == "openrouter" and self.openrouter_client is not None:
                        schema_json = json.dumps(response_schema.model_json_schema(), ensure_ascii=False)
                        messages = [
                            {
                                "role": "system",
                                "content": (
                                    f"{system_prompt}\n\nQUY TẮC:\n"
                                    f"Chỉ trả về JSON thuần túy theo Schema:\n{schema_json}"
                                )
                            },
                            {
                                "role": "user",
                                "content": prompt
                            }
                        ]
                        completion = self.openrouter_client.with_options(timeout=min(20,remaining),max_retries=0).chat.completions.create(
                            model=route.model_name,
                            messages=messages,
                            response_format={"type": "json_object"},
                            temperature=temperature
                        )
                        raw_text = completion.choices[0].message.content or "{}"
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
        Ưu tiên tốc độ phản hồi cực nhanh của Groq LPU, sau đó đến Gemini và OpenRouter.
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

                    elif route.provider_id == "openrouter" and self.openrouter_client is not None:
                        completion = self.openrouter_client.chat.completions.create(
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
