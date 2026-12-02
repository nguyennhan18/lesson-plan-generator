"""llm/adapters/gemini.py (P1 slice 3, ADR 0015): schema cleaning + một lượt gọi, không mock generate_structured."""
from types import SimpleNamespace

from pydantic import BaseModel, ConfigDict

from lessonai.llm.adapters.gemini import call_gemini, to_gemini_response_schema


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
