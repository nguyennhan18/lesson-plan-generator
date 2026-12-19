"""Forkserver chết GIỮA lúc bắt tay với một lượt Cổng toán (#99, C3 của review aa0c025..b950d86).

`JobRunner._launch` xin forkserver một worker cho lượt `math.*`. Server lỗi TRƯỚC khi fork thì chưa có worker nào và lượt đó chạy bằng `spawn`. Nhưng nếu server đã fork worker rồi mới
chết, trước khi báo pid, thì worker đã nhận dữ liệu và đang chạy lượt đó; client chỉ thấy ống trạng thái đóng lại (`EOFError`). Chạy lại cùng lượt bằng `spawn` là chạy nó hai lần.

Seam: `JobRunner.run` trên một forkserver THẬT mà một module nạp sẵn (`forkserver_faults.py`) giết ngay sau khi fork. Quan sát qua điều độc lập với runner: mã lỗi trả về, số lần
worker TỰ GHI rằng nó đã bắt đầu (cơ chế `note` của `job_entries`), và kết quả của lượt kế tiếp. Mỗi ca chạy trong tiến trình con riêng vì forkserver là của cả tiến trình.
Con mồ côi mà server chết để lại KHÔNG được test này giải quyết (xem bản bàn giao); ở đây nó là một worker chạy nhanh rồi tự hết.

Các lỗi xảy ra TRƯỚC khi server fork được kiểm bằng server giả như ở test_jobs_runner.py, vì lớp lỗi client thấy phụ thuộc nền tảng: macOS chờ xác nhận fd nên server chết trước khi fork cho
RuntimeError; Linux không có bước xác nhận đó (chưa đo ở đây).
"""
import json
import multiprocessing as mp
import os
import signal
import subprocess
import sys
import textwrap
import time

import pytest

import job_entries
from lessonai.services import jobs
from lessonai.services.jobs import JobRunner

pytestmark = pytest.mark.skipif(
    "forkserver" not in mp.get_all_start_methods(),
    reason="Nền tảng này không có forkserver (Windows); jobs chạy bằng spawn và không có server nào để chết")


def noted(path):
    """Mỗi dòng là một lần worker giả bắt đầu chạy (pid của nó)."""
    return open(path, encoding="utf-8").read().split() if os.path.exists(path) else []


