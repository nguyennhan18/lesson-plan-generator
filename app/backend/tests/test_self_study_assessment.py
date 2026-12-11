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
                       other=["$y'=2x$", "Nguyên hàm của hàm khác bằng $2x$"]),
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
