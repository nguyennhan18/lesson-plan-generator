"""T08 (#70): a multiple-choice answer counts as verified only when the math gate proves it. No live model."""
import json
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lessonai.main import create_app
from lessonai.services.self_study.assessment import check_claim
from lessonai.services.self_study.scenes import build_scenes, gate_scene
from lessonai.services.self_study.tasks import fingerprint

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
        if "claim" in option:  # the option shows the expression its claim is about
            option["text"] = f"Đáp án {option['option_id']}: ${option['claim']['expression']}$"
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


def proof_for(**changes):
    """Evidence for a question whose answer claim (derivative of x^2 is 2x) the gate proves true, after `changes`."""
    block = quiz(claim("2*x"))
    question = block["question"]
    for key, value in changes.items():
        if key == "answer_text":
            next(o for o in question["options"] if o["option_id"] == "b")["text"] = value
        else:
            question[key] = value
    scene = built(block)
    assert scene["status"] == "ready" and not scene["blocks"][0]["question"].get("blocked"), "a mismatch is short of evidence, not a math error"
    return evidence_of(scene)


@pytest.mark.parametrize("prompt", ["Đạo hàm của $x^2$ là", "Cho hàm số $f(x)=x^2$. Đạo hàm $f'(x)$ bằng", "Cho $y = x^{2}$, tính đạo hàm."])
def test_proof_needs_the_prompt_to_name_the_claims_function_and_kind(prompt):
    assert len(proof_for(prompt=prompt)) == 1


@pytest.mark.parametrize("changes", [
    {"prompt": "Đạo hàm của $x^3$ là"},                      # another function: true claim, other question
    {"prompt": "Đạo hàm của $x^2+1$ là"},                    # the claim's function only appears inside the prompt's
    {"prompt": "Nguyên hàm của $x^2$ là"},                   # another kind of question
    {"prompt": "Đạo hàm của hàm số đã cho là"},               # nothing machine-readable to bind to
    {"conditions": ["$x \\in [0;2]$"]},                      # a domain or condition the gate (all of R) does not cover
    {"answer_text": "Đáp án b: $2x+1$"},                      # the option shows another expression than the proven one
    {"answer_text": "Đáp án b: $x^{2+1}$"},                   # grouping is kept: x^(2+1) is not x^2+1
    {"answer_text": "Đáp án b"},                              # the option shows no expression at all
], ids=["ham-khac", "ham-long-trong-de", "loai-khac", "khong-ghi-ham", "dieu-kien-mien", "phuong-an-khac", "nhom-mu", "phuong-an-trong"])
def test_a_true_claim_that_is_not_the_questions_own_claim_gives_no_proof(changes):
    assert proof_for(**changes) == []


def test_distractors_must_be_about_the_same_function_and_kind():
    other = {"function": {"variable": "x", "parameters": [], "expression": "x^3"}, "kind": "derivative", "expression": "3*x"}
    assert evidence_of(built(quiz(claim("2*x"), {"a": other}))) == []
    assert len(evidence_of(built(quiz(claim("2*x"), {"a": claim("3*x")})))) == 1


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


def with_shown(distractors, **claims):
    """The usual quiz (answer b proven: derivative of x^2 is 2x) whose other options show a formula but declare no claim."""
    block = quiz(claim("2*x"), claims)
    for option in block["question"]["options"]:
        if option["option_id"] in distractors:
            option["text"] = f"Đáp án {option['option_id']}: ${distractors[option['option_id']]}$"
    return block


def with_shown_text(texts, **claims):
    """The usual quiz (answer b proven: derivative of x^2 is 2x) whose other options show exactly `texts` (no wrapping)."""
    block = quiz(claim("2*x"), claims)
    for option in block["question"]["options"]:
        if option["option_id"] in texts:
            option["text"] = texts[option["option_id"]]
    return block


def test_an_unclaimed_distractor_the_gate_proves_true_also_blocks_the_question():  # R1 / W2.AC2
    question = blocked_question(built(with_shown({"a": "2*x"})))
    assert "nhiều hơn một" in question["problems"][0]


def test_an_unclaimed_distractor_proven_equivalent_in_other_notation_blocks_too():
    blocked_question(built(with_shown({"a": "2x"})))


def test_an_unclaimed_distractor_the_gate_proves_false_changes_nothing():  # W2.AC3
    scene = built(with_shown({"a": "3*x", "c": "x"}))
    assert scene["status"] == "ready" and len(evidence_of(scene)) == 1


def test_an_option_showing_no_formula_is_skipped_and_the_question_keeps_its_proof():  # W2.AC4
    scene = built(with_shown({"a": "3*x"}))  # c and d show plain words only
    assert len(evidence_of(scene)) == 1


@pytest.mark.parametrize("shown", ["2*x+", "\\sin x", "(("], ids=["thieu-so-hang", "ngoai-pham-vi", "ngoac-le"])
def test_an_unclaimed_formula_the_gate_cannot_read_leaves_no_machine_proof_but_does_not_block(shown):  # W2.AC5
    scene = built(with_shown({"a": shown}))
    question = scene["blocks"][0]["question"]
    assert scene["status"] == "ready" and not question.get("blocked") and question["evidence"] == []


@pytest.mark.parametrize("cause", ["invalid_input", "out_of_scope", "no_check", "gate_unavailable"])
def test_every_unverified_cause_on_an_unclaimed_formula_withholds_proof(monkeypatch, cause):
    from lessonai.services.self_study import assessment
    real = assessment.check_claim
    def gate(function, kind, expression):
        if expression in ("3*x", "3x"):  # the gate is asked in the server's normal form of the shown formula
            return {"status": "unverified", "reason": "x", "cause": cause}
        return real(function, kind, expression)
    monkeypatch.setattr(assessment, "check_claim", gate)
    scene = built(with_shown({"a": "3*x"}))
    question = scene["blocks"][0]["question"]
    assert scene["status"] == "ready" and not question.get("blocked") and question["evidence"] == []


