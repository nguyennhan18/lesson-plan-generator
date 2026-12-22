"""Machine proof of a multiple-choice answer (T08 #70, ADR 0008).

Only the math gate can make an answer `verified`; the model never grants evidence, and a well-formed
question with an answer key is not proof. Evidence is bound to the question fingerprint and the gate
re-runs the check each time it is asked (`verify_evidence`), so an edited question or a forged record
does not stay valid.
"""
import json
import re
import unicodedata
import uuid
from datetime import datetime, timezone

from lessonai.schemas.math_spec_schema import MathClaim, MathFunction
from lessonai.services.self_study import confirmations
from lessonai.services.math.math_spec import verify_claim
from lessonai.services.self_study.tasks import fingerprint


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


# The words that ask for the quantity a claim of this kind proves (#70, FF1.1). A kind not listed never binds. A prompt binds only when it
# says one of them and nothing but them, the words in _NEUTRAL and the function itself: "tập xác định" (a set, not the excluded values),
# "đồng biến" (an interval, not a sign row), "bậc hai", "tại", "số", "tổng", "giá trị", "đứng" ask something else.
KIND_WORDS = {
    "derivative": ("đạo hàm",), "real_roots": ("nghiệm thực", "nghiệm"), "stationary_points": ("điểm dừng",),
    "derivative_sign": ("xét dấu", "dấu của đạo hàm"),
    "extrema": ("điểm cực trị", "cực trị", "điểm cực đại", "cực đại", "điểm cực tiểu", "cực tiểu"),
    "exclusions": ("không xác định tại", "không xác định"), "asymptotes": ("đường tiệm cận", "tiệm cận"),
}
_KIND_EXTRA = {"derivative_sign": ("đạo hàm",)}  # allowed around the kind's words, not enough alone ("Xét dấu đạo hàm")
_NEUTRAL = ("cho", "hàm số", "đã cho", "của", "là", "bằng", "tìm", "tính", "hãy", "các", "tất cả", "đồ thị", "có", "nào")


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


def _value_of(text, kind, variable):
    """FF1.2: `y'=2x` and `f'(x)=2x` are the derivative 2x written with its name; only for a derivative, and only these two names, the gate
    reads the right side. Every other writing (`y'(x)=…`, `y''=…`, `\\frac{dy}{dx}=…`, another letter) is returned as it was."""
    if kind != "derivative":
        return str(text)
    named = re.fullmatch(rf"\s*(?:y\s*'|f\s*'\s*\(\s*{re.escape(variable)}\s*\))\s*=\s*([^=]+)", str(text))
    return named.group(1).strip() if named else str(text)


def _asked_words(claim):
    """The kind's words this claim can answer: an extrema list with a minimum does not answer "cực đại", one with a maximum not "cực tiểu"."""
    words = KIND_WORDS.get(claim["kind"], ())
    if claim["kind"] == "extrema":
        expression = str(claim["expression"])
        if re.search(r"(min|ct)\s*\(", expression, re.IGNORECASE):
            words = tuple(word for word in words if "cực đại" not in word)
        if re.search(r"(max|cđ|cd)\s*\(", expression, re.IGNORECASE):
            words = tuple(word for word in words if "cực tiểu" not in word)
    return words


def _prompt_problem(prompt, claim):
    """Why the prompt does not ask exactly the quantity the claim proves (FF1.1), or None. Every formula must be the function itself (or,
    for a derivative, its name y', f'(x)); no math outside delimiters; every word must be the kind's words or a neutral one, and the kind's
    words must be there. Anything else may change what is asked (a point, an order, a count, an interval), so it is never proof."""
    function, kind = claim["function"], claim["kind"]
    written, variable = function["expression"], function.get("variable", "x")
    forms = {_math(form) for form in (written, f"f({variable})={written}", f"y={written}")}
    names = {_math(form) for form in (f"f'({variable})", "y'")} if kind == "derivative" else set()
    formulas = {_math("".join(groups)) for groups in _DELIMITED.findall(prompt)}
    if not forms & formulas:
        return "Đề không ghi đúng hàm số của mệnh đề máy kiểm."
    rest = _DELIMITED.sub(" ", prompt)
    if formulas - forms - names or _LOOSE_MATH.search(rest):
        return "Đề có công thức hoặc ký hiệu Toán khác hàm số; máy không biết đề có hỏi đúng đại lượng đã kiểm."
    asked = [tuple(word.split()) for word in _asked_words(claim)]
    allowed = sorted(asked + [tuple(word.split()) for word in _KIND_EXTRA.get(kind, ()) + _NEUTRAL], key=len, reverse=True)
    words, at, asks = re.findall(rf"{_NOT_LETTER}+", rest.lower()), 0, False
    while at < len(words):
        phrase = next((phrase for phrase in allowed if tuple(words[at:at + len(phrase)]) == phrase), None)
        if phrase is None:
            return "Đề hỏi thêm hoặc hỏi khác loại mệnh đề máy kiểm."
        asks, at = asks or phrase in asked, at + len(phrase)
    return None if asks else "Đề không hỏi đúng loại mệnh đề máy kiểm."


