"""#89: owner-bound render capabilities through HTTP, with real math/renderers."""
from copy import deepcopy

import pytest
from fastapi.testclient import TestClient

from lessonai.core.hashing import fingerprint
from lessonai.main import create_app

BASE = "/api/v1/self-study/visuals"


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path))


def browser(enroll=True):
    client = TestClient(create_app())
    assert client.post("/api/v1/session").status_code == 200
    if enroll:
        assert client.post("/api/v1/self-study/recovery", json={"action": "enroll"}).status_code == 200
    return client


def request(kind="graph", data=None):
    scene = {"title": "Đồ thị", "stage": "visual", "blocks": [
        {"kind": "visual", "visual": {"kind": kind, "data": data or {"expression": "x^3-3*x", "domain": ""}}},
    ]}
    return {"lesson_id": "lesson-1", "version_id": "version-1", "scene_id": "scene-1", "block_index": 0,
            "scene": {**scene, "status": "needs_review"}, "content_fingerprint": fingerprint({"rules": 1, **scene})}


def authorize(client, body):
    reply = client.post(f"{BASE}/authorize", json=body)
    assert reply.status_code == 200, reply.text
    return reply.json()["render_token"]


def test_render_graph_returns_real_samples_without_confirming_the_scene():
    client, body = browser(), request()
    original = deepcopy(body)
    token = authorize(client, body)
    reply = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert reply.status_code == 200, reply.text
    result = reply.json()
    assert result["kind"] == "graph"
    assert result["content_fingerprint"] == body["content_fingerprint"]
    points = [point for segment in result["data"]["segments"] for point in segment]
    assert len(points) > 10
    for x, y in points:
        assert y == pytest.approx(x**3 - 3*x)
    assert "evidence" not in result and "confirmation" not in result
    assert body == original


def reseal(body):
    scene = body["scene"]
    body["content_fingerprint"] = fingerprint({key: value for key, value in {"rules": 1, **scene}.items() if key != "status"})
    return body


@pytest.mark.parametrize("fault", ["blocked", "forged_ready", "domain"])
def test_refuse_blocked_or_unsupported_content_even_if_client_claims_ready(fault):
    client, body = browser(), request()
    if fault == "blocked":
        body["scene"]["status"] = "blocked"
    elif fault == "forged_ready":
        body["scene"]["status"] = "ready"
        body["scene"]["blocks"].append({"kind": "formula", "latex": "1", "claim": {
            "function": {"expression": "x^2", "variable": "x", "parameters": []},
            "kind": "derivative", "expression": "3*x",
        }})
    else:
        body["scene"]["blocks"][0]["visual"]["data"]["domain"] = "x > 0"
    reseal(body)
    reply = client.post(f"{BASE}/authorize", json=body)
    assert reply.status_code == 409, reply.text
    assert set(reply.json()["detail"]) == {"code", "message", "request_id"}
    assert reply.headers["X-Request-ID"] == reply.json()["detail"]["request_id"]


def test_bbt_reuses_machine_proofs_for_the_table_not_expert_confirmation():
    client, body = browser(), request("bbt", {"expression": "x^3-3*x"})
    token = authorize(client, body)
    reply = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert reply.status_code == 200, reply.text
    table = reply.json()["data"]
    assert table["status"] == "verified"
    assert table["yp_row"] == ["+", "0", "−", "0", "+"]  # includes the two stationary-point columns
    assert [event["x_label"] for event in table["events"]] == ["−1", "1"]
    assert all(claim["status"] == "verified" for claim in table["claims"])


@pytest.mark.parametrize("polyhedron,volume", [
    ("cube", 8), ("square_pyramid_regular", 4), ("square_pyramid_at_a", 4),
])
def test_three_supported_solids_have_real_geometry(polyhedron, volume):
    client = browser()
    body = request("solid", {"polyhedron_type": polyhedron, "base_edge": 2, "height": 2 if polyhedron == "cube" else 3})
    token = authorize(client, body)
    reply = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert reply.status_code == 200, reply.text
    geometry = reply.json()["data"]
    assert geometry["vertices"]["A"] == [0, 0, 0]
    assert geometry["vertices"]["C"] == [2, 2, 0]
    assert geometry["measurements"]["volume"] == volume
    assert geometry["edges"] and geometry["faces"]


