"""One place to decide retry/switch-route/stop for an LLM call attempt (ADR 0015).

Pure decision logic: no sleep, no network, no Bài giảng/domain logic. The
caller (a future adapter dispatcher) owns the actual `time.sleep` and the
route list; this module only says what to do and how long to wait, so tests
can inject `now`/`jitter` instead of really sleeping or using real randomness.

Rules (ADR 0015 "Chính sách đề xuất"):
- Transient (`RATE_LIMITED`, `TRANSIENT_UNAVAILABLE`): retry the same route with
  backoff+jitter while attempts remain and the deadline allows it; otherwise
  switch to the fallback route, or stop if there is none.
- `QUOTA_EXHAUSTED`: never retry the same route. Switch to the fallback route
  if one exists, otherwise stop. `retry_after_sec` is returned so the caller
  can mark that route unavailable for a cooldown (its own bookkeeping, not
  this module's).
- Everything else (`AUTH_FAILED`, `INVALID_OUTPUT`, `UNKNOWN`): switch to the
  fallback route if one exists, otherwise stop — matches the existing gateway
  behaviour of moving on to the next route rather than guessing a fix.
- `CANCELLED`, or no time left on the shared deadline: stop outright, never
  switch or retry.
"""
import random
from dataclasses import dataclass
from enum import Enum
from typing import Callable, Optional

from lessonai.llm.provider_errors import ErrorKind

BASE_BACKOFF_SEC = 1.0
BACKOFF_FACTOR = 2.0
MAX_BACKOFF_SEC = 16.0
JITTER_FRACTION = 0.2
DEFAULT_QUOTA_COOLDOWN_SEC = 3600.0


class RetryAction(str, Enum):
    RETRY_SAME_ROUTE = "retry_same_route"
    SWITCH_ROUTE = "switch_route"
    STOP = "stop"


@dataclass(frozen=True)
class RetryDecision:
    action: RetryAction
    reason: ErrorKind
    wait_seconds: float = 0.0
    # Only set for QUOTA_EXHAUSTED: how long the caller should treat this route as
    # unavailable, defaulting to DEFAULT_QUOTA_COOLDOWN_SEC when the vendor gave none.
    quota_cooldown_sec: Optional[float] = None


def _backoff_wait(route_attempt: int, retry_after_sec: Optional[float],
                   deadline_remaining_sec: float, jitter: Callable[[], float]) -> float:
    if retry_after_sec is not None and retry_after_sec <= deadline_remaining_sec:
        base = retry_after_sec
    else:
        base = min(BASE_BACKOFF_SEC * (BACKOFF_FACTOR ** route_attempt), MAX_BACKOFF_SEC)
    wait = base * (1.0 + jitter() * JITTER_FRACTION)
    return max(0.0, min(wait, deadline_remaining_sec))


def decide(
    kind: ErrorKind,
    *,
    route_attempt: int,
    max_route_attempts: int,
    has_fallback_route: bool,
    deadline_remaining_sec: float,
    retry_after_sec: Optional[float] = None,
    jitter: Callable[[], float] = random.random,
) -> RetryDecision:
    if deadline_remaining_sec <= 0:
        return RetryDecision(RetryAction.STOP, kind)
    if kind == ErrorKind.CANCELLED:
        return RetryDecision(RetryAction.STOP, kind)

    if kind in (ErrorKind.RATE_LIMITED, ErrorKind.TRANSIENT_UNAVAILABLE):
        if route_attempt < max_route_attempts - 1:
            wait = _backoff_wait(route_attempt, retry_after_sec, deadline_remaining_sec, jitter)
            return RetryDecision(RetryAction.RETRY_SAME_ROUTE, kind, wait_seconds=wait)
        return RetryDecision(
            RetryAction.SWITCH_ROUTE if has_fallback_route else RetryAction.STOP, kind,
        )

    if kind == ErrorKind.QUOTA_EXHAUSTED:
        cooldown = retry_after_sec if retry_after_sec is not None else DEFAULT_QUOTA_COOLDOWN_SEC
        return RetryDecision(
            RetryAction.SWITCH_ROUTE if has_fallback_route else RetryAction.STOP, kind,
            quota_cooldown_sec=cooldown,
        )

    # AUTH_FAILED, INVALID_OUTPUT, UNKNOWN: a different route (different provider/model/key)
    # may still work, so move on rather than guessing; stop only when none is left.
    return RetryDecision(RetryAction.SWITCH_ROUTE if has_fallback_route else RetryAction.STOP, kind)
