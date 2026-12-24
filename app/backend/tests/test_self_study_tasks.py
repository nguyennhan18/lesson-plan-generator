"""T05.1 (#67): durable tasks, lease fencing, budget and recovery on a real SQLite file, fake provider."""
import os
import sqlite3
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest

from lessonai.core.task_store import TaskStore, StoreMigrationError
from lessonai.services.self_study.tasks import (
    Executor, ExecutorError, Route, StepOutput, TaskConflict, TaskService, TransitionError,
)


class Crash(BaseException):
    """Stands in for the process dying: nothing after the raise runs."""


class FakeProvider(Executor):
    def __init__(self, script=None, fallback=True):
        self.calls = []  # (step kind, item_id, model)
        self.script = list(script or [])  # per call: None = succeed, ExecutorError = fail
        self.fallback = fallback
        self.sleep = 0

    def routes(self, step):
        routes = [Route("fake", "primary")]
        return routes + [Route("fake", "backup")] if self.fallback else routes

    def run(self, step, route):
        self.calls.append((step["kind"], step["item_id"], route.model))
        if self.sleep:
            time.sleep(self.sleep)
        outcome = self.script.pop(0) if self.script else None
        if isinstance(outcome, BaseException):
            raise outcome
        return StepOutput(payload=[{"title": f"kết quả {len(self.calls)}"}], input_tokens=10, output_tokens=5)


@pytest.fixture
def store(tmp_path):
    return TaskStore(tmp_path / "self_study.sqlite3")


@pytest.fixture
def service(store):
    return TaskService(store)


LESSON = str(uuid.uuid4())


def outline_input(cap=10, request_id=None):
    return {
        "targets": [{"kind": "outline", "lesson_id": LESSON, "goals": ["Đạo hàm"], "learner_context": "Lớp 12"}],
        "initial_cap": cap, "request_id": request_id or str(uuid.uuid4()),
    }


def scenes_input(items, cap=10):
    return {
        "targets": [{"kind": "scenes", "lesson_id": LESSON, "outline_version_id": str(uuid.uuid4()), "item_ids": items, "source_facts": []}],
        "initial_cap": cap, "request_id": str(uuid.uuid4()),
    }


def run_all(service, provider, limit=20):
    for _ in range(limit):
        if not service.run_next(provider):
            return
    raise AssertionError("worker did not go idle")


def new_owner(service):
    return service.store.create_owner()


def test_task_runs_to_completion_with_result_and_budget(service):
    owner = new_owner(service)
    provider = FakeProvider()
    task = service.create_task(owner, outline_input())
    assert task["state"] == "queued" and task["budget"] == {"estimated": 1, "cap": 10, "used": 0, "max_cap": 100}
    run_all(service, provider)
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "completed"
    assert done["budget"]["used"] == 1
    step = done["steps"][0]
    assert step["state"] == "completed" and step["result_id"]
    result = service.get_result(owner, task["task_id"], step["result_id"])
    assert result["payload"] == [{"title": "kết quả 1"}] and result["input_fingerprint"] == step["input_fingerprint"]
    attempts = service.list_attempts(task["task_id"])
    assert [(a["state"], a["provider"], a["model"], a["input_tokens"], a["output_tokens"]) for a in attempts] == [("succeeded", "fake", "primary", 10, 5)]


def test_estimate_counts_one_call_per_selected_item_and_suggests_double(service):
    estimate = service.estimate(scenes_input(["a", "b", "c"])["targets"])
    assert estimate == {"estimated": 3, "suggested_cap": 6, "max_cap": 100}
    assert service.estimate(scenes_input([str(i) for i in range(80)])["targets"])["suggested_cap"] == 100
    # One step alone may need 4 calls (first route twice, fallback twice); from two steps on the double covers it.
    assert [service.estimate(scenes_input([str(i) for i in range(n)])["targets"])["suggested_cap"] for n in (1, 2, 3)] == [4, 4, 6]


def test_first_attempt_plan_above_ceiling_asks_to_reduce_scope(service):
    owner = new_owner(service)
    with pytest.raises(TransitionError) as caught:
        service.create_task(owner, scenes_input([str(i) for i in range(101)], cap=100))
    assert caught.value.code == "cap_reached"
    assert service.list_tasks(owner)["items"] == []