def test_a_distractor_is_only_checked_once_the_answer_would_get_proof():  # W2.AC1: no answer claim -> nothing to compare
    block = quiz()
    block["question"]["options"][0]["text"] = "Đáp án a: $2*x$"
    question = built(block)["blocks"][0]["question"]
    assert not question.get("blocked") and question["evidence"] == []


def test_an_unclaimed_distractor_is_not_tried_when_the_answer_gets_no_proof():  # W2.AC1: only a question about to get proof
    block = with_shown({"a": "2*x"})
    block["question"]["prompt"] = "Đạo hàm của $x^3$ là"  # the answer's true claim is not this question's own
    question = built(block)["blocks"][0]["question"]
    assert not question.get("blocked") and question["evidence"] == []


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


def verify(client, fingerprint, evidence, question=None):
    body = {"question_fingerprint": fingerprint, "evidence": evidence, **({"question": question} if question is not None else {})}
    reply = client.post(URL, json=body)
    assert reply.status_code == 200, reply.text
    return {item["evidence_id"]: item["status"] for item in reply.json()["evidence"]}


def content_of(question):
    """What the client sends about a stored question: exactly the fields its fingerprint covers (FF1.2)."""
    return {key: question.get(key) for key in ("prompt", "conditions", "options", "answer_option_id", "solution_steps")}


def stored(block=None):
    """(question_fingerprint, machine_proof, content) of a server-built question, as Learn holds it."""
    question = built(block or quiz(claim("2*x")))["blocks"][0]["question"]
    return question["question_fingerprint"], question["evidence"][0], content_of(question)


def test_api_returns_valid_only_after_rerunning_the_math_gate(client):
    fingerprint, evidence, content = stored()
    assert verify(client, fingerprint, [evidence], content) == {evidence["evidence_id"]: "valid"}
    shown = client.post(URL, json={"question_fingerprint": fingerprint, "question": content, "evidence": [{**evidence, "scope": "tự bịa"}]}).json()["evidence"][0]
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
    fingerprint, evidence, content = stored()
    forged = {**evidence, "check": {**evidence["check"], "expression": "3*x"}}
    assert verify(client, fingerprint, [forged], content) == {evidence["evidence_id"]: "revoked"}  # the gate now says it is false
    tampered = {**evidence, "claim_hash": "2" * 64}
    assert verify(client, fingerprint, [tampered], content) == {evidence["evidence_id"]: "unknown"}


def test_api_cannot_confirm_a_teacher_record_yet(client):
    fingerprint, evidence = proof()
    teacher = {"evidence_id": str(uuid.uuid4()), "question_id": evidence["question_id"], "question_fingerprint": fingerprint,
               "issued_at": evidence["issued_at"], "kind": "teacher_confirmation", "signer_key_id": "k", "signature": "s"}
    assert verify(client, fingerprint, [teacher]) == {teacher["evidence_id"]: "unknown"}


def test_api_rejects_unknown_fields_and_too_much_evidence(client):
    fingerprint, evidence = proof()
    assert client.post(URL, json={"question_fingerprint": fingerprint, "evidence": [{**evidence, "extra": 1}]}).status_code == 422
    assert client.post(URL, json={"question_fingerprint": fingerprint, "evidence": [evidence] * 11}).status_code == 422


# ---- FF1 (F1, F4): what a distractor SHOWS decides; formulas are read only between explicit delimiters, never guessed ----

def kept_for_practice(scene):
    """Not blocked, no machine proof: the question stays as practice and is never scored."""
    question = scene["blocks"][0]["question"]
    assert scene["status"] == "ready" and not question.get("blocked") and question["evidence"] == [], question
    return question


def test_a_distractor_showing_math_without_delimiters_withholds_the_proof():  # F1: "2x" in plain text is not read, so it is not covered
    kept_for_practice(built(with_shown_text({"a": "2x"})))


@pytest.mark.parametrize("shown", ["x", "Đáp án a: x", "2 x", "x²", "x^2", "\\frac{x}{2}", "sin x",
                                   "Bằng 2", "Bằng ln", "Bằng α", "Bằng √", "Bằng ∞", "Bằng ²", "Bằng −", "Bằng ≤", "Bằng (", "Bằng $"],
                         ids=["bien", "nhan-va-bien", "so-va-bien", "mu-unicode", "mu", "lenh-latex", "ham-so-cap",
                              "chi-so", "chi-ten-ham", "chi-chu-hy-lap", "chi-can", "chi-vo-cung", "chi-mu", "chi-dau-tru", "chi-dau-so-sanh", "chi-ngoac", "dau-do-la-le"])
def test_any_undelimited_math_in_a_distractor_withholds_the_proof(shown):
    kept_for_practice(built(with_shown_text({"a": shown})))


@pytest.mark.parametrize("label", ["Đáp án a", "Đáp án a.", "Phương án A:", "A.", "a)", "Hàm số không có đạo hàm", "Không xác định được"])
def test_a_distractor_with_only_its_own_label_or_prose_keeps_the_proof(label):  # W2.AC4: no formula shown, nothing to try
    assert len(evidence_of(built(with_shown_text({"a": label})))) == 1


@pytest.mark.parametrize("shown", ["\\(2x\\)", "Đáp án a: \\(2x\\)", "\\[2x\\]", "$$2x$$", "A. $2 x$."], ids=["ngoac-tron", "nhan-ngoac-tron", "ngoac-vuong", "hai-dau-do-la", "nhan-va-cham"])
def test_a_distractor_the_gate_proves_true_between_any_explicit_delimiters_blocks(shown):  # F1: \\(…\\) no longer slips past
    question = blocked_question(built(with_shown_text({"a": shown})))
    assert "nhiều hơn một" in question["problems"][0]


