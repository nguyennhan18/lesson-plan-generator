"""Ma trận phân loại lỗi (provider_errors) và quyết định retry/switch/stop (retry_policy), ADR 0015.

Không gọi dịch vụ thật, không tiêu quota: lỗi được dựng bằng tay hoặc qua đúng
lớp exception của SDK (google-genai, openai) với HTTP status/body giả.
"""
import httpx
import openai
import pytest
from google.genai import errors as genai_errors
from pydantic import BaseModel, ValidationError

from lessonai.llm.provider_errors import ErrorKind, classify, extract_retry_after_sec
from lessonai.llm.retry_policy import (
    DEFAULT_QUOTA_COOLDOWN_SEC,
    MAX_BACKOFF_SEC,
    RetryAction,
    decide,
)


def google_error(cls, code, status, details=None):
    body = {"error": {"code": code, "message": "x", "status": status}}
    if details:
        body["error"]["details"] = details
    return cls(code, body)


def openai_rate_limit(status=429, headers=None):
    return openai.RateLimitError(
        "rate limited",
        response=httpx.Response(status, request=httpx.Request("POST", "https://api.openai.com"), headers=headers or {}),
        body={"error": {"message": "x", "type": "rate_limit_exceeded", "code": "rate_limit_exceeded"}},
    )


def openai_insufficient_quota():
    return openai.RateLimitError(
        "insufficient_quota",
        response=httpx.Response(429, request=httpx.Request("POST", "https://api.openai.com")),
        body={"error": {"message": "x", "type": "insufficient_quota", "code": "insufficient_quota"}},
    )


def openai_auth_error():
    return openai.AuthenticationError(
        "invalid api key",
        response=httpx.Response(401, request=httpx.Request("POST", "https://api.openai.com")),
        body={"error": {"message": "Incorrect API key provided", "type": "invalid_request_error"}},
    )


class _Demo(BaseModel):
    x: int


# ---- classify() ----

def test_google_503_is_transient_unavailable():
    assert classify(google_error(genai_errors.ServerError, 503, "UNAVAILABLE")) == ErrorKind.TRANSIENT_UNAVAILABLE


def test_google_504_is_transient_unavailable():
    assert classify(google_error(genai_errors.ServerError, 504, "DEADLINE_EXCEEDED")) == ErrorKind.TRANSIENT_UNAVAILABLE


