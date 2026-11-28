"""Làm giàu Dàn ý đã duyệt bằng ý mới có nguồn web thật trước khi dựng Bộ slide / Kế hoạch bài dạy (ADR 0014)."""
import contextvars
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Sequence

from lessonai.llm import tracing
from lessonai.llm.gateway import GEMINI_BUILD_MODEL, GroundedClaim, llm_gateway
from lessonai.prompts.roles import CONTENT_DEEPENER_PROMPT
from lessonai.schemas.enriched_outline import EnrichedOutline
from lessonai.schemas.provenance import WebSourceRef
from lessonai.schemas.workbench_slides import WorkbenchApprovedOutlineItem

logger = logging.getLogger("lessonai.content_deepen")

MAX_NEW_POINTS_PER_ITEM = 3
MAX_NEW_POINT_CHARS = 300
MAX_CLAIMS_PER_ITEM = 10
MAX_QUERY_CHARS = 400
# Mỗi lượt tìm nguồn là một lượt gọi Gemini. 1 = gọi tuần tự, lượt sau chỉ bắn đi sau khi lượt trước
# xong hẳn — tránh dồn nhiều request vào cùng một thời điểm và chạm trần quota theo phút (free tier).
RESEARCH_WORKERS = 1
# Chỉ tra cứu các Mục là lý thuyết/khái niệm/công thức/kiến thức trọng tâm của bài; các Mục khởi động,
# luyện tập, trắc nghiệm hay tổng kết không cần nguồn ngoài, nên bỏ qua để đỡ tốn lượt Gemini.
ONLY_RESEARCH_KINDS = {"Kiến thức trọng tâm"}


@dataclass(frozen=True)
class DeepenedOutline:
    items: list[WorkbenchApprovedOutlineItem]
    web_sources: list[WebSourceRef]


def final_build_model(model_provider: str | None, model_id: str | None) -> tuple[str | None, str | None]:
    """Model của bước dựng sản phẩm cuối: lựa chọn tay trong Cài đặt nếu có, mặc định Gemini model dựng (ADR 0014)."""
    if model_provider or model_id:
        return model_provider, model_id
    return "google", GEMINI_BUILD_MODEL


def _research_query(title: str, sgk: str | None, item: WorkbenchApprovedOutlineItem) -> str:
    parts = [f"{title} (Toán 12, {sgk or ''})".strip(), item.title, *(p for p in item.points if p.strip())]
    return "; ".join(parts)[:MAX_QUERY_CHARS]


def filter_enriched_outline(
    enriched: EnrichedOutline,
    items: Sequence[WorkbenchApprovedOutlineItem],
    claims_by_item: dict[str, list[GroundedClaim]],
) -> tuple[list[WorkbenchApprovedOutlineItem], list[WebSourceRef], int]:
    """Giữ nguyên mọi ý gốc đã duyệt; ý mới là nguyên văn tuyên bố có nguồn mà model chọn theo số thứ tự.

    Số thứ tự không có trong danh sách của đúng Mục đó, tuyên bố trùng ý đã có hoặc vượt giới hạn thì bị loại.
    Trả (các Mục với points = ý gốc + ý mới, nguồn thật sự được trích, số lựa chọn bị loại).
    """
    returned = [entry.item_id for entry in enriched.items]
    offered = [item_id for item_id, claims in claims_by_item.items() if claims]
    if sorted(returned) != sorted(offered):
        raise ValueError(
            f"Đầu ra làm giàu nội dung không khớp Dàn ý đã duyệt (đã gửi các Mục {offered}, nhận lại {returned})."
        )

    by_id = {item.item_id: item for item in items}
    dropped = 0
    cited: dict[str, str] = {}
    new_by_id: dict[str, list[str]] = {}
    for entry in enriched.items:
        claims = claims_by_item[entry.item_id]
        seen = {point.strip() for point in by_id[entry.item_id].points}
        accepted: list[str] = []
        for claim_id in dict.fromkeys(entry.claim_ids):
            if not 1 <= claim_id <= len(claims):
                dropped += 1
                continue
            claim = claims[claim_id - 1]
            text = claim.text[:MAX_NEW_POINT_CHARS].strip()
            if text in seen or len(accepted) >= MAX_NEW_POINTS_PER_ITEM:
                dropped += 1
                continue
            seen.add(text)
            url, source_title = claim.sources[0]
            cited.setdefault(url, source_title)
            accepted.append(f"{text} (nguồn: {url})")
        new_by_id[entry.item_id] = accepted

    result = [item.model_copy(update={"points": [*item.points, *new_by_id.get(item.item_id, [])]}) for item in items]
    return result, [WebSourceRef(url=url, title=title) for url, title in cited.items()], dropped