def binding_problem(question, claim, stored=False):
    """Why a claim the gate may prove is still not proof of THIS question's answer (#70), or None.

    Conservative on purpose: anything the server cannot match exactly leaves the question unverified (practice), never
    blocked and never scored. The gate proves claims over all real values, so a question with its own domain or conditions
    is outside what the proof covers. FF1.1: the prompt asks exactly the claim's quantity (`_prompt_problem`), and the answer
    option is ONE delimited formula, the claimed one, that reads as that quantity for its kind (`_reads_as_asked`), not only
    by the value after an `=`. This only withholds proof; whether the claim is false is the gate's verdict, judged before."""
    if question.get("conditions"):
        return "Câu có miền hoặc điều kiện riêng; Cổng toán chỉ chứng minh trên toàn tập số thực."
    variable = claim["function"].get("variable", "x")
    problem = _prompt_problem(unicodedata.normalize("NFC", str(question.get("prompt", ""))), claim)
    if problem:
        return problem
    answer = next((option for option in question.get("options") or [] if option.get("option_id") == question.get("answer_option_id")), None)
    formulas, _, bare = _shown(answer, stored) if answer else ([], False, False)
    expression = _math(_value_of(claim["expression"], claim["kind"], variable))
    if not bare or _math(_value_of(formulas[0], claim["kind"], variable)) != expression:  # one delimited formula and only its own label, like a distractor
        return "Phương án đúng không hiển thị đúng biểu thức máy đã kiểm."
    if not _reads_as_asked(expression, claim["kind"], variable):
        return "Phương án đúng nói về một đại lượng khác điều Cổng toán kiểm."
    for option in question.get("options") or []:
        other = option.get("claim")
        if other and (other["function"] != claim["function"] or other["kind"] != claim["kind"]):
            return "Các phương án không cùng hỏi về một hàm và một loại mệnh đề."
    return None


def _unmatched_claim(question, claim, outcome):
    """The sentence a blocked question needs when the gate proved the declared claim false but that claim is not this question's (DR-H5): which
    claim the machine checked, why it does not match the question, and that the verdict is about the claim. The verdict itself is not touched:
    without it "Đạo hàm đúng là 5*x**4" beside a prompt about the second derivative reads as if the answer shown were the wrong one."""
    reason = binding_problem(question, claim) if outcome["status"] == "failed" else None
    if not reason:
        return ""
    function = claim["function"]
    kind = KIND_WORDS.get(claim["kind"], (claim["kind"],))[0]
    return (f"Máy đã kiểm mệnh đề «{kind} của f({function.get('variable', 'x')}) = {function['expression']} là {claim['expression']}», "
            f"không khớp câu hỏi: {reason} Câu bị chặn vì mệnh đề đã khai là sai; máy không kiểm đáp án đang hiển thị với đề.")


DOUBLE_ANSWER = "Một phương án nhiễu cũng được Cổng toán chứng minh đúng: câu có nhiều hơn một đáp án đúng."

# A formula is only what a writer marked as one: $$…$$, $…$, \(…\) or \[…\].
_DELIMITED = re.compile(r"\$\$(.+?)\$\$|\$([^$]+)\$|\\\((.+?)\\\)|\\\[(.+?)\\\]", re.DOTALL)
_NOT_LETTER = r"[^\W\d_]"  # a letter of any script
# Outside its delimited formulas, text that may still be math the server does not read (FF1): a digit, a LaTeX command or
# delimiter, a math sign, a Greek letter, a raised or lowered digit, a lone Latin letter (a variable) or a function name.
_LOOSE_MATH = re.compile(
    r"\d|[\\^_=+*/<>|'(){}\[\]$\u2212\u00b1\u00d7\u00f7\u221a\u221e\u2264\u2265\u2260\u2208\u2209\u222a\u2229\u211d\u0370-\u03ff\u00b2\u00b3\u00b9\u2070-\u209f]"
    rf"|(?<!{_NOT_LETTER})(?:[A-Za-z]|sin|cos|tan|cot|ln|log|exp|sqrt|lim)(?!{_NOT_LETTER})")


