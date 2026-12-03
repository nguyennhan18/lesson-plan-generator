"""The scenes prompt must show the model the formats the validators accept (real-LLM smoke 2026-12-03: 0 of 6 graph blocks
had the `expression` key the gate needs, and 0 of 9 questions carried a machine-checkable claim). The examples in the
prompt are checked by the product's own validators and gate, so the prompt cannot drift from them."""
import json

from lessonai.schemas.self_study_scenes import QuestionBlock
from lessonai.services.self_study import scenes
from lessonai.services.self_study.assessment import KIND_WORDS, assess_question


def test_prompt_version_changed_with_the_prompt():
    assert scenes.SCENE_PROMPT_VERSION == "self-study-scenes-v2"


def test_every_visual_example_in_the_prompt_passes_the_figure_validator():
    examples = getattr(scenes, "VISUAL_DATA_EXAMPLES", {})
    assert set(examples) == set(scenes.VISUAL_KINDS)
    for kind, data in examples.items():
        assert scenes._visual_problem({"kind": kind, "data": data}) is None, kind
        assert json.dumps(data, ensure_ascii=False) in scenes.SYSTEM_PROMPT, kind


def test_the_question_example_in_the_prompt_earns_machine_proof():
    example = getattr(scenes, "QUESTION_EXAMPLE", None)
    assert example, "prompt needs a full question example with a claim"
    block = QuestionBlock.model_validate(example)
    problem, proof = assess_question(block.question.model_dump())
    assert problem is None and proof is not None
    assert json.dumps(example, ensure_ascii=False) in scenes.SYSTEM_PROMPT


def test_prompt_names_every_claim_kind_that_can_bind_and_the_binding_rules():
    for kind in KIND_WORDS:
        assert kind in scenes.SYSTEM_PROMPT, kind
    assert "claim" in scenes.SYSTEM_PROMPT and "$" in scenes.SYSTEM_PROMPT
