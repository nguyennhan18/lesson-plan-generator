"""Google Gemini adapter (ADR 0015). Extracted from `llm/gateway.py`.

The retry loop, deadline, backoff and tracing stay in `llm/gateway.py`; this
module only makes the one `generate_content` call and parses its JSON output.
"""
from typing import Any, Callable, Optional, Type, TypeVar

from pydantic import BaseModel

from lessonai.llm.adapters.base import AdapterResult
from lessonai.llm.text_cleanup import fix_latex_backslashes, strip_markdown_json_fence

try:
    from google.genai import types as genai_types
except ImportError:  # pragma: no cover - google-genai is a runtime dependency here
    genai_types = None

T = TypeVar("T", bound=BaseModel)


def _clean_gemini_schema_node(node: Any) -> Any:
    if isinstance(node, list):
        return [_clean_gemini_schema_node(item) for item in node]
    if not isinstance(node, dict):
        return node
    cleaned: dict[str, Any] = {}
    for key, value in node.items():
        if key in ("additionalProperties", "additional_properties", "discriminator"):
            continue
        if key == "oneOf":
            cleaned_one_of = _clean_gemini_schema_node(value)
            if "anyOf" in cleaned and isinstance(cleaned["anyOf"], list) and isinstance(cleaned_one_of, list):
                cleaned["anyOf"] = cleaned["anyOf"] + cleaned_one_of
            else:
                cleaned["anyOf"] = cleaned_one_of
        elif key == "anyOf":
            cleaned_any_of = _clean_gemini_schema_node(value)
            if "anyOf" in cleaned and isinstance(cleaned["anyOf"], list) and isinstance(cleaned_any_of, list):
                cleaned["anyOf"] = cleaned_any_of + cleaned["anyOf"]
            else:
                cleaned["anyOf"] = cleaned_any_of
        else:
            cleaned[key] = _clean_gemini_schema_node(value)
    return cleaned


def to_gemini_response_schema(schema_or_model: Any) -> Any:
    """
    Chuyển đổi JSON Schema sang định dạng tương thích với Gemini Developer API (mldev):
    - Loại bỏ đệ quy `additionalProperties` / `additional_properties` và `discriminator`.
    - Chuyển đổi đệ quy `oneOf` sang `anyOf`.
    - Không làm thay đổi lớp Pydantic gốc dùng để hậu kiểm dữ liệu nội bộ.
    """
    if isinstance(schema_or_model, type) and issubclass(schema_or_model, BaseModel):
        raw_schema = schema_or_model.model_json_schema()
        return _clean_gemini_schema_node(raw_schema)
    if isinstance(schema_or_model, dict):
        return _clean_gemini_schema_node(schema_or_model)
    return schema_or_model


def to_gemini_json_schema(model: Type[BaseModel]) -> dict[str, Any]:
    """Standard JSON Schema for `response_json_schema`, with every array cap moved into the description and `const` as `enum`.

    Gemini compiles the schema into a state machine and answers 400 "too many states for serving" when long array caps
    nest. It also ignores `const`, so a block kind outside the contract could come back. The full contract still holds:
    `call_gemini` validates the answer against the original model.
    """
    def adapt(node: Any) -> Any:
        if isinstance(node, list):
            return [adapt(item) for item in node]
        if not isinstance(node, dict):
            return node
        cleaned = {key: adapt(value) for key, value in node.items()}
        if isinstance(cleaned.get("const"), str):
            cleaned["enum"] = [cleaned.pop("const")]
        if isinstance(cleaned.get("maxItems"), int):
            limit = f"Tối đa {cleaned.pop('maxItems')} phần tử."
            cleaned["description"] = f"{cleaned['description']} {limit}" if cleaned.get("description") else limit
        return cleaned
    return adapt(model.model_json_schema())


def call_gemini(
    client: Any,
    *,
    model_name: str,
    prompt: str,
    system_prompt: str,
    response_schema: Type[T],
    temperature: float,
    timeout_ms: int,
    single_attempt: bool,
    on_response: Optional[Callable[[Any], None]] = None,
) -> AdapterResult:
    """One `generate_content` call + JSON parse. Raises the SDK's own exception unchanged on failure.
    `on_response` gets the SDK response before it is parsed: an answer that fails the schema has used tokens too."""
    schema_config = (
        {"response_json_schema": to_gemini_json_schema(response_schema)}
        if getattr(response_schema, "gemini_uncapped_json_schema", False)
        else {"response_schema": to_gemini_response_schema(response_schema)}
    )
    config = genai_types.GenerateContentConfig(
        system_instruction=system_prompt,
        response_mime_type="application/json",
        http_options={
            "timeout": timeout_ms,
            **({"retry_options": {"attempts": 1}} if single_attempt else {}),
        },
        **schema_config,
        temperature=temperature,
        automatic_function_calling=genai_types.AutomaticFunctionCallingConfig.model_validate({"disable": True}),
    )
    res = client.models.generate_content(model=model_name, contents=prompt, config=config)
    if on_response is not None:
        on_response(res)
    raw_text = res.text or ""
    clean_text = strip_markdown_json_fence(fix_latex_backslashes(raw_text))
    result = response_schema.model_validate_json(clean_text)
    return AdapterResult(result=result, raw_text=raw_text, usage_source=res)
