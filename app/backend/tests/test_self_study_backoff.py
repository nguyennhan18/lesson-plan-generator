"""#88: a 429 waits for the provider's Retry-After (capped) before the one retry on the same route.
Real openai / google-genai exceptions, injected sleep and clock: nothing waits, nothing calls a model."""
import uuid

import httpx
import openai
import pytest
from google.genai import errors as genai_errors

from lessonai.core.task_store import TaskStore
from lessonai.services.self_study.outline_executor import executor_error
from lessonai.services.self_study.tasks import BACKOFF_CAP, BACKOFF_DEFAULT, LEASE_TTL, ExecutorError, TaskService
from test_self_study_tasks import FakeClock, FakeProvider, outline_input


def openai_429(message="Error code: 429 - rate limit", headers=None):
    response = httpx.Response(429, request=httpx.Request("POST", "https://provider.test"), json={}, headers=headers or {})
    return openai.RateLimitError(message, response=response, body=None)


def gemini_429(details):
    return genai_errors.ClientError(429, {"error": {"code": 429, "message": "quota", "status": "RESOURCE_EXHAUSTED", "details": details}})


def retry_after(error):
    return executor_error(error, "Dàn ý tự học").retry_after


def test_constants_keep_the_wait_well_inside_the_lease():
    assert (BACKOFF_CAP, BACKOFF_DEFAULT) == (30.0, 5.0)
    assert BACKOFF_CAP < LEASE_TTL  # the heartbeat renews every LEASE_TTL / 3 through the wait


@pytest.mark.parametrize("error, expected", [
    (openai_429(headers={"Retry-After": "7"}), 7.0),
    (openai_429(headers={"retry-after": "2.5"}), 2.5),
    (openai_429("Rate limit reached. Please try again in 24.36s. Used 7401"), 24.36),
    (openai_429("Please try again in 1m2.5s."), 62.5),
    (openai_429("Please try again in 350ms."), 0.35),
    (openai_429("try again in 3s", headers={"Retry-After": "9"}), 9.0),  # the header is the provider's own word
    (gemini_429([{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "17s"}]), 17.0),
    (gemini_429([{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "3.5s"}]), 3.5),
    (openai_429(), BACKOFF_DEFAULT),
    (openai_429(headers={"Retry-After": "soon"}), BACKOFF_DEFAULT),
    (openai_429(headers={"Retry-After": "-4"}), BACKOFF_DEFAULT),
    (gemini_429([]), BACKOFF_DEFAULT),
], ids=["header", "header-float", "groq-seconds", "groq-minutes", "groq-ms", "header-wins", "gemini", "gemini-float",
        "none-default", "bad-header", "negative-header", "gemini-no-details"])
def test_a_429_carries_the_wait_the_provider_asked_for(error, expected):
    assert retry_after(error) == pytest.approx(expected)


@pytest.mark.parametrize("error", [
    genai_errors.ServerError(503, {"error": {"code": 503, "message": "try again in 24s", "status": "UNAVAILABLE"}}),
    httpx.ReadTimeout("timed out"),
    TimeoutError("Tác vụ AI vượt thời hạn 45 giây"),
    openai.BadRequestError("json_validate_failed", response=httpx.Response(400, request=httpx.Request("POST", "https://p.test"), json={}), body=None),
], ids=["503", "read-timeout", "deadline", "400"])
def test_only_a_429_is_given_a_wait(error):
    assert retry_after(error) is None


def test_a_429_stays_transient_with_the_same_code_and_no_new_envelope_field():
    error = executor_error(openai_429(headers={"Retry-After": "7"}), "Dàn ý tự học")
    assert (error.kind, error.code) == ("transient", "generation_unavailable")


# ---- engine ------------------------------------------------------------------------------------

def limited(seconds):
    error = ExecutorError("transient", "generation_unavailable", "429")
    error.retry_after = seconds
    return error


def outage():
    return ExecutorError("transient", "generation_unavailable", "503")


class Harness:
    def __init__(self, tmp_path, script, fallback=True, on_sleep=None, cap=10):
        self.clock = FakeClock()
        self.sleeps = []
        self.on_sleep = on_sleep
        self.store = TaskStore(tmp_path / "t.sqlite3")
        self.service = TaskService(self.store, heartbeat=False, clock=self.clock, sleep=self._sleep)
        self.owner = self.store.create_owner()
        self.provider = FakeProvider(script, fallback=fallback)
        self.task = self.service.create_task(self.owner, outline_input(cap=cap))

    def _sleep(self, seconds):
        self.sleeps.append(seconds)
        self.clock.advance(seconds)
        if self.on_sleep:
            self.on_sleep(self)

    def run(self):
        self.service.run_next(self.provider)
        return self.service.get_task(self.owner, self.task["task_id"])

    def act(self, action):
        current = self.service.get_task(self.owner, self.task["task_id"])
        self.service.act(self.owner, self.task["task_id"], str(uuid.uuid4()), current["revision"], action)

    @property
    def models(self):
        return [call[2] for call in self.provider.calls]


