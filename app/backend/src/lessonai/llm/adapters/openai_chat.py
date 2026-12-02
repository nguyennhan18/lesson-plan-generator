"""OpenAI Chat Completions adapter (ADR 0015).

Same transport the Groq branch of `llm/gateway.py` already uses (JSON schema
embedded in the system prompt, `response_format={"type": "json_object"}"`),
since the `openai` SDK is also the client Groq's OpenAI-compatible endpoint
uses. SDK auto-retry is disabled (`max_retries=0`): one place —
`llm/retry_policy.py` — decides retry/switch/stop, not the SDK.
"""
import json
from typing import Any, Type, TypeVar

from pydantic import BaseModel

from lessonai.llm.adapters.base import AdapterResult
from lessonai.llm.text_cleanup import fix_latex_backslashes, strip_markdown_json_fence

T = TypeVar("T", bound=BaseModel)


def call_openai_chat(
    client: Any,
    *,
    model_name: str,
    prompt: str,
    system_prompt: str,
    response_schema: Type[T],
    temperature: float,
    timeout_sec: float,
) -> AdapterResult:
    """One Chat Completions call + JSON parse. Raises the SDK's own exception unchanged on failure."""
    schema_json = json.dumps(response_schema.model_json_schema(), ensure_ascii=False)
    messages = [
        {
            "role": "system",
            "content": (
                f"{system_prompt}\n\nQUY TẮC BẮT BUỘC:\n"
                f"Chỉ trả về duy nhất chuỗi JSON hợp lệ tuân thủ chính xác Schema sau:\n{schema_json}\n"
                "Tuyệt đối không bọc trong ```json, không xuất thẻ <think> và không có bất kỳ ký tự nào ngoài JSON."
            ),
        },
        {"role": "user", "content": prompt},
    ]
    completion = client.with_options(timeout=timeout_sec, max_retries=0).chat.completions.create(
        model=model_name,
        messages=messages,
        response_format={"type": "json_object"},
        temperature=temperature,
    )
    raw_text = completion.choices[0].message.content or "{}"
    clean_text = strip_markdown_json_fence(fix_latex_backslashes(raw_text))
    result = response_schema.model_validate_json(clean_text)
    return AdapterResult(result=result, raw_text=raw_text, usage_source=completion)