def _label(option_id, stored=False):
    """The option's own label at the start of its text: "Đáp án a", "Phương án A:", "A.", "a)". Only its own id, so a lone letter stays a variable.
    A stored question has lost its draft ids (they became UUIDs), so when it is re-checked (`stored`) the label is a letter A–D instead."""
    letter = "[A-Da-d]" if stored else re.escape(str(option_id))
    return re.compile(rf"^\s*(?:(?:phương án|đáp án)\s+{letter}(?!{_NOT_LETTER})|{letter}\s*[.:)])", re.IGNORECASE)


def _shown(option, stored=False):
    """(formulas between delimiters, True when the rest may still hold math, True when the option is ONE formula and nothing else but its
    label). Nothing outside delimiters is read as a formula; words around one are not read either, so they may name another quantity."""
    text = _label(option.get("option_id", ""), stored).sub("", str(option.get("text", "")), count=1)
    formulas = ["".join(groups) for groups in _DELIMITED.findall(text)]
    rest = _DELIMITED.sub(" ", text)
    return formulas, bool(_LOOSE_MATH.search(rest)), len(formulas) == 1 and not rest.strip(" \t\n.,;:")


# The kinds whose gate check reads a value and skips any left side (measured in FF1); asymptotes read both sides themselves.
_VALUE_KINDS = ("real_roots", "stationary_points", "exclusions")


def _reads_as_asked(formula, kind, variable):
    """False when a shown formula (after `_math`) may name another quantity than the one the gate checks for this kind (FF1/F4, FF1.1).
    Roots, stationary points, exclusions: the gate reads values and skips a left side (`y=0`, `f(0)=0`, `x_0=0` and `x≠1` are proven as
    the value), so only a bare value or `x=value` says what it proves. Asymptotes: the gate reads `x=…` and `y=…` itself. Any other kind
    is one expression with no relation at all. Nothing is rewritten: such a formula is never proof and never a second answer."""
    if re.search(r"[<>\u2264\u2265\u2260]", formula):  # the gate reads `x≠1` as the exclusion 1 (measured)
        return False
    sides = {"asymptotes": rf"(?:{re.escape(variable)}|y)"}.get(kind, re.escape(variable) if kind in _VALUE_KINDS else None)
    if sides is None:
        return "=" not in formula
    return all("=" not in piece or re.fullmatch(rf"{sides}=[^=]+", piece) for piece in formula.split(","))


def _plain(claim):
    """A declared claim with a derivative's name dropped (`y'=2x` -> `2x`), so the gate, the proof and the comparisons see one expression."""
    return {**claim, "expression": _value_of(claim["expression"], claim["kind"], claim["function"].get("variable", "x"))}


def _is_an_answer(question, option, claim):
    """Whether a declared claim the gate proves true makes THIS option a right answer of THIS question (FF1.2): the question has no domain or
    conditions of its own, its prompt asks exactly this claim's quantity of this claim's function (`_prompt_problem`), the claim reads as that
    quantity for its kind, and the option shows nothing but its own label and words, or exactly the claim as one delimited formula. Anything
    else (another question, a condition, a different shown text) is not a second answer: the claim is a hidden field, the question is what it shows."""
    if question.get("conditions"):
        return False
    variable = claim["function"].get("variable", "x")
    if _prompt_problem(unicodedata.normalize("NFC", str(question.get("prompt", ""))), claim):
        return False
    expression = _math(claim["expression"])
    formulas, loose, bare = _shown(option)
    if (formulas or loose) and not (bare and _math(_value_of(formulas[0], claim["kind"], variable)) == expression):
        return False
    return _reads_as_asked(expression, claim["kind"], variable)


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
    question = {**question, "options": [{**option, "claim": _plain(option["claim"])} if option.get("claim") else option for option in question.get("options") or []]}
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
                note = _unmatched_claim(question, claim, outcome)
                return (f"Đáp án: {problem.rstrip(' .')}. {note}" if note else f"Đáp án: {problem}"), None
            if outcome["status"] == "verified" and binding_problem(question, claim) is None:
                proof = {"check": {"function": claim["function"], "kind": claim["kind"], "expression": claim["expression"]},
                         "claim_hash": outcome["claim_hash"], "statement": outcome["record"]["statement"], "scope": outcome["record"]["scope"]}
        elif outcome["status"] == "verified" and same_subject(claim) and _is_an_answer(question, option, claim):
            return DOUBLE_ANSWER, None  # true about another function, another quantity (`y=0`, F4) or another question, is not a second answer
    if proof is None or key is None:
        return None, proof
    verdict = _distractor_verdict(question, key)  # R1/FF1: what every distractor SHOWS is tried on the answer's own function and kind, claim or not
    if verdict and verdict[0] == "double":
        return DOUBLE_ANSWER, None
    return None, None if verdict else proof


