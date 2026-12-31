"""`JobRunner`: mỗi lượt Cổng toán là một tiến trình riêng, có hạn, giết được (AGENTS §7 "Safe math execution", ADR 0008).

Đây là test đặc trưng của hành vi hiện tại (`spawn`), viết trước khi thêm cách khởi động khác (#99). Worker giả nằm ở `job_entries.py`.
"""
import multiprocessing as mp
import os
import signal
import subprocess
import sys
import textwrap
import threading
import time

import pytest

import job_entries
from lessonai.services import jobs
from lessonai.services.jobs import JobError, JobRunner
from process_groups import kill_group

DERIVATIVE = {"function": "x^2", "label": "2*x", "variable": "x", "parameters": []}

needs_forkserver = pytest.mark.skipif(
    "forkserver" not in mp.get_all_start_methods(),
    reason="Nền tảng này không có forkserver (Windows); phần dự phòng spawn được test riêng, không cần nó")


linux_only = pytest.mark.skipif(
    not sys.platform.startswith("linux"),
    reason="`_entry` đặt trần RLIMIT_AS/RLIMIT_CPU chỉ trên Linux (macOS từ chối RLIMIT_AS, Windows không có `resource`); chạy ở CI Ubuntu, #99 AC8")


@pytest.fixture(scope="module", autouse=True)
def forkserver_is_running():
    """Lượt forkserver đầu tiên còn dựng cả server và nạp sẵn SymPy (≈ 0,4 s ở đây, lâu hơn trên máy CI chậm). Các test có hạn ngắn kiểm hạn, không kiểm lần khởi động đó,
    nên nó diễn ra một lần, ở đây. Test khởi động nguội (thoát khi lượt đang dựng server) chạy trong tiến trình riêng nên không bị ảnh hưởng."""
    if "forkserver" in mp.get_all_start_methods():
        JobRunner(start="forkserver").run("math.derivative", DERIVATIVE)


class StalledServer:
    """A forkserver that takes a start request and does not answer until `release()`: the start sits in its helper thread, as it does when the real server is stopped.
    `requests` counts how many starts ever reached it."""

    def __init__(self, monkeypatch):
        from multiprocessing import forkserver

        self._real = forkserver.connect_to_new_process
        self._answer = threading.Event()
        self.requests = 0
        self.fails_with = None  # set: the start ends in this error once released, as when the server went away while it waited
        monkeypatch.setattr(forkserver, "connect_to_new_process", self._connect)

    def _connect(self, fds):
        self.requests += 1
        self._answer.wait(30)
        if self.fails_with is not None:
            raise self.fails_with
        return self._real(fds)

    def release(self):
        self._answer.set()


def settled(threads, seconds=8.0):
    """The starts that were in flight have come and gone: no helper thread is left beyond the `threads` there were."""
    end = time.monotonic() + seconds
    while threading.active_count() > threads and time.monotonic() < end:
        time.sleep(0.05)
    return threading.active_count() <= threads


def descriptors():
    return len(os.listdir("/dev/fd"))  # includes the one listing it, the same each time


@pytest.fixture
def stalled_server(monkeypatch):
    threads = threading.active_count()
    server = StalledServer(monkeypatch)
    yield server
    server.release()  # whatever the test did, no start stays blocked past it
    settled(threads)


