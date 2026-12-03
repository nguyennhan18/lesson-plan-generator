"""AI outline step of a self-study task (T05.2 #67). Text only: no tools, no image models.

The task engine owns retries, the fallback route, the call budget and persistence; this executor makes
exactly one gateway call per attempt (`single_attempt=True`, model pinned to the route it was given).
Image generation is blocked by construction, not by prompt: image-capable models never become a route,
the call carries no tools or response modalities, and the answer schema forbids unknown fields, so an
answer that asks for an image is invalid output. The blocklist below is the only place in the backend
that names image models (a repository test enforces that).
"""
import json
import logging
import uuid

from pydantic import BaseModel, ConfigDict, Field

from lessonai.llm.gateway import classify_generation_error, llm_gateway
from lessonai.services.self_study.tasks import Executor, ExecutorError, Route, StepOutput

logger = logging.getLogger("lessonai.self_study")

PROMPT_VERSION = "self-study-outline-v1"
SYSTEM_PROMPT = (
    "Bạn lập Dàn ý cho một bài học tự học Toán lớp 12 (chương trình GDPT 2018). "
    "Trả về JSON {\"items\": [{\"title\": ..., \"points\": [...]}]}: mỗi Mục có tiêu đề ngắn và vài ý chính theo thứ tự học hợp lý. "
    "Dàn ý linh hoạt: không áp cấu trúc bốn Hoạt động, không ép 45 phút, không ép số slide. "
    "Chỉ dùng chữ và công thức LaTeX; không đề xuất ảnh, hình vẽ do AI tạo hay công cụ nào. "
    "Không khẳng định nguồn hay kết quả đã được kiểm chứng. Nếu yêu cầu có Mục kiểm tra nền tảng ngắn, đặt nó làm Mục đầu."
)
BLOCKED_MODEL_MARKERS = ("image", "imagen", "dall", "diffusion", "midjourney", "flux", "nano-banana")


class DraftItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    points: list[str] = Field(default_factory=list, max_length=8)


class OutlineDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[DraftItem] = Field(min_length=1, max_length=20)


def is_image_model(model_name):
    name = (model_name or "").lower()
    return any(marker in name for marker in BLOCKED_MODEL_MARKERS)


KIND_BY_CODE = {
    "invalid_ai_output": "invalid_output",
    "llm_configuration_error": "configuration",
}


def text_routes(gateway, task_type):
    """Up to two text-only routes (primary + one fallback); image-capable models are never routes."""
    routes = []
    for route in gateway.get_active_routes(task_type):
        if is_image_model(route.model_name):
            logger.warning("self-study: skipped image-capable model %s/%s", route.provider_id, route.model_name)
            continue
        routes.append(Route(route.provider_id, route.model_name))
    if not routes:
        raise ExecutorError("configuration", "llm_configuration_error", "Không có mô hình văn bản khả dụng. Kiểm tra khóa API và danh sách model.")
    return routes[:2]


def refuse_image_route(route):
    if is_image_model(route.model):
        logger.warning("self-study: blocked image-generation route %s/%s before any call", route.provider, route.model)
        raise ExecutorError("configuration", "image_generation_blocked", "Mô hình sinh ảnh bị chặn trong luồng tự học.")


def executor_error(error, target):
    verdict = classify_generation_error(error, target)
    return ExecutorError(KIND_BY_CODE.get(verdict["code"], "transient"), verdict["code"], verdict["message"])


class OutlineExecutor(Executor):
    def __init__(self, gateway=None):
        self.gateway = gateway or llm_gateway

    def routes(self, step):
        return text_routes(self.gateway, "outline")

    def run(self, step, route):
        refuse_image_route(route)
        target = step["input"]
        prompt = json.dumps({
            "mục tiêu": target.get("goals", []),
            "bối cảnh người học": target.get("learner_context", ""),
            "có Mục kiểm tra nền tảng ngắn": bool(target.get("foundation_check")),
        }, ensure_ascii=False)
        try:
            draft = OutlineDraft.model_validate(self.gateway.generate_structured(
                prompt=prompt, system_prompt=SYSTEM_PROMPT, response_schema=OutlineDraft, task_type="outline",
                model_provider=route.provider, model_id=route.model, single_attempt=True, pin_strict=True,
                prompt_name="self_study_outline", prompt_version=PROMPT_VERSION,
            ))
        except ExecutorError:
            raise
        except Exception as error:
            raise executor_error(error, "Dàn ý tự học") from None
        items = [{"item_id": str(uuid.uuid4()), "title": item.title.strip(), "points": [p.strip() for p in item.points if p.strip()],
                  "source_refs": [], "input_fingerprint": ""} for item in draft.items]
        return StepOutput(payload=items)  # token usage and cost are not reported by the gateway: left unknown