def test_a_distractor_is_judged_by_what_it_shows_even_when_its_declared_claim_is_false():  # F1: a claim of 3x does not hide a shown 2x
    question = blocked_question(built(with_shown_text({"a": "Đáp án a: $2x$"}, a=claim("3*x"))))
    assert "nhiều hơn một" in question["problems"][0]
    kept_for_practice(built(with_shown_text({"a": "Đáp án a: 2x"}, a=claim("3*x"))))
    assert len(evidence_of(built(with_shown_text({"a": "Đáp án a: $3x$"}, a=claim("3*x"))))) == 1  # shows what it declares: unchanged


def kind_quiz(function, kind, prompt, answer, distractors):
    """A quiz whose answer b claims `answer` (shown exactly) about `function` and `kind`; options a, c, d show `distractors`."""
    fn = {"variable": "x", "parameters": [], "expression": function}
    texts = dict(zip("acd", distractors))
    options = [{"option_id": c, "text": f"${answer}$"} if c == "b" else {"option_id": c, "text": texts.get(c, f"Đáp án {c}")} for c in "abcd"]
    options[1]["claim"] = {"function": fn, "kind": kind, "expression": answer}
    return {"kind": "question", "question": {"question_kind": "single_choice", "prompt": prompt, "conditions": [], "hints": [],
                                             "solution_steps": ["Lập luận"], "options": options, "answer_option_id": "b"}}


STATIONARY = ("x^2", "stationary_points", "Điểm dừng của hàm số $y=x^2$ là")


def test_a_true_value_shown_inside_prose_about_another_quantity_never_blocks():  # F4: the minimum VALUE 0 is not the stationary point 0
    kept_for_practice(built(kind_quiz(*STATIONARY, "0", ["Giá trị cực tiểu bằng $0$"])))


@pytest.mark.parametrize("shown", ["$y=0$", "$f(0)=0$", "$y_{CT}=0$", "$x_0=0$"], ids=["gia-tri-y", "f-tai-0", "y-cuc-tieu", "x-chi-so"])
def test_a_bare_formula_naming_another_quantity_never_blocks(shown):  # F4: the gate reads the value and not the left side, so it cannot vouch
    kept_for_practice(built(kind_quiz(*STATIONARY, "0", [shown])))


def test_a_bare_formula_naming_the_variable_itself_is_the_same_answer_and_blocks():
    question = blocked_question(built(kind_quiz(*STATIONARY, "0", ["$x=0$"])))
    assert "nhiều hơn một" in question["problems"][0]


# F4: each kind the gate proves, on the real gate. Per kind: the answer, a distractor that is the same answer written otherwise, a wrong one,
# and distractors about ANOTHER quantity that has the same value (shown bare with its own name, or inside words).
KINDS = {
    "derivative": dict(quiz=("x^2", "derivative", "Đạo hàm của $x^2$ là", "2x"), same="$x+x$", wrong="$x^2$",
                       other=["$y''=2x$", "Nguyên hàm của hàm khác bằng $2x$"]),
    "stationary_points": dict(quiz=("x^2-2x+1", "stationary_points", "Điểm dừng của hàm số $y=x^2-2x+1$ là", "1"), same="$x=1$", wrong="$-1$",
                              other=["$y=0$", "Nghiệm của phương trình $f(x)=0$ là $1$"]),  # the root is also 1, the minimum value is 0
    "real_roots": dict(quiz=("x^2-1", "real_roots", "Các nghiệm thực của $f(x)=x^2-1$ là", "-1, 1"), same="$1, -1$", wrong="$1$",
                       other=["$y=-1$", "Giá trị nhỏ nhất của hàm số là $-1$"]),  # the minimum value -1 is also a root
    "extrema": dict(quiz=("x^3-3x", "extrema", "Các điểm cực trị của hàm số $y=x^3-3x$ là", "max(-1, 2), min(1, -2)"),
                    same="$min(1, -2), max(-1, 2)$", wrong="$max(1, 2), min(-1, -2)$", other=["$y=2$", "Giá trị cực đại bằng $2$"]),
    "exclusions": dict(quiz=("x/(x-1)", "exclusions", "Hàm số $y=x/(x-1)$ không xác định tại", "1"), same="$x=1$", wrong="$0$",
                       other=["$y=1$", "Tiệm cận ngang là đường thẳng $y = 1$"]),  # the horizontal asymptote is y = 1
}


@pytest.mark.parametrize("kind", KINDS)
def test_each_kind_gets_machine_proof_when_the_distractors_are_only_words(kind):
    assert len(evidence_of(built(kind_quiz(*KINDS[kind]["quiz"], ["Không có", "Không xác định được", "Hàm số không có tính chất này"])))) == 1


@pytest.mark.parametrize("kind", KINDS)
def test_each_kind_blocks_a_bare_distractor_that_is_the_same_answer_written_otherwise(kind):
    question = blocked_question(built(kind_quiz(*KINDS[kind]["quiz"], [KINDS[kind]["same"]])))
    assert "nhiều hơn một" in question["problems"][0]


@pytest.mark.parametrize("kind", KINDS)
def test_each_kind_keeps_the_proof_when_a_bare_distractor_is_proven_wrong(kind):
    assert len(evidence_of(built(kind_quiz(*KINDS[kind]["quiz"], [KINDS[kind]["wrong"]])))) == 1


@pytest.mark.parametrize("kind, shown", [(kind, shown) for kind in KINDS for shown in KINDS[kind]["other"]])
def test_each_kind_never_blocks_another_quantity_with_the_same_value(kind, shown):
    kept_for_practice(built(kind_quiz(*KINDS[kind]["quiz"], [shown])))


def test_words_joining_formulas_the_gate_finds_wrong_one_by_one_still_withhold_the_proof():  # "1 and -1" IS the root set: never read piecewise
    kept_for_practice(built(kind_quiz(*KINDS["real_roots"]["quiz"], ["$1$ và $-1$"])))


