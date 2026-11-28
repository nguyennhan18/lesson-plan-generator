"""Contracts for the content-deepening step between an approved Dàn ý and the final slides/lesson plan (ADR 0014)."""
from pydantic import BaseModel, ConfigDict, Field

from lessonai.schemas.workbench_outline import Text


class EnrichedOutlineItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_id: Text
    # Số thứ tự các "tuyên bố có nguồn" của Mục này mà model thấy liên quan. Model không viết lại nội dung
    # và không ghi URL: văn bản và nguồn của ý mới lấy nguyên từ tuyên bố mà Google đã gắn nguồn.
    claim_ids: list[int] = Field(default_factory=list)


class EnrichedOutline(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[EnrichedOutlineItem]
