"""Contracts for the content-deepening step between an approved Dàn ý and the final slides/lesson plan (ADR 0014)."""
from pydantic import BaseModel, ConfigDict, Field

from lessonai.schemas.workbench_outline import Text


class EnrichedOutlineItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_id: Text
    # Ý lý thuyết bổ sung do model tự viết từ kiến thức của nó: chưa có nguồn, chưa có module kiểm chứng.
    new_points: list[Text] = Field(default_factory=list)


class EnrichedOutline(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[EnrichedOutlineItem]
