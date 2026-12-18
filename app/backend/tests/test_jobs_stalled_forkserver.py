"""Một forkserver THẬT không còn trả lời (SIGSTOP), không phải bản giả: điều chỉ server thật mới cho thấy (#99, theo dõi sau bản bàn giao).

Mỗi ca chạy trong tiến trình con riêng, vì điều được kiểm là chuyện xảy ra với cả tiến trình: cạn descriptor, và việc thoát. Ca về pid (D3) và hợp đồng với thư viện chuẩn (J9)
chạy trong tiến trình pytest nhưng không bao giờ gửi tín hiệu cho ai. Cổng và nhật ký với server giả nằm ở test_jobs_runner.py.
"""
import json
import os
import signal
import subprocess
import sys
import textwrap
import time

import pytest

from lessonai.services import jobs
from lessonai.services.jobs import JobRunner

import multiprocessing as mp

DERIVATIVE = {"function": "x^2", "label": "2*x", "variable": "x", "parameters": []}

needs_forkserver = pytest.mark.skipif(
    "forkserver" not in mp.get_all_start_methods(),
    reason="Nền tảng này không có forkserver (Windows); nó chạy bằng spawn và không có gì để dừng")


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


def leave(script, timeout):
    """Chạy `script` trong một tiến trình con riêng (phiên riêng, để dọn được cả nhóm; `tests/` nằm trong PYTHONPATH của nó để import được `job_entries`) và trả (mã thoát, stdout, stderr, giây). Nếu nó không thoát đúng hạn thì test hỏng
    và mọi tiến trình của nhóm, kể cả server đã bị dừng mà nó in ra pid, bị giết: không gì của test này được sống lâu hơn nó."""
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(p for p in sys.path if p)}
    began = time.monotonic()
    process = subprocess.Popen([sys.executable, "-c", script], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
    try:
        out, err = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        out, err = process.communicate()
        for word in out.split()[:1]:
            try:
                os.kill(int(word), signal.SIGKILL)  # a stopped server may not be in the group; SIGKILL reaches a stopped process
            except (ValueError, ProcessLookupError):
                pass
        pytest.fail(f"the interpreter did not leave within {timeout} s (stdout={out!r}); stderr={err[-500:]!r}")
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    return process.returncode, out, err, time.monotonic() - began


# ---- J6: thoát khi server thật đã dừng trả lời và một lượt khởi động đang treo ----

PREAMBLE = textwrap.dedent("""
    import json, os, resource, signal, sys, threading, time
    from multiprocessing import forkserver
    import job_entries
    from lessonai.services import jobs
    from lessonai.services.jobs import JobError, JobRunner

    DERIVATIVE = {"function": "x^2", "label": "2*x", "variable": "x", "parameters": []}
    runner = JobRunner(start="forkserver")
    assert runner.run("math.derivative", DERIVATIVE)["status"] == "verified"  # the real server is up, SymPy loaded
    server = forkserver._forkserver._forkserver_pid
""")

LEAVES_WITH_A_STOPPED_SERVER = PREAMBLE + textwrap.dedent("""
    os.kill(server, signal.SIGSTOP)  # a server that has stopped answering, for real
    try:
        runner.run("math.derivative", DERIVATIVE, timeout=0.5)
    except JobError as error:
        print(server, error.code, flush=True)
        sys.exit(0 if error.code == "job_timeout" else 3)  # leave with the start unanswered
    sys.exit(4)
""")


@needs_forkserver
def test_leaving_with_an_unanswered_start_on_a_stopped_server_ends_the_process_and_the_server():
    code, out, err, seconds = leave(LEAVES_WITH_A_STOPPED_SERVER, timeout=20)
    assert code == 0, err[-500:]
    assert seconds < 10  # the patience is a couple of seconds; a server that is only stopped would have held the process for ever
    server, reason = out.split()
    assert reason == "job_timeout"
    assert gone_within(int(server))  # the server that never answered is not left behind, stopped, for the user's machine to keep
    assert "stopping it" in err  # and the log says why it was stopped


LEAVES_AFTER_THE_SERVER_ANSWERED = PREAMBLE + textwrap.dedent("""
    os.kill(server, signal.SIGSTOP)
    try:
        runner.run("math.derivative", DERIVATIVE, timeout=0.5)
    except JobError:
        pass
    os.kill(server, signal.SIGCONT)  # it answers after all
    end = time.monotonic() + 8
    while threading.active_count() > 1 and time.monotonic() < end:  # the start the job gave up on is answered and cleaned up
        time.sleep(0.05)
    jobs._settle_starts(patience=0.5)  # what the interpreter runs on the way out
    os.kill(server, 0)  # raises if it is gone
    print(json.dumps({"alive": True, "threads": threading.active_count()}), flush=True)
""")


@needs_forkserver
def test_a_server_that_answered_before_the_process_left_is_not_stopped():
    code, out, err, _ = leave(LEAVES_AFTER_THE_SERVER_ANSWERED, timeout=30)
    assert code == 0, err[-500:]
    assert json.loads(out.strip().splitlines()[-1]) == {"alive": True, "threads": 1}
    assert "stopping" not in err


# ---- J5: cạn descriptor thật ----

UNDER_DESCRIPTOR_PRESSURE = PREAMBLE + textwrap.dedent("""
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, hard))  # eight abandoned starts at seven descriptors each would not fit under this
    os.kill(server, signal.SIGSTOP)
    outcomes = []
    for _ in range(30):
        try:
            outcomes.append(runner.run("math.derivative", DERIVATIVE, timeout=0.5 if not outcomes else 5)["status"])  # only the first one is meant to give up
        except JobError as error:
            outcomes.append(error.code)
        except BaseException as error:  # a raw OSError is not a result the caller can read
            outcomes.append(type(error).__name__)
    os.kill(server, signal.SIGCONT)
    end = time.monotonic() + 8
    while threading.active_count() > 1 and time.monotonic() < end:
        time.sleep(0.05)
    jobs._entry = job_entries.report
    print(json.dumps({"outcomes": outcomes, "forked_again": runner.run("math.x", {})["sympy_loaded"]}), flush=True)
""")


@needs_forkserver
def test_thirty_math_jobs_against_a_stopped_server_under_a_low_descriptor_ceiling_all_end_in_a_result_and_the_server_is_used_again():
    code, out, err, _ = leave(UNDER_DESCRIPTOR_PRESSURE, timeout=90)
    assert code == 0, err[-500:]
    report = json.loads(out.strip().splitlines()[-1])
    outcomes = report["outcomes"]
    assert len(outcomes) == 30
    assert outcomes[0] == "job_timeout"  # the one job that asked the stopped server
    assert set(outcomes[1:]) == {"verified"}  # every other one was served, by spawn, with the same verdict; no OSError, no second timeout
    assert report["forked_again"] is True  # and the descriptor pressure did not make the runner give the server up for good


# ---- D3: la pid trong thư viện chuẩn là thuộc tính riêng; chỉ tin khi nó chứng tỏ là con đang chạy của tiến trình này ----


@pytest.fixture
def claims(monkeypatch):
    """Cho mỗi ca quyết định thư viện chuẩn nói pid của forkserver là gì. Không ca nào gửi tín hiệu: `_our_forkserver` chỉ trả pid, việc dừng nằm ở chỗ khác.
    Trong lúc đó có một tiến trình con của ta đang sống: `waitpid(0)` và `waitpid(-1)` nghĩa là "con nào cũng được", nên không có con thì chúng bị từ chối vì lý do sai
    và một bản không tự chặn 0 và -1 sẽ qua test mà vẫn nguy hiểm (`kill(-1)` gửi tín hiệu cho mọi tiến trình của người dùng)."""
    from multiprocessing import forkserver

    bystander = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])

    def say(value):
        monkeypatch.setattr(forkserver._forkserver, "_forkserver_pid", value)
    yield say
    bystander.kill()
    bystander.wait()


