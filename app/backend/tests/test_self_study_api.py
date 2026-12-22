"""T05.1 (#67): recovery credential, owner-scoped task API, idempotency and error envelope (HTTP, fake provider)."""
import uuid

import pytest
from fastapi.testclient import TestClient

from lessonai.api.routes import self_study as routes
from lessonai.core.signing import config_dir
from lessonai.main import create_app
from lessonai.services.self_study.tasks import Executor, Route, StepOutput

BASE = "/api/v1/self-study"
LESSON = str(uuid.uuid4())


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "config"))
    for name in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.setenv(name, "")


class Provider(Executor):
    def __init__(self):
        self.calls = 0

    def routes(self, step):
        return [Route("fake", "primary")]

    def run(self, step, route):
        self.calls += 1
        return StepOutput(payload=[{"title": "Mục"}], input_tokens=3, output_tokens=2)


def browser():
    """A fresh browser profile: its own cookie jar against the same server code."""
    client = TestClient(create_app())
    assert client.post("/api/v1/session").status_code == 200
    return client


def enrolled():
    client = browser()
    assert client.post(f"{BASE}/recovery", json={"action": "enroll"}).json() == {"recovery_status": "enrolled"}
    return client


def body(cap=5, request_id=None):
    return {
        "targets": [{"kind": "outline", "lesson_id": LESSON, "goals": ["Đạo hàm"], "learner_context": "Lớp 12"}],
        "initial_cap": cap, "request_id": request_id or str(uuid.uuid4()),
    }


def restart_server():
    routes._services.clear()  # a new process has no cached service, only the files


def test_endpoints_need_a_session_then_a_bound_recovery_owner():
    client = TestClient(create_app())
    assert client.get(f"{BASE}/tasks").json()["detail"]["code"] == "session_expired"
    assert client.post("/api/v1/session").status_code == 200
    reply = client.get(f"{BASE}/tasks")
    assert reply.status_code == 401 and reply.json()["detail"]["code"] == "recovery_required"


def test_enroll_sets_a_host_only_httponly_strict_cookie_scoped_to_the_api():
    client = browser()
    reply = client.post(f"{BASE}/recovery", json={"action": "enroll"})
    cookie = reply.headers["set-cookie"].lower()
    assert "lessonai_recovery=" in cookie and "httponly" in cookie and "samesite=strict" in cookie
    assert f"path={BASE}" in cookie and "max-age=15552000" in cookie and "domain" not in cookie and "secure" not in cookie
    assert client.get(f"{BASE}/tasks").json() == {"items": []}


def test_two_tabs_on_one_session_share_the_owner_and_see_the_same_task():
    client = enrolled()
    created = client.post(f"{BASE}/tasks", json=body()).json()
    again = client.post(f"{BASE}/recovery", json={"action": "enroll"})  # the second tab registers on the same session
    assert again.status_code == 200 and again.json() == {"recovery_status": "enrolled"}
    assert [task["task_id"] for task in client.get(f"{BASE}/tasks").json()["items"]] == [created["task_id"]]


def test_after_a_server_restart_the_recovery_cookie_regains_the_same_tasks():
    client = enrolled()
    created = client.post(f"{BASE}/tasks", json=body()).json()
    credential = client.cookies.get("lessonai_recovery", path=BASE)
    assert credential

    restart_server()
    revived = TestClient(create_app())
    revived.cookies.set("lessonai_recovery", credential, path=BASE)
    assert revived.post("/api/v1/session").status_code == 200  # the 24 h session is new
    assert revived.get(f"{BASE}/tasks").json()["detail"]["code"] == "recovery_required"
    assert revived.post(f"{BASE}/recovery", json={"action": "bind"}).json() == {"recovery_status": "bound"}
    assert revived.get(f"{BASE}/tasks/{created['task_id']}").json()["task_id"] == created["task_id"]


