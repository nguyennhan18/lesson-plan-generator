"""Recorded real LLM answers (free tier, 2026-12-03) replayed offline through the product's own parser, schema and gate.
CI never calls a real model. These lock the validators: an answer the model got wrong stays rejected (never loosened),
and a draft with one bad figure is kept with that scene blocked, not discarded."""
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from lessonai.llm.gateway import fix_latex_backslashes, strip_markdown_json_fence
from lessonai.schemas.self_study_scenes import ScenesDraft
from lessonai.services.self_study.outline_executor import OutlineDraft
from lessonai.services.self_study.scenes import build_scenes

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "self_study_real_llm_2026-12-03.json").read_text(encoding="utf-8"))
RESPONSES = FIXTURE["responses"]


def cleaned(case):  # the same cleaning the gateway applies before validating
    return strip_markdown_json_fence(fix_latex_backslashes(case["raw"]))


def ids(case):
    return f"{case['model']}#{case['call']}-{case['step']}-{case['expect']}"


def test_fixture_has_no_secrets_or_org_ids():
    text = json.dumps(FIXTURE, ensure_ascii=False)
    assert "org_01" not in text and "gsk_" not in text and "AQ.A" not in text


@pytest.mark.parametrize("case", [c for c in RESPONSES if c["step"] == "outline"], ids=ids)
def test_real_outline_answers_pass_the_schema(case):
    assert OutlineDraft.model_validate_json(cleaned(case)).items


@pytest.mark.parametrize("case", [c for c in RESPONSES if c["expect"] == "invalid_draft"], ids=ids)
def test_wrong_model_answers_stay_rejected(case):
    """Options sent as JSON strings, an array wrapper, echoed schema keywords (minItems), a bare string as a scene."""
    with pytest.raises(ValidationError):
        ScenesDraft.model_validate_json(cleaned(case))


def test_a_real_answer_that_escapes_each_backslash_twice_reaches_the_scene_as_the_formula_the_model_meant():
    r"""Real answer (gpt-oss-120b): the model wrote four backslashes before each LaTeX command in its JSON, which decode to two. KaTeX reads
    `\\frac` as a line break followed by the letters "frac", so Learn showed "fracddxx…" (DR-H1). The cleaning repairs it before the scene is built,
    so what is stored (and shown, and exported) is the formula the model meant."""
    case = next(c for c in RESPONSES if c["model"].endswith("gpt-oss-120b") and c["call"] == 2)
    draft = ScenesDraft.model_validate_json(cleaned(case))
    step = {"step_id": "s", "item_id": "i", "input_fingerprint": "f"}
    scenes = build_scenes(step, [scene.model_dump() for scene in draft.scenes])
    formulas = [block["latex"] for scene in scenes for block in scene["blocks"] if block["kind"] == "formula"]
    assert formulas == ["f'(x)=a", r"\frac{d}{dx}x^{n}=n x^{n-1}"]


def test_a_scene_with_an_empty_figure_is_kept_blocked_and_the_rest_stay_learnable():
    case = next(c for c in RESPONSES if c["expect"] == "valid_draft_blocked_scene")
    draft = ScenesDraft.model_validate_json(cleaned(case))
    step = {"step_id": "s", "item_id": "i", "input_fingerprint": "f"}
    scenes = build_scenes(step, [scene.model_dump() for scene in draft.scenes])
    assert len(scenes) == len(draft.scenes)
    blocked = [s for s in scenes if s["status"] == "blocked"]
    assert len(blocked) == 1 and any("hình không hợp lệ" in p for p in blocked[0]["problems"])
    assert all(s["status"] != "blocked" for s in scenes if s is not blocked[0])


@pytest.mark.parametrize("case", [c for c in RESPONSES if c["expect"] == "valid_draft_v2"], ids=ids)
def test_prompt_v2_answers_get_figures_through_and_claims_judged_per_question(case):
    """Real answers to prompt v2: figures now pass the gate; a question whose claim the gate proves false is blocked alone,
    one whose claim is about another function than the prompt names is only practice, the bound ones earn machine proof."""
    draft = ScenesDraft.model_validate_json(cleaned(case))
    step = {"step_id": "s", "item_id": "i", "input_fingerprint": "f"}
    scenes = build_scenes(step, [scene.model_dump() for scene in draft.scenes])
    assert all(s["status"] != "blocked" for s in scenes)
    questions = [b["question"] for s in scenes for b in s["blocks"] if b["kind"] == "question" and b["question"]["kind"] == "single_choice"]
    got = {"proved": sum(bool(q["evidence"]) for q in questions), "blocked": sum(bool(q.get("blocked")) for q in questions),
           "practice": sum(not q["evidence"] and not q.get("blocked") for q in questions)}
    assert got == case["expect_questions"]


def test_a_claim_with_the_wrong_kind_blocks_only_that_question_and_binding_now_tells_it_apart():
    """Real answer: «Đạo hàm bậc hai của y = x^5» with the right answer 20x^3 but the claim labelled `derivative` (first derivative).
    The gate proves that claim false, so the question is blocked alone (T08.AC04). Since FF1.1 the binding check also sees that the
    prompt asks another quantity ("bậc hai" is not a word of a first-derivative question), so a TRUE first derivative shown as the answer
    would get no proof either. The order is unchanged (owner decision, see handoff): the gate's verdict still comes first and blocks."""
    from lessonai.services.self_study.assessment import assess_question, binding_problem
    case = next(c for c in RESPONSES if c["call"] == "v2-1")
    draft = ScenesDraft.model_validate_json(cleaned(case))
    question = next(b.question.model_dump() for s in draft.scenes for b in s.blocks
                    if b.kind == "question" and "bậc hai" in b.question.prompt)
    claim = next(o["claim"] for o in question["options"] if o["option_id"] == question["answer_option_id"])
    assert claim["kind"] == "derivative" and claim["expression"] == "20*x^3"
    assert binding_problem(question, claim) == "Đề hỏi thêm hoặc hỏi khác loại mệnh đề máy kiểm."
    problem, proof = assess_question(question)
    assert proof is None and problem.startswith("Đáp án: Cổng toán chứng minh là sai")