@pytest.mark.parametrize("shown", ["$x≠1$", "$x=1, y=1$", "$x ≤ 1$"], ids=["khac", "kem-tiem-can", "nho-hon-bang"])
def test_a_relation_or_a_second_quantity_beside_the_value_never_blocks(shown):  # F4: the gate proves `x≠1` and `x=1,y=1` as the exclusion 1
    kept_for_practice(built(kind_quiz(*KINDS["exclusions"]["quiz"], [shown])))


def test_formulas_joined_only_by_punctuation_are_still_not_one_formula():  # "$1$, $-1$" is the root set too
    kept_for_practice(built(kind_quiz(*KINDS["real_roots"]["quiz"], ["$1$, $-1$"])))


@pytest.mark.parametrize("kind, shown", [("derivative", "$2 \\cdot x$"), ("exclusions", "$x = 1$"), ("real_roots", "$x=-1, x=1$"), ("stationary_points", "$x = 1$")],
                         ids=["nhan-cdot", "co-khoang-trang", "nhieu-nghiem", "diem-dung-khoang-trang"])
def test_the_same_answer_in_another_usual_writing_still_blocks(kind, shown):  # normal form of the shown formula, each `x = …` piece read alone
    question = blocked_question(built(kind_quiz(*KINDS[kind]["quiz"], [shown])))
    assert "nhiều hơn một" in question["problems"][0]


def test_a_declared_distractor_claim_about_another_quantity_never_blocks_either():  # F4 on the claim path: `y=0` is not the stationary point 0
    block = kind_quiz(*STATIONARY, "0", ["$y=0$"])
    block["question"]["options"][0]["claim"] = {**block["question"]["options"][1]["claim"], "expression": "y=0"}
    kept_for_practice(built(block))


# ---- FF1.1: the ANSWER must show the quantity the question asks for, as the gate reads it; never only the value after `=` ----

WORDS_ONLY = ["Không có", "Không xác định được", "Hàm số không có tính chất này"]


@pytest.mark.parametrize("shown", ["y=0", "f(0)=0", "y_{CT}=0", "x_0=0"], ids=["gia-tri-y", "f-tai-0", "y-cuc-tieu", "x-chi-so"])
def test_an_answer_naming_another_quantity_gets_no_machine_proof(shown):  # the gate proves each as the stationary point 0 (FF1 probe)
    kept_for_practice(built(kind_quiz(*STATIONARY, shown, WORDS_ONLY)))


def answer_shown(block, text):
    """`block` with its answer option (b) showing `text` instead of its claim between dollars; the claim is unchanged."""
    block["question"]["options"][1]["text"] = text
    return block


@pytest.mark.parametrize("text", ["Giá trị cực tiểu bằng $0$", "Hoành độ là $0$ và tung độ là $0$", "$0$, $0$", "0", "Đáp án b: 0"],
                         ids=["loi-dai-luong-khac", "hai-cong-thuc-noi-loi", "hai-cong-thuc", "chu-thuan", "nhan-va-chu-thuan"])
def test_an_answer_whose_words_or_plain_text_may_say_another_quantity_gets_no_machine_proof(text):  # FF1.1: same reading as a distractor
    kept_for_practice(built(answer_shown(kind_quiz(*STATIONARY, "0", WORDS_ONLY), text)))


@pytest.mark.parametrize("text", ["$0$", "Đáp án b: $0$", "B. $0$.", "b) \\(0\\)", "$$0$$"], ids=["chi-cong-thuc", "nhan", "nhan-cham", "nhan-ngoac", "hai-dau-do-la"])
def test_an_answer_that_is_one_delimited_formula_with_only_its_own_label_keeps_the_proof(text):
    assert len(evidence_of(built(answer_shown(kind_quiz(*STATIONARY, "0", WORDS_ONLY), text)))) == 1


# FF1.1 on the real gate, per kind: every usual writing of the answer the gate reads as the asked quantity keeps its proof, every writing
# the gate proves only by its value (another left side, a relation) gets none, and an answer the gate proves wrong is still blocked
# (unchanged order: the gate's verdict on the claim comes before binding). A pair is (claim, what the option shows).
ANSWER_KINDS = {
    "derivative": dict(quiz=KINDS["derivative"]["quiz"][:3], valid=[("2*x", "2x"), ("2*x", "2 \\cdot x"), "x+x"], wrong="3x"),
    "stationary_points": dict(quiz=KINDS["stationary_points"]["quiz"][:3], valid=["1", "x=1", ("x=1", "x = 1")],
                              other=["y=1", "f(0)=1", "y_{CT}=1", "x_0=1"], wrong="-1"),  # all true of y=x^2-2x+1 read by their value 1
    "real_roots": dict(quiz=KINDS["real_roots"]["quiz"][:3], valid=["-1, 1", "x=-1, x=1", "±1"], other=["y=-1, y=1", "x_1=-1, x_2=1", "x=-1, y=1"], wrong="x=1"),
    "extrema": dict(quiz=KINDS["extrema"]["quiz"][:3], valid=["max(-1, 2), min(1, -2)", "min(1, -2), max(-1, 2)"], wrong="max(1, 2), min(-1, -2)"),
    "exclusions": dict(quiz=KINDS["exclusions"]["quiz"][:3], valid=["1", "x=1"], other=["y=1", "x≠1", "x=1, y=1"], wrong="x=0"),
    "asymptotes": dict(quiz=("x/(x-1)", "asymptotes", "Các đường tiệm cận của đồ thị hàm số $y=x/(x-1)$ là"), valid=["x=1, y=1", "y=1, x=1"], wrong="x=-1, y=1"),
    "derivative_sign": dict(quiz=("x^2", "derivative_sign", "Xét dấu đạo hàm của hàm số $y=x^2$"), valid=["-, 0, +", "-, +"], wrong="+, 0, -"),
}


def kind_answer(kind, writing):
    """The kind's quiz whose answer claims and shows `writing` (a string, or a (claim, shown) pair); the distractors are words only."""
    claimed, shown = writing if isinstance(writing, tuple) else (writing, writing)
    return answer_shown(kind_quiz(*ANSWER_KINDS[kind]["quiz"], claimed, WORDS_ONLY), f"${shown}$")