def test_oxyz_preserves_coordinates():
    client = browser()
    body = request("oxyz", {"objects": [{"type": "point", "label": "A", "coords": [1, 2, 3]}]})
    token = authorize(client, body)
    reply = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert reply.status_code == 200, reply.text
    assert reply.json()["data"]["objects"][0]["coords"] == [1, 2, 3]


def test_owner_session_recovery_and_revocation_are_required_for_both_operations():
    body = request()
    anonymous = TestClient(create_app())
    assert anonymous.post(f"{BASE}/authorize", json=body).status_code == 401
    unbound = browser(enroll=False)
    assert unbound.post(f"{BASE}/authorize", json=body).json()["detail"]["code"] == "recovery_required"
    mine, other = browser(), browser()
    token = authorize(mine, body)
    payload = {**body, "render_token": token}
    assert other.post(f"{BASE}/render", json=payload).status_code == 409
    assert mine.post("/api/v1/self-study/recovery", json={"action": "revoke"}).status_code == 200
    assert mine.post(f"{BASE}/render", json=payload).status_code == 401
    assert mine.post(f"{BASE}/authorize", json=body).status_code == 401


@pytest.mark.parametrize("changed", ["lesson_id", "version_id", "scene_id", "block_index", "fingerprint", "content", "token", "blocked"])
def test_capability_cannot_be_reused_for_changed_context(changed):
    client, body = browser(), request()
    token = authorize(client, body)
    if changed in ("lesson_id", "version_id", "scene_id"):
        body[changed] = "different"
    elif changed == "block_index":
        body[changed] = 1
    elif changed == "fingerprint":
        body["content_fingerprint"] = "0" * 64
    elif changed == "content":
        body["scene"]["blocks"][0]["visual"]["data"]["expression"] = "x^2"
        reseal(body)
    elif changed == "blocked":
        body["scene"]["status"] = "blocked"
    else:
        token += "changed"
    reply = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert reply.status_code == 409, reply.text
    assert set(reply.json()["detail"]) == {"code", "message", "request_id"}


def test_fingerprint_is_recomputed_before_authorizing_and_rendering():
    client, body = browser(), request()
    token = authorize(client, body)
    body["scene"]["title"] = "Đã đổi"
    assert client.post(f"{BASE}/authorize", json=body).status_code == 409
    assert client.post(f"{BASE}/render", json={**body, "render_token": token}).status_code == 409


def test_render_and_teacher_capabilities_are_not_interchangeable():
    client, body = browser(), request()
    token = authorize(client, body)
    old = {"kind": "graph", "project_id": "p1", "item_id": "i1", "source": {"title": "Đồ thị"},
           "expression": "x^3-3*x", "x_min": -5, "x_max": 5}
    confirmed = client.post("/api/v1/visuals/confirm", json=old)
    assert confirmed.status_code == 200
    old_token = confirmed.json()["requirement_token"]
    assert client.post(f"{BASE}/render", json={**body, "render_token": old_token}).status_code == 409
    for endpoint in ("graph/sample", "bbt", "scene"):
        for requirement in ({}, {"requirement_token": token}):
            assert client.post(f"/api/v1/visuals/{endpoint}", json={**old, **requirement}).status_code == 409
    assert client.post("/api/v1/visuals/graph/sample", json={**old, "requirement_token": old_token}).status_code == 200
    result = client.post("/api/v1/self-study/confirmations/verify", json={"items": [{
        "token": token, "scope": "scene", "subject_id": body["scene_id"], "content_fingerprint": body["content_fingerprint"],
    }]})
    assert result.status_code == 200, result.text
    assert result.json()["items"][0]["status"] == "invalid"
    for kind in ("machine_proof", "teacher_confirmation"):
        evidence = client.post("/api/v1/self-study/assessment/verify", json={
            "question_fingerprint": body["content_fingerprint"], "evidence": [{
                "evidence_id": "e1", "question_id": "q1", "question_fingerprint": body["content_fingerprint"],
                "issued_at": "2026-12-04T00:00:00Z", "kind": kind, "signature": token,
            }],
        })
        assert evidence.status_code == 200, evidence.text
        assert evidence.json()["evidence"][0]["status"] == "unknown"


