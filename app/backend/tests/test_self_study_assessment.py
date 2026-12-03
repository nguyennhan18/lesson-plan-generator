"""T08 (#70): a multiple-choice answer counts as verified only when the math gate proves it. No live model."""
import uuid

import pytest
from fastapi.testclient import TestClient

from lessonai.main import create_app
from lessonai.services.self_study.scenes import build_scenes, gate_scene

FN = {"variable": "x", "parameters": [], "expression": "x^2"}
STEP = {"item_id": "i1", "input_fingerprint": "f" * 64}


def claim(expression, kind="derivative"):
    return {"function": FN, "kind": kind, "expression": expression}


def quiz(answer_claim=None, distractor_claims=None, answer="b"):
    distractor_claims = distractor_claims or {}
    options = [{"option_id": c, "text": f"Đáp án {c}"} for c in "abcd"]
    for option in options:
        if option["option_id"] == answer and answer_claim:
            option["claim"] = answer_claim
        elif option["option_id"] in distractor_claims:
            option["claim"] = distractor_claims[option["option_id"]]
    return {"kind": "question", "question": {"question_kind": "single_choice", "prompt": "Đạo hàm của $x^2$?", "conditions": [], "hints": [],
                                             "solution_steps": ["Áp dụng quy tắc lũy thừa"], "options": options, "answer_option_id": answer}}


def built(block):
    draft = {"title": "Cảnh", "stage": "practice", "blocks": [block]}
    return build_scenes(STEP, [draft])[0]


def evidence_of(scene):
    return scene["blocks"][0]["question"]["evidence"]


def test_an_answer_proven_by_the_gate_carries_machine_proof_bound_to_the_fingerprint():
    scene = built(quiz(claim("2*x")))
    question = scene["blocks"][0]["question"]
    assert scene["status"] == "ready" and len(question["evidence"]) == 1
    proof = question["evidence"][0]
    assert proof["kind"] == "machine_proof" and proof["question_id"] == question["question_id"]
    assert proof["question_fingerprint"] == question["question_fingerprint"] and proof["scope"] and proof["statement"]


def test_schema_valid_answer_key_alone_is_never_verified():
    assert evidence_of(built(quiz())) == []  # a well-formed question with an answer key, no machine proof


def blocked_question(scene):
    """#68: a question error blocks that question only; the scene stays learnable and asks for review."""
    question = scene["blocks"][0]["question"]
    assert scene["status"] == "needs_review" and question.get("blocked") is True and question["evidence"] == []
    return question


def test_an_answer_outside_the_published_scope_is_a_known_error_and_blocks_that_question():
    question = blocked_question(built(quiz(claim("x", kind="khong_co_phep_kiem"))))
    assert "ngoài Phạm vi công bố" in question["problems"][0]


def test_an_answer_the_gate_proves_false_blocks_that_question():
    question = blocked_question(built(quiz(claim("3*x"))))
    assert "sai" in question["problems"][0]


def test_a_deliberately_wrong_distractor_does_not_block_or_unprove_the_question():
    scene = built(quiz(claim("2*x"), {"a": claim("3*x"), "c": claim("x")}))
    assert scene["status"] == "ready" and len(evidence_of(scene)) == 1


def test_a_distractor_the_gate_proves_true_means_two_right_answers_and_blocks():
    question = blocked_question(built(quiz(claim("2*x"), {"a": claim("2*x")})))
    assert "nhiều hơn một" in question["problems"][0]


def test_a_bad_question_does_not_block_an_independent_scene():
    good, bad = {"title": "A", "stage": "practice", "blocks": [quiz(claim("2*x"))]}, {"title": "B", "stage": "practice", "blocks": [quiz(claim("3*x"))]}
    scenes = build_scenes(STEP, [good, bad])
    assert [s["status"] for s in scenes] == ["ready", "needs_review"]
    assert "blocked" not in scenes[0]["blocks"][0]["question"] and blocked_question(scenes[1])


def test_gate_scene_reports_the_same_verdicts():
    status, problems = gate_scene({"blocks": [quiz(claim("3*x"))]})
    assert status == "needs_review" and "bị chặn" in problems[0]
    assert gate_scene({"blocks": [quiz(claim("2*x"))]})[0] == "ready"


# ---- API: POST /api/v1/self-study/assessment/verify (stateless, like math-spec/verify) ----

URL = "/api/v1/self-study/assessment/verify"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path))
    return TestClient(create_app())


def proof():
    question = built(quiz(claim("2*x")))["blocks"][0]["question"]
    return question["question_fingerprint"], question["evidence"][0]


def verify(client, fingerprint, evidence):
    reply = client.post(URL, json={"question_fingerprint": fingerprint, "evidence": evidence})
    assert reply.status_code == 200, reply.text
    return {item["evidence_id"]: item["status"] for item in reply.json()["evidence"]}


def test_api_returns_valid_only_after_rerunning_the_math_gate(client):
    fingerprint, evidence = proof()
    assert verify(client, fingerprint, [evidence]) == {evidence["evidence_id"]: "valid"}
    shown = client.post(URL, json={"question_fingerprint": fingerprint, "evidence": [{**evidence, "scope": "tự bịa"}]}).json()["evidence"][0]
    assert shown["scope"] != "tự bịa" and shown["statement"]["expression"] == "2*x"  # the screen gets the gate's words, not the stored copy


def test_a_gate_error_is_not_remembered_as_a_final_verdict(monkeypatch):
    from lessonai.services.self_study import assessment

    calls = []

    def flaky(function, claim):
        calls.append(1)
        return {"status": "unverified", "reason": "timeout", "record": None, "claim_hash": "h"}

    monkeypatch.setattr(assessment, "verify_claim", flaky)
    assessment._PROVEN.clear()
    assessment.check_claim(FN, "derivative", "7*x")
    assessment.check_claim(FN, "derivative", "7*x")
    assert len(calls) == 2


def test_api_rejects_evidence_for_another_version_of_the_question(client):
    _, evidence = proof()
    assert verify(client, "0" * 64, [evidence]) == {evidence["evidence_id"]: "unknown"}
    stale = {**evidence, "question_fingerprint": "1" * 64}
    assert verify(client, evidence["question_fingerprint"], [stale]) == {evidence["evidence_id"]: "unknown"}


def test_api_does_not_trust_a_forged_or_now_false_claim(client):
    fingerprint, evidence = proof()
    forged = {**evidence, "check": {**evidence["check"], "expression": "3*x"}}
    assert verify(client, fingerprint, [forged]) == {evidence["evidence_id"]: "revoked"}  # the gate now says it is false
    tampered = {**evidence, "claim_hash": "2" * 64}
    assert verify(client, fingerprint, [tampered]) == {evidence["evidence_id"]: "unknown"}


def test_api_cannot_confirm_a_teacher_record_yet(client):
    fingerprint, evidence = proof()
    teacher = {"evidence_id": str(uuid.uuid4()), "question_id": evidence["question_id"], "question_fingerprint": fingerprint,
               "issued_at": evidence["issued_at"], "kind": "teacher_confirmation", "signer_key_id": "k", "signature": "s"}
    assert verify(client, fingerprint, [teacher]) == {teacher["evidence_id"]: "unknown"}


def test_api_rejects_unknown_fields_and_too_much_evidence(client):
    fingerprint, evidence = proof()
    assert client.post(URL, json={"question_fingerprint": fingerprint, "evidence": [{**evidence, "extra": 1}]}).status_code == 422
    assert client.post(URL, json={"question_fingerprint": fingerprint, "evidence": [evidence] * 11}).status_code == 422
