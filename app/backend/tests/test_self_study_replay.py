"""Demo provider LESSONAI_SELF_STUDY_PROVIDER=replay: recorded real answers (2026-12-03) through the real executors and gate.
It never calls a model, answers only the requests that were recorded, and keeps a wrong recorded answer rejected."""
import uuid

import pytest

from lessonai.core.task_store import TaskStore
from lessonai.services.self_study import runtime
from lessonai.services.self_study.replay import OUTLINE_REQUEST, ReplayExecutor
from lessonai.services.self_study.tasks import ExecutorError, TaskService


@pytest.fixture(autouse=True)
def no_real_model(monkeypatch):
    from lessonai.llm.gateway import llm_gateway

    def refuse(*args, **kwargs):
        raise AssertionError("replay must never reach the real gateway")
    monkeypatch.setattr(llm_gateway, "generate_structured", refuse)


@pytest.fixture(scope="module")
def replay():
    return ReplayExecutor(latency=False)


def outline_step(**changes):
    return {"step_id": "o", "kind": "outline", "item_id": None, "input_fingerprint": "f", "input": {"lesson_id": "L", **OUTLINE_REQUEST, **changes}}


@pytest.fixture(scope="module")
def outline(replay):
    step = outline_step()
    return replay.run(step, replay.routes(step)[0]).payload


def scene_step(item, scene_id=None, **item_changes):
    data = {"item": {"item_id": item["item_id"], "title": item["title"], "points": item["points"], **item_changes}, "source_facts": []}
    if scene_id:
        data["scene_id"] = scene_id
    return {"step_id": "s", "kind": "scenes", "item_id": item["item_id"], "input_fingerprint": "f", "input": data}


def by_title(outline, title):
    return next(item for item in outline if item["title"] == title)


def run(replay, step):
    return replay.run(step, replay.routes(step)[0])


def test_the_recorded_outline_request_gets_the_recorded_answer_with_its_model_and_tokens(replay):
    step = outline_step()
    assert [(r.provider, r.model) for r in replay.routes(step)] == [("replay", "groq/openai/gpt-oss-120b")]
    output = run(replay, step)
    assert [item["title"] for item in output.payload] == [
        "Kiểm tra nền tảng", "Đạo hàm của hàm số lũy thừa", "Cực trị của hàm số bậc ba", "Bài tập tổng hợp", "Tự đánh giá và tổng kết"]
    assert all(item["source_refs"] == [] for item in output.payload)
    assert (output.input_tokens, output.output_tokens) == (558, 890)


@pytest.mark.parametrize("changes", [
    {"goals": ["Tích phân"]},
    {"learner_context": "Học sinh lớp 11"},
    {"foundation_check": False},
    {"source_facts": [{"fact_id": "x", "source_id": "y", "status": "clear"}]},
])
def test_a_request_that_was_never_recorded_pauses_and_never_borrows_an_answer(replay, changes):
    with pytest.raises(ExecutorError) as caught:
        replay.routes(outline_step(**changes))
    assert (caught.value.kind, caught.value.code) == ("configuration", "replay_not_recorded")


def test_whitespace_and_line_breaks_of_the_typed_request_do_not_matter(replay):
    step = outline_step(goals=["  Đạo hàm của hàm số lũy thừa ", "", "Cực trị của  hàm số bậc ba"])
    assert replay.routes(step)[0].model == "groq/openai/gpt-oss-120b"


def test_the_prompt_v2_answer_goes_through_the_gate_question_by_question(replay, outline):
    scenes = run(replay, scene_step(by_title(outline, "Đạo hàm của hàm số lũy thừa"))).payload
    assert [s["stage"] for s in scenes] == ["visual", "definition", "example", "practice", "application", "advanced"]
    assert all(s["status"] != "blocked" and s["origin"] == "ai" for s in scenes)
    questions = [b["question"] for s in scenes for b in s["blocks"] if b["kind"] == "question" and b["question"]["kind"] == "single_choice"]
    got = {"proved": sum(bool(q["evidence"]) for q in questions), "blocked": sum(bool(q.get("blocked")) for q in questions),
           "practice": sum(not q["evidence"] and not q.get("blocked") for q in questions)}
    # same verdicts as test_self_study_real_llm_fixtures: x^4 proved; the speed question does not name s(t), so practice only;
    # the 2nd-derivative claim is labelled `derivative`, so the gate proves it false and blocks that question alone
    assert got == {"proved": 1, "blocked": 1, "practice": 1}


