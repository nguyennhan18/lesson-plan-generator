"""Machine proof of a multiple-choice answer (T08 #70, ADR 0008).

Only the math gate can make an answer `verified`; the model never grants evidence, and a well-formed
question with an answer key is not proof. Evidence is bound to the question fingerprint and the gate
re-runs the check each time it is asked (`verify_evidence`), so an edited question or a forged record
does not stay valid.
"""
import json
import re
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


# What the prompt must say for a claim of this kind to be the question's own claim (#70); a kind not listed never binds.
KIND_WORDS = {
    "derivative": ("đạo hàm",), "real_roots": ("nghiệm",), "stationary_points": ("điểm dừng",),
    "derivative_sign": ("xét dấu", "dấu của đạo hàm", "đồng biến", "nghịch biến"), "extrema": ("cực trị", "cực đại", "cực tiểu"),
    "exclusions": ("tập xác định", "không xác định"), "asymptotes": ("tiệm cận",),
}


def _math(text):
    """One way of writing a formula: LaTeX braces become parentheses (grouping kept), spaces and the multiplication sign
    before a letter or bracket go, and parentheses around a single token go. Anything else stays as written."""
    text = re.sub(r"\\(cdot|times)", "*", str(text)).replace("\\left", "").replace("\\right", "")
    text = re.sub(r"\s+", "", text.replace("{", "(").replace("}", ")"))
    text = re.sub(r"(?<=[0-9A-Za-z)])\*(?=[A-Za-z(])", "", text)
    while True:
        simpler = re.sub(r"\(([A-Za-z0-9.]+)\)", r"\1", text)
        if simpler == text:
            return text
        text = simpler


def _formulas(text):
    """The $...$ parts of a text, or the whole text when it has none."""
    parts = re.findall(r"\$([^$]+)\$", str(text))
    return [_math(part) for part in (parts or [text])]


def binding_problem(question, claim):
    """Why a claim the gate may prove is still not proof of THIS question's answer (#70), or None.

    Conservative on purpose: anything the server cannot match exactly leaves the question unverified (practice), never
    blocked and never scored. The gate proves claims over all real values, so a question with its own domain or conditions
    is outside what the proof covers."""
    if question.get("conditions"):
        return "Câu có miền hoặc điều kiện riêng; Cổng toán chỉ chứng minh trên toàn tập số thực."
    function, prompt = claim["function"], str(question.get("prompt", ""))
    written, variable = function["expression"], function.get("variable", "x")
    forms = {_math(form) for form in (written, f"f({variable})={written}", f"y={written}")}
    if not forms & {_math(part) for part in re.findall(r"\$([^$]+)\$", prompt)}:
        return "Đề không ghi đúng hàm số của mệnh đề máy kiểm."
    if not any(word in prompt.lower() for word in KIND_WORDS.get(claim["kind"], ())):
        return "Đề không hỏi đúng loại mệnh đề máy kiểm."
    answer = next((option for option in question.get("options") or [] if option.get("option_id") == question.get("answer_option_id")), None)
    if answer is None or _formulas(answer.get("text", "")) != [_math(claim["expression"])]:
        return "Phương án đúng không hiển thị đúng biểu thức máy đã kiểm."
    for option in question.get("options") or []:
        other = option.get("claim")
        if other and (other["function"] != function or other["kind"] != claim["kind"]):
            return "Các phương án không cùng hỏi về một hàm và một loại mệnh đề."
    return None


DOUBLE_ANSWER = "Một phương án nhiễu cũng được Cổng toán chứng minh đúng: câu có nhiều hơn một đáp án đúng."


def assess_question(question):
    """(problem, proof) for a drafted single-choice question.

    The answer option's claim: a known error (proven false, outside the published scope, unreadable) blocks the
    question, proven true gives machine proof, a gate that did not run leaves it unverified. A question with no
    claim at all, or a true claim that is not this question's own (another function, kind, domain or shown option:
    `binding_problem`), is only short of evidence: practice, never blocked. A distractor the gate proves false is the
    intended case and changes nothing; one it proves TRUE means the question has two right answers and is blocked.
    An option declaring no claim is tried through its shown formulas on the answer's function and kind (R1): proven true
    blocks, a shown formula the gate cannot settle withholds the proof (practice), an option showing no formula is skipped.
    """
    if question.get("question_kind") != "single_choice":
        return None, None
    answer, proof = question.get("answer_option_id"), None
    key = next((option.get("claim") for option in question.get("options") or [] if option.get("option_id") == answer), None)
    same_subject = lambda claim: key is None or (claim["function"] == key["function"] and claim["kind"] == key["kind"])
    for option in question.get("options") or []:
        claim = option.get("claim")
        if not claim:
            continue
        outcome = check_claim(claim["function"], claim["kind"], claim["expression"])
        if option["option_id"] == answer:
            problem = known_error(outcome)
            if problem:
                return f"Đáp án: {problem}", None
            if outcome["status"] == "verified" and binding_problem(question, claim) is None:
                proof = {"check": {"function": claim["function"], "kind": claim["kind"], "expression": claim["expression"]},
                         "claim_hash": outcome["claim_hash"], "statement": outcome["record"]["statement"], "scope": outcome["record"]["scope"]}
        elif outcome["status"] == "verified" and same_subject(claim):  # true about another function is not a second answer
            return DOUBLE_ANSWER, None
    if proof is None or key is None:
        return None, proof
    for option in question.get("options") or []:  # R1: a distractor that declares no claim is still tried on the answer's own function and kind
        if option.get("claim"):  # the answer always has one here
            continue
        for formula in re.findall(r"\$([^$]+)\$", str(option.get("text", ""))):  # no formula shown: nothing to try, proof stays
            outcome = check_claim(key["function"], key["kind"], _math(formula))
            if outcome["status"] == "verified":
                return DOUBLE_ANSWER, None
            if outcome["status"] != "failed":  # shown but unreadable or unprovable: the proof would not cover this option
                proof = None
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