@pytest.fixture(params=["spawn", pytest.param("forkserver", marks=needs_forkserver), pytest.param("forkserver-while-unanswered", marks=needs_forkserver)])
def start(request, monkeypatch):
    """Mọi hành vi dưới đây phải đúng với cả ba cách khởi động worker. Biến thể thứ ba chạy chúng khi một lượt khởi động đã bỏ cuộc mà server chưa trả lời
    (cổng mở): lúc đó `math.*` cũng spawn, nên mọi điều dưới đây vẫn phải đúng."""
    if request.param != "forkserver-while-unanswered":
        return request.param
    threads = threading.active_count()
    server = StalledServer(monkeypatch)
    request.addfinalizer(lambda: (server.release(), settled(threads)))
    with pytest.raises(JobError) as late:
        JobRunner(start="forkserver").run("math.x", {}, timeout=0.2)  # the server never answers: this job gives up and the gate opens
    assert late.value.code == "job_timeout"
    return "forkserver"


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def gone_within(pid, seconds=3.0):
    """Tiến trình đã mất (đã được dọn) trong thời gian cho phép; zombie chưa được dọn vẫn tính là còn."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if not alive(pid):
            return True
        time.sleep(0.02)
    return not alive(pid)


def noted(path):
    """Mỗi dòng là một lần worker giả bắt đầu chạy (pid của nó)."""
    return open(path, encoding="utf-8").read().split() if os.path.exists(path) else []


def use(monkeypatch, entry):
    """Thay thân worker; `JobRunner.run` đọc `jobs._entry` lúc gọi nên mọi lượt sau đây chạy `entry`."""
    monkeypatch.setattr(jobs, "_entry", entry)


def test_a_math_job_returns_the_workers_verdict(start):
    runner = JobRunner(start=start)
    assert runner.run("math.derivative", DERIVATIVE)["status"] == "verified"
    assert runner.run("math.derivative", {**DERIVATIVE, "label": "3*x"})["status"] == "failed"


def test_worker_errors_keep_their_codes(start):
    runner = JobRunner(start=start)
    with pytest.raises(JobError) as unreadable:
        runner.run("math.derivative", {**DERIVATIVE, "label": "2**("})
    assert unreadable.value.code == "expression_invalid"
    with pytest.raises(JobError) as unknown_math:
        runner.run("math.nope", {})
    assert unknown_math.value.code == "expression_unsupported"
    with pytest.raises(JobError) as unsupported:
        runner.run("foo.bar", {})
    assert unsupported.value.code == "job_unsupported"


def test_every_job_gets_its_own_fresh_process(monkeypatch, start):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start=start)
    first = runner.run("math.x", {})
    second = runner.run("math.x", {})
    assert first["pid"] != second["pid"]
    assert os.getpid() not in (first["pid"], second["pid"])
    assert (first["state"], second["state"]) == (1, 1)  # what the first job left behind is not there for the second


def test_a_job_that_hangs_is_stopped_at_its_deadline(monkeypatch, tmp_path, start):
    use(monkeypatch, job_entries.hang)
    note = str(tmp_path / "runs")
    started = time.monotonic()
    with pytest.raises(JobError) as late:
        JobRunner(start=start).run("math.x", {"note": note}, timeout=1)
    elapsed = time.monotonic() - started
    assert late.value.code == "job_timeout"
    assert 0.95 <= elapsed < 1.8  # the deadline, not earlier and not much later (a doubled deadline is 2 s)
    (pid,) = [int(line) for line in noted(note)]
    assert gone_within(pid)  # the child is killed, not left spinning


def test_a_job_that_ignores_sigterm_is_still_killed_at_its_deadline(monkeypatch, tmp_path, start):
    use(monkeypatch, job_entries.stubborn)
    note = str(tmp_path / "runs")
    started = time.monotonic()
    with pytest.raises(JobError) as late:
        JobRunner(start=start).run("math.x", {"note": note}, timeout=1)
    assert late.value.code == "job_timeout"
    assert time.monotonic() - started < 3.0  # terminate is ignored, so the kill follows: a second or two more, never a hang
    (pid,) = [int(line) for line in noted(note)]
    assert gone_within(pid)


def test_a_worker_that_dies_is_reported_as_crashed(monkeypatch, tmp_path, start):
    use(monkeypatch, job_entries.crash)
    with pytest.raises(JobError) as died:
        JobRunner(start=start).run("math.x", {"note": str(tmp_path / "runs")}, timeout=5)
    assert died.value.code == "job_crashed"


@pytest.mark.parametrize("entry, code", [(job_entries.hang, "job_timeout"), (job_entries.crash, "job_crashed")])
def test_a_timed_out_or_crashed_job_is_started_exactly_once(monkeypatch, tmp_path, entry, code, start):
    use(monkeypatch, entry)
    note = str(tmp_path / "runs")
    with pytest.raises(JobError) as failed:
        JobRunner(start=start).run("math.x", {"note": note}, timeout=1)
    assert failed.value.code == code
    time.sleep(1.0)  # a second attempt, if there were one, would have started by now
    assert len(noted(note)) == 1


def test_a_full_queue_refuses_at_once(monkeypatch, start):
    use(monkeypatch, job_entries.sleep)
    runner = JobRunner(concurrency=1, capacity=1, start=start)
    busy = threading.Thread(target=runner.run, args=("math.x", {"seconds": 1.5}))
    busy.start()
    time.sleep(0.3)
    started = time.monotonic()
    with pytest.raises(JobError) as refused:
        runner.run("math.x", {"seconds": 0})
    assert refused.value.code == "job_busy"
    assert time.monotonic() - started < 0.3
    busy.join()


def test_two_jobs_run_at_once_and_a_third_waits_for_a_slot_then_is_refused(monkeypatch, start):
    use(monkeypatch, job_entries.sleep)
    runner = JobRunner(concurrency=2, capacity=10, start=start)
    outcomes = []

    def go():
        try:
            outcomes.append(runner.run("math.x", {"seconds": 1.5}, wait_timeout=0.3))
        except JobError as error:
            outcomes.append(error.code)

    threads = [threading.Thread(target=go) for _ in range(3)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(map(str, outcomes)) == sorted(["job_busy", str({"slept": 1.5}), str({"slept": 1.5})])


def test_a_closed_runner_refuses_new_jobs(start):
    runner = JobRunner(start=start)
    runner.close()
    with pytest.raises(JobError) as refused:
        runner.run("math.derivative", DERIVATIVE)
    assert refused.value.code == "job_unavailable"


def test_a_worker_sees_the_environment_of_the_moment_it_starts(monkeypatch, start):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start=start)
    runner.run("ingest.document", {})  # a first job has already run
    monkeypatch.setenv("JOBS_TEST_VALUE", "set-after-the-first-job")
    assert runner.run("ingest.document", {"env": "JOBS_TEST_VALUE"})["env"] == "set-after-the-first-job"


# ---- #99: một server `forkserver` đã nạp sẵn SymPy, chỉ cho tác vụ `math.*` ----


@needs_forkserver
def test_with_the_forkserver_a_math_job_starts_with_sympy_already_loaded(monkeypatch):
    use(monkeypatch, job_entries.report)
    assert JobRunner(start="spawn").run("math.x", {})["sympy_loaded"] is False  # a fresh interpreter pays for the import itself
    assert JobRunner(start="forkserver").run("math.x", {})["sympy_loaded"] is True


@needs_forkserver
def test_with_the_forkserver_other_jobs_still_spawn_and_see_the_current_environment(monkeypatch):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    assert runner.run("math.x", {})["sympy_loaded"] is True  # the server is now running, with the environment it started in
    monkeypatch.setenv("JOBS_TEST_VALUE", "set-after-the-server-started")
    ingest = runner.run("ingest.document", {"env": "JOBS_TEST_VALUE"})
    assert ingest["env"] == "set-after-the-server-started"  # a forked worker would have the server's old environment
    assert ingest["sympy_loaded"] is False


# ---- LESSONAI_JOB_START: mặc định spawn, bật forkserver bằng biến môi trường (quyết định của chủ dự án, #99) ----


def sympy_loaded_in_a_math_job(monkeypatch, runner):
    use(monkeypatch, job_entries.report)
    return runner.run("math.x", {})["sympy_loaded"]


@pytest.mark.parametrize("value", [None, "", "spawn", " SPAWN "])
def test_jobs_spawn_by_default_and_when_asked_to(monkeypatch, caplog, value):
    monkeypatch.delenv("LESSONAI_JOB_START", raising=False)
    if value is not None:
        monkeypatch.setenv("LESSONAI_JOB_START", value)
    assert sympy_loaded_in_a_math_job(monkeypatch, JobRunner()) is False
    assert not caplog.records  # a choice that was made on purpose or not at all is not worth a warning


@needs_forkserver
@pytest.mark.parametrize("value", ["forkserver", " ForkServer "])
def test_the_environment_variable_turns_the_forkserver_on(monkeypatch, value):
    monkeypatch.setenv("LESSONAI_JOB_START", value)
    assert sympy_loaded_in_a_math_job(monkeypatch, JobRunner()) is True


@needs_forkserver
def test_the_argument_beats_the_environment_variable(monkeypatch):
    monkeypatch.setenv("LESSONAI_JOB_START", "forkserver")
    assert sympy_loaded_in_a_math_job(monkeypatch, JobRunner(start="spawn")) is False


@pytest.mark.parametrize("value", ["auto", "fork", "true", "1"])
def test_an_unknown_value_means_spawn_and_is_logged(monkeypatch, caplog, value):
    monkeypatch.setenv("LESSONAI_JOB_START", value)
    with caplog.at_level("WARNING", logger="lessonai.services.jobs"):
        runner = JobRunner()
    assert sympy_loaded_in_a_math_job(monkeypatch, runner) is False
    assert any("LESSONAI_JOB_START" in record.getMessage() and value in record.getMessage() for record in caplog.records)


@pytest.mark.parametrize("value, sympy_loaded", [(None, False), pytest.param("forkserver", True, marks=needs_forkserver)])
def test_the_shared_runner_the_routes_use_follows_the_environment_variable(monkeypatch, value, sympy_loaded):
    monkeypatch.delenv("LESSONAI_JOB_START", raising=False)
    if value is not None:
        monkeypatch.setenv("LESSONAI_JOB_START", value)
    monkeypatch.setattr(jobs, "_runner", None)  # the next get_runner() builds one, as the first request of a fresh server does
    use(monkeypatch, job_entries.report)
    assert jobs.get_runner().run("math.x", {})["sympy_loaded"] is sympy_loaded


# ---- dự phòng spawn: chỉ khi forkserver không được hỗ trợ hoặc không khởi tạo được ----


def test_where_the_platform_has_no_forkserver_jobs_spawn_and_it_is_logged(monkeypatch, caplog):
    monkeypatch.setattr(mp, "get_all_start_methods", lambda: ["spawn"])  # what Windows offers
    with caplog.at_level("WARNING", logger="lessonai.services.jobs"):
        runner = JobRunner(start="forkserver")
    assert sympy_loaded_in_a_math_job(monkeypatch, runner) is False
    assert any("forkserver" in record.getMessage() for record in caplog.records)


@needs_forkserver
def test_when_the_forkserver_cannot_start_a_job_that_job_and_later_ones_spawn_and_it_is_logged(monkeypatch, tmp_path, caplog):
    from multiprocessing import forkserver

    real = forkserver.connect_to_new_process

    def unavailable(fds):
        raise OSError("forkserver unavailable")

    monkeypatch.setattr(forkserver, "connect_to_new_process", unavailable)
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    note = str(tmp_path / "runs")
    with caplog.at_level("WARNING", logger="lessonai.services.jobs"):
        first = runner.run("math.x", {"note": note})
    assert first["sympy_loaded"] is False  # served by spawn
    assert len(noted(note)) == 1  # and run once: the attempt that could not start did not run it
    assert any("forkserver" in record.getMessage() for record in caplog.records)
    monkeypatch.setattr(forkserver, "connect_to_new_process", real)  # the server would work again, but this runner has given up on it
    assert runner.run("math.x", {})["sympy_loaded"] is False


# ---- giới hạn tài nguyên (AGENTS §7): chỉ Linux đặt; kết quả thật chờ CI Ubuntu ----


@linux_only
def test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings(monkeypatch, start):
    use(monkeypatch, job_entries.limits)
    ceiling = 1536 * 1024 * 1024  # 1536 MiB of address space, 20 s of CPU: the numbers `_entry` has always set
    assert JobRunner(start=start).run("math.x", {}) == {"as": (ceiling, ceiling), "cpu": (20, 20)}


# ---- phục hồi và hạn khi khởi động ----


@needs_forkserver
def test_after_the_forkserver_was_killed_the_next_job_still_gets_the_right_verdict(monkeypatch):
    original = jobs._entry
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    server = runner.run("math.x", {})["ppid"]  # a forked worker's parent is the server
    assert server != os.getpid()
    os.kill(server, signal.SIGKILL)
    time.sleep(0.2)  # dead but not yet reaped: the next start notices that on its own
    monkeypatch.setattr(jobs, "_entry", original)
    assert runner.run("math.derivative", DERIVATIVE)["status"] == "verified"  # a new server, or spawn: either way the same answer
    assert runner.run("math.derivative", {**DERIVATIVE, "label": "3*x"})["status"] == "failed"


@needs_forkserver
def test_a_forkserver_that_is_slow_to_answer_cannot_hold_a_job_past_its_deadline_and_is_not_given_up_on(monkeypatch, caplog):
    from multiprocessing import forkserver

    real = forkserver.connect_to_new_process
    still_open = []

    def slow(fds):
        time.sleep(1.5)
        for fd in fds:  # the job has given up by now; the pipe it handed to the start must still be there to be sent to the server
            try:
                os.fstat(fd)
                still_open.append(True)
            except OSError:
                still_open.append(False)
        return real(fds)

    monkeypatch.setattr(forkserver, "connect_to_new_process", slow)
    use(monkeypatch, job_entries.hang)  # a worker that appears after the job gave up must not be left spinning
    runner = JobRunner(start="forkserver")
    threads = threading.active_count()
    started = time.monotonic()
    with caplog.at_level("WARNING", logger="lessonai.services.jobs"):
        with pytest.raises(JobError) as late:
            runner.run("math.x", {}, timeout=0.5)
    assert late.value.code == "job_timeout"
    assert time.monotonic() - started < 1.0
    assert not caplog.records  # slow is not broken: the runner does not stop using the server for it
    monkeypatch.setattr(forkserver, "connect_to_new_process", real)
    use(monkeypatch, job_entries.report)
    end = time.monotonic() + 8
    while threading.active_count() > threads and time.monotonic() < end:  # the late start has now come and gone: the helper is finished
        time.sleep(0.05)
    assert threading.active_count() == threads
    assert mp.active_children() == []  # and the worker it started is stopped and closed, not spinning
    assert still_open and all(still_open)  # a descriptor closed under the starting thread could be reused by anything else, and then sent to the server
    # While that start was unanswered, math jobs spawned (see "an unanswered start" below). It was answered, so the server is used again: slow is not broken.
    assert runner.run("math.x", {})["sympy_loaded"] is True  # forked from the server, not spawned


# ---- một lượt khởi động đã bỏ cuộc mà server chưa trả lời: lượt `math.*` mới dùng spawn, không chờ server thêm (#99, theo dõi sau bản bàn giao) ----


@needs_forkserver
def test_while_a_start_the_job_gave_up_on_is_unanswered_math_jobs_spawn_and_nothing_runs_twice(monkeypatch, tmp_path, stalled_server):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    gave_up, follow_up = str(tmp_path / "gave-up"), str(tmp_path / "follow-up")
    with pytest.raises(JobError) as late:
        runner.run("math.x", {"note": gave_up}, timeout=0.3)
    assert late.value.code == "job_timeout"
    answer = runner.run("math.x", {"note": follow_up}, timeout=3)  # the server is still silent: asking it again would use up all 3 s
    assert answer["sympy_loaded"] is False  # a fresh interpreter, not a fork of the server
    assert len(noted(follow_up)) == 1
    assert noted(gave_up) == []  # the job that timed out was not run again, by spawn or by anything else
    assert stalled_server.requests == 1  # the server was asked once: for the job that gave up


@needs_forkserver
def test_a_silent_server_leaves_one_start_behind_however_many_math_jobs_follow(monkeypatch, stalled_server):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    threads = threading.active_count()
    with pytest.raises(JobError):
        runner.run("math.x", {}, timeout=0.3)
    held = descriptors()  # what the one start in flight holds
    for _ in range(10):
        assert runner.run("math.x", {}, timeout=3)["sympy_loaded"] is False
    assert threading.active_count() == threads + 1  # the one start in flight, not one more per job
    assert descriptors() <= held  # and it holds no more than it did
    assert stalled_server.requests == 1


@needs_forkserver
def test_many_math_jobs_at_once_against_a_silent_server_cost_one_start_and_all_end_in_a_structured_result(monkeypatch, stalled_server):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    threads, before = threading.active_count(), descriptors()
    outcomes = []

    def job(timeout):
        try:
            outcomes.append(runner.run("math.x", {}, timeout=timeout)["sympy_loaded"])
        except JobError as error:
            outcomes.append(error.code)
        except BaseException as error:  # a raw OSError (no descriptors left) or anything else is not a result the caller can read
            outcomes.append(type(error).__name__)

    first = threading.Thread(target=job, args=(0.3,))  # asks the silent server, and gives up on it
    first.start()
    end = time.monotonic() + 5
    while stalled_server.requests < 1 and time.monotonic() < end:
        time.sleep(0.01)
    crowd = [threading.Thread(target=job, args=(5,)) for _ in range(11)]  # arrive while that start is in flight
    for thread in crowd:
        thread.start()
    for thread in [first, *crowd]:
        thread.join(30)
    assert len(outcomes) == 12
    assert set(outcomes) <= {False, "job_timeout", "job_busy"}  # a verdict from a spawned worker, or a refusal the caller can read; never a crash
    assert False in outcomes  # the silent server did not take every job with it
    assert outcomes.count("job_timeout") == 1  # only the job that asked the server gave up on it
    assert stalled_server.requests == 1
    assert threading.active_count() == threads + 1
    assert descriptors() - before <= 2  # the two ends of the one pipe the start in flight keeps


@needs_forkserver
def test_the_gate_belongs_to_the_server_not_to_one_runner(monkeypatch, stalled_server):
    use(monkeypatch, job_entries.report)
    with pytest.raises(JobError):
        JobRunner(start="forkserver").run("math.x", {}, timeout=0.3)
    assert JobRunner(start="forkserver").run("math.x", {}, timeout=3)["sympy_loaded"] is False  # another runner shares the same silent server
    assert stalled_server.requests == 1


@needs_forkserver
def test_when_the_server_answers_the_start_it_was_given_up_on_is_cleaned_up_and_math_jobs_fork_from_it_again(monkeypatch, stalled_server):
    use(monkeypatch, job_entries.hang)  # the worker of the job that gives up: if it turns up late it must not be left spinning
    runner = JobRunner(start="forkserver")
    threads = threading.active_count()
    with pytest.raises(JobError):
        runner.run("math.x", {}, timeout=0.3)
    use(monkeypatch, job_entries.report)
    assert runner.run("math.x", {}, timeout=3)["sympy_loaded"] is False  # gate open
    stalled_server.release()
    assert settled(threads)
    assert mp.active_children() == []  # the late worker is stopped and closed
    assert runner.run("math.x", {})["sympy_loaded"] is True  # gate closed: forked from the server again


@needs_forkserver
def test_a_start_that_fails_after_the_job_gave_up_closes_the_gate_too(monkeypatch, stalled_server):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    threads = threading.active_count()
    stalled_server.fails_with = ConnectionResetError("the server went away")  # the start the job gives up on will end in an error, not in a worker
    with pytest.raises(JobError):
        runner.run("math.x", {}, timeout=0.3)
    assert runner.run("math.x", {}, timeout=3)["sympy_loaded"] is False  # gate open
    stalled_server.release()
    assert settled(threads)
    stalled_server.fails_with = None  # the server is back
    assert runner.run("math.x", {})["sympy_loaded"] is True  # an answer of any kind closes the gate: forked from the server again


@needs_forkserver
def test_while_a_start_is_unanswered_other_jobs_spawn_with_the_environment_of_the_moment(monkeypatch, stalled_server):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    with pytest.raises(JobError):
        runner.run("math.x", {}, timeout=0.3)
    monkeypatch.setenv("JOBS_TEST_VALUE", "set-while-the-server-is-silent")
    ingest = runner.run("ingest.document", {"env": "JOBS_TEST_VALUE"}, timeout=3)
    assert ingest["env"] == "set-while-the-server-is-silent"
    assert ingest["sympy_loaded"] is False


@needs_forkserver
def test_the_gate_is_warned_about_once_per_opening_and_noted_once_when_it_closes(monkeypatch, caplog, stalled_server):
    use(monkeypatch, job_entries.report)
    runner = JobRunner(start="forkserver")
    threads = threading.active_count()
    with caplog.at_level("INFO", logger="lessonai.services.jobs"):
        with pytest.raises(JobError):
            runner.run("math.x", {}, timeout=0.3)
        assert not caplog.records  # the job's own timeout is its report; nobody has been moved to spawn yet
        for _ in range(3):
            runner.run("math.x", {}, timeout=3)
        warnings = [record for record in caplog.records if record.levelname == "WARNING"]
        assert len(warnings) == 1 and "forkserver" in warnings[0].getMessage()  # once for the opening, not once per job
        stalled_server.release()
        assert settled(threads)
        notes = [record for record in caplog.records if record.levelname == "INFO"]
        assert len(notes) == 1 and "forkserver" in notes[0].getMessage()  # and one line when it answered
        assert runner.run("math.x", {})["sympy_loaded"] is True
        assert len(caplog.records) == 2  # using the server again says nothing more
        again = StalledServer(monkeypatch)  # a second silence is a second opening
        with pytest.raises(JobError):
            runner.run("math.x", {}, timeout=0.3)
        runner.run("math.x", {}, timeout=3)
        runner.run("math.x", {}, timeout=3)
        assert len([record for record in caplog.records if record.levelname == "WARNING"]) == 2
        again.release()
        assert settled(threads)


@needs_forkserver
def test_in_spawn_mode_nothing_consults_the_gate_and_nothing_is_logged(monkeypatch, caplog, stalled_server):
    monkeypatch.delenv("LESSONAI_JOB_START", raising=False)
    use(monkeypatch, job_entries.report)
    with pytest.raises(JobError):
        JobRunner(start="forkserver").run("math.x", {}, timeout=0.3)  # another runner opened the gate
    threads = threading.active_count()
    with caplog.at_level("INFO", logger="lessonai.services.jobs"):
        for runner in (JobRunner(start="spawn"), JobRunner()):
            assert runner.run("math.x", {}, timeout=3)["sympy_loaded"] is False
    assert not caplog.records
    assert threading.active_count() == threads  # no helper thread, no start
    assert stalled_server.requests == 1  # only the forkserver runner's job ever reached the server


LEAVES_WHILE_A_START_IS_IN_FLIGHT = textwrap.dedent("""
    import sys, time
    from multiprocessing import forkserver
    from lessonai.services.jobs import JobError, JobRunner

    real = forkserver.connect_to_new_process

    def late(fds):
        reply = real(fds)  # the server has the request and will fork a worker that waits for its data ...
        time.sleep(0.3)  # ... which the starting thread writes only after this
        return reply

    forkserver.connect_to_new_process = late
    try:
        JobRunner(start="forkserver").run("math.derivative", {"function": "x^2", "label": "2*x", "variable": "x", "parameters": []}, timeout=0.2)
    except JobError as error:
        sys.exit(0 if error.code == "job_timeout" else 3)
    sys.exit(4)
