"""Lời giảng (narration) of a scene block: what the teacher says while the learner looks at that block, shown under the
content in Learn (OpenMAIC-style stage). It is AI text with no source and no machine check, like a text block; the gate only
keeps it from giving a question's answer away. Older answers without narration stay valid."""
import json

import pytest
from pydantic import ValidationError

from lessonai.schemas.self_study_scenes import QuestionBlock, SceneDraft, ScenesDraft
from lessonai.services.self_study import scenes
from lessonai.services.self_study.scenes import build_scenes

STEP = {"item_id": "i1", "input_fingerprint": "f" * 64}


def choice(narration=None, answer_text="$4x^3$"):
    block = {"kind": "question", "question": {
        "question_kind": "single_choice", "prompt": "Đạo hàm của hàm số $y=x^4$ là", "conditions": [], "hints": [], "solution_steps": [],
        "options": [{"option_id": "a", "text": "$4x^2$"}, {"option_id": "b", "text": answer_text},
                    {"option_id": "c", "text": "$3x^3$"}, {"option_id": "d", "text": "$x^4$"}],
        "answer_option_id": "b"}}
    if narration is not None:
        block["narration"] = narration
    return block


def draft(blocks):
    return SceneDraft.model_validate({"title": "Cảnh", "stage": "practice", "blocks": blocks}).model_dump()


def test_every_block_kind_accepts_a_narration():
    blocks = [
        {"kind": "text", "text": "Ý chính", "narration": "Em đọc kỹ ý này nhé."},
        {"kind": "formula", "latex": "(x^n)'=nx^{n-1}", "narration": "Hạ số mũ xuống làm hệ số."},
        {"kind": "worked_example", "problem": "Tính $(x^3)'$", "steps": ["$3x^2$"], "narration": "Ta làm từng bước."},
        {"kind": "table", "header": ["x", "y"], "rows": [["0", "0"]], "narration": "Bảng giá trị."},
        {"kind": "visual", "visual": {"kind": "graph", "data": {"expression": "x^3"}}, "narration": "Nhìn hình dạng đồ thị."},
        choice("Nhớ quy tắc đạo hàm của lũy thừa."),
    ]
    assert [block["narration"] for block in draft(blocks)["blocks"]][0] == "Em đọc kỹ ý này nhé."


def test_an_answer_without_narration_is_still_valid():
    assert "narration" not in build_scenes(STEP, [draft([{"kind": "text", "text": "Ý chính"}])])[0]["blocks"][0]


@pytest.mark.parametrize("narration", ["", "x" * 801])
def test_narration_must_be_short_non_empty_text(narration):
    with pytest.raises(ValidationError):
        SceneDraft.model_validate({"title": "Cảnh", "stage": "definition", "blocks": [{"kind": "text", "text": "a", "narration": narration}]})


def test_unknown_block_fields_are_still_rejected():
    with pytest.raises(ValidationError):
        ScenesDraft.model_validate({"scenes": [{"title": "C", "stage": "definition", "blocks": [{"kind": "text", "text": "a", "voice": "x"}]}]})


def test_built_scenes_keep_the_narration_of_each_block_including_questions():
    built = build_scenes(STEP, [draft([{"kind": "text", "text": "Ý", "narration": "Lời một."}, choice("Áp dụng quy tắc lũy thừa.")])])[0]
    assert built["blocks"][0]["narration"] == "Lời một."
    assert built["blocks"][1]["kind"] == "question" and built["blocks"][1]["narration"] == "Áp dụng quy tắc lũy thừa."
    assert built["status"] == "ready"


@pytest.mark.parametrize("narration", ["Đáp án là $4x^3$ nhé.", "Kết quả: 4 x^3", "chọn 4X^3"])
def test_a_question_narration_that_gives_the_answer_away_is_dropped_and_the_scene_needs_review(narration):
    built = build_scenes(STEP, [draft([choice(narration)])])[0]
    block = built["blocks"][0]
    assert "narration" not in block
    assert not block["question"].get("blocked")
    assert built["status"] == "needs_review"
    assert any("Lời giảng" in problem and "đáp án" in problem for problem in built["problems"])


def test_a_short_answer_does_not_make_every_narration_a_leak():
    built = build_scenes(STEP, [draft([choice("Hạ số mũ 4 xuống làm hệ số, rồi giảm số mũ.", answer_text="$4$")])])[0]
    assert built["blocks"][0]["narration"] and built["status"] == "ready"


def test_prompt_asks_for_narration_and_forbids_giving_the_answer():
    assert scenes.SCENE_PROMPT_VERSION == "self-study-scenes-v4"
    assert "narration" in scenes.SYSTEM_PROMPT
    assert "không nêu đáp án" in scenes.SYSTEM_PROMPT


def test_the_question_example_in_the_prompt_has_a_narration_that_passes_the_gate():
    block = QuestionBlock.model_validate(scenes.QUESTION_EXAMPLE)
    assert block.narration
    built = build_scenes(STEP, [{"title": "C", "stage": "practice", "blocks": [block.model_dump()]}])[0]
    assert built["blocks"][0].get("narration") == block.narration
    assert json.dumps(scenes.QUESTION_EXAMPLE, ensure_ascii=False) in scenes.SYSTEM_PROMPT