@pytest.mark.parametrize("kind, writing", [(kind, w) for kind in ANSWER_KINDS for w in ANSWER_KINDS[kind]["valid"]])
def test_each_kind_keeps_the_proof_for_every_usual_writing_of_the_asked_quantity(kind, writing):
    assert len(evidence_of(built(kind_answer(kind, writing)))) == 1


@pytest.mark.parametrize("kind, writing", [(kind, w) for kind in ANSWER_KINDS for w in ANSWER_KINDS[kind].get("other", [])])
def test_each_kind_gives_no_proof_to_an_answer_the_gate_proves_only_by_its_value(kind, writing):
    kept_for_practice(built(kind_answer(kind, writing)))


@pytest.mark.parametrize("kind", ANSWER_KINDS)
def test_each_kind_still_blocks_an_answer_the_gate_proves_wrong(kind):  # the existing blocked rule
    question = blocked_question(built(kind_answer(kind, ANSWER_KINDS[kind]["wrong"])))
    assert "sai" in question["problems"][0]


@pytest.mark.parametrize("kind, same, wrong", [("asymptotes", "$y=1, x=1$", "$x=2, y=1$"), ("derivative_sign", "$-, +$", "$+, 0, -$")])
def test_asymptotes_and_derivative_sign_judge_a_bare_distractor_the_way_the_gate_reads_it(kind, same, wrong):  # `y=` IS an asymptote
    question = blocked_question(built(kind_quiz(*ANSWER_KINDS[kind]["quiz"], ANSWER_KINDS[kind]["valid"][0], [same])))
    assert "nhiều hơn một" in question["problems"][0]
    assert len(evidence_of(built(kind_quiz(*ANSWER_KINDS[kind]["quiz"], ANSWER_KINDS[kind]["valid"][0], [wrong])))) == 1


@pytest.mark.parametrize("kind, shown", [("derivative", "$y''=2x$"), ("derivative", "$x=2x$"), ("extrema", "$x=-1$"), ("derivative_sign", "$x=0$")])
def test_a_relation_in_a_kind_that_reads_one_expression_never_proves_or_blocks(kind, shown):
    kept_for_practice(built(kind_quiz(*ANSWER_KINDS[kind]["quiz"], ANSWER_KINDS[kind]["valid"][0] if isinstance(ANSWER_KINDS[kind]["valid"][0], str) else "x+x", [shown])))


# ---- FF1.1: the PROMPT must ask exactly the quantity the claim proves: the function's own formula and the words of that kind of
# question, nothing else (whole-prompt allow list, owner decision 2026-12-11). Checked at binding_problem, no gate needed. ----

from lessonai.services.self_study.assessment import binding_problem

PROMPT_KINDS = {  # (function, kind, answer claim) per kind
    "derivative": ("x^2", "derivative", "2*x"), "real_roots": ("x^2-1", "real_roots", "-1, 1"),
    "stationary_points": ("x^2-2x+1", "stationary_points", "1"), "extrema": ("x^3-3x", "extrema", "max(-1, 2), min(1, -2)"),
    "exclusions": ("x/(x-1)", "exclusions", "1"), "asymptotes": ("x/(x-1)", "asymptotes", "x=1, y=1"),
    "derivative_sign": ("x^2", "derivative_sign", "-, 0, +"), "only_max": ("-x^2", "extrema", "max(0, 0)"),
}


def binding(kind, prompt):
    function, claim_kind, answer = PROMPT_KINDS[kind]
    question = kind_quiz(function, claim_kind, prompt, answer, WORDS_ONLY)["question"]
    return binding_problem(question, question["options"][1]["claim"])


ASKS_EXACTLY = [
    ("derivative", "Đạo hàm của $x^2$ là"), ("derivative", "Cho hàm số $f(x)=x^2$. Đạo hàm $f'(x)$ bằng"), ("derivative", "Cho $y = x^{2}$, tính đạo hàm."),
    ("derivative", "Đạo hàm của $x^2$?"), ("derivative", "Tìm đạo hàm của hàm số $y=x^2$."), ("derivative", "Hãy tính đạo hàm của hàm số đã cho $y=x^2$:"),
    ("derivative", "Cho hàm số $y=x^2$. Đạo hàm $y'$ của hàm số là"),
    ("real_roots", "Các nghiệm thực của $f(x)=x^2-1$ là"), ("real_roots", "Tìm tất cả các nghiệm của $f(x)=x^2-1$."),
    ("stationary_points", "Điểm dừng của hàm số $y=x^2-2x+1$ là"), ("stationary_points", "Hàm số $y=x^2-2x+1$ có các điểm dừng nào?"),
    ("extrema", "Các điểm cực trị của hàm số $y=x^3-3x$ là"), ("extrema", "Đồ thị hàm số $y=x^3-3x$ có các điểm cực trị là"),
    ("only_max", "Điểm cực đại của hàm số $y=-x^2$ là"),
    ("exclusions", "Hàm số $y=x/(x-1)$ không xác định tại"), ("asymptotes", "Các đường tiệm cận của đồ thị hàm số $y=x/(x-1)$ là"),
    ("derivative_sign", "Xét dấu đạo hàm của hàm số $y=x^2$"), ("derivative_sign", "Dấu của đạo hàm của hàm số $y=x^2$ là"),
    ("derivative", "Đạo hàm của hàm số \\(y=x^2\\) là"),  # any explicit delimiter, as for options
]


@pytest.mark.parametrize("kind, prompt", ASKS_EXACTLY)
def test_a_prompt_that_asks_exactly_what_the_claim_proves_binds(kind, prompt):
    assert binding(kind, prompt) is None


def test_the_allow_list_reads_vietnamese_in_either_unicode_form():  # a decomposed (NFD) "Điểm dừng" is the same words
    import unicodedata
    assert binding("stationary_points", unicodedata.normalize("NFD", "Điểm dừng của hàm số $y=x^2-2x+1$ là")) is None