def test_regenerating_one_scene_replays_the_recorded_single_scene_and_keeps_its_id(replay, outline):
    scenes = run(replay, scene_step(by_title(outline, "Đạo hàm của hàm số lũy thừa"), scene_id="keep-me")).payload
    assert [(s["scene_id"], s["title"]) for s in scenes] == [("keep-me", "Đạo hàm của hàm số lũy thừa")]


def test_the_prompt_v1_answer_keeps_its_empty_graph_scene_blocked_and_the_rest_learnable(replay, outline):
    scenes = run(replay, scene_step(by_title(outline, "Kiểm tra nền tảng"))).payload
    assert [s["status"] for s in scenes].count("blocked") == 1
    assert scenes[0]["status"] == "blocked" and any("hình không hợp lệ" in p for p in scenes[0]["problems"])


def test_the_schema_invalid_recorded_answer_stays_rejected(replay, outline):
    step = scene_step(by_title(outline, "Cực trị của hàm số bậc ba"))
    assert replay.routes(step)[0].model == "groq/openai/gpt-oss-20b"
    with pytest.raises(ExecutorError) as caught:
        run(replay, step)
    assert (caught.value.kind, caught.value.code) == ("invalid_output", "invalid_ai_output")


@pytest.mark.parametrize("title, changes", [
    ("Bài tập tổng hợp", {}),  # in the outline, but the smoke test built no scenes for it
    ("Đạo hàm của hàm số lũy thừa", {"points": ["Ý đã sửa tay"]}),
    ("Đạo hàm của hàm số lũy thừa", {"title": "Đạo hàm (đã sửa)"}),
])
def test_a_mục_without_a_recording_for_exactly_that_content_is_not_answered(replay, outline, title, changes):
    with pytest.raises(ExecutorError) as caught:
        replay.routes(scene_step(by_title(outline, title), **changes))
    assert caught.value.code == "replay_not_recorded"


def test_build_executor_picks_replay_only_when_asked(monkeypatch):
    monkeypatch.setenv("LESSONAI_SELF_STUDY_PROVIDER", "replay")
    monkeypatch.setenv("LESSONAI_SELF_STUDY_REPLAY_LATENCY", "0")
    executor = runtime.build_executor()
    assert isinstance(executor.by_kind["outline"], ReplayExecutor) and executor.by_kind["scenes"] is executor.by_kind["outline"]
    assert executor.by_kind["outline"].latency is False
    monkeypatch.delenv("LESSONAI_SELF_STUDY_PROVIDER")
    assert not isinstance(runtime.build_executor().by_kind["outline"], ReplayExecutor)


def test_through_the_task_engine_attempts_record_the_replay_route_and_the_real_tokens(tmp_path, replay, outline):
    service = TaskService(TaskStore(tmp_path / "self_study.sqlite3"))
    owner = service.store.create_owner()
    lesson = str(uuid.uuid4())
    task = service.create_task(owner, {"targets": [{"kind": "outline", "lesson_id": lesson, **OUTLINE_REQUEST}], "initial_cap": 2, "request_id": str(uuid.uuid4())})
    while service.run_next(replay):
        pass
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "completed" and done["budget"]["used"] == 1
    attempts = service.list_attempts(task["task_id"])
    assert [(a["state"], a["provider"], a["model"], a["input_tokens"], a["output_tokens"]) for a in attempts] == [
        ("succeeded", "replay", "groq/openai/gpt-oss-120b", 558, 890)]

    items = [{"item_id": item["item_id"], "title": item["title"], "points": item["points"]} for item in outline]
    picked = [items[1]["item_id"], items[2]["item_id"]]  # one recorded answer that passes, one the schema rejects
    task = service.create_task(owner, {"targets": [{"kind": "scenes", "lesson_id": lesson, "outline_version_id": str(uuid.uuid4()),
                                                    "item_ids": picked, "items": items, "source_facts": []}],
                                       "initial_cap": 4, "request_id": str(uuid.uuid4())})
    while service.run_next(replay):
        pass
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "paused" and done["pause_reason"] == "invalid_output"
    assert [(s["state"], s.get("error_code")) for s in done["steps"]] == [("completed", None), ("failed", "invalid_ai_output")]