def test_same_request_id_returns_same_task_and_different_payload_conflicts(service):
    owner = new_owner(service)
    first = service.create_task(owner, outline_input(request_id="r-1"))
    again = service.create_task(owner, outline_input(request_id="r-1"))
    assert again["task_id"] == first["task_id"]
    other = outline_input(request_id="r-1")
    other["targets"][0]["goals"] = ["Khác"]
    with pytest.raises(TaskConflict):
        service.create_task(owner, other)
    assert len(service.list_tasks(owner)["items"]) == 1


def test_tasks_are_invisible_to_other_owners(service):
    mine, theirs = new_owner(service), new_owner(service)
    task = service.create_task(mine, outline_input())
    assert service.get_task(theirs, task["task_id"]) is None
    assert service.list_tasks(theirs)["items"] == []
    with pytest.raises(LookupError):
        service.act(theirs, task["task_id"], str(uuid.uuid4()), task["revision"], "cancel")


def test_transient_failure_retries_once_then_falls_back_then_pauses(service):
    owner = new_owner(service)
    transient = ExecutorError("transient", "provider_unavailable", "503")
    provider = FakeProvider([transient, transient, transient])
    task = service.create_task(owner, outline_input())
    run_all(service, provider)
    paused = service.get_task(owner, task["task_id"])
    assert (paused["state"], paused["pause_reason"]) == ("paused", "provider_error")
    assert [call[2] for call in provider.calls] == ["primary", "primary", "backup"]
    assert [a["kind"] for a in service.list_attempts(task["task_id"])] == ["initial", "retry", "fallback"]
    assert paused["budget"]["used"] == 3 and paused["steps"][0]["state"] == "failed"
    assert paused["steps"][0]["error_code"] == "provider_unavailable"


def test_first_retry_success_uses_two_calls(service):
    owner = new_owner(service)
    provider = FakeProvider([ExecutorError("transient", "provider_unavailable", "503")])
    task = service.create_task(owner, outline_input())
    run_all(service, provider)
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "completed" and done["budget"]["used"] == 2


def test_invalid_output_is_retried_once_then_pauses(service):
    owner = new_owner(service)
    provider = FakeProvider([ExecutorError("invalid_output", "invalid_output", "sai cấu trúc")] * 2)
    task = service.create_task(owner, outline_input())
    run_all(service, provider)
    paused = service.get_task(owner, task["task_id"])
    assert (paused["state"], paused["pause_reason"]) == ("paused", "invalid_output")
    assert len(provider.calls) == 2 and paused["budget"]["used"] == 2


def test_cap_is_enforced_before_every_send_and_retry_does_not_reset_it(service):
    owner = new_owner(service)
    provider = FakeProvider()
    task = service.create_task(owner, scenes_input(["a", "b", "c"], cap=2))
    run_all(service, provider)
    paused = service.get_task(owner, task["task_id"])
    assert (paused["state"], paused["pause_reason"]) == ("paused", "cap_reached")
    assert paused["budget"]["used"] == 2 and len(provider.calls) == 2
    with pytest.raises(TransitionError) as caught:
        service.act(owner, task["task_id"], str(uuid.uuid4()), paused["revision"], "retry")
    assert caught.value.code == "cap_reached"
    assert len(provider.calls) == 2

    granted = service.act(owner, task["task_id"], str(uuid.uuid4()), paused["revision"], "grant_calls", additional_calls=1)
    assert granted["budget"]["cap"] == 3 and granted["state"] == "paused"
    resumed = service.act(owner, task["task_id"], str(uuid.uuid4()), granted["revision"], "retry")
    assert resumed["state"] == "queued"
    run_all(service, provider)
    final = service.get_task(owner, task["task_id"])
    assert final["state"] == "completed" and final["budget"]["used"] == 3 and len(provider.calls) == 3
    assert [s["state"] for s in final["steps"]] == ["completed"] * 3


