"""Machine proof of a multiple-choice answer (T08 #70, ADR 0008).

Only the math gate can make an answer `verified`; the model never grants evidence, and a well-formed
question with an answer key is not proof. Evidence is bound to the question fingerprint and the gate
re-runs the check each time it is asked (`verify_evidence`), so an edited question or a forged record
does not stay valid.
"""
import json
import uuid
from datetime import datetime, timezone

from lessonai.schemas.math_spec_schema import MathClaim, MathFunction
from lessonai.services.self_study import confirmations
from lessonai.services.math.math_spec import verify_claim


_PROVEN = {}  # only a definite verdict is remembered; an unverified one may be a timeout, so it is asked again


def check_claim(function, kind, expression):
    """The gate's verdict for one claim: {status: verified|unverified|failed, reason, record, claim_hash}."""
    key = (json.dumps(function, sort_keys=True), kind, expression)
    if key in _PROVEN:
        return _PROVEN[key]
    outcome = verify_claim(MathFunction(**function), MathClaim(id="assessment", kind=kind, expression=expression))
    if outcome["status"] in ("verified", "failed"):
        if len(_PROVEN) >= 256:
            _PROVEN.clear()
        _PROVEN[key] = outcome
    return outcome


def known_error(outcome):
    """A detected math error (#68, T06.AC03/T08.AC04): proven false, outside the Phạm vi công bố, or unreadable.
    A gate that did not run is not an error: the part stays unverified (practice), never blocked."""
    if outcome["status"] == "failed":
        return f"Cổng toán chứng minh là sai: {outcome['reason']}"
    if outcome["status"] == "unverified" and outcome.get("cause") in ("no_check", "out_of_scope"):
        return f"Mệnh đề ngoài Phạm vi công bố của Cổng toán: {outcome['reason']}"
    if outcome["status"] == "unverified" and outcome.get("cause") == "invalid_input":
        return f"Công thức trong mệnh đề không hợp lệ: {outcome['reason']}"
    return None


def assess_question(question):
    """(problem, proof) for a drafted single-choice question.

    The answer option's claim: a known error (proven false, outside the published scope, unreadable) blocks the
    question, proven true gives machine proof, a gate that did not run leaves it unverified. A question with no
    claim at all is only short of evidence: practice, never blocked. A distractor the gate proves false is the
    intended case and changes nothing; one it proves TRUE means the question has two right answers and is blocked.
    """
    if question.get("question_kind") != "single_choice":
        return None, None
    answer, proof = question.get("answer_option_id"), None
    for option in question.get("options") or []:
        claim = option.get("claim")
        if not claim:
            continue
        outcome = check_claim(claim["function"], claim["kind"], claim["expression"])
        if option["option_id"] == answer:
            problem = known_error(outcome)
            if problem:
                return f"Đáp án: {problem}", None
            if outcome["status"] == "verified":
                proof = {"check": {"function": claim["function"], "kind": claim["kind"], "expression": claim["expression"]},
                         "claim_hash": outcome["claim_hash"], "statement": outcome["record"]["statement"], "scope": outcome["record"]["scope"]}
        elif outcome["status"] == "verified":
            return "Một phương án nhiễu cũng được Cổng toán chứng minh đúng: câu có nhiều hơn một đáp án đúng.", None
    return None, proof


def machine_proof(question_id, fingerprint, proof):
    return {"evidence_id": str(uuid.uuid4()), "question_id": question_id, "question_fingerprint": fingerprint,
            "issued_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "kind": "machine_proof", **proof}


def verify_evidence(request):
    """valid only after the gate re-proves the claim for THIS question version; false now -> revoked; otherwise unknown."""
    items = []
    for evidence in request.evidence:
        item = {"evidence_id": evidence.evidence_id, "status": "unknown", "reason": None, "statement": None, "scope": None}
        if evidence.question_fingerprint != request.question_fingerprint:
            item["reason"] = "Bằng chứng thuộc phiên bản cũ của câu hỏi."
        elif evidence.kind == "teacher_confirmation":
            # the signature is checked against the owner's key list and the revocations as they are now (#71)
            state = confirmations.check(evidence.signature or "", "question", evidence.question_id, request.question_fingerprint, evidence.evidence_id)
            if state["status"] == "valid" and evidence.signer_key_id not in (None, state["key_id"]):
                item["reason"] = "Bằng chứng ghi sai khóa đã ký."
            elif state["status"] in ("valid", "revoked"):
                item.update(status=state["status"], reason=state["reason"])
            else:
                item["reason"] = state["reason"]
        elif evidence.check is None or evidence.claim_hash is None:
            item["reason"] = "Bằng chứng máy thiếu phép kiểm."
        else:
            outcome = check_claim(evidence.check.function.model_dump(), evidence.check.kind, evidence.check.expression)
            if outcome["status"] == "failed":
                item.update(status="revoked", reason=outcome["reason"])
            elif outcome["status"] != "verified":
                item["reason"] = outcome["reason"]
            elif outcome["claim_hash"] != evidence.claim_hash:
                item["reason"] = "Bằng chứng không khớp mệnh đề đã kiểm."
            else:  # what the gate itself just proved, so the screen shows the gate's words, not the stored copy
                item.update(status="valid", statement=outcome["record"]["statement"], scope=outcome["record"]["scope"])
        items.append(item)
    return {"evidence": items}
