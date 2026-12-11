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

# A formula is only what a writer marked as one: $$…$$, $…$, \(…\) or \[…\].
_DELIMITED = re.compile(r"\$\$(.+?)\$\$|\$([^$]+)\$|\\\((.+?)\\\)|\\\[(.+?)\\\]", re.DOTALL)
_NOT_LETTER = r"[^\W\d_]"  # a letter of any script
# Outside its delimited formulas, text that may still be math the server does not read (FF1): a digit, a LaTeX command or
# delimiter, a math sign, a Greek letter, a raised or lowered digit, a lone Latin letter (a variable) or a function name.
_LOOSE_MATH = re.compile(
    r"\d|[\\^_=+*/<>|'(){}\[\]$\u2212\u00b1\u00d7\u00f7\u221a\u221e\u2264\u2265\u2260\u2208\u2209\u222a\u2229\u211d\u0370-\u03ff\u00b2\u00b3\u00b9\u2070-\u209f]"
    rf"|(?<!{_NOT_LETTER})(?:[A-Za-z]|sin|cos|tan|cot|ln|log|exp|sqrt|lim)(?!{_NOT_LETTER})")


def _label(option_id):
    """The option's own label at the start of its text: "Đáp án a", "Phương án A:", "A.", "a)". Only its own id, so a lone letter stays a variable."""
    letter = re.escape(str(option_id))
    return re.compile(rf"^\s*(?:(?:phương án|đáp án)\s+{letter}(?!{_NOT_LETTER})|{letter}\s*[.:)])", re.IGNORECASE)


def _shown(option):
    """(formulas between delimiters, True when the rest may still hold math, True when the option is ONE formula and nothing else but its
    label). Nothing outside delimiters is read as a formula; words around one are not read either, so they may name another quantity."""
    text = _label(option.get("option_id", "")).sub("", str(option.get("text", "")), count=1)
    formulas = ["".join(groups) for groups in _DELIMITED.findall(text)]
    rest = _DELIMITED.sub(" ", text)
    return formulas, bool(_LOOSE_MATH.search(rest)), len(formulas) == 1 and not rest.strip(" \t\n.,;:")


def _about_the_variable(formula, variable):
    """False when a shown formula is a relation about something else than the variable itself (FF1/F4): an inequality, or an `=` whose
    left side is not exactly the variable (`y=0`, `f(0)=0`, `x_0=0`). The gate checks the value and not that left side, so its verdict
    would not say whether the option names the quantity the question asks for. Nothing is rewritten: such an option is not tried."""
    if re.search(r"[<>\u2264\u2265\u2260]", formula):  # the gate reads `x≠1` as the exclusion 1 (measured)
        return False
    return all("=" not in piece or re.fullmatch(rf"{re.escape(variable)}=[^=]+", piece) for piece in formula.split(","))


def assess_question(question):
    """(problem, proof) for a drafted single-choice question.

    The answer option's claim: a known error (proven false, outside the published scope, unreadable) blocks the
    question, proven true gives machine proof, a gate that did not run leaves it unverified. A question with no
    claim at all, or a true claim that is not this question's own (another function, kind, domain or shown option:
    `binding_problem`), is only short of evidence: practice, never blocked. A distractor the gate proves false is the
    intended case and changes nothing; one it proves TRUE means the question has two right answers and is blocked.
    What every distractor SHOWS is then tried on the answer's function and kind, claim or not (R1, FF1). Only a distractor that is ONE
    delimited formula ($…$, $$…$$, \\(…\\), \\[…\\]) about the variable itself is judged: proven true blocks, proven false changes
    nothing, anything else withholds the proof (practice). Math outside delimiters, words around or between formulas, an inequality or
    an `=` naming another quantity are never read nor guessed: they withhold the proof and never block. Words only: skipped.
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
        elif outcome["status"] == "verified" and same_subject(claim) and _about_the_variable(_math(claim["expression"]), claim["function"].get("variable", "x")):
            return DOUBLE_ANSWER, None  # true about another function, or about another quantity (`y=0`, F4), is not a second answer
    if proof is None or key is None:
        return None, proof
    for option in question.get("options") or []:  # R1/FF1: what every distractor SHOWS is tried on the answer's own function and kind, claim or not
        if option.get("option_id") == answer:
            continue
        formulas, loose, bare = _shown(option)
        if not formulas and not loose:  # words only: nothing to try, proof stays (W2.AC4)
            continue
        if not bare:  # math outside delimiters (F1), or words around or between formulas that may change what they say (F4): never read
            proof = None
            continue
        formula = _math(formulas[0])
        if not _about_the_variable(formula, key["function"].get("variable", "x")):
            proof = None  # not the quantity the gate would check: never blocks, never proves (F4)
            continue
        outcome = check_claim(key["function"], key["kind"], formula)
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
