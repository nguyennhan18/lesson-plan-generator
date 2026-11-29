"""Làm giàu Dàn ý đã duyệt bằng ý lý thuyết mới do Gemini viết, trước khi dựng Bộ slide / Kế hoạch bài dạy (ADR 0014).

Ý mới CHƯA có nguồn và CHƯA qua module kiểm chứng nào: đây là bản nháp AI, giáo viên phải tự kiểm tra.
"""
import json
import logging
from dataclasses import dataclass
from typing import Sequence

from lessonai.llm import tracing
from lessonai.llm.gateway import llm_gateway
from lessonai.prompts.roles import CONTENT_DEEPENER_PROMPT
from lessonai.schemas.enriched_outline import EnrichedOutline
from lessonai.schemas.workbench_slides import WorkbenchApprovedOutlineItem

logger = logging.getLogger("lessonai.content_deepen")

MAX_NEW_POINTS_PER_ITEM = 3
MAX_NEW_POINT_CHARS = 300
# Chỉ làm giàu các Mục là lý thuyết/khái niệm/công thức/kiến thức trọng tâm; các Mục khởi động,
# luyện tập, trắc nghiệm hay tổng kết giữ nguyên như giáo viên đã duyệt.
ONLY_DEEPEN_KINDS = {"Kiến thức trọng tâm"}


@dataclass(frozen=True)
class DeepenedOutline:
    items: list[WorkbenchApprovedOutlineItem]


def build_call_options(model_provider: str | None, model_id: str | None, *, task_type: str) -> dict:
    """Tham số gọi gateway cho bước dựng sản phẩm cuối (ADR 0014).

    Giáo viên tự chọn model trong Cài đặt: gọi đúng model đó một lần, không tự đổi model khác.
    Mặc định: tuyến `content_build` của gateway (GEMINI_BUILD_MODEL rồi GEMINI_BUILD_FALLBACK_MODEL),
    có thử lại khi 503 và chuyển sang model dự phòng.
    """
    if model_provider or model_id:
        return {"task_type": task_type, "model_provider": model_provider, "model_id": model_id, "single_attempt": True}
    return {"task_type": "content_build", "model_provider": "google"}


def filter_enriched_outline(
    enriched: EnrichedOutline,
    items: Sequence[WorkbenchApprovedOutlineItem],
    offered_ids: Sequence[str],
) -> tuple[list[WorkbenchApprovedOutlineItem], int]:
    """Giữ nguyên mọi ý gốc đã duyệt và chỉ nối thêm ý mới của đúng các Mục đã gửi đi.

    Ý rỗng, trùng ý đã có hoặc vượt giới hạn mỗi Mục thì bị loại; ý quá dài bị cắt.
    Trả (các Mục với points = ý gốc + ý mới, số ý bị loại).
    """
    returned = [entry.item_id for entry in enriched.items]
    if sorted(returned) != sorted(offered_ids):
        raise ValueError(
            f"Đầu ra làm giàu nội dung không khớp Dàn ý đã duyệt (đã gửi các Mục {list(offered_ids)}, nhận lại {returned})."
        )

    by_id = {item.item_id: item for item in items}
    dropped = 0
    new_by_id: dict[str, list[str]] = {}
    for entry in enriched.items:
        seen = {point.strip() for point in by_id[entry.item_id].points}
        accepted: list[str] = []
        for raw in entry.new_points:
            text = raw[:MAX_NEW_POINT_CHARS].strip()
            if not text or text in seen or len(accepted) >= MAX_NEW_POINTS_PER_ITEM:
                dropped += 1
                continue
            seen.add(text)
            accepted.append(text)
        new_by_id[entry.item_id] = accepted

    result = [item.model_copy(update={"points": [*item.points, *new_by_id.get(item.item_id, [])]}) for item in items]
    return result, dropped


def deepen_outline(
    *,
    title: str,
    sgk: str | None,
    items: Sequence[WorkbenchApprovedOutlineItem],
) -> DeepenedOutline:
    """Bước 2 của luồng bài giảng: một lượt Gemini đề xuất ý lý thuyết bổ sung cho từng Mục "Kiến thức trọng tâm".

    Mọi exception được ghi nguyên loại, thông điệp và traceback vào log rồi ném lại để route phân loại
    thành lỗi 503 (ADR 0001); Dàn ý đã duyệt của giáo viên không bị đổi.
    """
    with tracing.observe_role(
        CONTENT_DEEPENER_PROMPT.name,
        prompt_name=CONTENT_DEEPENER_PROMPT.name,
        prompt_version=CONTENT_DEEPENER_PROMPT.version,
        input_data={"items_count": len(items)},
    ) as role_obs:
        targets = [item for item in items if item.kind in ONLY_DEEPEN_KINDS]
        if not targets:
            logger.info("[content_deepen] Bài «%s» không có Mục kiến thức trọng tâm; giữ nguyên Dàn ý.", title)
            role_obs.set_output({"new_points_kept": 0, "skipped": "no_targets"})
            return DeepenedOutline(items=list(items))

        prompt = json.dumps({
            "tiêu đề": title,
            "bài SGK": sgk,
            "mục dàn ý": [
                {"item_id": item.item_id, "kind": item.kind, "title": item.title, "points": list(item.points)}
                for item in targets
            ],
        }, ensure_ascii=False)

        try:
            enriched = EnrichedOutline.model_validate(llm_gateway.generate_structured(
                prompt=prompt,
                system_prompt=CONTENT_DEEPENER_PROMPT.system_prompt,
                response_schema=EnrichedOutline,
                task_type="content_deepen",
                temperature=0.3,
                model_provider="google",
                role_name=CONTENT_DEEPENER_PROMPT.name,
                prompt_name=CONTENT_DEEPENER_PROMPT.name,
                prompt_version=CONTENT_DEEPENER_PROMPT.version,
            ))
            deepened, dropped = filter_enriched_outline(enriched, items, [item.item_id for item in targets])
        except Exception:
            logger.exception("[content_deepen] Bước làm giàu nội dung thất bại cho bài «%s»", title)
            raise

        if dropped:
            logger.warning(
                "[content_deepen] Loại %d ý rỗng, trùng ý gốc hoặc vượt giới hạn cho bài «%s».", dropped, title,
            )
        role_obs.set_output({
            "new_points_kept": sum(len(d.points) - len(o.points) for d, o in zip(deepened, items)),
            "new_points_dropped": dropped,
        })
        return DeepenedOutline(items=deepened)
