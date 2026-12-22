from fastapi import APIRouter, Depends, HTTPException

from lessonai.core.ownership import require_owner
from lessonai.schemas.provider_settings import (
    ProviderCatalogResponse,
    ProviderCheckRequest,
    ProviderCheckResponse,
    ProviderConfigResponse,
    ProviderConfigUpdateRequest,
)
from lessonai.services.provider_settings import (
    ConfigConflict,
    ProviderConfigInvalid,
    check_connection,
    get_provider_config,
    list_catalog,
    update_provider_config,
)

router = APIRouter(prefix="/api/v1/providers", tags=["Provider catalog"])


@router.get("/catalog", response_model=ProviderCatalogResponse)
def catalog():
    """Preset metadata only: no secret, no network call, no owner required."""
    return list_catalog()


@router.get("/config", response_model=ProviderConfigResponse)
def get_config(owner=Depends(require_owner)):
    """Connections đã che bí mật (chỉ secret_ref + có đặt biến môi trường chưa) và assignments."""
    return get_provider_config()


@router.post("/config", response_model=ProviderConfigResponse)
def post_config(payload: ProviderConfigUpdateRequest, owner=Depends(require_owner)):
    """Lưu cấu hình; không tự gọi vendor. 409 nếu expected_revision đã cũ (hai tab/hai phiên)."""
    try:
        return update_provider_config(payload)
    except ProviderConfigInvalid as error:
        raise HTTPException(422, detail={"code": "provider_config_invalid", "message": str(error)}) from error
    except ConfigConflict as error:
        raise HTTPException(409, detail={
            "code": "provider_config_conflict",
            "message": "Cấu hình đã bị thay đổi ở nơi khác trước đó. Tải lại rồi áp lại thay đổi của bạn.",
            "current_revision": error.current["revision"],
        }) from error


@router.post("/check", response_model=ProviderCheckResponse)
def post_check(payload: ProviderCheckRequest, owner=Depends(require_owner)):
    """`mode="config_only"` (duy nhất hỗ trợ): không gọi mạng, không tốn quota."""
    return check_connection(payload.connection_id)