def test_concurrent_workers_never_exceed_the_cap(store):
    service = TaskService(store)
    owner = new_owner(service)
    provider = FakeProvider()
    provider.sleep = 0.01
    task = service.create_task(owner, scenes_input([str(i) for i in range(6)], cap=4))
    workers = [threading.Thread(target=lambda: run_all(TaskService(store), provider)) for _ in range(4)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()
    final = service.get_task(owner, task["task_id"])
    assert final["budget"]["used"] == 4 == len(provider.calls)
    assert (final["state"], final["pause_reason"]) == ("paused", "cap_reached")
    assert sorted(s["state"] for s in final["steps"]).count("completed") == 4


def test_a_call_reserved_within_the_cap_is_still_sent_when_another_worker_hits_the_cap(store):
    first, second = TaskService(store), TaskService(store)
    owner = new_owner(first)
    provider = FakeProvider()
    task = first.create_task(owner, scenes_input(["a", "b"], cap=1))

    def other_worker_reaches_the_cap(point):
        if point == "after_reserve":
            first.fault_hook = None
            assert second.run_next(provider) is True  # claims "b", finds no call left, pauses the task

    first.fault_hook = other_worker_reaches_the_cap
    first.run_next(provider)
    final = first.get_task(owner, task["task_id"])
    assert (final["state"], final["pause_reason"]) == ("paused", "cap_reached")
    assert final["budget"]["used"] == 1 and len(provider.calls) == 1
    assert [s["state"] for s in final["steps"]] == ["completed", "pending"]


def crash_at(service, name):
    def hook(point):
        if point == name:
            raise Crash(point)
    service.fault_hook = hook


@pytest.mark.parametrize("point", ["after_reserve", "after_dispatch", "before_commit"])
def test_crash_after_reservation_keeps_the_count_and_takes_over_once(store, point):
    first = TaskService(store)
    owner = new_owner(first)
    provider = FakeProvider()
    task = first.create_task(owner, outline_input())
    crash_at(first, point)
    with pytest.raises(Crash):
        first.run_next(provider)

    restarted = TaskService(store)  # a new process: new boot id
    restarted.reconcile(startup=True)
    after = restarted.get_task(owner, task["task_id"])
    assert after["budget"]["used"] == 1, "the reserved call stays counted"
    assert [a["state"] for a in restarted.list_attempts(task["task_id"])] == ["unknown"]
    assert after["steps"][0]["state"] == "pending" and after["state"] == "queued"

    run_all(restarted, provider)
    done = restarted.get_task(owner, task["task_id"])
    assert done["state"] == "completed" and done["budget"]["used"] == 2
    assert [a["kind"] for a in restarted.list_attempts(task["task_id"])] == ["initial", "recovery"]


def test_crash_before_any_reservation_loses_nothing(store):
    first = TaskService(store)
    owner = new_owner(first)
    task = first.create_task(owner, outline_input())
    crash_at(first, "before_reserve")
    with pytest.raises(Crash):
        first.run_next(FakeProvider())
    restarted = TaskService(store)
    restarted.reconcile(startup=True)
    after = restarted.get_task(owner, task["task_id"])
    assert after["budget"]["used"] == 0 and after["steps"][0]["state"] == "pending"
    assert restarted.list_attempts(task["task_id"]) == []


def test_crash_after_commit_does_not_rerun_the_finished_step(store):
    first = TaskService(store)
    owner = new_owner(first)
    provider = FakeProvider()
    task = first.create_task(owner, scenes_input(["a", "b"]))
    crash_at(first, "after_commit")
    with pytest.raises(Crash):
        first.run_next(provider)
    restarted = TaskService(store)
    restarted.reconcile(startup=True)
    run_all(restarted, provider)
    assert [call[1] for call in provider.calls] == ["a", "b"], "step a ran once"
    final = restarted.get_task(owner, task["task_id"])
    assert final["state"] == "completed" and final["budget"]["used"] == 2


def test_second_takeover_in_one_run_pauses_with_recovery_exhausted(store):
    owner = new_owner(TaskService(store))
    service = TaskService(store)
    task = service.create_task(owner, outline_input())
    for _ in range(2):
        victim = TaskService(store)
        crash_at(victim, "after_dispatch")
        with pytest.raises(Crash):
            victim.run_next(FakeProvider())
        TaskService(store).reconcile(startup=True)
    after = TaskService(store).get_task(owner, task["task_id"])
    assert (after["state"], after["pause_reason"]) == ("paused", "recovery_exhausted")
    assert after["budget"]["used"] == 2
    provider = FakeProvider()
    resumed = service.act(owner, task["task_id"], str(uuid.uuid4()), after["revision"], "retry")
    assert resumed["state"] == "queued" and resumed["budget"]["used"] == 2, "Retry keeps the ledger"
    run_all(service, provider)
    assert service.get_task(owner, task["task_id"])["state"] == "completed"
    assert service.get_task(owner, task["task_id"])["budget"]["used"] == 3


def test_a_worker_that_lost_its_lease_cannot_write_a_late_result(store):
    service = TaskService(store, lease_ttl=0.05, heartbeat=False)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())

    class Slow(FakeProvider):
        def run(inner, step, route):
            time.sleep(0.2)  # the lease expires while the provider is thinking
            return super().run(step, route)

    slow = Slow()
    stale = threading.Thread(target=lambda: service.run_next(slow))
    stale.start()
    time.sleep(0.12)
    TaskService(store).reconcile()  # expired lease, no restart needed
    fast = FakeProvider()
    run_all(TaskService(store), fast)
    stale.join()
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "completed"
    results = [s["result_id"] for s in done["steps"]]
    assert len(results) == 1 and service.get_result(owner, task["task_id"], results[0])["payload"] == [{"title": "kết quả 1"}]
    assert len(fast.calls) == 1 and len(slow.calls) == 1


