"""T09 (#71): teacher confirmation bound to one version of the content, signed with a teacher's Ed25519 key that the
project owner listed, and revocable. The AI and the learner never write it. Keys here are throwaway test keys."""
import base64
import json
import os
import stat
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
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
    return tmp_path


def add_key(config, *, listed=True, private_here=True, scopes=("scene", "question"), label="GV thử nghiệm", removed=False):
    """A throwaway teacher key: the private half in this machine's signing folder, the public half in the owner's list."""
    key = Ed25519PrivateKey.generate()
    public = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode()
    if private_here:
        folder = config / "self_study_teacher_signing"
        folder.mkdir(exist_ok=True)
        (folder / f"{uuid.uuid4().hex}.pem").write_bytes(key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    if listed:
        path = config / "self_study_teacher_keys.json"
        data = json.loads(path.read_text()) if path.exists() else {"version": 1, "keys": []}
        data["keys"].append({"public_key": public, "label": label, "scopes": list(scopes),
                             **({"removed_at": "2026-12-03T00:00:00+00:00"} if removed else {})})
        path.write_text(json.dumps(data))
    return public


def remove_all_keys(config):
    path = config / "self_study_teacher_keys.json"
    data = json.loads(path.read_text())
    for entry in data["keys"]:
        entry["removed_at"] = "2026-12-03T01:00:00+00:00"
    path.write_text(json.dumps(data))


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


def verify(client, token, **changes):
    item = {"token": token, "scope": "scene", "subject_id": SCENE, "content_fingerprint": FP, **changes}
    reply = client.post(f"{BASE}/confirmations/verify", json={"items": [item]})
    assert reply.status_code == 200, reply.text
    return reply.json()["items"][0]


def check(client, token, **changes):
    return verify(client, token, **changes)["status"]


def test_only_a_session_owner_can_write_a_confirmation(config):
    add_key(config)
    anonymous = TestClient(create_app())
    reply = anonymous.post(f"{BASE}/confirmations", json=body())
    assert reply.status_code == 401 and reply.json()["detail"]["code"] == "session_expired"


@pytest.mark.parametrize("listed, private_here", [(False, False), (True, False), (False, True)])
def test_signing_needs_a_listed_teacher_key_whose_private_half_is_on_this_machine(config, listed, private_here):
    add_key(config, listed=listed, private_here=private_here)
    reply = teacher().post(f"{BASE}/confirmations", json=body())
    assert reply.status_code == 403 and reply.json()["detail"]["code"] == "teacher_key_unavailable"


def test_a_key_signs_only_the_scopes_the_owner_allowed(config):
    add_key(config, scopes=("scene",))
    client = teacher()
    assert confirm(client)["signer_key_id"]
    reply = client.post(f"{BASE}/confirmations", json=body(scope="question"))
    assert reply.status_code == 403 and reply.json()["detail"]["code"] == "teacher_key_unavailable"


def test_a_confirmation_is_valid_for_exactly_that_content_version_and_subject(config):
    add_key(config)
    client = teacher()
    made = confirm(client)
    assert made["evidence_id"] and made["confirmed_at"] > 0 and made["signer_key_id"]
    assert check(client, made["token"]) == "valid"
    assert check(client, made["token"], content_fingerprint="b" * 64) == "invalid"  # edited content: the old approval no longer counts
    assert check(client, made["token"], subject_id=str(uuid.uuid4())) == "invalid"  # another scene
    assert check(client, made["token"], scope="question") == "invalid"
    assert check(client, "khong-phai-token") == "invalid"


def test_each_content_version_needs_its_own_confirmation(config):
    add_key(config)
    client = teacher()
    old = confirm(client)
    new = confirm(client, content_fingerprint="c" * 64)
    assert check(client, new["token"], content_fingerprint="c" * 64) == "valid"
    assert check(client, old["token"], content_fingerprint="c" * 64) == "invalid"
    assert check(client, old["token"]) == "valid"  # the old version, if it comes back byte for byte, was approved at that time


def test_a_key_the_owner_removed_or_never_listed_on_this_machine_stops_counting(config, tmp_path, monkeypatch):
    add_key(config)
    client = teacher()
    made = confirm(client)
    remove_all_keys(config)
    assert check(client, made["token"]) == "key_not_listed"
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "other-machine"))  # imported elsewhere: that machine's list decides
    assert check(TestClient(create_app()), made["token"]) == "key_not_listed"


def test_a_forged_signature_or_another_key_claiming_the_record_is_invalid(config):
    add_key(config)
    client = teacher()
    made = confirm(client)
    payload, signature = made["token"].split(".")
    assert check(client, f"{payload}.{signature[::-1]}") == "invalid"
    other = add_key(config, private_here=False)  # listed, but it did not sign this record
    assert other and check(client, made["token"]) == "valid"


def test_the_old_machine_key_tokens_no_longer_count_as_teacher_approval(config):
    add_key(config)
    old = signing.sign("self_study_confirmation", {"method": "self_study_confirmation_v1", "scope": "scene", "subject_id": SCENE, "hash": FP})
    assert check(teacher(), old) == "invalid"


def test_revocation_is_recorded_with_its_time_and_the_record_stops_counting(config):
    add_key(config)
    client = teacher()
    made = confirm(client)
    reply = client.post(f"{BASE}/confirmations/{made['evidence_id']}/revoke", json={"token": made["token"], "reason": "Đáp án sai"})
    assert reply.status_code == 200, reply.text
    revoked = reply.json()
    assert revoked["evidence_id"] == made["evidence_id"] and revoked["revoked_at"]
    item = verify(client, made["token"])
    assert item["status"] == "revoked" and item["revoked_at"] == revoked["revoked_at"]
    again = client.post(f"{BASE}/confirmations/{made['evidence_id']}/revoke", json={"token": made["token"], "reason": "lần hai"})
    assert again.status_code == 200 and again.json()["revoked_at"] == revoked["revoked_at"], "revoking twice keeps the first record"


