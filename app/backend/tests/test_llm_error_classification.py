"""classify_generation_error on the exception types the real SDKs raise (offline; the messages are the ones recorded in
fixtures/self_study_real_llm_2026-12-03.json). Real-LLM smoke 2026-12-03 found two wrong classes:
a Groq 400 `json_validate_failed` (the model's own malformed JSON) was reported as a provider outage, and a 429 whose
text happened to contain 401 or 403 inside a token count was reported as a bad API key, which pauses a task for good."""
import json
from pathlib import Path

import httpx
import openai
import pytest
from google.genai import errors as genai_errors

from lessonai.llm.gateway import classify_generation_error

RECORDED = {e["error_class"]: e["message"] for e in json.loads(
    (Path(__file__).parent / "fixtures" / "self_study_real_llm_2026-12-03.json").read_text(encoding="utf-8"))["provider_errors"]}


def api_error(cls, status, message, body=None):
    response = httpx.Response(status, request=httpx.Request("POST", "https://provider.test"), json={})
    return cls(message, response=response, body=body)


def code_of(error):
    return classify_generation_error(error, "Cảnh học")["code"]


def test_groq_json_validate_failed_is_the_models_invalid_output_not_an_outage():
    error = api_error(openai.BadRequestError, 400, RECORDED["BadRequestError"],
                      body={"message": "Failed to validate JSON.", "type": "invalid_request_error", "code": "json_validate_failed", "failed_generation": ""})
    assert code_of(error) == "invalid_ai_output"


@pytest.mark.parametrize("used, requested", [(7401, 3275), (7973, 4030), (4031, 4032), (401, 403)])
def test_a_429_with_401_or_403_inside_a_token_count_is_still_a_retryable_outage(used, requested):
    message = f"Error code: 429 - Rate limit reached for model `m` on tokens per minute (TPM): Limit 8000, Used {used}, Requested {requested}. Please try again in 24.36s."
    assert code_of(api_error(openai.RateLimitError, 429, message)) == "generation_unavailable"


def test_the_recorded_429_503_and_timeouts_are_outages():
    assert code_of(api_error(openai.RateLimitError, 429, RECORDED["RateLimitError"])) == "generation_unavailable"
    assert code_of(genai_errors.ServerError(503, {"error": {"code": 503, "message": "This model is currently experiencing high demand.", "status": "UNAVAILABLE"}})) == "generation_unavailable"
    assert code_of(TimeoutError("Tác vụ AI vượt thời hạn 45 giây")) == "generation_unavailable"
    assert code_of(httpx.ReadTimeout("timed out")) == "generation_unavailable"


@pytest.mark.parametrize("error", [
    api_error(openai.AuthenticationError, 401, "Error code: 401 - {'error': {'message': 'Invalid API Key'}}"),
    api_error(openai.PermissionDeniedError, 403, "Error code: 403 - {'error': {'message': 'Forbidden'}}"),
    genai_errors.ClientError(403, {"error": {"code": 403, "message": "Permission denied", "status": "PERMISSION_DENIED"}}),
    ValueError("Không tìm thấy tuyến LLM khả dụng. Kiểm tra API key"),
])
def test_real_key_or_permission_failures_stay_configuration_errors(error):
    assert code_of(error) == "llm_configuration_error"
