"""Pydantic contracts for provider catalog/config (ADR 0015). No secret value ever appears here."""
from pydantic import BaseModel, ConfigDict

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
