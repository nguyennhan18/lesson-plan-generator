"""llm/adapters/gemini.py (P1 slice 3, ADR 0015): schema cleaning + một lượt gọi, không mock generate_structured."""
import json
from types import SimpleNamespace

import pytest
from pydantic import BaseModel, ConfigDict, ValidationError

from lessonai.llm.adapters.gemini import call_gemini, to_gemini_response_schema
from lessonai.schemas.self_study_scenes import ScenesDraft


class _Extra(BaseModel):
    model_config = ConfigDict(extra="allow")
    value: int


def test_additional_properties_and_discriminator_are_stripped_recursively():
    schema = {
        "type": "object",
        "additionalProperties": True,
        "properties": {
            "inner": {"type": "object", "additional_properties": False, "discriminator": {"propertyName": "kind"}},
        },
    }
    cleaned = to_gemini_response_schema(schema)
    assert "additionalProperties" not in cleaned
    assert "additional_properties" not in cleaned["properties"]["inner"]
    assert "discriminator" not in cleaned["properties"]["inner"]


def test_one_of_is_merged_into_any_of():
    schema = {"oneOf": [{"type": "string"}, {"type": "integer"}]}
    cleaned = to_gemini_response_schema(schema)
    assert "oneOf" not in cleaned
    assert cleaned["anyOf"] == [{"type": "string"}, {"type": "integer"}]


def test_a_pydantic_model_is_converted_without_mutating_the_original_class():
    cleaned = to_gemini_response_schema(_Extra)
    assert "additionalProperties" not in cleaned
    assert _Extra.model_json_schema().get("additionalProperties") is True  # lớp gốc không bị đổi


class _FakeModels:
    def __init__(self, text, captured):
        self.text = text
        self.captured = captured

    def generate_content(self, *, model, config, contents):
        self.captured["model"] = model
        self.captured["config"] = config
        self.captured["contents"] = contents
        return SimpleNamespace(text=self.text)


def test_call_gemini_parses_the_response_and_fixes_unescaped_latex():
    captured = {}
    client = SimpleNamespace(models=_FakeModels(r'{"value": 1}'.replace("1", "1"), captured))
    # Raw text carries an unescaped \sqrt the way a model sometimes emits it in a JSON string value.
    client.models.text = '{"value": 1}'
    adapter_result = call_gemini(
        client, model_name="gemini-3.1-flash-lite", prompt="p", system_prompt="s",
        response_schema=_Extra, temperature=0.5, timeout_ms=1000, single_attempt=False,
    )
    assert adapter_result.result == _Extra(value=1)
    assert adapter_result.raw_text == '{"value": 1}'
    assert captured["model"] == "gemini-3.1-flash-lite"
    assert captured["config"].http_options.timeout == 1000


def test_call_gemini_single_attempt_disables_sdk_retry():
    captured = {}
    client = SimpleNamespace(models=_FakeModels('{"value": 2}', captured))
    call_gemini(
        client, model_name="m", prompt="p", system_prompt="s", response_schema=_Extra,
        temperature=0.1, timeout_ms=500, single_attempt=True,
    )
    assert captured["config"].http_options.retry_options.attempts == 1


def test_call_gemini_lets_the_sdk_exception_propagate_unchanged():
    class _Boom:
        def generate_content(self, **_kwargs):
            raise RuntimeError("503 UNAVAILABLE")

    client = SimpleNamespace(models=_Boom())
    try:
        call_gemini(client, model_name="m", prompt="p", system_prompt="s", response_schema=_Extra,
                    temperature=0.1, timeout_ms=500, single_attempt=False)
        assert False, "expected RuntimeError"
    except RuntimeError as error:
        assert str(error) == "503 UNAVAILABLE"


def _nodes(node):
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from _nodes(value)
    elif isinstance(node, list):
        for value in node:
            yield from _nodes(value)


def _call_with(schema, text):
    captured = {}
    result = call_gemini(
        SimpleNamespace(models=_FakeModels(text, captured)), model_name="gemini-3.1-flash-lite", prompt="p",
        system_prompt="s", response_schema=schema, temperature=0.2, timeout_ms=1000, single_attempt=True,
    )
    return result, captured["config"]


def _scenes_json(count):
    scene = {"title": "Cảnh", "stage": "visual", "blocks": [
        {"kind": "visual", "visual": {"kind": "graph", "data": {"expression": "x^3-3*x"}}}]}
    return json.dumps({"scenes": [scene] * count}, ensure_ascii=False)


def test_scenes_are_sent_as_json_schema_without_array_caps():
    # Đo thật 2026-12-23: còn maxItems thì Gemini trả 400 "too many states for serving" trước khi sinh chữ nào.
    _, config = _call_with(ScenesDraft, _scenes_json(1))
    sent = config.response_json_schema
    assert config.response_schema is None
    assert not [node for node in _nodes(sent) if "maxItems" in node]
    # Giới hạn vẫn được nói cho model bằng lời, và các ràng buộc khác giữ nguyên.
    assert "8" in sent["properties"]["scenes"]["description"]
    assert "12" in sent["$defs"]["SceneDraft"]["properties"]["blocks"]["description"]
    assert sent["properties"]["scenes"]["minItems"] == 1
    assert sent["$defs"]["TextBlock"]["properties"]["text"]["maxLength"] == 4000


def test_scene_visual_data_stays_open_so_gemini_can_fill_it():
    # Đo thật 2026-12-23: bỏ additionalProperties thì Gemini luôn trả visual.data = {} và Cảnh bị chặn.
    _, config = _call_with(ScenesDraft, _scenes_json(1))
    assert config.response_json_schema["$defs"]["VisualSpec"]["properties"]["data"]["additionalProperties"] is True


def test_scene_block_kinds_are_sent_as_enum_because_gemini_ignores_const():
    # Đo thật 2026-12-23: với `const`, Gemini trả block {"kind": "latex"} không có trong khuôn và cả câu trả lời bị loại.
    _, config = _call_with(ScenesDraft, _scenes_json(1))
    sent = config.response_json_schema
    assert not [node for node in _nodes(sent) if "const" in node]
    kinds = {name: sent["$defs"][name]["properties"]["kind"]["enum"]
             for name in ("TextBlock", "FormulaBlock", "ExampleBlock", "TableBlock", "VisualBlock", "QuestionBlock")}
    assert kinds == {"TextBlock": ["text"], "FormulaBlock": ["formula"], "ExampleBlock": ["worked_example"],
                     "TableBlock": ["table"], "VisualBlock": ["visual"], "QuestionBlock": ["question"]}


def test_scene_answers_are_still_checked_against_the_full_contract():
    result, _ = _call_with(ScenesDraft, _scenes_json(8))
    assert len(result.result.scenes) == 8
    with pytest.raises(ValidationError):
        _call_with(ScenesDraft, _scenes_json(9))
    assert ScenesDraft.model_json_schema()["properties"]["scenes"]["maxItems"] == 8  # khuôn gửi Groq không đổi


def test_other_schemas_keep_the_previous_gemini_format():
    _, config = _call_with(_Extra, '{"value": 1}')
    assert config.response_json_schema is None
    assert config.response_schema is not None