def test_cancel_stops_new_calls_and_discards_late_results(store):
    service = TaskService(store)
    owner = new_owner(service)
    task = service.create_task(owner, scenes_input(["a", "b"]))
    seen = {}

    class CancelsMidCall(FakeProvider):
        def run(inner, step, route):
            seen["task"] = service.act(owner, task["task_id"], str(uuid.uuid4()), service.get_task(owner, task["task_id"])["revision"], "cancel")
            return super().run(step, route)

    provider = CancelsMidCall()
    service.run_next(provider)
    cancelled = service.get_task(owner, task["task_id"])
    assert cancelled["state"] == "cancelled"
    assert [s["state"] for s in cancelled["steps"]] == ["cancelled", "cancelled"]
    assert cancelled["budget"]["used"] == 1, "the reserved call stays counted"
    assert service.run_next(provider) is False
    assert all(s["result_id"] is None for s in cancelled["steps"])


def test_pause_blocks_new_reservations_but_the_running_step_can_finish(store):
    service = TaskService(store)
    owner = new_owner(service)
    task = service.create_task(owner, scenes_input(["a", "b"]))

    class PausesMidCall(FakeProvider):
        def run(inner, step, route):
            service.act(owner, task["task_id"], str(uuid.uuid4()), service.get_task(owner, task["task_id"])["revision"], "pause")
            return super().run(step, route)

    provider = PausesMidCall()
    service.run_next(provider)
    paused = service.get_task(owner, task["task_id"])
    assert (paused["state"], paused["pause_reason"]) == ("paused", "user")
    assert [s["state"] for s in paused["steps"]] == ["completed", "pending"]
    assert service.run_next(provider) is False and len(provider.calls) == 1
    resumed = service.act(owner, task["task_id"], str(uuid.uuid4()), paused["revision"], "retry")
    assert resumed["state"] == "queued"
    run_all(service, provider)
    assert service.get_task(owner, task["task_id"])["state"] == "completed"


def test_pausing_while_the_last_step_runs_completes_the_task(store):
    service = TaskService(store)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())

    class PausesMidCall(FakeProvider):
        def run(inner, step, route):
            service.act(owner, task["task_id"], str(uuid.uuid4()), service.get_task(owner, task["task_id"])["revision"], "pause")
            return super().run(step, route)

    service.run_next(PausesMidCall())
    assert service.get_task(owner, task["task_id"])["state"] == "completed"


def test_stale_revision_and_wrong_transition_are_conflicts(service):
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())
    service.act(owner, task["task_id"], str(uuid.uuid4()), task["revision"], "pause")
    with pytest.raises(TransitionError) as stale:
        service.act(owner, task["task_id"], str(uuid.uuid4()), task["revision"], "cancel")
    assert stale.value.code == "task_conflict"
    current = service.get_task(owner, task["task_id"])
    with pytest.raises(TransitionError):
        service.act(owner, task["task_id"], str(uuid.uuid4()), current["revision"], "grant_calls", additional_calls=0)
    cancelled = service.act(owner, task["task_id"], str(uuid.uuid4()), current["revision"], "cancel")
    with pytest.raises(TransitionError):
        service.act(owner, task["task_id"], str(uuid.uuid4()), cancelled["revision"], "retry")


