"""llm/adapters/openai_chat.py (P1 slice 4, ADR 0015): contract test bằng client giả, không gọi mạng."""
from types import SimpleNamespace

import pytest
from pydantic import BaseModel

from lessonai.llm.adapters.openai_chat import call_openai_chat


class _Demo(BaseModel):
    value: int


class _FakeCompletions:
    def __init__(self, content):
        self.content = content
        self.captured = {}

    def create(self, *, model, messages, response_format, temperature):
        self.captured.update(model=model, messages=messages, response_format=response_format, temperature=temperature)
        message = SimpleNamespace(content=self.content)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])


class _FakeClient:
    def __init__(self, content):
        self.completions = _FakeCompletions(content)
        self.with_options_calls = []

    def with_options(self, *, timeout, max_retries):
        self.with_options_calls.append({"timeout": timeout, "max_retries": max_retries})
        return SimpleNamespace(chat=SimpleNamespace(completions=self.completions))


def test_call_openai_chat_parses_the_json_response():
    client = _FakeClient('{"value": 7}')
    adapter_result = call_openai_chat(
        client, model_name="gpt-4o-mini", prompt="p", system_prompt="s",
        response_schema=_Demo, temperature=0.3, timeout_sec=20,
    )
    assert adapter_result.result == _Demo(value=7)
    assert adapter_result.raw_text == '{"value": 7}'


def test_call_openai_chat_disables_sdk_auto_retry_and_sets_timeout():
    client = _FakeClient('{"value": 1}')
    call_openai_chat(client, model_name="m", prompt="p", system_prompt="s",
                      response_schema=_Demo, temperature=0.1, timeout_sec=15)
    assert client.with_options_calls == [{"timeout": 15, "max_retries": 0}]


def test_call_openai_chat_requests_json_object_mode():
    client = _FakeClient('{"value": 1}')
    call_openai_chat(client, model_name="m", prompt="p", system_prompt="s",
                      response_schema=_Demo, temperature=0.1, timeout_sec=15)
    assert client.completions.captured["response_format"] == {"type": "json_object"}


def test_call_openai_chat_strips_markdown_fence_and_fixes_latex():
    client = _FakeClient('```json\n{"value": 9}\n```')
    adapter_result = call_openai_chat(client, model_name="m", prompt="p", system_prompt="s",
                                       response_schema=_Demo, temperature=0.1, timeout_sec=15)
    assert adapter_result.result == _Demo(value=9)


def test_call_openai_chat_lets_the_sdk_exception_propagate_unchanged():
    class _Boom:
        def create(self, **_kwargs):
            raise RuntimeError("401 invalid api key")

    client = SimpleNamespace(with_options=lambda **_kw: SimpleNamespace(chat=SimpleNamespace(completions=_Boom())))
    with pytest.raises(RuntimeError, match="401 invalid api key"):
        call_openai_chat(client, model_name="m", prompt="p", system_prompt="s",
                          response_schema=_Demo, temperature=0.1, timeout_sec=15)


def test_call_openai_chat_raises_on_schema_mismatch():
    client = _FakeClient('{"value": "not-an-int-and-not-castable"}')
    with pytest.raises(Exception):
        call_openai_chat(client, model_name="m", prompt="p", system_prompt="s",
                          response_schema=_Demo, temperature=0.1, timeout_sec=15)
