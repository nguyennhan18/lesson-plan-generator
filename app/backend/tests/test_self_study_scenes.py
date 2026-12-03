"""T06 (#68): scenes per Mục on the shared task engine, with the math/schema gate. Spy gateway, no live model."""
import uuid
from types import SimpleNamespace

import pytest

from lessonai.core.task_store import TaskStore
from lessonai.services.self_study.runtime import CompositeExecutor
from lessonai.services.self_study.scenes import SceneExecutor, STAGES, gate_scene
from lessonai.services.self_study.tasks import ExecutorError, Route, TaskService

LESSON, VERSION = str(uuid.uuid4()), str(uuid.uuid4())
ITEM = {"item_id": "i1", "title": "Quy tắc dây chuyền", "points": ["Đạo hàm hàm hợp"]}
ROUTE = Route("google", "gemini-text-a")


def text(body="Giải thích ngắn"):
    return {"kind": "text", "text": body}


def scene(stage="definition", blocks=None, title="Cảnh"):
    return {"title": title, "stage": stage, "blocks": blocks or [text()]}


def step(**overrides):
    base = {"step_id": "s1", "kind": "scenes", "item_id": "i1", "input_fingerprint": "f" * 64,
            "input": {"lesson_id": LESSON, "outline_version_id": VERSION, "item_id": "i1", "item": ITEM, "source_facts": []}}
    base["input"].update(overrides)
    return base