def test_a_different_profile_cannot_read_or_control_the_task_and_ids_are_not_leaked():
    mine, theirs = enrolled(), enrolled()
    created = mine.post(f"{BASE}/tasks", json=body()).json()
    task_url = f"{BASE}/tasks/{created['task_id']}"
    assert theirs.get(task_url).status_code == 404
    assert theirs.get(f"{BASE}/tasks").json() == {"items": []}
    denied = theirs.post(f"{task_url}/actions", json={"request_id": str(uuid.uuid4()), "expected_revision": created["revision"], "action": "cancel"})
    assert denied.status_code == 404 and denied.json()["detail"]["code"] == "not_found"
    assert set(denied.json()["detail"]) == {"code", "message", "request_id"} and denied.headers["X-Request-ID"]
    assert mine.get(task_url).json()["state"] == "queued"
    with routes.get_service().store.read() as conn:
        owner = conn.execute("SELECT owner_id FROM owners LIMIT 1").fetchone()[0]
    assert owner not in mine.get(task_url).text and "recovery" not in mine.get(task_url).text.lower()


def test_bind_fails_for_missing_forged_revoked_and_expired_credentials():
    client = browser()
    assert client.post(f"{BASE}/recovery", json={"action": "bind"}).json()["detail"]["code"] == "recovery_required"
    client.cookies.set("lessonai_recovery", "gia-mao-khong-ton-tai", path=BASE)
    forged = client.post(f"{BASE}/recovery", json={"action": "bind"})
    assert forged.status_code == 401 and forged.json()["detail"]["code"] == "recovery_unavailable"

    owner_client = enrolled()
    credential = owner_client.cookies.get("lessonai_recovery", path=BASE)
    created = owner_client.post(f"{BASE}/tasks", json=body()).json()
    assert owner_client.post(f"{BASE}/recovery", json={"action": "revoke"}).json() == {"recovery_status": "revoked"}
    assert owner_client.get(f"{BASE}/tasks/{created['task_id']}").json()["detail"]["code"] == "recovery_required"
    revoked = browser()
    revoked.cookies.set("lessonai_recovery", credential, path=BASE)
    assert revoked.post(f"{BASE}/recovery", json={"action": "bind"}).json()["detail"]["code"] == "recovery_unavailable"

    aging = enrolled()
    old = aging.cookies.get("lessonai_recovery", path=BASE)
    with routes.get_service().store.txn() as conn:
        conn.execute("UPDATE owners SET expires_at = 1 WHERE revoked_at IS NULL AND expires_at > 1")
    expired = browser()
    expired.cookies.set("lessonai_recovery", old, path=BASE)
    assert expired.post(f"{BASE}/recovery", json={"action": "bind"}).json()["detail"]["code"] == "recovery_unavailable"


def test_a_successful_bind_slides_the_180_day_window_forward():
    client = enrolled()
    credential = client.cookies.get("lessonai_recovery", path=BASE)
    with routes.get_service().store.txn() as conn:
        conn.execute("UPDATE owners SET expires_at = expires_at - 86400 * 100")
        before = conn.execute("SELECT expires_at FROM owners").fetchone()[0]
    again = browser()
    again.cookies.set("lessonai_recovery", credential, path=BASE)
    assert again.post(f"{BASE}/recovery", json={"action": "bind"}).status_code == 200
    with routes.get_service().store.read() as conn:
        assert conn.execute("SELECT expires_at FROM owners").fetchone()[0] > before + 86400 * 99


def test_estimate_create_idempotency_and_conflicts_over_http():
    client = enrolled()
    estimate = client.post(f"{BASE}/tasks/estimate", json={"targets": body()["targets"]})
    assert estimate.status_code == 200 and estimate.json() == {"estimated": 1, "suggested_cap": 2, "max_cap": 100}

    request = body(request_id=str(uuid.uuid4()))
    first = client.post(f"{BASE}/tasks", json=request)
    again = client.post(f"{BASE}/tasks", json=request)
    assert first.status_code == again.status_code == 202 and again.json()["task_id"] == first.json()["task_id"]
    changed = {**request, "initial_cap": 9}
    clash = client.post(f"{BASE}/tasks", json=changed)
    assert clash.status_code == 409 and clash.json()["detail"]["code"] == "task_conflict"
    assert len(client.get(f"{BASE}/tasks").json()["items"]) == 1


