"""Lời giảng the model wrote on the scene instead of on a block. Real Groq answer of 2026-12-24
(fixtures/self_study_real_llm_2026-12-24.json): two one-block example scenes carried `narration` next to `blocks`, the strict
contract refused the whole answer, and a paid call plus every good scene in it was lost. No model is called here."""
import json
import logging
from pathlib import Path

import pytest
from pydantic import ValidationError

from lessonai.llm.gateway import fix_latex_backslashes, strip_markdown_json_fence
from lessonai.schemas.self_study_scenes import SceneDraft, ScenesDraft
from lessonai.services.self_study.scenes import build_scenes

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "self_study_real_llm_2026-12-24.json").read_text(encoding="utf-8"))
STEP = {"item_id": "i1", "input_fingerprint": "f" * 64}
CHOICE = {"kind": "question", "question": {
    "question_kind": "single_choice", "prompt": "Đạo hàm của hàm số $y=x^4$ là",
    "options": [{"option_id": "a", "text": "$4x^2$"}, {"option_id": "b", "text": "$4x^3$"},
                {"option_id": "c", "text": "$3x^3$"}, {"option_id": "d", "text": "$x^4$"}], "answer_option_id": "b"}}


def text(words, narration=None):
    return {"kind": "text", "text": words, **({"narration": narration} if narration else {})}


def scene(blocks, **extra):
    return {"title": "Cảnh", "stage": "definition", "blocks": blocks, **extra}


def narrations(draft):
    return [block.narration for block in draft.blocks]


def test_the_recorded_answer_is_kept_and_each_misplaced_narration_goes_to_the_only_block_of_its_scene():
    raw = strip_markdown_json_fence(fix_latex_backslashes(FIXTURE["responses"][0]["raw"]))
    sent = json.loads(raw)["scenes"]
    assert [at for at, one in enumerate(sent) if "narration" in one] == [2, 5]
    drafts = ScenesDraft.model_validate_json(raw).scenes  # the call the gateway makes
    assert len(drafts) == 7
    for at in (2, 5):
        assert narrations(drafts[at]) == [sent[at]["narration"]]
    built = build_scenes(STEP, [draft.model_dump() for draft in drafts])
    assert all(block.get("narration") for one in built for block in one["blocks"])


def test_the_one_block_without_a_narration_gets_it():
    draft = SceneDraft.model_validate(scene([text("a", "Lời a."), text("b")], narration="Lời b."))
    assert narrations(draft) == ["Lời a.", "Lời b."]


@pytest.mark.parametrize("blocks, kept", [
    ([text("a"), text("b")], [None, None]),
    ([text("a", "Lời a.")], ["Lời a."]),
], ids=["two blocks could own it", "every block has its own"])
def test_a_narration_with_no_single_owner_is_dropped_not_guessed_and_the_scene_is_kept(blocks, kept, caplog):
    with caplog.at_level(logging.WARNING, logger="lessonai.self_study"):
        draft = SceneDraft.model_validate(scene(blocks, narration="Lời chung."))
    assert narrations(draft) == kept
    assert "Lời giảng" in caplog.text and "Lời chung." not in caplog.text


def test_a_moved_narration_still_may_not_give_the_answer_away():
    draft = SceneDraft.model_validate(scene([CHOICE], narration="Đáp án là $4x^3$ nhé."))
    built = build_scenes(STEP, [draft.model_dump()])[0]
    assert "narration" not in built["blocks"][0] and built["status"] == "needs_review"


@pytest.mark.parametrize("narration", ["", "x" * 801, 5, ["Lời."]])
def test_a_moved_narration_keeps_the_block_rules(narration):
    with pytest.raises(ValidationError):
        SceneDraft.model_validate(scene([text("a")], narration=narration))


def test_any_other_unknown_scene_field_is_still_refused():
    with pytest.raises(ValidationError):
        SceneDraft.model_validate(scene([text("a")], image="x"))


def test_the_callers_answer_is_not_changed_and_the_contract_sent_to_the_model_stays_strict():
    answer = scene([text("a")], narration="Lời a.")
    SceneDraft.model_validate(answer)
    assert answer == scene([text("a")], narration="Lời a.")
    schema = SceneDraft.model_json_schema()
    assert "narration" not in schema["properties"] and schema["additionalProperties"] is False