def _research_each_item(title: str, sgk: str | None, targets: Sequence[WorkbenchApprovedOutlineItem]):
    def research(item: WorkbenchApprovedOutlineItem):
        try:
            grounded = llm_gateway.research_grounded(
                _research_query(title, sgk, item),
                role_name="web_research.content_deepen",
            )
        except Exception:
            logger.exception("[content_deepen] Bước 2a (tìm nguồn web) thất bại ở Mục «%s» của bài «%s»", item.title, title)
            raise
        return item.item_id, grounded.claims[:MAX_CLAIMS_PER_ITEM]

    with ThreadPoolExecutor(max_workers=RESEARCH_WORKERS) as pool:
        futures = [pool.submit(contextvars.copy_context().run, research, item) for item in targets]
        try:
            return dict(future.result() for future in futures)
        except Exception:
            pool.shutdown(wait=False, cancel_futures=True)
            raise


def deepen_outline(
    *,
    title: str,
    sgk: str | None,
    items: Sequence[WorkbenchApprovedOutlineItem],
) -> DeepenedOutline:
    """Bước 2 của luồng bài giảng: 2a tìm nguồn theo từng Mục (bắt buộc, lỗi thì dừng) rồi 2b chọn ý có nguồn.

    Mọi exception được ghi nguyên loại, thông điệp và traceback vào log rồi ném lại để route phân loại
    thành lỗi 503 (ADR 0001); Dàn ý đã duyệt của giáo viên không bị đổi.
    """
    with tracing.observe_role(
        CONTENT_DEEPENER_PROMPT.name,
        prompt_name=CONTENT_DEEPENER_PROMPT.name,
        prompt_version=CONTENT_DEEPENER_PROMPT.version,
        input_data={"items_count": len(items)},
    ) as role_obs:
        targets = [item for item in items if item.kind in ONLY_RESEARCH_KINDS]
        claims_by_item = _research_each_item(title, sgk, targets) if targets else {}
        offered = {item_id: claims for item_id, claims in claims_by_item.items() if claims}

        if not offered:
            # Google Search chạy được nhưng không có tuyên bố nào gắn được nguồn: khỏi tốn lượt 2b.
            logger.info("[content_deepen] Không có tuyên bố có nguồn nào cho bài «%s»; giữ nguyên Dàn ý.", title)
            role_obs.set_output({"claims": 0, "new_points_kept": 0, "skipped": "no_claims"})
            return DeepenedOutline(items=list(items), web_sources=[])

        prompt = json.dumps({
            "tiêu đề": title,
            "bài SGK": sgk,
            "mục dàn ý": [
                {
                    "item_id": item.item_id,
                    "kind": item.kind,
                    "title": item.title,
                    "points": list(item.points),
                    "claims": [{"id": n, "text": claim.text} for n, claim in enumerate(offered[item.item_id], 1)],
                }
                for item in items
                if item.item_id in offered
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
                single_attempt=True,
                role_name=CONTENT_DEEPENER_PROMPT.name,
                prompt_name=CONTENT_DEEPENER_PROMPT.name,
                prompt_version=CONTENT_DEEPENER_PROMPT.version,
            ))
            deepened, web_sources, dropped = filter_enriched_outline(enriched, items, offered)
        except Exception:
            logger.exception("[content_deepen] Bước 2b (chọn ý có nguồn) thất bại cho bài «%s»", title)
            raise

        if dropped:
            logger.warning(
                "[content_deepen] Loại %d lựa chọn sai số thứ tự, trùng ý gốc hoặc vượt giới hạn cho bài «%s».",
                dropped, title,
            )
        role_obs.set_output({
            "claims": sum(len(claims) for claims in offered.values()),
            "new_points_kept": sum(len(d.points) - len(o.points) for d, o in zip(deepened, items)),
            "new_points_dropped": dropped,
        })
        return DeepenedOutline(items=deepened, web_sources=web_sources)