def test_the_retry_waits_the_provider_asked_time_then_runs_on_the_same_route(tmp_path):
    h = Harness(tmp_path, [limited(12.0)])
    done = h.run()
    assert sum(h.sleeps) == pytest.approx(12.0)
    assert h.models == ["primary", "primary"] and done["state"] == "completed" and done["budget"]["used"] == 2


def test_the_wait_is_capped_and_a_429_without_a_wait_uses_the_default(tmp_path):
    h = Harness(tmp_path, [limited(BACKOFF_CAP)])
    h.run()
    assert sum(h.sleeps) == pytest.approx(BACKOFF_CAP)
    h = Harness(tmp_path / "default", [limited(BACKOFF_DEFAULT)])
    h.run()
    assert sum(h.sleeps) == pytest.approx(BACKOFF_DEFAULT)


def test_a_wait_longer_than_the_cap_skips_the_retry_and_falls_back_without_waiting(tmp_path):
    h = Harness(tmp_path, [limited(BACKOFF_CAP + 1)])
    done = h.run()
    assert h.sleeps == [] and h.models == ["primary", "backup"] and done["state"] == "completed"
    assert [a["kind"] for a in h.service.list_attempts(h.task["task_id"])] == ["initial", "fallback"]


def test_a_long_wait_then_a_failing_fallback_pauses_and_never_retries_the_asked_route(tmp_path):
    h = Harness(tmp_path, [limited(300.0), outage(), outage()])
    paused = h.run()
    assert h.sleeps == [] and h.models == ["primary", "backup"]
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error") and paused["budget"]["used"] == 2


def test_a_long_wait_with_no_fallback_route_pauses_safely_after_one_call(tmp_path):
    h = Harness(tmp_path, [limited(300.0)], fallback=False)
    paused = h.run()
    assert h.sleeps == [] and h.models == ["primary"]
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error") and paused["budget"]["used"] == 1


def test_a_503_and_a_timeout_retry_at_once_as_before(tmp_path):
    h = Harness(tmp_path, [outage(), outage()])
    paused = h.run()
    assert h.sleeps == [] and h.models == ["primary", "primary", "backup"] and paused["budget"]["used"] == 3


def test_the_fallback_after_a_waited_retry_does_not_wait(tmp_path):
    h = Harness(tmp_path, [limited(8.0), limited(8.0)])
    done = h.run()
    assert sum(h.sleeps) == pytest.approx(8.0) and h.models == ["primary", "primary", "backup"] and done["state"] == "completed"


@pytest.mark.parametrize("action, state", [("cancel", "cancelled"), ("pause", "paused")])
def test_cancel_or_pause_during_the_wait_stops_calls_and_spends_nothing(tmp_path, action, state):
    acted = []

    def once(harness):
        if not acted:
            acted.append(True)
            harness.act(action)
    h = Harness(tmp_path, [limited(20.0)], on_sleep=once)
    after = h.run()
    assert h.models == ["primary"] and after["state"] == state and after["budget"]["used"] == 1
    assert sum(h.sleeps) < 20.0, "the wait ended when the step was stopped"


def test_a_lease_lost_during_the_wait_makes_no_call_and_spends_nothing(tmp_path):
    lost = {"done": False}

    def expire(harness):
        if not lost["done"]:
            lost["done"] = True
            harness.clock.advance(LEASE_TTL + 1)
    h = Harness(tmp_path, [limited(20.0)], on_sleep=expire)
    h.run()
    assert h.models == ["primary"]
    assert h.service.get_task(h.owner, h.task["task_id"])["budget"]["used"] == 1


# ---- overloaded fallback: one more try (owner's decision 2026-12-23, extends #88) -----------------

def gemini_down(code=503, status="UNAVAILABLE"):
    return genai_errors.ServerError(code, {"error": {"code": code, "message": "high demand", "status": status}})


def wrapped(error):
    """What the gateway raises once its single pinned route has failed."""
    try:
        raise RuntimeError("Toàn bộ 1 tuyến LLM đều không phản hồi") from error
    except RuntimeError as outer:
        return outer


