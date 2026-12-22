"""Render requests carry local content; a capability is not an expert confirmation."""
from typing import Literal

from pydantic import Field, JsonValue, model_validator

from lessonai.schemas.self_study_scenes import Strict


class RenderScene(Strict):
    title: str = Field(max_length=200)
    stage: Literal["visual", "definition", "example", "practice", "application", "advanced"]
    blocks: list[dict[str, JsonValue]] = Field(min_length=1, max_length=12)
    status: Literal["ready", "needs_review", "blocked"]


class RenderAuthorizationRequest(Strict):
    lesson_id: str = Field(min_length=1, max_length=128)
    version_id: str = Field(min_length=1, max_length=128)
    scene_id: str = Field(min_length=1, max_length=128)
    block_index: int = Field(ge=0, le=11)
    content_fingerprint: str = Field(pattern=r"^[0-9a-f]{64}$")
    scene: RenderScene


class RenderAuthorizationResponse(Strict):
    render_token: str
    content_fingerprint: str


class RenderViewport(Strict):
    x_min: float = Field(ge=-1e6, le=1e6, allow_inf_nan=False)
    x_max: float = Field(ge=-1e6, le=1e6, allow_inf_nan=False)

    @model_validator(mode="after")
    def ordered(self):
        if self.x_min >= self.x_max:
            raise ValueError("Khung nhìn cần x_min < x_max.")
        return self


class RenderRequest(RenderAuthorizationRequest):
    render_token: str = Field(min_length=1, max_length=4096)
    viewport: RenderViewport | None = None


class RenderResponse(Strict):
    kind: Literal["graph", "bbt", "solid", "oxyz"]
    content_fingerprint: str
    block_index: int
    data: dict[str, JsonValue]
