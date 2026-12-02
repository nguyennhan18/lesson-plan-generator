from fastapi import APIRouter

from lessonai.schemas.provider_settings import ProviderCatalogResponse
from lessonai.services.provider_settings import list_catalog

router = APIRouter(prefix="/api/v1/providers", tags=["Provider catalog"])


@router.get("/catalog", response_model=ProviderCatalogResponse)
def catalog():
    """Preset metadata only: no secret, no network call, no owner required."""
    return list_catalog()