def run_driver(script, *args, timeout):
    """Chạy `script` trong tiến trình con riêng, trong phiên riêng để dọn được cả nhóm; `tests/` và `src/` nằm trong PYTHONPATH của nó nên nó import được `job_entries`, `forkserver_faults` và
    `lessonai`. Trả (mã thoát, stdout, stderr). Quá hạn thì test hỏng, và mọi tiến trình của nhóm (kể cả worker mồ côi) bị giết: không gì của test này được sống lâu hơn nó."""
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(p for p in sys.path if p)}
    process = subprocess.Popen([sys.executable, "-c", script, *args], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
    try:
        out, err = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        out, err = process.communicate()
        pytest.fail(f"the driver did not finish within {timeout} s (stdout={out!r}); stderr={err[-500:]!r}")
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    return process.returncode, out, err


DRIVER = textwrap.dedent("""
    import json, logging, os, sys, time
    import multiprocessing as mp
    import job_entries
    from lessonai.services import jobs
    from lessonai.services.jobs import JobError, JobRunner

    work = sys.argv[1]
    flag = os.path.join(work, "server-died")
    os.environ["LESSONAI_TEST_SERVER_FAULT_FLAG"] = flag  # the server reads it when it starts
    lines = []

    class Capture(logging.Handler):
        def emit(self, record):
            lines.append(f"{record.levelname}: {record.getMessage()}")

    logger = logging.getLogger("lessonai.services.jobs")
    logger.addHandler(Capture())
    logger.setLevel(logging.INFO)

    jobs._entry = job_entries.report_unless_abandoned  # what every worker runs; the forkserver pickles it by reference
    runner = JobRunner(start="forkserver")
    mp.get_context("forkserver").set_forkserver_preload(jobs._PRELOAD + ["forkserver_faults"])  # the real preload, plus the fault that kills the first server

    def noted(path):
        return open(path, encoding="utf-8").read().split() if os.path.exists(path) else []

    def run(name):
        note = os.path.join(work, name)
        try:
            outcome = {"result": runner.run("math.x", {"note": note}, timeout=20)}
        except JobError as error:
            outcome = {"code": error.code}
        return outcome, note

    first, first_note = run("first")
    end = time.monotonic() + 8
    while not noted(first_note) and time.monotonic() < end:  # the worker the dying server forked may still be starting
        time.sleep(0.05)
    following, next_note = run("next")  # the next request; it also gives a second start of the first job time to show up
    died = os.path.exists(flag)
    print(json.dumps({
        "fault_fired": died, "dead_server": int(open(flag).read()) if died else None, "driver": os.getpid(),
        "first": {**first, "starts": noted(first_note)}, "next": {**following, "starts": noted(next_note)}, "log": lines,
    }), flush=True)
""")


@pytest.fixture(scope="module")
def server_died_after_forking(tmp_path_factory):
    """Un forkserver thật bị giết ngay sau khi fork worker của lượt đầu và trước khi báo pid; rồi một lượt nữa qua cùng runner. Chạy một lần, mọi ca dưới đọc cùng một bản ghi."""
    work = tmp_path_factory.mktemp("server-death")
    code, out, err = run_driver(DRIVER, str(work), timeout=90)
    assert code == 0, err[-800:]
    report = json.loads(out.strip().splitlines()[-1])
    assert report["fault_fired"], "the fault never fired: the server did not run forkserver_faults, so this run proves nothing"
    return report


def test_a_server_that_dies_after_forking_the_worker_does_not_get_the_same_job_started_again(server_died_after_forking):
    first = server_died_after_forking["first"]
    assert len(first["starts"]) == 1, f"the job was started {len(first['starts'])} times (worker pids {first['starts']}); outcome {first.get('code') or first.get('result')}"


def test_that_job_is_reported_as_crashed_and_not_answered_by_a_second_worker(server_died_after_forking):
    first = server_died_after_forking["first"]
    assert first.get("code") == "job_crashed", first  # an answer here could only have come from the second worker


def test_the_next_job_is_served_by_a_rebuilt_forkserver_and_the_runner_has_not_given_the_server_up(server_died_after_forking):
    report = server_died_after_forking
    following = report["next"]
    assert following.get("result", {}).get("sympy_loaded") is True, following  # forked from a server with SymPy preloaded; a spawned worker has not loaded it
    assert following["result"]["ppid"] not in (report["driver"], report["dead_server"]), following  # its parent is a live server: not this process (spawn), not the one that died
    assert len(following["starts"]) == 1
    assert not any("spawn from now on" in line for line in report["log"]), report["log"]


# ---- lỗi TRƯỚC khi server fork: chưa có worker nào, đường dự phòng spawn giữ nguyên (xanh cả trước và sau bản sửa C3) ----


@pytest.mark.parametrize("error", [
    RuntimeError("did not receive acknowledgement of fd"),  # macOS: a server that died before it forked never acknowledged the descriptors
    ConnectionResetError("reset"),
    BrokenPipeError("pipe"),  # the connection to the server broke while it was being asked
    ValueError("too many fds"),
], ids=lambda error: type(error).__name__)
def test_a_start_that_fails_before_the_server_forks_still_runs_the_job_once_on_spawn_and_later_jobs_spawn(monkeypatch, tmp_path, caplog, error):
    from multiprocessing import forkserver

    def refuses(fds):
        raise error

    monkeypatch.setattr(forkserver, "connect_to_new_process", refuses)
    monkeypatch.setattr(jobs, "_entry", job_entries.report)
    runner = JobRunner(start="forkserver")
    note = str(tmp_path / "runs")
    with caplog.at_level("WARNING", logger="lessonai.services.jobs"):
        first = runner.run("math.x", {"note": note})
    assert first["sympy_loaded"] is False  # served by spawn
    assert len(noted(note)) == 1  # and run once: nothing had been forked for it
    assert any(type(error).__name__ in record.getMessage() and "spawn" in record.getMessage() for record in caplog.records)
    assert runner.run("math.x", {})["sympy_loaded"] is False  # this runner has given the server up