ASKS_ANOTHER_QUANTITY = [
    ("derivative", "Đạo hàm bậc hai của $y=x^2$ là"), ("derivative", "Đạo hàm cấp hai của $x^2$ là"),
    ("derivative", "Đạo hàm của $y=x^2$ tại $x=1$ là"), ("derivative", "Đạo hàm của $y=x^2$ tại điểm có hoành độ bằng một là"),
    ("derivative", "Giá trị đạo hàm của $x^2$ là"), ("derivative", "Đạo hàm của $x^2$ trên khoảng $(0;1)$ là"),
    ("derivative", "Câu 1: Đạo hàm của $x^2$ là"), ("derivative", "Cho $x>0$. Đạo hàm của $x^2$ là"), ("derivative", "Đạo hàm của $x^2$ khi x dương là"),
    ("derivative", "Câu hỏi về Đạo hàm: đạo hàm của $x^2$ là"), ("derivative", "Nguyên hàm của đạo hàm của $x^2$ là"),
    ("real_roots", "Số nghiệm của $f(x)=x^2-1$ là"), ("real_roots", "Tổng các nghiệm của $f(x)=x^2-1$ là"), ("real_roots", "Nghiệm dương của $f(x)=x^2-1$ là"),
    ("real_roots", "Nghiệm của phương trình $f'(x)=0$ với $f(x)=x^2-1$ là"), ("real_roots", "Nghiệm lớn nhất của $f(x)=x^2-1$ là"),
    ("stationary_points", "Số điểm dừng của hàm số $y=x^2-2x+1$ là"), ("stationary_points", "Giá trị của hàm số tại điểm dừng của $y=x^2-2x+1$ là"),
    ("extrema", "Điểm cực đại của hàm số $y=x^3-3x$ là"), ("extrema", "Giá trị cực đại của hàm số $y=x^3-3x$ là"), ("extrema", "Số điểm cực trị của hàm số $y=x^3-3x$ là"),
    ("only_max", "Điểm cực tiểu của hàm số $y=-x^2$ là"),
    ("exclusions", "Tập xác định của hàm số $y=x/(x-1)$ là"),
    ("asymptotes", "Tiệm cận đứng của đồ thị hàm số $y=x/(x-1)$ là"), ("asymptotes", "Phương trình đường tiệm cận ngang của đồ thị hàm số $y=x/(x-1)$ là"),
    ("derivative_sign", "Hàm số $y=x^2$ đồng biến trên khoảng"), ("derivative_sign", "Hàm số $y=x^2$ nghịch biến trên khoảng nào?"),
    ("derivative", "Cho hàm số $y=x^2$."),  # names the function, asks nothing
    ("real_roots", "Cho hàm số $f(x)=x^2-1$. Các nghiệm của $f'(x)$ là"),  # f' is a name only in a derivative question
    ("derivative_sign", "Tính đồng biến của hàm số $y=x^2$ là"),  # an interval question, not a sign row
    ("derivative", "Đạo hàm của hàm số $y = x^2$ + 1 là"),  # part of the function outside the delimiters: another function
    ("only_max", "Hàm số $y=-x^2$ có cực đại tại"),  # asks the abscissa, while the option shows the point
]


@pytest.mark.parametrize("kind, prompt", ASKS_ANOTHER_QUANTITY)
def test_a_prompt_that_asks_anything_else_than_the_claim_does_not_bind(kind, prompt):
    assert binding(kind, prompt)


@pytest.mark.parametrize("kind, declared", [("stationary_points", "x=1"), ("asymptotes", "y=1, x=1")])
def test_a_declared_distractor_claim_naming_the_asked_quantity_is_a_second_answer_and_blocks(kind, declared):  # per-kind sides on the claim path
    block = kind_quiz(*ANSWER_KINDS[kind]["quiz"], ANSWER_KINDS[kind]["valid"][0], WORDS_ONLY)
    block["question"]["options"][0]["claim"] = {**block["question"]["options"][1]["claim"], "expression": declared}
    question = blocked_question(built(block))
    assert "nhiều hơn một" in question["problems"][0]


@pytest.mark.parametrize("kind, answer, prompt", [
    ("derivative", "y''=2x", "Đạo hàm của hàm số $y=x^2$ là"), ("extrema", "x=-1", "Các điểm cực trị của hàm số $y=x^3-3x$ là"),
    ("derivative_sign", "x=0", "Xét dấu đạo hàm của hàm số $y=x^2$"),
])
def test_binding_alone_refuses_a_relation_where_the_kind_reads_one_expression(kind, answer, prompt):  # not left to the gate's parser
    function, claim_kind, _ = PROMPT_KINDS[kind]
    question = kind_quiz(function, claim_kind, prompt, answer, WORDS_ONLY)["question"]
    assert binding_problem(question, question["options"][1]["claim"]) == "Phương án đúng nói về một đại lượng khác điều Cổng toán kiểm."


@pytest.mark.parametrize("shown", ["y=-1", "f(5)=-1"])
def test_an_answer_naming_another_quantity_whose_value_the_gate_proves_wrong_is_still_blocked(shown):  # approved order: the gate first
    question = blocked_question(built(kind_answer("stationary_points", shown)))
    assert "sai" in question["problems"][0]


# ---- FF1.2: the server alone decides whether a stored machine proof still belongs to its question (S1, S2) ----

def test_a_machine_proof_is_valid_only_with_the_question_it_was_issued_for(client):
    fingerprint, evidence, content = stored()
    key = evidence["evidence_id"]
    assert verify(client, fingerprint, [evidence]) == {key: "unknown"}  # an older client sends no question: nothing to check it against
    assert verify(client, fingerprint, [evidence], content) == {key: "valid"}


def test_a_fingerprint_that_does_not_describe_the_sent_content_is_never_valid(client):
    fingerprint, evidence, content = stored()
    edited = {**content, "solution_steps": ["Lời giải khác"]}
    assert verify(client, fingerprint, [evidence], edited) == {evidence["evidence_id"]: "unknown"}