class Spy:
    def __init__(self, scenes=None, error=None, routes=None):
        self.calls, self.error = [], error
        self.scenes = scenes if scenes is not None else [scene()]
        self.routes = routes or [("google", "gemini-text-a"), ("groq", "llama-b")]

    def get_active_routes(self, task_type):
        assert task_type == "content_build"
        return [SimpleNamespace(provider_id=p, model_name=m) for p, m in self.routes]

    def generate_structured(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return kwargs["response_schema"].model_validate({"scenes": self.scenes})


def visual(kind, data):
    return {"kind": "visual", "visual": {"kind": kind, "data": data}}


def question(options=4, answer="a", kind="single_choice"):
    opts = [{"option_id": c, "text": f"Đáp án {c}"} for c in "abcd"[:options]]
    block = {"kind": "question", "question": {"question_kind": kind, "prompt": "Tính $f'(x)$", "conditions": [], "hints": [], "solution_steps": [],
                                              "options": opts if kind == "single_choice" else None, "answer_option_id": answer if kind == "single_choice" else None}}
    return block


def status_of(blocks):
    return gate_scene({"blocks": blocks})[0]


def test_plain_scene_passes_the_gate_as_ready():
    assert gate_scene({"blocks": [text()]}) == ("ready", [])


def test_invalid_latex_blocks_the_scene_with_a_reason():
    status, problems = gate_scene({"blocks": [{"kind": "formula", "latex": "\\frac{1}{", "conditions": []}]})
    assert status == "blocked" and "LaTeX" in problems[0]


def test_a_wrong_machine_checked_claim_blocks_and_a_right_one_does_not():
    claim = lambda expr: {"function": {"variable": "x", "parameters": [], "expression": "x^2"}, "kind": "derivative", "expression": expr}
    wrong = {"kind": "formula", "latex": "(x^2)'=3x", "conditions": [], "claim": claim("3*x")}
    right = {"kind": "formula", "latex": "(x^2)'=2x", "conditions": [], "claim": claim("2*x")}
    assert status_of([wrong]) == "blocked"
    assert status_of([right]) == "ready"


def test_a_claim_outside_the_published_scope_needs_review_and_does_not_block():
    outside = {"kind": "formula", "latex": "\\int x\\,dx", "conditions": [], "claim": {
        "function": {"variable": "x", "parameters": [], "expression": "x"}, "kind": "khong_co_phep_kiem", "expression": "x^2/2"}}
    status, problems = gate_scene({"blocks": [outside]})
    assert status == "needs_review" and problems


@pytest.mark.parametrize("blocks, expected", [
    ([visual("solid", {"polyhedron_type": "cube", "base_edge": 2})], "ready"),
    ([visual("solid", {"polyhedron_type": "cylinder", "base_edge": 2, "height": 3})], "blocked"),
    ([visual("oxyz", {"objects": [{"type": "point", "coords": [1, 2, 3]}]})], "ready"),
    ([visual("oxyz", {"objects": [{"type": "torus"}]})], "blocked"),
    ([visual("graph", {"expression": "x^3 - 3*x"})], "ready"),
    ([visual("graph", {"expression": "x^^ +"})], "blocked"),
    ([visual("tranh_ai", {})], "blocked"),
])
def test_math_visuals_are_limited_to_supported_kinds_and_valid_data(blocks, expected):
    assert status_of(blocks) == expected


@pytest.mark.parametrize("block, expected", [
    (question(), "ready"), (question(options=3), "blocked"), (question(answer="z"), "blocked"), (question(kind="self_check"), "ready"),
])
def test_questions_need_four_options_and_an_answer_among_them(block, expected):
    assert status_of([block]) == expected


def test_one_bad_scene_does_not_block_the_independent_ones():
    spy = Spy(scenes=[scene("visual", [visual("graph", {"expression": "x^2"})]),
                      scene("definition", [visual("solid", {"polyhedron_type": "cylinder"})]), scene("practice", [question()])])
    out = SceneExecutor(spy).run(step(), ROUTE)
    assert [s["status"] for s in out.payload] == ["ready", "blocked", "ready"]
    assert len({s["scene_id"] for s in out.payload}) == 3
    for s in out.payload:
        assert (s["item_id"], s["input_fingerprint"], s["origin"]) == ("i1", "f" * 64, "ai") and s["stage"] in STAGES and s["source_refs"] == []
    assert out.payload[1]["problems"]


def test_one_gateway_call_pins_the_route_uses_the_build_task_and_has_no_tools():
    spy = Spy()
    SceneExecutor(spy).run(step(), ROUTE)
    (call,) = spy.calls
    assert (call["task_type"], call["single_attempt"], call["model_provider"], call["model_id"]) == ("content_build", True, "google", "gemini-text-a")
    assert not {"tools", "response_modalities", "image"} & set(call)
    assert "Quy tắc dây chuyền" in call["prompt"]


def test_image_models_never_become_routes_and_image_blocks_are_invalid_output():
    assert SceneExecutor(Spy(routes=[("google", "gemini-flash-image"), ("google", "ok")])).routes(step()) == [Route("google", "ok")]
    with pytest.raises(ExecutorError) as blocked:
        SceneExecutor(Spy()).run(step(), Route("google", "imagen-4"))
    assert blocked.value.code == "image_generation_blocked"
    for bad in ({"kind": "image", "url": "https://x/y.png"}, {"kind": "text", "text": "a", "image_prompt": "vẽ"}):
        with pytest.raises(ExecutorError) as invalid:
            SceneExecutor(Spy(scenes=[scene(blocks=[bad])])).run(step(), ROUTE)
        assert invalid.value.kind == "invalid_output"


def test_regenerating_one_scene_must_return_exactly_one_scene_that_keeps_its_id():
    two = Spy(scenes=[scene(), scene("example")])
    with pytest.raises(ExecutorError) as caught:
        SceneExecutor(two).run(step(scene_id="keep-me"), ROUTE)
    assert caught.value.kind == "invalid_output"
    out = SceneExecutor(Spy(scenes=[scene("example")])).run(step(scene_id="keep-me"), ROUTE)
    assert [s["scene_id"] for s in out.payload] == ["keep-me"]


def test_a_step_without_the_muc_content_is_a_configuration_error_not_a_call():
    spy = Spy()
    broken = step()
    del broken["input"]["item"]
    with pytest.raises(ExecutorError) as caught:
        SceneExecutor(spy).run(broken, ROUTE)
    assert (caught.value.kind, caught.value.code) == ("configuration", "missing_item_content") and spy.calls == []


def test_unknown_stage_or_empty_scene_list_is_invalid_output():
    for scenes in ([scene(stage="tuy_y")], []):
        with pytest.raises(ExecutorError) as caught:
            SceneExecutor(Spy(scenes=scenes)).run(step(), ROUTE)
        assert caught.value.kind == "invalid_output"


def test_a_failing_muc_pauses_the_task_and_retry_reruns_only_that_muc_without_double_charging(tmp_path):
    store = TaskStore(tmp_path / "t.sqlite3")
    service = TaskService(store)
    owner = store.create_owner()
    items = [{"item_id": n, "title": f"Mục {n}", "points": []} for n in ("a", "b", "c")]
    target = {"kind": "scenes", "lesson_id": LESSON, "outline_version_id": VERSION, "item_ids": ["a", "b", "c"], "items": items, "source_facts": []}
    task = service.create_task(owner, {"targets": [target], "initial_cap": 10, "request_id": str(uuid.uuid4())})

    class Flaky(Spy):
        def generate_structured(self, **kwargs):
            if '"Mục b"' in kwargs["prompt"] and not getattr(self, "fixed", False):
                self.calls.append(kwargs)
                raise ValueError("Đầu ra AI không khớp cấu trúc")
            return super().generate_structured(**kwargs)

    spy = Flaky()
    executor = CompositeExecutor({"scenes": SceneExecutor(spy)})
    while service.run_next(executor):
        pass
    paused = service.get_task(owner, task["task_id"])
    assert paused["state"] == "paused" and paused["pause_reason"] == "invalid_output"
    assert [s["state"] for s in paused["steps"]] == ["completed", "failed", "pending"]
    done_result = paused["steps"][0]["result_id"]
    used_before = paused["budget"]["used"]
    assert used_before == 2

    spy.fixed = True
    resumed = service.act(owner, task["task_id"], str(uuid.uuid4()), paused["revision"], "retry")
    while service.run_next(executor):
        pass
    final = service.get_task(owner, task["task_id"])
    assert final["state"] == "completed" and final["steps"][0]["result_id"] == done_result
    assert final["budget"]["used"] == used_before + 2, "only the failed and the untouched Mục made new calls"
    assert resumed["state"] == "queued"


def test_estimate_and_create_over_the_engine_carry_the_muc_content_into_each_step(tmp_path):
    store = TaskStore(tmp_path / "t.sqlite3")
    service = TaskService(store)
    owner = store.create_owner()
    target = {"kind": "scenes", "lesson_id": LESSON, "outline_version_id": VERSION, "item_ids": ["a", "b"],
              "items": [{"item_id": "a", "title": "A", "points": ["x"]}, {"item_id": "b", "title": "B", "points": []}], "source_facts": []}
    assert service.estimate([target])["estimated"] == 2
    task = service.create_task(owner, {"targets": [target], "initial_cap": 4, "request_id": str(uuid.uuid4())})
    with store.read() as conn:
        inputs = [row["input_json"] for row in conn.execute("SELECT input_json FROM steps ORDER BY position")]
    assert '"title":"A"' in inputs[0] and '"title":"B"' in inputs[1]
    assert len({s["input_fingerprint"] for s in task["steps"]}) == 2


def with_equivalent(index):
    block = question()
    block["question"]["equivalent_of_index"] = index
    return block


def test_an_equivalent_question_points_at_an_earlier_question_of_the_same_scene():
    out = SceneExecutor(Spy(scenes=[scene("practice", [question(), text(), with_equivalent(0)])])).run(step(), ROUTE)
    blocks = out.payload[0]["blocks"]
    base, twin = blocks[0]["question"], blocks[2]["question"]
    assert out.payload[0]["status"] == "ready" and twin["equivalent_of"] == base["question_id"] and "equivalent_of" not in base
    assert twin["question_fingerprint"] != base["question_fingerprint"] or twin["question_id"] != base["question_id"]


@pytest.mark.parametrize("blocks", [
    [with_equivalent(0)],                        # itself
    [with_equivalent(1), question()],            # a later question
    [text(), with_equivalent(0)],                # not a question
    [question(), with_equivalent(5)],            # out of range
    [question(), with_equivalent(0), with_equivalent(1)],  # a twin of a twin
])
def test_a_bad_equivalent_reference_blocks_that_scene(blocks):
    assert status_of(blocks) == "blocked"