def test_only_the_signing_key_holder_can_revoke(config, tmp_path, monkeypatch):
    add_key(config)
    client = teacher()
    made = confirm(client)
    anonymous = TestClient(create_app())
    assert anonymous.post(f"{BASE}/confirmations/{made['evidence_id']}/revoke", json={"token": made["token"], "reason": "x"}).status_code == 401
    other = tmp_path / "student-machine"
    other.mkdir()
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(other))
    reply = teacher().post(f"{BASE}/confirmations/{made['evidence_id']}/revoke", json={"token": made["token"], "reason": "x"})
    assert reply.status_code == 403 and reply.json()["detail"]["code"] == "teacher_key_unavailable"
    wrong = client.post(f"{BASE}/confirmations/{uuid.uuid4()}/revoke", json={"token": made["token"], "reason": "x"})
    assert wrong.status_code == 422 and wrong.json()["detail"]["code"] == "invalid_request"


def test_the_key_list_shows_ids_and_status_but_never_key_material(config):
    add_key(config, label="Cô A")
    add_key(config, label="Thầy B", private_here=False, removed=True)
    reply = teacher().get(f"{BASE}/confirmations/keys")
    assert reply.status_code == 200
    keys = sorted(reply.json()["keys"], key=lambda entry: entry["label"])
    assert [(k["label"], k["status"], k["can_sign"]) for k in keys] == [("Cô A", "active", True), ("Thầy B", "removed", False)]
    assert all(len(k["key_id"]) == 16 and "PRIVATE" not in json.dumps(k) and "PUBLIC" not in json.dumps(k) for k in keys)


def test_an_entry_whose_key_id_does_not_match_its_public_key_is_ignored(config):
    add_key(config)
    path = config / "self_study_teacher_keys.json"
    data = json.loads(path.read_text())
    data["keys"][0]["key_id"] = "0" * 16
    path.write_text(json.dumps(data))
    assert teacher().post(f"{BASE}/confirmations", json=body()).status_code == 403


def test_an_unreadable_key_list_is_reported_not_read_as_no_keys(config):
    add_key(config)
    client = teacher()
    made = confirm(client)
    (config / "self_study_teacher_keys.json").write_text("{khong phai json")
    reply = client.post(f"{BASE}/confirmations/verify", json={"items": [{"token": made["token"], "scope": "scene", "subject_id": SCENE, "content_fingerprint": FP}]})
    assert reply.status_code == 503 and reply.json()["detail"]["code"] == "teacher_config_unreadable"


def test_the_teacher_key_tool_keeps_the_private_key_here_and_only_prints_the_entry_for_the_owner(config):
    root = Path(__file__).resolve().parents[3]
    env = {**os.environ, "LESSONAI_CONFIG_DIR": str(config), "PYTHONPATH": str(root / "app" / "backend" / "src")}
    made = subprocess.run([sys.executable, str(root / "scripts" / "self_study" / "teacher_key.py"), "--label", "Cô C", "--scopes", "question"],
                          env=env, capture_output=True, text=True, timeout=60, check=True)
    entry = json.loads(made.stdout)
    assert set(entry) == {"key_id", "public_key", "label", "scopes", "added_at"} and entry["scopes"] == ["question"]
    private = config / "self_study_teacher_signing" / f"{entry['key_id']}.pem"
    assert stat.S_IMODE(private.stat().st_mode) == 0o600 and "PRIVATE KEY" not in made.stdout
    assert not (config / "self_study_teacher_keys.json").exists(), "the tool never edits the owner's list"
    client = teacher()
    assert client.post(f"{BASE}/confirmations", json=body(scope="question")).status_code == 403  # not listed yet
    (config / "self_study_teacher_keys.json").write_text(json.dumps({"version": 1, "keys": [entry]}))  # the owner adds it
    assert confirm(client, scope="question")["signer_key_id"] == entry["key_id"]


def test_validation_rejects_unknown_fields_and_bad_fingerprints(config):
    add_key(config)
    client = teacher()
    assert client.post(f"{BASE}/confirmations", json=body(content_fingerprint="xyz")).status_code == 422
    assert client.post(f"{BASE}/confirmations", json={**body(), "reviewer": "someone"}).status_code == 422
    assert client.post(f"{BASE}/confirmations", json=body(scope="lesson")).status_code == 422


def test_teacher_evidence_for_a_question_is_valid_only_through_the_signature_check(config):
    add_key(config)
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
    client.post(f"{BASE}/confirmations/{made['evidence_id']}/revoke", json={"token": made["token"], "reason": "sai đáp án"})
    assert status(evidence) == "revoked"


def test_no_generation_path_writes_a_confirmation_or_a_teacher_field():
    from types import SimpleNamespace
    scene = {"title": "Cảnh", "stage": "practice", "blocks": [{"kind": "text", "text": "x"}]}
    spy = SimpleNamespace(get_active_routes=lambda task: [SimpleNamespace(provider_id="google", model_name="m")],
                          generate_structured=lambda **kw: kw["response_schema"].model_validate({"scenes": [scene]}))
    from lessonai.services.self_study.tasks import Route
    out = SceneExecutor(spy).run({"step_id": "s", "kind": "scenes", "item_id": "i", "input_fingerprint": "f" * 64,
                                  "input": {"item": {"item_id": "i", "title": "T", "points": []}, "source_facts": []}}, Route("google", "m"))
    assert all(s["origin"] == "ai" and "confirmation" not in s for s in out.payload)