def test_action_request_id_is_idempotent(service):
    owner = new_owner(service)
    task = service.create_task(owner, scenes_input(["a"], cap=1))
    key = str(uuid.uuid4())
    first = service.act(owner, task["task_id"], key, task["revision"], "grant_calls", additional_calls=2)
    again = service.act(owner, task["task_id"], key, task["revision"], "grant_calls", additional_calls=2)
    assert again == first and again["budget"]["cap"] == 3
    with pytest.raises(TaskConflict):
        service.act(owner, task["task_id"], key, task["revision"], "grant_calls", additional_calls=5)


def test_receipt_applies_once_and_the_payload_can_be_cleaned(service):
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())
    run_all(service, FakeProvider())
    step = service.get_task(owner, task["task_id"])["steps"][0]
    path = (owner, task["task_id"], step["result_id"])
    assert service.receipt(*path, "applied", step["input_fingerprint"]) == {"disposition": "applied"}
    assert service.receipt(*path, "applied", step["input_fingerprint"]) == {"disposition": "applied"}
    with pytest.raises(TransitionError) as conflict:
        service.receipt(*path, "discarded", step["input_fingerprint"])
    assert conflict.value.code == "task_conflict"
    with pytest.raises(TransitionError) as removed:
        service.get_result(*path)
    assert removed.value.code == "result_payload_removed"
    assert service.get_task(owner, task["task_id"])["steps"][0]["result_id"] == step["result_id"]


def test_receipt_with_a_different_fingerprint_is_refused(service):
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())
    run_all(service, FakeProvider())
    step = service.get_task(owner, task["task_id"])["steps"][0]
    with pytest.raises(TransitionError) as caught:
        service.receipt(owner, task["task_id"], step["result_id"], "applied", "0" * 64)
    assert caught.value.code == "task_conflict"
    assert service.get_result(owner, task["task_id"], step["result_id"])["payload"]


def test_task_state_survives_a_restart_for_a_new_service_object(store):
    owner = new_owner(TaskService(store))
    created = TaskService(store).create_task(owner, outline_input())
    reopened = TaskService(TaskStore(store.path)).get_task(owner, created["task_id"])
    assert reopened == created


def test_migration_backs_up_the_old_file_and_failed_migration_opens_nothing(tmp_path):
    fresh = tmp_path / "fresh.sqlite3"
    assert TaskStore(fresh).schema_version() >= 1
    assert not list(tmp_path.glob("fresh.sqlite3.bak-*")), "a new file has nothing to protect"

    path = tmp_path / "old.sqlite3"
    db = sqlite3.connect(path)
    db.executescript("CREATE TABLE legacy (x); INSERT INTO legacy VALUES (1);")
    db.close()
    TaskStore(path)
    backups = list(tmp_path.glob("old.sqlite3.bak-v0-*"))
    assert len(backups) == 1
    copy = sqlite3.connect(backups[0])
    assert copy.execute("SELECT x FROM legacy").fetchone() == (1,)
    assert copy.execute("SELECT name FROM sqlite_master WHERE name='tasks'").fetchall() == []
    copy.close()
    TaskStore(path)
    assert len(list(tmp_path.glob("old.sqlite3.bak-*"))) == 1, "an up-to-date file is not copied again"

    broken = tmp_path / "broken.sqlite3"
    with pytest.raises(StoreMigrationError):
        TaskStore(broken, migrations=[("CREATE TABLE ok (a)",), ("THIS IS NOT SQL",)])
    check = sqlite3.connect(broken)
    assert check.execute("PRAGMA user_version").fetchone() == (0,)
    assert check.execute("SELECT name FROM sqlite_master WHERE name='ok'").fetchall() == []
    check.close()


def test_startup_reconcile_does_not_steal_the_live_lease_of_another_process(store, monkeypatch):
    first = TaskService(store)
    owner = new_owner(first)
    task = first.create_task(owner, outline_input())
    claimed = first._claim()
    assert claimed is not None
    with store.txn() as conn:  # the step belongs to another, still running, process
        conn.execute("UPDATE steps SET lease_pid = ?", (os.getpid() + 1,))
    monkeypatch.setattr(os, "kill", lambda pid, sig: None)  # that pid exists
    TaskService(store).reconcile(startup=True)
    assert first.get_task(owner, task["task_id"])["steps"][0]["state"] == "in_flight"

    def gone(pid, sig):
        raise ProcessLookupError

    monkeypatch.setattr(os, "kill", gone)
    TaskService(store).reconcile(startup=True)
    assert first.get_task(owner, task["task_id"])["steps"][0]["state"] == "pending"


