"""Service layer for provider catalog/config (ADR 0015)."""
from lessonai.core.provider_catalog import ALL_PRESETS
from lessonai.schemas.provider_settings import PresetView, ProviderCatalogResponse


def list_catalog() -> ProviderCatalogResponse:
    return ProviderCatalogResponse(presets=[
        PresetView(id=p.id, capability=p.capability, adapter=p.adapter,
                   support_status=p.support_status, cost_label=p.cost_label, note=p.note)
        for p in ALL_PRESETS
    ])