def _distractor_verdict(question, key, stored=False):
    """("double", reason) when a distractor shows a formula the gate proves true for the answer's function and kind (a second right answer),
    ("withheld", reason) when what one shows cannot be judged so the proof would not cover it, None when every distractor is safe. Used when the
    question is built and again, on the stored text, each time a stored proof is checked (FF1.2): one rule, one place."""
    answer, withheld = question.get("answer_option_id"), None
    for option in question.get("options") or []:
        if option.get("option_id") == answer:
            continue
        formulas, loose, bare = _shown(option, stored)
        if not formulas and not loose:  # words only: nothing to try, proof stays (W2.AC4)
            continue
        if not bare:  # math outside delimiters (F1), or words around or between formulas that may change what they say (F4): never read
            withheld = withheld or ("withheld", "Một phương án nhiễu có Toán ngoài dấu phân cách hoặc lời quanh công thức; máy không đọc được.")
            continue
        formula = _math(_value_of(formulas[0], key["kind"], key["function"].get("variable", "x")))
        if not _reads_as_asked(formula, key["kind"], key["function"].get("variable", "x")):
            withheld = withheld or ("withheld", "Một phương án nhiễu nói về đại lượng khác điều Cổng toán kiểm.")  # never blocks, never proves (F4)
            continue
        outcome = check_claim(key["function"], key["kind"], formula)
        if outcome["status"] == "verified":
            return "double", DOUBLE_ANSWER
        if outcome["status"] != "failed":  # shown but unreadable or unprovable: the proof would not cover this option
            withheld = withheld or ("withheld", "Một phương án nhiễu hiển thị công thức mà Cổng toán không kiểm được.")
    return withheld


def machine_proof(question_id, fingerprint, proof):
    return {"evidence_id": str(uuid.uuid4()), "question_id": question_id, "question_fingerprint": fingerprint,
            "issued_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "kind": "machine_proof", **proof}


def _question_content(request):
    """The question as a dict when the request sent it AND its fingerprint is the one in the request, else None (FF1.2).
    A matching fingerprint only says the content is what was fingerprinted; whether the proof belongs to it is judged separately."""
    if request.question is None:
        return None
    content = request.question.model_dump()
    return content if fingerprint(content) == request.question_fingerprint else None


def _belongs_to_question(question, check):
    """(status, reason): whether a claim the gate proves is still proof of THIS stored question's answer, by the rules that apply now (FF1.2).
    The same `binding_problem` and distractor rule as when the question is built; an extra right answer revokes, anything unreadable is unknown."""
    key = {"function": check.function.model_dump(), "kind": check.kind, "expression": check.expression}
    problem = binding_problem(question, key, stored=True)
    if problem:
        return "unknown", problem
    verdict = _distractor_verdict(question, key, stored=True)
    if verdict is None:
        return "valid", None
    return ("revoked" if verdict[0] == "double" else "unknown"), verdict[1]


def verify_evidence(request):
    """valid only after the gate re-proves the claim for THIS question version; false now -> revoked; otherwise unknown."""
    items = []
    content = _question_content(request)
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
        elif content is None:
            item["reason"] = "Thiếu nội dung câu hỏi (hoặc dấu vân tay không mô tả nội dung đó) để kiểm lại bằng chứng máy."
        else:
            outcome = check_claim(evidence.check.function.model_dump(), evidence.check.kind, evidence.check.expression)
            if outcome["status"] == "failed":
                item.update(status="revoked", reason=outcome["reason"])
            elif outcome["status"] != "verified":
                item["reason"] = outcome["reason"]
            elif outcome["claim_hash"] != evidence.claim_hash:
                item["reason"] = "Bằng chứng không khớp mệnh đề đã kiểm."
            else:
                status, reason = _belongs_to_question(content, evidence.check)
                if status == "valid":  # what the gate itself just proved, so the screen shows the gate's words, not the stored copy
                    item.update(status="valid", statement=outcome["record"]["statement"], scope=outcome["record"]["scope"])
                else:
                    item.update(status=status, reason=reason)
        items.append(item)
    return {"evidence": items}
