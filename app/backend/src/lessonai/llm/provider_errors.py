"""Provider-agnostic classification of LLM call failures (ADR 0015).

One place to decide what KIND of failure an exception represents, so
`llm/retry_policy.py` can decide retry/switch/stop without re-parsing SDK
internals in every adapter. Works across SDKs by reading what each one
actually exposes: google-genai puts the HTTP code on `.code`/`.status`;
the openai SDK (used directly and for Groq/OpenAI-compatible) puts it on
`.status_code`; a bare `httpx.HTTPStatusError` exposes it on `.response`.

Not a classifier of *why generation failed for the teacher* — that remains
`llm/gateway.py:classify_generation_error`, which maps to the `{code, message}`
envelope after every route is exhausted. This module classifies a single
attempt's exception so a retry decision can be made about that one attempt.
"""
import json
import re
from enum import Enum
from typing import Optional


class ErrorKind(str, Enum):
    RATE_LIMITED = "rate_limited"                      # 429 per-minute/per-second; retrying soon can help
    QUOTA_EXHAUSTED = "quota_exhausted"                 # daily/hard quota, "insufficient_quota", "credit_balance_exhausted"
    TRANSIENT_UNAVAILABLE = "transient_unavailable"     # 503/504, overloaded, read timeout
    AUTH_FAILED = "auth_failed"                         # 401/403, invalid/missing key
    INVALID_OUTPUT = "invalid_output"                   # the model's own output failed JSON/schema validation
    CANCELLED = "cancelled"                             # the caller cancelled the request
    UNKNOWN = "unknown"


_AUTH_MARKERS = (
    "invalid api key", "api_key_invalid", "incorrect api key", "permission_denied",
    "unauthorized", "authenticationerror", "invalid_api_key",
)
_QUOTA_MARKERS = (
    "insufficient_quota", "credit_balance_exhausted", "quota exceeded",
)
_DAILY_MARKERS = ("perday", "per day", "requests per day", "daily limit")
_TRANSIENT_MARKERS = (
    "unavailable", "overloaded", "high demand", "deadline_exceeded", "timed out", "timeout", "503", "504",
)
_CANCEL_MARKERS = ("cancelled", "canceled")

_RETRY_DELAY_PATTERN = re.compile(r"retrydelay['\"]?\s*:\s*['\"]?(\d+(?:\.\d+)?)s", re.IGNORECASE)


def _chain(error: BaseException) -> list[BaseException]:
    seen: set[int] = set()
    out: list[BaseException] = []
    queue: list[Optional[BaseException]] = [error]
    while queue:
        current = queue.pop(0)
        if current is None or id(current) in seen:
            continue
        seen.add(id(current))
        out.append(current)
        queue.append(current.__cause__)
        queue.append(current.__context__)
    return out


def _http_status(error: BaseException) -> Optional[int]:
    status = getattr(error, "status_code", None)
    if isinstance(status, int):
        return status
    code = getattr(error, "code", None)
    if isinstance(code, int):
        return code
    response = getattr(error, "response", None)
    status = getattr(response, "status_code", None)
    if isinstance(status, int):
        return status
    return None


def classify(error: BaseException) -> ErrorKind:
    """Classify one attempt's exception. Checks the whole `__cause__`/`__context__` chain."""
    chain = _chain(error)

    for exc in chain:
        if isinstance(exc, json.JSONDecodeError):
            return ErrorKind.INVALID_OUTPUT
        try:
            from pydantic import ValidationError
            if isinstance(exc, ValidationError):
                return ErrorKind.INVALID_OUTPUT
        except ImportError:  # pragma: no cover - pydantic is always installed here
            pass

    text = " ".join(str(exc) for exc in chain).lower()
    if any(marker in text for marker in _CANCEL_MARKERS):
        return ErrorKind.CANCELLED

    status = next((s for exc in chain if (s := _http_status(exc)) is not None), None)

    if status in (401, 403) or any(marker in text for marker in _AUTH_MARKERS):
        return ErrorKind.AUTH_FAILED
    if any(marker in text for marker in _QUOTA_MARKERS) or (status == 429 and any(marker in text for marker in _DAILY_MARKERS)):
        return ErrorKind.QUOTA_EXHAUSTED
    if status == 429 or "429" in text:
        return ErrorKind.RATE_LIMITED
    if status in (503, 504) or any(marker in text for marker in _TRANSIENT_MARKERS):
        return ErrorKind.TRANSIENT_UNAVAILABLE
    return ErrorKind.UNKNOWN


def extract_retry_after_sec(error: BaseException) -> Optional[float]:
    """Seconds until the caller should retry, from an HTTP `Retry-After` header or a vendor `retryDelay` field."""
    for exc in _chain(error):
        headers = getattr(getattr(exc, "response", None), "headers", None)
        if headers is not None:
            try:
                value = headers.get("retry-after")
            except AttributeError:
                value = None
            if value is not None:
                try:
                    return float(value)
                except (TypeError, ValueError):
                    pass
        match = _RETRY_DELAY_PATTERN.search(str(exc))
        if match:
            return float(match.group(1))
    return None