""")


@needs_forkserver
def test_clearing_away_a_group_whose_only_member_has_already_exited_is_not_an_error():
    """The cleanup after a green assertion must not turn the test red: until its parent collects it, an exited process still counts as the group's member, and macOS then answers EPERM."""
    process = subprocess.Popen([sys.executable, "-c", "pass"], start_new_session=True)
    os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOWAIT)  # it has exited and nobody has collected it
    try:
        kill_group(process)
    finally:
        process.wait()
    kill_group(process)  # collected: the group is gone


@needs_forkserver
def test_the_interpreter_can_still_exit_when_it_leaves_while_a_start_the_job_gave_up_on_is_in_flight():
    """The job gave up at its deadline but the start goes on in its helper thread. If the interpreter leaves now, that thread stops half-way:
    the server's worker waits for data nobody writes and holds multiprocessing's resource tracker open, so finalization never ends.
    Leaving has to let the starts in flight finish, for a bounded time."""
    process = subprocess.Popen([sys.executable, "-c", LEAVES_WHILE_A_START_IS_IN_FLIGHT], env={**os.environ, "PYTHONPATH": os.pathsep.join(p for p in sys.path if p)},
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        assert process.wait(timeout=15) == 0
    except subprocess.TimeoutExpired:
        pytest.fail("the interpreter never exited: it is waiting on a worker that is waiting on it")
    finally:
        kill_group(process)  # nothing of this may outlive the test, whatever happened


LEAVES_WHILE_THE_SERVER_NEVER_ANSWERS = textwrap.dedent("""
    import sys, time
    from multiprocessing import forkserver
    from lessonai.services.jobs import JobError, JobRunner

    forkserver.connect_to_new_process = lambda fds: time.sleep(60)  # a server that takes the request and never answers

    try:
        JobRunner(start="forkserver").run("math.derivative", {"function": "x^2", "label": "2*x", "variable": "x", "parameters": []}, timeout=0.2)
    except JobError as error:
        sys.exit(0 if error.code == "job_timeout" else 3)
    sys.exit(4)
""")


@needs_forkserver
def test_the_interpreter_does_not_wait_for_ever_on_a_server_that_never_answers():
    """Letting a start in flight finish is for a bounded time only: a server that never answers must not keep the interpreter from leaving."""
    process = subprocess.Popen([sys.executable, "-c", LEAVES_WHILE_THE_SERVER_NEVER_ANSWERS], env={**os.environ, "PYTHONPATH": os.pathsep.join(p for p in sys.path if p)},
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    began = time.monotonic()
    try:
        assert process.wait(timeout=30) == 0
    except subprocess.TimeoutExpired:
        pytest.fail("the interpreter is still waiting on a start the server never answered")
    finally:
        kill_group(process)
    assert time.monotonic() - began < 10  # the bound is a couple of seconds; the server would have kept it for a minute
