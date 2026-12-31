"""Service layer for provider catalog/config (ADR 0015).

Validates and resolves between the HTTP schema and `core/provider_settings.py`'s plain
dict storage. Owner is checked at the route; this layer only takes the already-authorized
request apart.
"""
import os

from lessonai.core import provider_settings as storage
from lessonai.core.provider_catalog import ALL_PRESETS, KEY_ENV
from lessonai.schemas.provider_settings import (
    Assignment,
    ConnectionInput,
    ConnectionView,
    PresetView,
    ProviderCatalogResponse,
    ProviderCheckResponse,
    ProviderConfigResponse,
    ProviderConfigUpdateRequest,
)

ConfigConflict = storage.ConfigConflict  # re-exported so routes only import this module


class ProviderConfigInvalid(ValueError):
    """The submitted connections/assignments do not resolve against the catalog or each other."""


def list_catalog() -> ProviderCatalogResponse:
    return ProviderCatalogResponse(presets=[
        PresetView(id=p.id, capability=p.capability, adapter=p.adapter,
                   support_status=p.support_status, cost_label=p.cost_label, note=p.note)
        for p in ALL_PRESETS
    ])


def _preset_ids() -> set[str]:
    return {p.id for p in ALL_PRESETS}


def _unusable_key_name(connection: ConnectionInput) -> str | None:
    """Why this connection's `secret_ref` would have no effect, or None. Presets with no working call yet may name any variable."""
    key_env = KEY_ENV.get(connection.preset_id)
    if key_env is None or connection.secret_ref == key_env:
        return None
    return (f"Kết nối '{connection.label or connection.id}' ({connection.preset_id}): chưa hỗ trợ khóa API riêng cho từng kết nối. "
            f"Máy chủ luôn gọi {connection.preset_id} bằng khóa trong biến {key_env}, nên tên '{connection.secret_ref}' không có tác dụng. "
            f"Hãy đổi thành {key_env}.")


def _connection_view(raw: dict) -> ConnectionView:
    connection = ConnectionInput.model_validate(raw)
    return ConnectionView(
        **connection.model_dump(),
        secret_configured=bool(os.getenv(connection.secret_ref)),
    )


def get_provider_config() -> ProviderConfigResponse:
    current = storage.read()
    return ProviderConfigResponse(
        revision=current["revision"],
        connections=[_connection_view(raw) for raw in current["connections"]],
        assignments=[Assignment.model_validate(raw) for raw in current["assignments"]],
    )


def _validate(connections: list[ConnectionInput], assignments: list[Assignment]) -> None:
    known_presets = _preset_ids()
    connection_ids = [c.id for c in connections]
    if len(connection_ids) != len(set(connection_ids)):
        raise ProviderConfigInvalid("Trùng id connection")
    for connection in connections:
        if connection.preset_id not in known_presets:
            raise ProviderConfigInvalid(f"preset_id '{connection.preset_id}' không có trong catalog")
        if problem := _unusable_key_name(connection):
            raise ProviderConfigInvalid(problem)
    known_connection_ids = set(connection_ids)
    for assignment in assignments:
        if assignment.primary_connection_id not in known_connection_ids:
            raise ProviderConfigInvalid(
                f"Assignment '{assignment.task}' trỏ tới connection '{assignment.primary_connection_id}' không tồn tại")
        if assignment.fallback_connection_id is not None and assignment.fallback_connection_id not in known_connection_ids:
            raise ProviderConfigInvalid(
                f"Assignment '{assignment.task}' trỏ tới connection dự phòng "
                f"'{assignment.fallback_connection_id}' không tồn tại")
        if bool(assignment.fallback_connection_id) != bool((assignment.fallback_model or "").strip()):
            raise ProviderConfigInvalid(  # the gateway leaves half a fallback out of the routes without a word
                f"Assignment '{assignment.task}' cần cả kết nối dự phòng và model dự phòng, hoặc bỏ trống cả hai")


def update_provider_config(payload: ProviderConfigUpdateRequest) -> ProviderConfigResponse:
    _validate(payload.connections, payload.assignments)
    new_config = storage.write(
        payload.expected_revision,
        [c.model_dump() for c in payload.connections],
        [a.model_dump() for a in payload.assignments],
    )
    return ProviderConfigResponse(
        revision=new_config["revision"],
        connections=[_connection_view(raw) for raw in new_config["connections"]],
        assignments=[Assignment.model_validate(raw) for raw in new_config["assignments"]],
    )


def check_connection(connection_id: str) -> ProviderCheckResponse:
    """`mode="config_only"`: no network call, ever. Only reports whether the config resolves."""
    current = storage.read()
    raw = next((c for c in current["connections"] if c["id"] == connection_id), None)
    if raw is None:
        return ProviderCheckResponse(connection_id=connection_id, mode="config_only",
                                      status="unknown_connection", detail="Không tìm thấy connection này.")
    connection = ConnectionInput.model_validate(raw)
    if connection.preset_id not in _preset_ids():
        return ProviderCheckResponse(connection_id=connection_id, mode="config_only",
                                      status="unknown_preset", detail="preset_id không còn trong catalog.")
    if problem := _unusable_key_name(connection):  # saved before such a name was refused
        return ProviderCheckResponse(connection_id=connection_id, mode="config_only", status="unconfigured", detail=problem)
    if not os.getenv(connection.secret_ref):
        return ProviderCheckResponse(
            connection_id=connection_id, mode="config_only", status="unconfigured",
            detail=f"Biến môi trường '{connection.secret_ref}' chưa được đặt trên máy này.")
    return ProviderCheckResponse(connection_id=connection_id, mode="config_only", status="ready",
                                  detail="Cấu hình hợp lệ và biến môi trường đã có giá trị. Chưa gọi vendor thật.")