# Stored machine proofs and their questions, shared with the frontend test (S4): the server alone judges them, whatever rule issued them.
BINDING_CASES = json.loads((Path(__file__).parent / "fixtures" / "self_study_binding_cases.json").read_text(encoding="utf-8"))["cases"]


def stored_proof(case):
    check = case["check"]
    outcome = check_claim(check["function"], check["kind"], check["expression"])
    assert outcome["status"] == "verified", "the stored proof must be one the gate itself still proves"
    return {"evidence_id": "e-" + case["name"], "question_id": "q-" + case["name"], "question_fingerprint": case["fingerprint"],
            "issued_at": "2026-12-03T00:00:00Z", "kind": "machine_proof", "check": check, "claim_hash": outcome["claim_hash"]}


@pytest.mark.parametrize("case", BINDING_CASES, ids=lambda case: case["name"])
def test_the_server_rejudges_a_stored_machine_proof_against_its_own_question(client, case):
    question = case["question"]
    assert fingerprint(content_of(question)) == case["fingerprint"], "the literal fingerprint is what the frontend must also compute"
    evidence = stored_proof(case)
    assert verify(client, case["fingerprint"], [evidence], content_of(question)) == {evidence["evidence_id"]: case["expected"]}


# The question the client sends obeys the limits of the Cảnh draft (prompt 2000, 8 conditions, 12 solution steps, 4 options of 40 / 500) and nothing more.
OVER_LIMIT = {
    "prompt quá dài": lambda q: {**q, "prompt": "x" * 2001},
    "prompt rỗng": lambda q: {**q, "prompt": ""},
    "quá 8 điều kiện": lambda q: {**q, "conditions": ["$x>0$"] * 9},
    "quá 12 bước giải": lambda q: {**q, "solution_steps": ["bước"] * 13},
    "quá 4 phương án": lambda q: {**q, "options": q["options"] + [{"option_id": "e", "text": "$1$"}]},
    "phương án quá dài": lambda q: {**q, "options": [{**q["options"][0], "text": "x" * 501}, *q["options"][1:]]},
    "mã phương án quá dài": lambda q: {**q, "options": [{**q["options"][0], "option_id": "i" * 41}, *q["options"][1:]]},
    "mã đáp án quá dài": lambda q: {**q, "answer_option_id": "i" * 41},
    "trường lạ": lambda q: {**q, "hints": ["gợi ý"]},
    "phương án mang claim": lambda q: {**q, "options": [{**q["options"][0], "claim": {"kind": "derivative"}}, *q["options"][1:]]},
    "thiếu điều kiện": lambda q: {key: value for key, value in q.items() if key != "conditions"},
    "thiếu lời giải": lambda q: {key: value for key, value in q.items() if key != "solution_steps"},
}


@pytest.mark.parametrize("name", OVER_LIMIT)
def test_the_question_sent_to_be_rechecked_keeps_the_limits_of_the_scene_draft(client, name):
    fingerprint_, evidence, content = stored()
    reply = client.post(URL, json={"question_fingerprint": fingerprint_, "evidence": [evidence], "question": OVER_LIMIT[name](content)})
    assert reply.status_code == 422, reply.text


def test_the_question_at_every_limit_is_still_accepted(client):
    fingerprint_, evidence, content = stored()
    edge = {**content, "prompt": content["prompt"] + "y" * (2000 - len(content["prompt"])), "conditions": ["$x>0$"] * 8, "solution_steps": ["bước"] * 12}
    reply = client.post(URL, json={"question_fingerprint": fingerprint(edge), "evidence": [evidence], "question": edge})
    assert reply.status_code == 200, reply.text
    assert reply.json()["evidence"][0]["status"] == "unknown"  # at the limit, but its own fingerprint is not the proof's


def test_a_teacher_record_never_needs_the_question(client):
    fingerprint_, evidence, content = stored()
    teacher = {"evidence_id": "t1", "question_id": evidence["question_id"], "question_fingerprint": fingerprint_,
               "issued_at": evidence["issued_at"], "kind": "teacher_confirmation", "signer_key_id": "k", "signature": "s"}
    with_question = client.post(URL, json={"question_fingerprint": fingerprint_, "evidence": [teacher], "question": content}).json()["evidence"][0]
    without = client.post(URL, json={"question_fingerprint": fingerprint_, "evidence": [teacher]}).json()["evidence"][0]
    assert with_question == without  # the signature check alone decides; the question is not read for it


# ---- FF1.2: `y'=2x` and `f'(x)=2x` are the derivative 2x written with its name (derivative only; nothing else of the notation is added) ----

def proof_of(scene):
    question = scene["blocks"][0]["question"]
    assert scene["status"] == "ready" and not question.get("blocked"), question.get("problems")
    return question["evidence"][0] if question["evidence"] else None


@pytest.mark.parametrize("shown, declared", [("y'=2x", "y'=2x"), ("f'(x)=2x", "f'(x)=2x"), ("y' = 2x", "y' = 2x"), ("y'=2x", "2*x"), ("2x", "y'=2x"), ("f'(x)=2x", "y'=2x")])
def test_a_derivative_written_with_its_name_gets_machine_proof_for_the_value_the_gate_checks(shown, declared):
    block = quiz(claim(declared))
    next(o for o in block["question"]["options"] if o["option_id"] == "b")["text"] = f"${shown}$"
    proof = proof_of(built(block))
    assert proof and proof["check"]["expression"].replace(" ", "").replace("*", "") == "2x"  # the gate gets the right side only


@pytest.mark.parametrize("declared", ["y'=3x", "f'(x)=3x"])
def test_a_derivative_with_its_name_that_the_gate_proves_false_is_still_blocked(declared):
    question = blocked_question(built(quiz(claim(declared))))
    assert "sai" in question["problems"][0]