@needs_forkserver
@pytest.mark.parametrize("claimed", [None, 0, 1, -1, True, "1234", 3.0, os.getpid(), os.getppid()],
                         ids=["none", "zero", "init", "minus-one", "bool", "str", "float", "this-process", "its-parent"])
def test_a_pid_that_cannot_be_the_servers_is_never_taken_for_it(claims, claimed):
    claims(claimed)
    assert jobs._our_forkserver() is None  # 0 and -1 would signal a whole group or every process; the parent is alive but it is not ours to stop


@needs_forkserver
def test_when_the_standard_library_no_longer_keeps_a_pid_there_is_nothing_to_stop_and_nothing_fails(monkeypatch):
    from multiprocessing import forkserver

    monkeypatch.delattr(forkserver._forkserver, "_forkserver_pid")
    assert jobs._our_forkserver() is None
    monkeypatch.delattr(forkserver, "_forkserver")
    assert jobs._our_forkserver() is None


@needs_forkserver
def test_only_a_running_child_of_this_process_is_taken_for_the_server(claims):
    gone = subprocess.Popen([sys.executable, "-c", "pass"])
    gone.wait()  # exited and collected: its pid is now nobody's child (and may be anybody's)
    claims(gone.pid)
    assert jobs._our_forkserver() is None
    running = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        claims(running.pid)
        assert jobs._our_forkserver() == running.pid
        assert running.poll() is None  # finding out that it is ours does not touch it
    finally:
        running.kill()
        running.wait()
    exited = subprocess.Popen([sys.executable, "-c", "pass"], stdout=subprocess.PIPE)
    exited.stdout.read()  # EOF: it has closed its output on the way out
    time.sleep(0.3)  # exited, and nobody has collected it: still our child, but there is nothing left to stop
    claims(exited.pid)
    assert jobs._our_forkserver() is None
    exited.stdout.close()
    exited.wait()


# ---- J9: hợp đồng với thư viện chuẩn ----


@needs_forkserver
def test_the_standard_library_still_keeps_the_running_forkserver_pid_where_the_exit_hook_looks_for_it():
    from multiprocessing import forkserver

    JobRunner(start="forkserver").run("math.derivative", DERIVATIVE)  # one is running, as in the application once a math job has run
    pid = forkserver._forkserver._forkserver_pid
    assert type(pid) is int and pid > 1 and pid != os.getpid(), "multiprocessing.forkserver._forkserver._forkserver_pid is gone or changed type: stopping a silent server on exit would quietly stop working"
    assert jobs._our_forkserver() == pid  # and the proof that it is our own running child still holds