def test_validation_rejects_bad_cap_missing_grant_amount_and_unknown_fields():
    client = enrolled()
    assert client.post(f"{BASE}/tasks", json=body(cap=101)).status_code == 422
    assert client.post(f"{BASE}/tasks", json=body(cap=0)).status_code == 422
    assert client.post(f"{BASE}/tasks", json={**body(), "owner_id": "x"}).status_code == 422
    created = client.post(f"{BASE}/tasks", json=body()).json()
    bad = client.post(f"{BASE}/tasks/{created['task_id']}/actions",
                      json={"request_id": str(uuid.uuid4()), "expected_revision": created["revision"], "action": "grant_calls"})
    assert bad.status_code == 422 and bad.json()["detail"]["code"] == "validation_error"
    too_many = client.post(f"{BASE}/tasks", json={"targets": [{"kind": "scenes", "lesson_id": LESSON, "outline_version_id": str(uuid.uuid4()),
                                                              "item_ids": [str(i) for i in range(101)]}], "initial_cap": 100, "request_id": str(uuid.uuid4())})
    assert too_many.status_code == 409 and too_many.json()["detail"]["code"] == "cap_reached"


def test_actions_receipt_and_removed_payload_over_http():
    client = enrolled()
    created = client.post(f"{BASE}/tasks", json=body()).json()
    task_url = f"{BASE}/tasks/{created['task_id']}"

    key = str(uuid.uuid4())
    pause = {"request_id": key, "expected_revision": created["revision"], "action": "pause"}
    paused = client.post(f"{task_url}/actions", json=pause)
    assert paused.status_code == 200 and paused.json()["state"] == "paused" and paused.json()["pause_reason"] == "user"
    assert client.post(f"{task_url}/actions", json=pause).json() == paused.json()  # network repeat: same answer
    stale = client.post(f"{task_url}/actions", json={**pause, "request_id": str(uuid.uuid4())})
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "task_conflict"

    resumed = client.post(f"{task_url}/actions", json={"request_id": str(uuid.uuid4()), "expected_revision": paused.json()["revision"], "action": "retry"}).json()
    provider = Provider()
    while routes.get_service().run_next(provider):
        pass
    done = client.get(task_url).json()
    assert resumed["state"] == "queued" and done["state"] == "completed" and provider.calls == 1
    step = done["steps"][0]
    result = client.get(f"{task_url}/results/{step['result_id']}")
    assert result.status_code == 200 and result.json()["payload"] == [{"title": "Mục"}]

    receipt = {"disposition": "applied", "input_fingerprint": step["input_fingerprint"]}
    assert client.post(f"{task_url}/results/{step['result_id']}/receipt", json=receipt).json() == {"disposition": "applied"}
    assert client.post(f"{task_url}/results/{step['result_id']}/receipt", json={**receipt, "disposition": "discarded"}).status_code == 409
    gone = client.get(f"{task_url}/results/{step['result_id']}")
    assert gone.status_code == 410 and gone.json()["detail"]["code"] == "result_payload_removed"
    assert client.get(f"{task_url}/results/{uuid.uuid4()}").status_code == 404


def test_listing_pages_newest_first():
    client = enrolled()
    ids = [client.post(f"{BASE}/tasks", json=body()).json()["task_id"] for _ in range(3)]
    page = client.get(f"{BASE}/tasks", params={"limit": 2}).json()
    assert [task["task_id"] for task in page["items"]] == ids[::-1][:2] and page["next_cursor"]
    rest = client.get(f"{BASE}/tasks", params={"limit": 2, "cursor": page["next_cursor"]}).json()
    assert [task["task_id"] for task in rest["items"]] == [ids[0]] and "next_cursor" not in rest