def test_an_aborted_dispatch_does_not_refund_a_call_reconcile_already_marked_unknown(store):
    service = TaskService(store)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())
    step = service._claim()
    outcome, attempt_id = service._reserve(step, "initial", Route("fake", "primary"))
    assert outcome == "ok"
    TaskService(store).reconcile(startup=True)  # the lease is declared dead; the attempt becomes unknown
    assert service._dispatch(step, attempt_id) is False
    after = service.get_task(owner, task["task_id"])
    assert after["budget"]["used"] == 1
    assert [a["state"] for a in service.list_attempts(task["task_id"])] == ["unknown"]


def test_a_failing_routes_lookup_pauses_the_task_instead_of_looping(store):
    service = TaskService(store)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())

    class Broken(FakeProvider):
        def routes(self, step):
            raise RuntimeError("cấu hình nhà cung cấp hỏng")

    service.run_next(Broken())
    paused = service.get_task(owner, task["task_id"])
    assert (paused["state"], paused["pause_reason"], paused["budget"]["used"]) == ("paused", "configuration_error", 0)
    assert service.run_next(Broken()) is False


def test_a_non_numeric_list_cursor_is_a_structured_error(service):
    owner = new_owner(service)
    with pytest.raises(TransitionError) as caught:
        service.list_tasks(owner, cursor="khong-phai-so")
    assert caught.value.code == "invalid_request"


# ---- #67 remediation: an expired lease is lost at every boundary, even before reconcile runs ---------


class FakeClock:
    def __init__(self, now=1_000.0):
        self.now = now

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


def clocked(store, clock, ttl=60.0):
    return TaskService(store, lease_ttl=ttl, heartbeat=False, clock=clock)


def advance_at(service, clock, name, seconds=61.0):
    def hook(point):
        if point == name:
            clock.advance(seconds)
    service.fault_hook = hook


def test_a_result_returned_after_the_lease_expired_is_not_written_even_before_reconcile(store):
    clock = FakeClock()
    service = clocked(store, clock)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())
    advance_at(service, clock, "before_commit")  # the provider answers after the lease ran out
    service.run_next(FakeProvider())
    after = service.get_task(owner, task["task_id"])
    assert after["steps"][0]["state"] != "completed" and after["steps"][0]["result_id"] is None
    assert after["budget"]["used"] == 1, "the sent call stays counted"
    with store.read() as conn:
        assert conn.execute("SELECT count(*) FROM results").fetchone()[0] == 0


@pytest.mark.parametrize("point", ["before_reserve", "after_reserve"])
def test_an_expired_lease_never_sends(store, point):
    clock = FakeClock()
    service = clocked(store, clock)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())
    provider = FakeProvider()
    advance_at(service, clock, point)
    service.run_next(provider)
    assert provider.calls == []
    attempts = service.list_attempts(task["task_id"])
    assert all(a["state"] != "dispatched" and a["dispatched_at"] is None for a in attempts)
    assert service.get_task(owner, task["task_id"])["budget"]["used"] == 0, "a call never sent is given back"


def test_a_transient_failure_after_expiry_sends_no_retry_or_fallback(store):
    clock = FakeClock()
    service = clocked(store, clock)
    owner = new_owner(service)
    task = service.create_task(owner, outline_input())

    class FailsLate(FakeProvider):
        def run(inner, step, route):
            inner.calls.append(route.model)
            clock.advance(61.0)
            raise ExecutorError("transient", "provider_timeout")

    provider = FailsLate()
    service.run_next(provider)
    assert provider.calls == ["primary"]
    assert service.get_task(owner, task["task_id"])["budget"]["used"] == 1