@pytest.mark.parametrize("error, expected", [
    (wrapped(gemini_down()), True),
    (wrapped(gemini_down(504, "DEADLINE_EXCEEDED")), True),
    (wrapped(httpx.ReadTimeout("The read operation timed out")), True),
    (TimeoutError("Tác vụ AI vượt thời hạn 45 giây"), True),
    (wrapped(openai_429(headers={"Retry-After": "7"})), False),
    (wrapped(gemini_429([])), False),
    (RuntimeError("lỗi lạ"), False),
    (genai_errors.ClientError(403, {"error": {"code": 403, "message": "denied", "status": "PERMISSION_DENIED"}}), False),
    (openai.BadRequestError("json_validate_failed", response=httpx.Response(400, request=httpx.Request("POST", "https://p.test"), json={}), body=None), False),
], ids=["503", "504", "read-timeout", "deadline", "groq-429", "gemini-429", "unknown", "403", "400"])
def test_only_an_overload_or_a_timeout_is_marked_overloaded(error, expected):
    assert executor_error(error, "Cảnh học").overloaded is expected


def overload():
    return ExecutorError("transient", "generation_unavailable", "503", overloaded=True)


def kinds(h):
    return [a["kind"] for a in h.service.list_attempts(h.task["task_id"])]


def test_an_overloaded_fallback_is_tried_once_more_after_a_short_wait(tmp_path):
    h = Harness(tmp_path, [overload(), overload(), overload()])
    done = h.run()
    assert h.models == ["primary", "primary", "backup", "backup"] and kinds(h) == ["initial", "retry", "fallback", "fallback"]
    assert sum(h.sleeps) == pytest.approx(BACKOFF_DEFAULT), "only the second fallback try waits"
    assert done["state"] == "completed" and done["budget"]["used"] == 4


def test_a_fallback_overloaded_twice_pauses_without_a_fifth_call(tmp_path):
    h = Harness(tmp_path, [overload()] * 6)
    paused = h.run()
    assert h.models == ["primary", "primary", "backup", "backup"]
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error") and paused["budget"]["used"] == 4


def test_a_long_429_then_an_overloaded_fallback_never_goes_back_to_the_asked_route(tmp_path):
    h = Harness(tmp_path, [limited(300.0), overload()])
    done = h.run()
    assert h.models == ["primary", "backup", "backup"] and done["state"] == "completed" and done["budget"]["used"] == 3


@pytest.mark.parametrize("failure", [outage(), limited(8.0), ExecutorError("invalid_output", "invalid_ai_output")], ids=["unknown", "429", "bad-output"])
def test_a_fallback_that_fails_for_another_reason_is_not_tried_again(tmp_path, failure):
    h = Harness(tmp_path, [overload(), overload(), failure])
    paused = h.run()
    assert h.models == ["primary", "primary", "backup"] and paused["state"] == "paused" and paused["budget"]["used"] == 3


def test_no_extra_try_without_a_fallback_route(tmp_path):
    h = Harness(tmp_path, [overload()] * 4, fallback=False)
    paused = h.run()
    assert h.models == ["primary", "primary"] and h.sleeps == [] and paused["pause_reason"] == "provider_error"


def test_no_extra_try_when_the_cap_leaves_no_call_for_it(tmp_path):
    h = Harness(tmp_path, [overload()] * 4, cap=3)
    paused = h.run()
    assert h.models == ["primary", "primary", "backup"] and h.sleeps == []
    assert paused["pause_reason"] == "provider_error", "the person is told about the outage, not about the cap"


@pytest.mark.parametrize("action, state", [("cancel", "cancelled"), ("pause", "paused")])
def test_cancel_or_pause_before_the_extra_try_stops_it_and_spends_nothing(tmp_path, action, state):
    acted = []

    def once(harness):
        if not acted:
            acted.append(True)
            harness.act(action)
    h = Harness(tmp_path, [overload()] * 3, on_sleep=once)
    after = h.run()
    assert h.models == ["primary", "primary", "backup"] and after["state"] == state and after["budget"]["used"] == 3


def test_the_extra_try_belongs_to_the_fallback_route_only_when_the_lease_was_lost_before_it(tmp_path):
    lost = []

    def expire(harness):
        if not lost:
            lost.append(True)
            harness.clock.advance(LEASE_TTL + 1)
    h = Harness(tmp_path, [overload()] * 6, on_sleep=expire)
    h.run()
    h.service.reconcile()
    paused = h.run()
    assert h.models == ["primary", "primary", "backup", "primary"]
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error")


def test_a_one_step_task_with_the_suggested_cap_can_use_every_call_of_the_step(tmp_path):
    suggested = Harness(tmp_path / "plan", []).service.estimate(outline_input()["targets"])["suggested_cap"]
    h = Harness(tmp_path, [overload()] * 3, cap=suggested)
    done = h.run()
    assert h.models == ["primary", "primary", "backup", "backup"] and done["state"] == "completed"