@pytest.mark.parametrize("shown, expected", [("y'=x", "kept"), ("f'(x)=x", "kept"), ("y'=2x", "blocked"), ("f'(x)=2x", "blocked"), ("y' = 2 x", "blocked")])
def test_a_distractor_showing_the_derivative_with_its_name_is_judged_by_its_value(shown, expected):
    scene = built(with_shown({"a": shown}))
    if expected == "kept":
        assert proof_of(scene)
    else:
        assert "nhiều hơn một" in blocked_question(scene)["problems"][0]


@pytest.mark.parametrize("declared", ["y'=2x", "f'(x)=2x"])
def test_a_declared_distractor_claim_with_its_name_that_is_true_is_a_second_answer(declared):
    assert "nhiều hơn một" in blocked_question(built(quiz(claim("2*x"), {"a": claim(declared)})))["problems"][0]


@pytest.mark.parametrize("shown", ["y''=2", "y'(x)=2x", "\\frac{dy}{dx}=2x", "y^{\\prime}=2x", "Y'=2x", "y'=2x, y''=2", "g'(x)=2x"])
def test_other_ways_of_writing_a_derivative_keep_today_s_reading_and_are_never_proof(shown):
    block = quiz(claim("2*x"))
    next(o for o in block["question"]["options"] if o["option_id"] == "b")["text"] = f"${shown}$"
    assert proof_of(built(block)) is None  # practice, not blocked: the answer does not show the proven expression


@pytest.mark.parametrize("declared", ["y''=2", "y'(x)=2x", "\\frac{dy}{dx}=2x"])
def test_an_unsupported_notation_declared_as_the_claim_is_still_unreadable(declared):
    assert "không hợp lệ" in blocked_question(built(quiz(claim(declared))))["problems"][0]


def test_the_name_is_dropped_only_for_a_derivative():
    block = kind_quiz(*STATIONARY, "y'=0", ["$1$"])  # the quantity is the stationary point: `y'=0` is a relation, not its value
    assert proof_of(built(block)) is None


# ---- FF1.2: a declared distractor claim blocks only when the question, claim, function, conditions and shown text agree it is an answer ----

ROOTS = {"variable": "x", "parameters": [], "expression": "x^2-1"}
ROOTS_CLAIM = {"function": ROOTS, "kind": "real_roots", "expression": "-1, 1"}


def roots_quiz(prompt, distractor_text="$-1, 1$", distractor_claim=ROOTS_CLAIM, conditions=None, answer_claim=None, answer_text="$0$"):
    """The answer (b) shows `answer_text`; option a is a distractor that DECLARES a claim the gate proves true (the roots of x^2-1)."""
    texts = {"a": distractor_text, "b": answer_text, "c": "$1$", "d": "$2$"}
    options = [{"option_id": c, "text": texts[c], **({"claim": distractor_claim} if c == "a" else {"claim": answer_claim} if c == "b" and answer_claim else {})} for c in "abcd"]
    return {"kind": "question", "question": {"question_kind": "single_choice", "prompt": prompt, "conditions": conditions or [], "hints": [],
                                             "solution_steps": ["Lập luận"], "options": options, "answer_option_id": "b"}}


ROOTS_ASKED = "Cho hàm số $y=x^2-1$. Nghiệm của hàm số là"


@pytest.mark.parametrize("prompt", ["Cho hàm số $y=x^2-1$. Tổng các nghiệm của hàm số là", "Cho hàm số $y=x^2-1$. Số nghiệm của hàm số là",
                                    "Cho hàm số $y=x^2-1$. Tích các nghiệm của hàm số là", "Cho hàm số $y=x^2-1$. Nghiệm dương của hàm số là"])
def test_a_true_distractor_claim_does_not_block_a_question_that_asks_another_quantity(prompt):  # the probe: "Tổng các nghiệm" with distractor `-1, 1`
    kept_for_practice(built(roots_quiz(prompt)))


def test_a_true_distractor_claim_still_blocks_when_the_question_asks_exactly_that_quantity():
    question = blocked_question(built(roots_quiz(ROOTS_ASKED)))
    assert "nhiều hơn một" in question["problems"][0]


def test_a_true_distractor_claim_does_not_block_a_question_with_its_own_domain_or_conditions():
    kept_for_practice(built(roots_quiz(ROOTS_ASKED, conditions=["$x>0$"])))


def test_a_true_distractor_claim_about_another_function_than_the_prompt_does_not_block():
    kept_for_practice(built(roots_quiz("Cho hàm số $y=x^2+1$. Nghiệm của hàm số là")))


@pytest.mark.parametrize("shown", ["$5$", "Tập nghiệm là $-1, 1$", "$-1, 1$ hoặc không có", "-1, 1"])
def test_a_true_distractor_claim_does_not_block_when_the_option_shows_something_else_than_its_claim(shown):
    kept_for_practice(built(roots_quiz(ROOTS_ASKED, distractor_text=shown)))


@pytest.mark.parametrize("shown", ["Không có", "Phương án A", "$-1,1$", "$-1, 1$"])
def test_a_true_distractor_claim_blocks_when_the_option_shows_nothing_or_exactly_its_claim(shown):
    assert "nhiều hơn một" in blocked_question(built(roots_quiz(ROOTS_ASKED, distractor_text=shown)))["problems"][0]


def test_the_prompt_of_a_declared_distractor_claim_is_read_in_either_unicode_form():  # NFD "Nghiệm" asks the same as NFC
    import unicodedata
    question = blocked_question(built(roots_quiz(unicodedata.normalize("NFD", ROOTS_ASKED))))
    assert "nhiều hơn một" in question["problems"][0]


def test_a_request_without_the_question_is_unknown_not_an_error(client):  # an older client
    fingerprint_, evidence, _ = stored()
    reply = client.post(URL, json={"question_fingerprint": fingerprint_, "evidence": [evidence]})
    assert reply.status_code == 200 and reply.json()["evidence"][0]["status"] == "unknown"