def test_a_late_heartbeat_does_not_revive_an_expired_lease(store):
    clock = FakeClock()
    service = clocked(store, clock)
    owner = new_owner(service)
    service.create_task(owner, outline_input())
    step = service._claim()
    clock.advance(61.0)
    assert service._renew(step) is False
    with store.read() as conn:
        expires = conn.execute("SELECT lease_expires FROM steps WHERE step_id = ?", (step["step_id"],)).fetchone()[0]
    assert expires <= clock.now
    clock.advance(-50.0)  # still inside the lease: the heartbeat extends it
    assert service._renew(step) is True


def test_two_workers_racing_a_step_keep_the_winner_and_the_ledger(store):
    clock = FakeClock()
    first = clocked(store, clock)
    owner = new_owner(first)
    task = first.create_task(owner, outline_input(cap=3))
    winner = FakeProvider()

    def second_worker_takes_over(point):
        if point == "before_commit":
            first.fault_hook = None
            clock.advance(61.0)
            second = clocked(store, clock)
            second.reconcile()
            run_all(second, winner)

    first.fault_hook = second_worker_takes_over
    loser = FakeProvider()
    first.run_next(loser)
    done = first.get_task(owner, task["task_id"])
    assert done["state"] == "completed"
    result = first.get_result(owner, task["task_id"], done["steps"][0]["result_id"])
    assert result["payload"] == [{"title": "kết quả 1"}] and len(winner.calls) == 1 and len(loser.calls) == 1
    assert done["budget"] == {"estimated": 1, "cap": 3, "used": 2, "max_cap": 100}
    assert [a["kind"] for a in first.list_attempts(task["task_id"])] == ["initial", "recovery"]
    with store.read() as conn:
        assert conn.execute("SELECT count(*) FROM results").fetchone()[0] == 1


# ---------------------------------------------------------------- W6 (R5): one TaskService per store, however many requests arrive first

def slow_migration(monkeypatch, seconds=0.1):
    """A new store file migrates slowly (slow disk): the window in which a second request could start migrating it too is widened.
    Returns the list of migrations that actually started."""
    started, guard, original = [], threading.Lock(), TaskStore._migrate

    def slow(self):
        with guard:
            started.append(str(self.path))
        time.sleep(seconds)
        return original(self)

    monkeypatch.setattr(TaskStore, "_migrate", slow)
    return started


@pytest.fixture
def counted_services(tmp_path, monkeypatch):
    """The route module's service cache over a real store file, with every construction and startup reconcile counted.
    The window between 'no service yet' and 'service cached' is widened so a missing lock shows every time."""
    from lessonai.api.routes import self_study as routes
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "config"))
    monkeypatch.setattr(routes, "_services", {})
    counts = {"init": 0, "startup_reconcile": 0}
    counting = threading.Lock()

    class Counted(TaskService):
        def __init__(self, store, *args, **kwargs):
            with counting:
                counts["init"] += 1
            time.sleep(0.05)
            super().__init__(store, *args, **kwargs)

        def reconcile(self, startup=False):
            if startup:
                with counting:
                    counts["startup_reconcile"] += 1
                time.sleep(0.05)
            return super().reconcile(startup=startup)

    monkeypatch.setattr(routes, "TaskService", Counted)
    slow_migration(monkeypatch)  # no store is created beforehand: the first requests also race to create it
    return routes, counts


def test_many_first_requests_at_once_share_one_service_and_reconcile_once(counted_services):
    routes, counts = counted_services
    barrier = threading.Barrier(12)

    def first_request():
        barrier.wait()
        return routes.get_service()

    with ThreadPoolExecutor(max_workers=12) as pool:
        services = [future.result() for future in [pool.submit(first_request) for _ in range(12)]]
    assert len({id(service) for service in services}) == 1
    assert counts == {"init": 1, "startup_reconcile": 1}
    assert routes.get_service() is services[0] and counts == {"init": 1, "startup_reconcile": 1}  # later requests only reuse it


def test_a_second_store_path_gets_its_own_service_and_its_own_single_reconcile(counted_services, tmp_path, monkeypatch):
    routes, counts = counted_services
    first = routes.get_service()
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "another-config"))
    barrier = threading.Barrier(6)

    def request():
        barrier.wait()
        return routes.get_service()

    with ThreadPoolExecutor(max_workers=6) as pool:
        others = [future.result() for future in [pool.submit(request) for _ in range(6)]]
    assert len({id(service) for service in others}) == 1 and others[0] is not first
    assert counts == {"init": 2, "startup_reconcile": 2}


