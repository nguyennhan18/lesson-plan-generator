"""Real Groq answers to the scenes prompt v3 (Lời giảng), recorded 2026-12-21 (fixtures/self_study_real_llm_2026-12-21.json),
and the replay set «loi-giang-2026-12-21» that plays them. No model is called."""
import json
from pathlib import Path

import pytest

from lessonai.llm.gateway import fix_latex_backslashes, strip_markdown_json_fence
from lessonai.schemas.self_study_scenes import ScenesDraft
from lessonai.services.self_study.replay import OUTLINE_REQUEST, ReplayExecutor, recording_set
from lessonai.services.self_study.scenes import build_scenes
from lessonai.services.self_study.tasks import ExecutorError

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "self_study_real_llm_2026-12-21.json").read_text(encoding="utf-8"))


@pytest.fixture(autouse=True)
def no_real_model(monkeypatch):
    from lessonai.llm.gateway import llm_gateway

    def refuse(*args, **kwargs):
        raise AssertionError("recorded answers must never reach the real gateway")
    monkeypatch.setattr(llm_gateway, "generate_structured", refuse)


def built(entry):
    draft = ScenesDraft.model_validate_json(strip_markdown_json_fence(fix_latex_backslashes(entry["raw"])))
    return build_scenes({"item_id": "i", "input_fingerprint": "f"}, [scene.model_dump() for scene in draft.scenes],
                        "x" if entry["mode"] == "regenerate" else None)


@pytest.mark.parametrize("entry", FIXTURE["responses"], ids=lambda entry: entry["call"])
def test_each_recorded_v3_answer_gets_the_same_gate_verdict_and_keeps_its_narration(entry):
    assert entry["prompt_version"] == "self-study-scenes-v3"
    scenes = built(entry)
    assert [scene["status"] for scene in scenes] == entry["expect_statuses"]
    blocks = [block for scene in scenes for block in scene["blocks"]]
    assert [sum(bool(block.get("narration")) for block in blocks), len(blocks)] == entry["expect_narrated"]


def test_a_wrong_maximum_value_in_a_recorded_example_is_caught():
    """v3-4 ends its example with «Cực đại tại $(-1,16)$», but f(-1) = 2(-1)^3 - 3(-1)^2 - 12(-1) + 5 = 12. It was recorded as `ready` until
    2026-12-23, when the gate started to read the words of an example (`prose_math`)."""
    entry = next(entry for entry in FIXTURE["responses"] if entry["call"] == "v3-4")
    problems = built(entry)[2]["problems"]
    assert "Cực đại tại $(-1,16)$" in problems[0] and "là $12$" in problems[0]


def test_the_real_model_narrated_every_block_it_wrote():
    assert all(narrated == total for narrated, total in (entry["expect_narrated"] for entry in FIXTURE["responses"]))


def test_a_self_check_narration_can_name_its_answer_which_is_why_learn_holds_question_narration_back():
    # v3-1: «Giới hạn $lim_{x\to 0} x^2$ bằng» is a self_check (no option to test against) and its narration ends with the
    # answer. The gate cannot see that; Learn shows a question's Lời giảng only after a first try or the opened solution.
    entry = next(entry for entry in FIXTURE["responses"] if entry["call"] == "v3-1")
    question = next(block for scene in built(entry) for block in scene["blocks"]
                    if block["kind"] == "question" and block["question"]["kind"] == "self_check")
    assert "là $0$" in question["narration"]


@pytest.fixture(scope="module")
def narrated():
    return ReplayExecutor(latency=False, recording_set_name="loi-giang-2026-12-21")


def run(replay, step):
    return replay.run(step, replay.routes(step)[0])


def outline_items(replay):
    step = {"step_id": "o", "kind": "outline", "item_id": None, "input_fingerprint": "f", "input": {"lesson_id": "L", **OUTLINE_REQUEST}}
    return {item["title"]: item for item in run(replay, step).payload}


def scene_step(item, scene_id=None):
    data = {"item": {key: item[key] for key in ("item_id", "title", "points")}, "source_facts": []}
    if scene_id:
        data["scene_id"] = scene_id
    return {"step_id": "s", "kind": "scenes", "item_id": item["item_id"], "input_fingerprint": "f", "input": data}


def test_the_narration_set_replays_the_recorded_outline_and_the_narrated_scenes(narrated):
    items = outline_items(narrated)
    step = scene_step(items["Đạo hàm của hàm số lũy thừa"])
    assert narrated.routes(step)[0].model == "groq/openai/gpt-oss-120b"
    scenes = run(narrated, step).payload
    assert [scene["status"] for scene in scenes] == ["ready"] * 5 + ["needs_review"]
    assert all(block.get("narration") for scene in scenes for block in scene["blocks"])
    regenerated = run(narrated, scene_step(items["Đạo hàm của hàm số lũy thừa"], scene_id="keep-me")).payload
    assert [(scene["scene_id"], scene["status"]) for scene in regenerated] == [("keep-me", "blocked")]


def test_a_mục_the_narration_set_never_built_is_not_answered(narrated):
    with pytest.raises(ExecutorError) as caught:
        narrated.routes(scene_step(outline_items(narrated)["Bài tập tổng hợp"]))
    assert caught.value.code == "replay_not_recorded" and "loi-giang-2026-12-21" in str(caught.value)


def test_the_default_set_is_still_the_2026_12_03_recording(monkeypatch):
    monkeypatch.delenv("LESSONAI_SELF_STUDY_REPLAY_SET", raising=False)
    replay = ReplayExecutor(latency=False)
    assert replay.set_name == "2026-12-03"
    scenes = run(replay, scene_step(outline_items(replay)["Đạo hàm của hàm số lũy thừa"])).payload
    assert not any("narration" in block for scene in scenes for block in scene["blocks"])


def test_an_unknown_set_name_is_refused_not_replaced():
    with pytest.raises(RuntimeError, match="không-có"):
        recording_set("không-có")
