"""Each live call keeps the token counts its provider reported, through the real gateway with fake SDK clients: no model is called.
An answer thrown away for its shape was generated and used tokens, so its counts are kept too."""
import json
import uuid
from types import SimpleNamespace

import httpx
import openai
import pytest

from lessonai.core.task_store import TaskStore
from lessonai.llm.gateway import LLMGateway, ProviderRoute
from lessonai.services.self_study.outline_executor import OutlineExecutor
from lessonai.services.self_study.runtime import CompositeExecutor
from lessonai.services.self_study.scenes import SceneExecutor
from lessonai.services.self_study.tasks import TaskService

GOOD = {"outline": {"items": [{"title": "Quy tắc dây chuyền", "points": ["Ý một"]}]},
        "scenes": {"scenes": [{"title": "Cảnh", "stage": "definition", "blocks": [{"kind": "text", "text": "Nội dung"}]}]}}
LESSON = str(uuid.uuid4())
TARGET = {
    "outline": {"kind": "outline", "lesson_id": LESSON, "goals": ["Đạo hàm"], "learner_context": "", "foundation_check": False},
    "scenes": {"kind": "scenes", "lesson_id": LESSON, "outline_version_id": str(uuid.uuid4()), "item_ids": ["i1"],
               "items": [{"item_id": "i1", "title": "Mục", "points": []}], "source_facts": []},
}


def groq_answer(text, prompt=None, completion=None):
    usage = None if prompt is None else SimpleNamespace(prompt_tokens=prompt, completion_tokens=completion, total_tokens=prompt + completion)
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text))], usage=usage)


def google_answer(text, prompt, answer, thoughts=0):
    return SimpleNamespace(text=text, usage_metadata=SimpleNamespace(
        prompt_token_count=prompt, candidates_token_count=answer, total_token_count=prompt + answer + thoughts))


def run(tmp_path, monkeypatch, provider, answers, kind="outline"):
    """The attempts of one step whose model answers with `answers` in turn (an exception is raised instead)."""
    script = iter(answers)

    def reply(**_):
        answer = next(script)
        if isinstance(answer, Exception):
            raise answer
        return answer

    gateway = LLMGateway()
    groq = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=reply)))
    groq.with_options = lambda **_: groq
    monkeypatch.setattr(gateway, "groq_client", groq)
    monkeypatch.setattr(gateway, "google_client", SimpleNamespace(models=SimpleNamespace(generate_content=reply)))
    monkeypatch.setattr(gateway, "groq_key", "test")
    monkeypatch.setattr(gateway, "gemini_key", "test")
    monkeypatch.setattr(gateway, "get_active_routes", lambda _: [ProviderRoute(provider, "text-model")])
    service = TaskService(TaskStore(tmp_path / "t.sqlite3"), heartbeat=False, sleep=lambda _: None)
    owner = service.store.create_owner()
    task = service.create_task(owner, {"targets": [TARGET[kind]], "initial_cap": 4, "request_id": str(uuid.uuid4())})
    service.run_next(CompositeExecutor({"outline": OutlineExecutor(gateway), "scenes": SceneExecutor(gateway)}))
    return [(a["state"], a["input_tokens"], a["output_tokens"], a["cost"]) for a in service.list_attempts(task["task_id"])]


@pytest.mark.parametrize("kind", ["outline", "scenes"])
@pytest.mark.parametrize("provider, make", [("groq", groq_answer), ("google", google_answer)])
def test_a_live_answer_keeps_the_tokens_its_provider_reported(tmp_path, monkeypatch, provider, make, kind):
    assert run(tmp_path, monkeypatch, provider, [make(json.dumps(GOOD[kind]), 3350, 2269)], kind) == [("succeeded", 3350, 2269, None)]


@pytest.mark.parametrize("kind", ["outline", "scenes"])
@pytest.mark.parametrize("provider, make", [("groq", groq_answer), ("google", google_answer)])
def test_an_answer_thrown_away_for_its_shape_keeps_its_tokens(tmp_path, monkeypatch, provider, make, kind):
    answers = [make('{"wrong": 1}', 700, 90), make(json.dumps(GOOD[kind]), 710, 400)]
    assert run(tmp_path, monkeypatch, provider, answers, kind) == [("failed", 700, 90, None), ("succeeded", 710, 400, None)]


def test_the_thoughts_of_a_thinking_model_count_as_output(tmp_path, monkeypatch):
    assert run(tmp_path, monkeypatch, "google", [google_answer(json.dumps(GOOD["outline"]), 500, 300, thoughts=1200)]) == [("succeeded", 500, 1500, None)]


def test_unknown_stays_unknown_never_zero(tmp_path, monkeypatch):
    refused = openai.RateLimitError("429", response=httpx.Response(429, request=httpx.Request("POST", "https://provider.test")), body=None)
    assert run(tmp_path, monkeypatch, "groq", [refused, groq_answer(json.dumps(GOOD["outline"]))]) == [
        ("failed", None, None, None), ("succeeded", None, None, None)]
