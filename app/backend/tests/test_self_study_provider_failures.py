"""Provider failures as the real SDKs raise them (429, 503, timeout, Groq 400 json_validate_failed), through the real
executor and the task engine, with a spy in place of the gateway. Offline: no model is called.
The engine's own retry/fallback rules are in test_self_study_tasks; this locks the chain from SDK error to task outcome,
which smoke 2026-12-03 found wrong for a 429 whose token count contained 401."""
import json
import uuid
from pathlib import Path
from types import SimpleNamespace

import httpx
import openai
import pytest
from google.genai import errors as genai_errors

from lessonai.core.task_store import TaskStore
from lessonai.services.self_study.outline_executor import OutlineExecutor
from lessonai.services.self_study.runtime import CompositeExecutor
from lessonai.services.self_study.scenes import SceneExecutor
from lessonai.services.self_study.tasks import ExecutorError, Route, TaskService
from test_self_study_outline_executor import STEP, SpyGateway

RECORDED = {e["error_class"]: e["message"] for e in json.loads(
    (Path(__file__).parent / "fixtures" / "self_study_real_llm_2026-12-03.json").read_text(encoding="utf-8"))["provider_errors"]}


def sdk_error(cls, status, message, body=None):
    return cls(message, response=httpx.Response(status, request=httpx.Request("POST", "https://provider.test"), json={}), body=body)


TRANSIENT = {
    "429 tokens per minute": sdk_error(openai.RateLimitError, 429, RECORDED["RateLimitError"]),
    "429 with 401 in the token count": sdk_error(openai.RateLimitError, 429, "Error code: 429 - Limit 8000, Used 7401, Requested 3275. Please try again in 24s."),
    "503 high demand": genai_errors.ServerError(503, {"error": {"code": 503, "message": "This model is currently experiencing high demand.", "status": "UNAVAILABLE"}}),
    "deadline": TimeoutError("Tác vụ AI vượt thời hạn 45 giây"),
    "read timeout": httpx.ReadTimeout("timed out"),
}
INVALID = sdk_error(openai.BadRequestError, 400, RECORDED["BadRequestError"], body={"code": "json_validate_failed"})


class SceneSpy(SpyGateway):
    def get_active_routes(self, task_type):
        return [SimpleNamespace(provider_id=p, model_name=m) for p, m in self.routes]


SCENE_STEP = {"kind": "scenes", "item_id": "item-1", "step_id": "s", "input_fingerprint": "f", "input": {"item": {"item_id": "item-1", "title": "Mục", "points": []}}}


@pytest.mark.parametrize("executor, step, gateway_cls", [
    (OutlineExecutor, STEP, SpyGateway), (SceneExecutor, SCENE_STEP, SceneSpy)], ids=["outline", "scenes"])
def test_each_sdk_error_gets_the_executor_kind_that_decides_retry(executor, step, gateway_cls):
    for name, error in TRANSIENT.items():
        with pytest.raises(ExecutorError) as caught:
            executor(gateway_cls(error=error)).run(step, Route("google", "gemini-text-a"))
        assert (caught.value.kind, caught.value.code) == ("transient", "generation_unavailable"), name
    with pytest.raises(ExecutorError) as caught:
        executor(gateway_cls(error=INVALID)).run(step, Route("groq", "llama-text-b"))
    assert (caught.value.kind, caught.value.code) == ("invalid_output", "invalid_ai_output")


def run_task(tmp_path, gateway, cap=3):
    store = TaskStore(tmp_path / "t.sqlite3")
    service = TaskService(store, sleep=lambda seconds: None)  # #88: the 429 backoff is not waited in tests
    owner = store.create_owner()
    task = service.create_task(owner, {"targets": [dict(STEP["input"])], "initial_cap": cap, "request_id": str(uuid.uuid4())})
    assert service.run_next(CompositeExecutor({"outline": OutlineExecutor(gateway)})) is True
    return service.get_task(owner, task["task_id"]), service.list_attempts(task["task_id"])


@pytest.mark.parametrize("name", list(TRANSIENT))
def test_a_provider_outage_retries_once_falls_back_once_then_pauses_as_provider_error(tmp_path, name):
    gateway = SpyGateway(error=TRANSIENT[name])
    paused, attempts = run_task(tmp_path, gateway)
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error"), name
    assert [a["kind"] for a in attempts] == ["initial", "retry", "fallback"] and paused["budget"]["used"] == (0 if name.startswith("429") else 3)
    assert [call["model_id"] for call in gateway.calls] == ["gemini-text-a", "gemini-text-a", "llama-text-b"]
    assert paused["steps"][0]["error_code"] == "generation_unavailable"


@pytest.mark.parametrize("name", list(TRANSIENT))
def test_with_calls_left_an_overloaded_fallback_gets_one_more_try_but_a_429_does_not(tmp_path, name):
    gateway = SpyGateway(error=TRANSIENT[name])
    paused, attempts = run_task(tmp_path, gateway, cap=10)
    extra = [] if name.startswith("429") else ["llama-text-b"]
    assert [call["model_id"] for call in gateway.calls] == ["gemini-text-a", "gemini-text-a", "llama-text-b", *extra], name
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error") and paused["budget"]["used"] == (4 if extra else 0)


def test_the_models_malformed_json_is_retried_once_then_pauses_as_invalid_output(tmp_path):
    gateway = SpyGateway(error=INVALID)
    paused, attempts = run_task(tmp_path, gateway)
    assert (paused["state"], paused["pause_reason"]) == ("paused", "invalid_output")
    assert [call["model_id"] for call in gateway.calls] == ["gemini-text-a"] * 2 and paused["budget"]["used"] == 2 and paused["steps"][0]["error_code"] == "invalid_ai_output"
