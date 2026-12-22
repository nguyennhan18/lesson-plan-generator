"""Request and response contracts of the self-study task API (T05.1 #67, docs/architecture/self-study-mvp-t03.md)."""
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_CAP = 100


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OutlineTarget(Strict):
    kind: Literal["outline"]
    lesson_id: UUID
    goals: list[str] = Field(default_factory=list)
    learner_context: str = ""
    foundation_check: bool = False  # T05.2: người học muốn một Mục kiểm tra nền tảng ngắn (không bắt buộc)
    source_facts: list[dict] = Field(default_factory=list)  # #82: dữ kiện đã đối chiếu; máy chủ kiểm lại từng dữ kiện với nguồn của owner (source_facts.verify_facts)


class ItemRef(Strict):
    item_id: str
    title: str
    points: list[str] = Field(default_factory=list)
    scene_id: str | None = None  # set to redo exactly one existing scene of the Mục


class ScenesTarget(Strict):
    kind: Literal["scenes"]
    lesson_id: UUID
    outline_version_id: UUID
    item_ids: list[str] = Field(min_length=1)
    items: list[ItemRef] = Field(default_factory=list)  # T06: content of the selected Mục
    source_facts: list[dict] = Field(default_factory=list)  # #86: mỗi dữ kiện gắn một Mục bằng `item_id`; máy chủ kiểm lại như ở OutlineTarget


TaskTarget = Annotated[OutlineTarget | ScenesTarget, Field(discriminator="kind")]


class TaskInput(Strict):
    targets: list[TaskTarget] = Field(min_length=1)
    initial_cap: int = Field(ge=1, le=MAX_CAP)
    request_id: UUID


class EstimateRequest(Strict):
    targets: list[TaskTarget] = Field(min_length=1)


class EstimateResponse(BaseModel):
    estimated: int
    suggested_cap: int
    max_cap: int


class ActionRequest(Strict):
    request_id: UUID
    expected_revision: int = Field(ge=0)
    action: Literal["pause", "retry", "cancel", "grant_calls"]
    additional_calls: int | None = Field(default=None, ge=1, le=MAX_CAP)

    @model_validator(mode="after")
    def grant_needs_an_amount(self):
        if (self.action == "grant_calls") != (self.additional_calls is not None):
            raise ValueError("additional_calls bắt buộc và chỉ dùng cùng hành động grant_calls")
        return self


class ReceiptRequest(Strict):
    disposition: Literal["applied", "discarded"]
    input_fingerprint: str = Field(pattern=r"^[0-9a-f]{64}$")


class RecoveryRequest(Strict):
    action: Literal["enroll", "bind", "revoke"]


class RecoveryResponse(BaseModel):
    recovery_status: Literal["enrolled", "bound", "revoked"]


class Budget(BaseModel):
    estimated: int
    cap: int
    used: int
    max_cap: int


class Step(BaseModel):
    step_id: str
    lesson_id: str
    item_id: str | None = None
    kind: Literal["outline", "scenes"]
    depends_on_step_ids: list[str]
    input_fingerprint: str
    state: Literal["pending", "in_flight", "completed", "failed", "unknown", "cancelled"]
    result_id: str | None = None
    error_code: str | None = None


class Task(BaseModel):
    task_id: str
    revision: int
    state: Literal["queued", "running", "reconciling", "paused", "completed", "cancelled"]
    pause_reason: Literal["user", "cap_reached", "provider_error", "invalid_output", "recovery_exhausted", "configuration_error", "source_changed"] | None = None
    targets: list[dict]
    created_at: str
    updated_at: str
    budget: Budget
    steps: list[Step]


class TaskList(BaseModel):
    items: list[Task]
    next_cursor: str | None = None


class StepResult(BaseModel):
    result_id: str
    step_id: str
    input_fingerprint: str
    created_at: str
    payload: list


class ReceiptResponse(BaseModel):
    disposition: Literal["applied", "discarded"]
