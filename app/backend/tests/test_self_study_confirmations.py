"""T09 (#71): teacher confirmation bound to one version of the content; the AI and the learner never write it."""
import uuid

import pytest
from fastapi.testclient import TestClient

from lessonai.core import signing
from lessonai.main import create_app
from lessonai.services.self_study.scenes import SceneExecutor

BASE = "/api/v1/self-study"
LESSON, VERSION, SCENE = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
FP = "a" * 64


@pytest.fixture(autouse=True)
def config(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path))


def teacher():
    client = TestClient(create_app())
    assert client.post("/api/v1/session").status_code == 200
    return client


def body(**changes):
    return {"scope": "scene", "lesson_id": LESSON, "version_id": VERSION, "subject_id": SCENE, "content_fingerprint": FP, **changes}


def confirm(client, **changes):
    reply = client.post(f"{BASE}/confirmations", json=body(**changes))
    assert reply.status_code == 200, reply.text
    return reply.json()


def check(client, token, **changes):
    item = {"token": token, "scope": "scene", "subject_id": SCENE, "content_fingerprint": FP, **changes}
    reply = client.post(f"{BASE}/confirmations/verify", json={"items": [item]})
    assert reply.status_code == 200, reply.text
    return reply.json()["items"][0]["status"]


def test_only_a_session_owner_can_write_a_confirmation():
    anonymous = TestClient(create_app())
    reply = anonymous.post(f"{BASE}/confirmations", json=body())
    assert reply.status_code == 401 and reply.json()["detail"]["code"] == "session_expired"


def test_a_confirmation_is_valid_for_exactly_that_content_version_and_subject():
    client = teacher()
    made = confirm(client)
    assert made["evidence_id"] and made["confirmed_at"] > 0 and made["signer_key_id"]
    assert check(client, made["token"]) == "valid"
    assert check(client, made["token"], content_fingerprint="b" * 64) == "invalid"  # edited content: the old approval no longer counts
    assert check(client, made["token"], subject_id=str(uuid.uuid4())) == "invalid"  # another scene
    assert check(client, made["token"], scope="question") == "invalid"
    assert check(client, "khong-phai-token") == "invalid"


def test_each_content_version_needs_its_own_confirmation():
    client = teacher()
    old = confirm(client)
    new = confirm(client, content_fingerprint="c" * 64)
    assert check(client, new["token"], content_fingerprint="c" * 64) == "valid"
    assert check(client, old["token"], content_fingerprint="c" * 64) == "invalid"
    assert check(client, old["token"]) == "valid"  # the old version, if it comes back byte for byte, was approved at that time


def test_a_lost_signing_key_is_reported_as_key_changed_not_valid(tmp_path, monkeypatch):
    client = teacher()
    made = confirm(client)
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "other-machine"))
    assert check(TestClient(create_app()), made["token"]) == "key_changed"


def test_a_token_made_for_another_purpose_is_not_accepted():
    client = teacher()
    foreign = signing.sign("deck_review", {"method": "issue_review_v1", "hash": FP})
    assert check(client, foreign) == "invalid"


def test_validation_rejects_unknown_fields_and_bad_fingerprints():
    client = teacher()
    assert client.post(f"{BASE}/confirmations", json=body(content_fingerprint="xyz")).status_code == 422
    assert client.post(f"{BASE}/confirmations", json={**body(), "reviewer": "someone"}).status_code == 422
    assert client.post(f"{BASE}/confirmations", json=body(scope="lesson")).status_code == 422


def test_teacher_evidence_for_a_question_is_valid_only_through_the_signature_check():
    client = teacher()
    question_id, fingerprint = str(uuid.uuid4()), "d" * 64
    made = confirm(client, scope="question", subject_id=question_id, content_fingerprint=fingerprint)
    evidence = {"evidence_id": made["evidence_id"], "question_id": question_id, "question_fingerprint": fingerprint, "issued_at": "2026-12-03T00:00:00+00:00",
                "kind": "teacher_confirmation", "signer_key_id": made["signer_key_id"], "signature": made["token"]}
    def status(item, fp=fingerprint):
        reply = client.post(f"{BASE}/assessment/verify", json={"question_fingerprint": fp, "evidence": [item]})
        return reply.json()["evidence"][0]["status"]
    assert status(evidence) == "valid"
    assert status(evidence, fp="e" * 64) == "unknown"                         # another version of the question
    assert status({**evidence, "signature": "gia-mao"}) == "unknown"           # forged
    assert status({**evidence, "evidence_id": str(uuid.uuid4())}) == "unknown"  # a token cannot be reused under another record
    assert status({**evidence, "question_id": str(uuid.uuid4())}) == "unknown"


def test_no_generation_path_writes_a_confirmation_or_a_teacher_field():
    from types import SimpleNamespace
    scene = {"title": "Cảnh", "stage": "practice", "blocks": [{"kind": "text", "text": "x"}]}
    spy = SimpleNamespace(get_active_routes=lambda task: [SimpleNamespace(provider_id="google", model_name="m")],
                          generate_structured=lambda **kw: kw["response_schema"].model_validate({"scenes": [scene]}))
    from lessonai.services.self_study.tasks import Route
    out = SceneExecutor(spy).run({"step_id": "s", "kind": "scenes", "item_id": "i", "input_fingerprint": "f" * 64,
                                  "input": {"item": {"item_id": "i", "title": "T", "points": []}, "source_facts": []}}, Route("google", "m"))
    assert all(s["origin"] == "ai" and "confirmation" not in s for s in out.payload)
