"""Connection/Assignment config (P1 slice 5, ADR 0015): atomic revision, không lộ secret, owner-gated."""
import pytest
from fastapi.testclient import TestClient

from lessonai.main import create_app


@pytest.fixture()
def owner_client(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path))
    with TestClient(create_app()) as client:
        assert client.post("/api/v1/session").status_code == 200
        yield client


def connection(**overrides):
    base = {"id": "c1", "preset_id": "openai", "label": "", "base_url": None,
            "region": None, "secret_ref": "OPENAI_API_KEY", "allowed_models": ["gpt-4o-mini"]}
    return {**base, **overrides}


def test_config_without_owner_is_rejected():
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/providers/config").status_code == 401
        assert client.post("/api/v1/providers/config", json={
            "expected_revision": 0, "connections": [], "assignments": []}).status_code == 401


def test_empty_config_starts_at_revision_zero(owner_client):
    response = owner_client.get("/api/v1/providers/config")
    assert response.status_code == 200
    assert response.json() == {"revision": 0, "connections": [], "assignments": []}


def test_saving_a_connection_bumps_the_revision_and_never_returns_a_secret_value(owner_client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-should-never-appear-in-response")
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection()], "assignments": []})
    assert response.status_code == 200
    body = response.json()
    assert body["revision"] == 1
    assert body["connections"] == [{**connection(), "secret_configured": True}]
    assert "sk-should-never-appear-in-response" not in response.text


def test_secret_configured_is_false_when_the_env_var_is_unset(owner_client, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection()], "assignments": []})
    assert response.json()["connections"][0]["secret_configured"] is False


def test_secret_ref_rejects_a_pasted_api_key_instead_of_an_env_var_name(owner_client):
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0,
        "connections": [connection(secret_ref="sk-proj-not-an-env-var-name")],
        "assignments": [],
    })
    assert response.status_code == 422


def test_unknown_preset_id_is_rejected_with_422(owner_client):
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection(preset_id="does-not-exist")], "assignments": []})
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "provider_config_invalid"


def test_duplicate_connection_ids_are_rejected(owner_client):
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0,
        "connections": [connection(id="dup"), connection(id="dup")],
        "assignments": [],
    })
    assert response.status_code == 422


def test_an_assignment_pointing_at_a_connection_that_does_not_exist_is_rejected(owner_client):
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [],
        "assignments": [{"task": "chat", "primary_connection_id": "ghost", "primary_model": "m"}],
    })
    assert response.status_code == 422


def test_a_valid_assignment_round_trips(owner_client):
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection()],
        "assignments": [{"task": "chat", "primary_connection_id": "c1", "primary_model": "gpt-4o-mini",
                          "fallback_connection_id": None, "fallback_model": None, "enabled": True}],
    })
    assert response.status_code == 200
    assert response.json()["assignments"][0]["task"] == "chat"


@pytest.mark.parametrize("half", [{"fallback_connection_id": "c1"}, {"fallback_model": "gpt-4o-mini"}])
def test_half_a_fallback_is_refused_instead_of_being_left_out_of_every_call(owner_client, half):
    response = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection()],
        "assignments": [{"task": "chat", "primary_connection_id": "c1", "primary_model": "gpt-4o-mini", **half}],
    })
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "provider_config_invalid"
    assert "cả kết nối dự phòng và model dự phòng" in response.json()["detail"]["message"]


def test_a_stale_expected_revision_is_a_409_conflict_and_does_not_overwrite(owner_client):
    owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection()], "assignments": []})

    conflict = owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection(id="c2")], "assignments": []})
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["code"] == "provider_config_conflict"
    assert conflict.json()["detail"]["current_revision"] == 1

    still_there = owner_client.get("/api/v1/providers/config")
    assert [c["id"] for c in still_there.json()["connections"]] == ["c1"]


def test_check_reports_unknown_connection():
    with TestClient(create_app()) as client:
        client.post("/api/v1/session")
        response = client.post("/api/v1/providers/check", json={"connection_id": "ghost"})
    assert response.json() == {
        "connection_id": "ghost", "mode": "config_only", "status": "unknown_connection",
        "detail": "Không tìm thấy connection này.",
    }


def test_check_is_ready_only_when_the_env_var_is_actually_set(owner_client, monkeypatch):
    owner_client.post("/api/v1/providers/config", json={
        "expected_revision": 0, "connections": [connection()], "assignments": []})

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    not_ready = owner_client.post("/api/v1/providers/check", json={"connection_id": "c1"})
    assert not_ready.json()["status"] == "unconfigured"

    monkeypatch.setenv("OPENAI_API_KEY", "whatever")
    ready = owner_client.post("/api/v1/providers/check", json={"connection_id": "c1"})
    assert ready.json()["status"] == "ready"


def test_check_never_accepts_a_live_mode_in_this_slice(owner_client):
    response = owner_client.post("/api/v1/providers/check", json={"connection_id": "c1", "mode": "live"})
    assert response.status_code == 422


# ---------------------------------------------------------------- a key of one's own per connection is not supported yet

@pytest.mark.parametrize("preset, key_env", [("google", "GEMINI_API_KEY"), ("groq", "GROQ_API_KEY")])
def test_a_key_name_that_would_have_no_effect_is_refused_and_names_the_one_that_works(owner_client, preset, key_env):
    def save(secret_ref):
        return owner_client.post("/api/v1/providers/config", json={
            "expected_revision": 0, "connections": [connection(preset_id=preset, secret_ref=secret_ref)], "assignments": []})
    refused = save("MY_OWN_KEY")
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "provider_config_invalid"
    assert key_env in refused.json()["detail"]["message"] and "chưa hỗ trợ" in refused.json()["detail"]["message"]
    assert owner_client.get("/api/v1/providers/config").json()["revision"] == 0, "nothing was saved"
    assert save(key_env).status_code == 200


def test_check_does_not_call_a_connection_saved_earlier_with_such_a_name_ready(owner_client, monkeypatch):
    from lessonai.core import provider_settings as storage
    monkeypatch.setenv("MY_OWN_KEY", "set-but-never-used")
    storage.write(0, [connection(preset_id="groq", secret_ref="MY_OWN_KEY")], [])
    answer = owner_client.post("/api/v1/providers/check", json={"connection_id": "c1"}).json()
    assert answer["status"] == "unconfigured" and "GROQ_API_KEY" in answer["detail"]
