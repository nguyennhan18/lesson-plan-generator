"""Pydantic contracts for provider catalog/config (ADR 0015). No secret value ever appears here."""
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from lessonai.core.provider_catalog import Capability, CostLabel, SupportStatus


class PresetView(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    capability: Capability
    adapter: str
    support_status: SupportStatus
    cost_label: CostLabel
    note: str


class ProviderCatalogResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    presets: list[PresetView]


# A plain shell-style env var name (e.g. "OPENAI_API_KEY"), never the secret value itself.
# Rejects pasted API keys by construction: real keys are lowercase/mixed-case and contain
# "-" (sk-proj-..., AIza...), which this pattern does not allow.
_ENV_VAR_NAME = re.compile(r"^[A-Z_][A-Z0-9_]*$")

TaskName = Literal["outline", "content_deepen", "content_build", "chat", "self_study_outline", "self_study_scenes"]


class ConnectionInput(BaseModel):
    """What the teacher submits. `secret_ref` names an env var; it never carries a key value."""
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    preset_id: str
    label: str = ""
    base_url: Optional[str] = None
    region: Optional[str] = None
    secret_ref: str
    allowed_models: list[str] = Field(default_factory=list)

    @field_validator("secret_ref")
    @classmethod
    def _secret_ref_must_be_an_env_var_name(cls, value: str) -> str:
        if not _ENV_VAR_NAME.match(value):
            raise ValueError(
                "secret_ref phải là TÊN biến môi trường (ví dụ OPENAI_API_KEY), "
                "không phải giá trị khóa API thật."
            )
        return value


class ConnectionView(ConnectionInput):
    """What `GET /providers/config` returns: the same shape plus whether the env var is set now."""
    secret_configured: bool


class Assignment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task: TaskName
    primary_connection_id: str
    primary_model: str
    fallback_connection_id: Optional[str] = None
    fallback_model: Optional[str] = None
    enabled: bool = True


class ProviderConfigResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int
    connections: list[ConnectionView]
    assignments: list[Assignment]


class ProviderConfigUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_revision: int
    connections: list[ConnectionInput]
    assignments: list[Assignment]


class ProviderCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connection_id: str
    # "live" is not implemented yet (ADR 0015 P1 scope): only a config-shape check, no network call.
    mode: Literal["config_only"] = "config_only"


class ProviderCheckResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connection_id: str
    mode: Literal["config_only"]
    status: Literal["ready", "unconfigured", "unknown_connection", "unknown_preset"]
    detail: str