@pytest.mark.parametrize("kind,data", [
    ("solid", {"polyhedron_type": "sphere", "base_edge": 2}),
    ("oxyz", {"objects": [{"type": "vector", "coords": [0, 0, 0]}]}),
    ("graph", {"expression": "__import__('os')"}),
])
def test_unsupported_and_unsafe_figures_stay_blocked(kind, data):
    client, body = browser(), request(kind, data)
    assert client.post(f"{BASE}/authorize", json=body).status_code == 409


def test_viewport_changes_only_sampling_window_and_errors_preserve_the_capability():
    client, body = browser(), request()
    token = authorize(client, body)
    payload = {**body, "render_token": token}
    invalid = client.post(f"{BASE}/render", json={**payload, "viewport": {"x_min": 2, "x_max": -2}})
    assert invalid.status_code == 422
    rendered = client.post(f"{BASE}/render", json={**payload, "viewport": {"x_min": -2, "x_max": 2}})
    assert rendered.status_code == 200, rendered.text
    assert rendered.json()["data"]["x_min"] == -2
    assert rendered.json()["data"]["x_max"] == 2
    assert rendered.json()["content_fingerprint"] == body["content_fingerprint"]


def test_render_failure_has_no_placeholder_and_does_not_poison_other_figures():
    client, body = browser(), request("bbt", {"expression": "sin(x)"})
    token = authorize(client, body)
    failed = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert failed.status_code == 409
    assert set(failed.json()) == {"detail"}
    good = request("solid", {"polyhedron_type": "cube", "base_edge": 2})
    good_token = authorize(client, good)
    assert client.post(f"{BASE}/render", json={**good, "render_token": good_token}).status_code == 200


def test_real_worker_error_keeps_envelope_and_same_token_can_retry_a_valid_viewport():
    client, body = browser(), request("graph", {"expression": "sqrt(x)"})
    token = authorize(client, body)
    payload = {**body, "render_token": token}
    failed = client.post(f"{BASE}/render", json={**payload, "viewport": {"x_min": -5, "x_max": -1}})
    assert failed.status_code == 422, failed.text
    assert failed.json()["detail"]["code"] == "job_failed"
    assert set(failed.json()["detail"]) == {"code", "message", "request_id"}
    retried = client.post(f"{BASE}/render", json={**payload, "viewport": {"x_min": 1, "x_max": 4}})
    assert retried.status_code == 200, retried.text
    assert retried.json()["data"]["segments"][0][0] == [1, 1]


def test_a_graph_scene_carrying_a_migrated_user_image_renders_without_becoming_evidence():
    from tests.test_self_study_scenes import user_image
    client, body = browser(), request()
    body["scene"]["blocks"].append(user_image())
    reseal(body)
    token = authorize(client, body)
    reply = client.post(f"{BASE}/render", json={**body, "render_token": token})
    assert reply.status_code == 200, reply.text
    assert "evidence" not in reply.json() and "confirmation" not in reply.json()


def test_a_damaged_user_image_or_a_source_figure_still_stops_the_render():
    from tests.test_self_study_scenes import user_image
    client = browser()
    for extra in ({**user_image(), "image": {**user_image()["image"], "sha256": "0" * 64}}, {"kind": "source_figure"}):
        body = request()
        body["scene"]["blocks"].append(extra)
        reseal(body)
        assert client.post(f"{BASE}/authorize", json=body).status_code == 409