def test_google_daily_quota_429_is_quota_exhausted():
    error = google_error(genai_errors.ClientError, 429, "RESOURCE_EXHAUSTED", details=[
        {"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}, {"retryDelay": "9336s"},
    ])
    assert classify(error) == ErrorKind.QUOTA_EXHAUSTED
    assert extract_retry_after_sec(error) == 9336.0


def test_google_per_minute_429_without_daily_marker_is_rate_limited():
    error = google_error(genai_errors.ClientError, 429, "RESOURCE_EXHAUSTED")
    assert classify(error) == ErrorKind.RATE_LIMITED


def test_openai_rate_limit_error_is_rate_limited():
    assert classify(openai_rate_limit()) == ErrorKind.RATE_LIMITED


def test_openai_insufficient_quota_is_quota_exhausted():
    assert classify(openai_insufficient_quota()) == ErrorKind.QUOTA_EXHAUSTED


def test_openai_auth_error_is_auth_failed():
    assert classify(openai_auth_error()) == ErrorKind.AUTH_FAILED


def test_retry_after_header_is_read_when_present():
    error = openai_rate_limit(headers={"retry-after": "12"})
    assert extract_retry_after_sec(error) == 12.0


def test_json_decode_error_is_invalid_output():
    import json
    try:
        json.loads("{not json")
    except json.JSONDecodeError as error:
        assert classify(error) == ErrorKind.INVALID_OUTPUT


def test_pydantic_validation_error_is_invalid_output():
    try:
        _Demo.model_validate({"x": "not an int but also not castable"})
    except ValidationError as error:
        assert classify(error) == ErrorKind.INVALID_OUTPUT


def test_cancelled_error_is_cancelled():
    assert classify(RuntimeError("the request was cancelled")) == ErrorKind.CANCELLED


def test_plain_timeout_with_no_http_status_is_unknown():
    assert classify(TimeoutError("hết giờ chờ")) == ErrorKind.UNKNOWN


def test_classify_follows_the_cause_chain():
    try:
        try:
            raise google_error(genai_errors.ServerError, 503, "UNAVAILABLE")
        except genai_errors.ServerError as inner:
            raise RuntimeError("wrapped") from inner
    except RuntimeError as outer:
        assert classify(outer) == ErrorKind.TRANSIENT_UNAVAILABLE


# ---- decide() ----

def test_503_on_first_attempt_retries_the_same_route_with_backoff():
    decision = decide(ErrorKind.TRANSIENT_UNAVAILABLE, route_attempt=0, max_route_attempts=2,
                       has_fallback_route=True, deadline_remaining_sec=60, jitter=lambda: 0.0)
    assert decision.action == RetryAction.RETRY_SAME_ROUTE
    assert decision.wait_seconds == pytest.approx(1.0)


def test_transient_error_after_exhausting_route_attempts_switches_route():
    decision = decide(ErrorKind.TRANSIENT_UNAVAILABLE, route_attempt=1, max_route_attempts=2,
                       has_fallback_route=True, deadline_remaining_sec=60)
    assert decision.action == RetryAction.SWITCH_ROUTE


def test_transient_error_with_no_fallback_route_stops():
    decision = decide(ErrorKind.TRANSIENT_UNAVAILABLE, route_attempt=1, max_route_attempts=2,
                       has_fallback_route=False, deadline_remaining_sec=60)
    assert decision.action == RetryAction.STOP


def test_backoff_wait_is_capped_and_never_exceeds_the_deadline():
    decision = decide(ErrorKind.RATE_LIMITED, route_attempt=10, max_route_attempts=20,
                       has_fallback_route=True, deadline_remaining_sec=5, jitter=lambda: 1.0)
    assert decision.action == RetryAction.RETRY_SAME_ROUTE
    assert decision.wait_seconds <= 5
    assert MAX_BACKOFF_SEC == 16.0


def test_retry_after_header_within_budget_is_honoured():
    decision = decide(ErrorKind.RATE_LIMITED, route_attempt=0, max_route_attempts=3,
                       has_fallback_route=True, deadline_remaining_sec=60, retry_after_sec=10, jitter=lambda: 0.0)
    assert decision.wait_seconds == pytest.approx(10.0)


def test_retry_after_header_beyond_budget_is_not_honoured():
    decision = decide(ErrorKind.RATE_LIMITED, route_attempt=0, max_route_attempts=3,
                       has_fallback_route=True, deadline_remaining_sec=2, retry_after_sec=9999, jitter=lambda: 0.0)
    assert decision.wait_seconds <= 2


def test_quota_exhausted_never_retries_the_same_route():
    decision = decide(ErrorKind.QUOTA_EXHAUSTED, route_attempt=0, max_route_attempts=5,
                       has_fallback_route=True, deadline_remaining_sec=60)
    assert decision.action == RetryAction.SWITCH_ROUTE
    assert decision.quota_cooldown_sec == DEFAULT_QUOTA_COOLDOWN_SEC


def test_quota_exhausted_uses_vendor_retry_after_when_given():
    decision = decide(ErrorKind.QUOTA_EXHAUSTED, route_attempt=0, max_route_attempts=5,
                       has_fallback_route=True, deadline_remaining_sec=60, retry_after_sec=9336)
    assert decision.quota_cooldown_sec == 9336


def test_quota_exhausted_with_a_pinned_model_and_no_fallback_stops_instead_of_switching():
    decision = decide(ErrorKind.QUOTA_EXHAUSTED, route_attempt=0, max_route_attempts=1,
                       has_fallback_route=False, deadline_remaining_sec=60)
    assert decision.action == RetryAction.STOP


def test_auth_failed_never_retries_the_same_route_but_may_switch():
    decision = decide(ErrorKind.AUTH_FAILED, route_attempt=0, max_route_attempts=5,
                       has_fallback_route=True, deadline_remaining_sec=60)
    assert decision.action == RetryAction.SWITCH_ROUTE


def test_auth_failed_with_no_fallback_stops():
    decision = decide(ErrorKind.AUTH_FAILED, route_attempt=0, max_route_attempts=5,
                       has_fallback_route=False, deadline_remaining_sec=60)
    assert decision.action == RetryAction.STOP


def test_cancelled_always_stops_even_with_a_fallback_route_and_time_left():
    decision = decide(ErrorKind.CANCELLED, route_attempt=0, max_route_attempts=5,
                       has_fallback_route=True, deadline_remaining_sec=60)
    assert decision.action == RetryAction.STOP


def test_no_deadline_left_stops_regardless_of_error_kind():
    decision = decide(ErrorKind.TRANSIENT_UNAVAILABLE, route_attempt=0, max_route_attempts=5,
                       has_fallback_route=True, deadline_remaining_sec=0)
    assert decision.action == RetryAction.STOP