def test_a_failed_startup_reconcile_caches_no_service_so_the_next_request_tries_again(counted_services, monkeypatch):
    routes, counts = counted_services
    real = routes.TaskService.reconcile
    outcomes = iter([RuntimeError("store busy"), None])

    def flaky(self, startup=False):
        failure = next(outcomes)
        if failure:
            raise failure
        return real(self, startup=startup)

    monkeypatch.setattr(routes.TaskService, "reconcile", flaky)
    with pytest.raises(RuntimeError, match="store busy"):
        routes.get_service()
    assert routes._services == {}, "a service that never reconciled must not be cached"
    assert routes.get_service() is routes.get_service()


# ---------------------------------------------------------------- S2.1: the shared store is created once, however many first requests arrive

@pytest.fixture
def fresh_config(tmp_path, monkeypatch):
    """A configuration directory that has never seen the app: no store file, no cached store."""
    from lessonai.core import recovery
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "never-used-config"))
    monkeypatch.setattr(recovery, "_stores", {})
    return recovery


def test_concurrent_first_callers_of_get_store_migrate_a_new_store_once_and_share_it(fresh_config, tmp_path, monkeypatch):
    tmp_config = tmp_path / "never-used-config"
    from lessonai.core.task_store import MIGRATIONS
    started = slow_migration(monkeypatch)
    barrier = threading.Barrier(12)

    def first_caller():
        barrier.wait()
        return fresh_config.get_store()

    with ThreadPoolExecutor(max_workers=12) as pool:
        stores = [future.result() for future in [pool.submit(first_caller) for _ in range(12)]]  # a migration error would surface here
    assert len({id(store) for store in stores}) == 1
    assert len(started) == 1, "the new store file is migrated by exactly one caller"
    assert stores[0].schema_version() == len(MIGRATIONS)
    assert stores[0].path == (tmp_config / "self_study.sqlite3").resolve(), "the store file lives in the configuration directory"
    assert not [path for path in stores[0].path.parent.iterdir() if ".bak-" in path.name], "a first migration makes no backup (nothing to back up)"
    assert fresh_config.get_store() is stores[0] and len(started) == 1


def test_first_requests_over_http_on_a_new_config_dir_all_succeed_and_migrate_once(fresh_config, monkeypatch):
    from fastapi.testclient import TestClient
    from lessonai.main import create_app
    started = slow_migration(monkeypatch)
    app = create_app()
    barrier = threading.Barrier(8)

    def first_request():
        client = TestClient(app)
        assert client.post("/api/v1/session").status_code == 200
        barrier.wait()  # every browser reaches the self-study API for the first time together
        return client.post("/api/v1/self-study/recovery", json={"action": "enroll"}).status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        codes = [future.result() for future in [pool.submit(first_request) for _ in range(8)]]
    assert codes == [200] * 8
    assert len(started) == 1


def test_a_store_that_failed_to_open_is_not_cached_and_the_next_caller_tries_again(fresh_config, monkeypatch):
    real = TaskStore._migrate
    failures = iter([StoreMigrationError("kho đang bận"), None])

    def flaky(self):
        failure = next(failures)
        if failure:
            raise failure
        return real(self)

    monkeypatch.setattr(TaskStore, "_migrate", flaky)
    with pytest.raises(StoreMigrationError):
        fresh_config.get_store()
    assert fresh_config._stores == {}, "a store that never opened must not be cached"
    store = fresh_config.get_store()
    assert fresh_config.get_store() is store and store.schema_version() >= 1


def test_two_config_dirs_get_two_stores_even_when_asked_at_once(fresh_config, tmp_path, monkeypatch):
    started = slow_migration(monkeypatch)
    # the directory is process-wide state (an environment variable), so each directory is asked for in turn, concurrently within itself
    stores = []
    for name in ("dir-a", "dir-b"):
        monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / name))
        barrier = threading.Barrier(6)
        with ThreadPoolExecutor(max_workers=6) as pool:
            stores.append({id(future.result()) for future in [pool.submit(lambda: (barrier.wait(), fresh_config.get_store())[1]) for _ in range(6)]})
    assert [len(group) for group in stores] == [1, 1] and stores[0] != stores[1]
    assert len(started) == 2
