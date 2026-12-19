"""Bounded, killable jobs. Importing this module never starts a process."""
import atexit
import logging
import multiprocessing as mp
import os
import signal
import threading
import time

_log = logging.getLogger(__name__)


class JobError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _entry(connection, operation, payload):
    try:
        # Linux release workers have hard memory/CPU ceilings in addition to the parent deadline.
        import sys
        if sys.platform.startswith("linux"):
            import resource
            resource.setrlimit(resource.RLIMIT_AS,(1536*1024*1024,1536*1024*1024))
            resource.setrlimit(resource.RLIMIT_CPU,(20,20))
        if operation.startswith("math."):
            from lessonai.services.math.math_worker import execute
        elif operation.startswith("ingest."):
            from lessonai.services.uploads import execute
        else:
            raise JobError("job_unsupported", "Tác vụ chưa được hỗ trợ")
        connection.send({"result": execute(operation, payload)})
    except Exception as error:
        connection.send({"error": {"code": getattr(error, "code", "job_failed"),
                                   "message": str(error)[:500]}})
    finally:
        connection.close()


def _stop(process):
    """Best effort: end a worker nobody is waiting for any more."""
    process.terminate()
    process.join(timeout=0.5)
    if process.is_alive():
        process.kill()
        process.join(timeout=0.5)
    if not process.is_alive():
        process.close()


_starting = set()  # helper threads still inside a forkserver start
_starting_lock = threading.Lock()
_unanswered = 0  # starts a job gave up on that the server has not answered yet; while there are any, math jobs spawn
_announced = False  # this stretch of spawning has been logged


def _our_forkserver():
    """The pid of the forkserver this process started, if it is still running; otherwise None. Where the standard library keeps that pid
    (`multiprocessing.forkserver._forkserver._forkserver_pid`) is private to it, so the value is trusted only once it proves to be ours: it must be a plain int
    that no signal should ever be aimed at by mistake (not 0 or a negative, which address groups or every process, not 1, not this process), and `waitpid` must
    accept it, which it does only for a child of this process that has not exited (one that has is collected by the check itself: nothing is left to stop). A
    stranger's pid (reused, stale, or a parent's) is refused by the operating system. If the attribute moves or changes type there is nothing to stop, and
    leaving must not fail for it."""
    try:
        from multiprocessing import forkserver

        pid = forkserver._forkserver._forkserver_pid
        if type(pid) is not int or pid <= 1 or pid == os.getpid():
            return None
        finished, _ = os.waitpid(pid, os.WNOHANG)
    except Exception:  # AttributeError (moved), ChildProcessError (not our child, or collected already), anything else odd
        return None
    return None if finished else pid


def _settle_starts(patience=2.0):
    """Exit hook: let the starts in flight finish, for a bounded time. A job that gave up on the server leaves its start running in a helper thread;
    if the interpreter leaves now, that thread stops half-way, the server's worker waits for data nobody writes and holds multiprocessing's resource
    tracker open, and finalization never ends. (On macOS the first start takes the server's whole preload, because sending the file descriptors
    waits for the server to acknowledge them.) Letting them finish is for a bounded time only: a server that still has not answered then is stopped,
    because it would keep the interpreter from ever leaving."""
    end = time.monotonic() + patience
    with _starting_lock:
        helpers = list(_starting)
    for helper in helpers:
        helper.join(max(0.0, end - time.monotonic()))
    if any(helper.is_alive() for helper in helpers):  # the server still has not answered: it would hold multiprocessing's resource tracker, and so this process, for ever
        server = _our_forkserver()
        if server is not None:
            _log.warning("The forkserver (pid %s) has not answered a start by now; stopping it so this process can leave", server)
            try:
                os.kill(server, signal.SIGKILL)
            except Exception:  # gone in the meantime, or not allowed: leaving goes on
                pass


atexit.register(_settle_starts)


def _count_unanswered(change):
    global _unanswered, _announced
    with _starting_lock:
        _unanswered += change
        closed = _announced and not _unanswered
        if closed:
            _announced = False
    if closed:
        _log.info("The forkserver answered; math jobs use it again")


def _server_is_silent():
    """True while a start a job gave up on is still unanswered. The server is the process's own (one for every runner), so this is the module's state; the first
    job that is sent to spawn instead says so, once for the stretch."""
    global _announced
    with _starting_lock:
        if not _unanswered:
            return False
        first, _announced = not _announced, True
    if first:
        _log.warning("The forkserver has not answered an earlier start; math jobs use spawn until it does")
    return True


def _start_by(process, deadline, ends):
    """`process.start()` for a forkserver worker, never past the job's deadline. It waits for the server to answer (the first time that
    includes the server's own imports) and cannot be interrupted, so it runs in a helper thread. Giving up hands `ends` (the pipe) to the
    helper, which closes it, and stops a worker that turns up later: closing the pipe here could hand the server a reused file descriptor."""
    gate = threading.Lock()
    state = {}

    def start():
        with _starting_lock:
            _starting.add(threading.current_thread())
        try:
            failure = None
            try:
                process.start()
            except BaseException as error:  # the caller gets it, unless it has given up
                failure = error
            with gate:
                state["done"], state["failure"] = True, failure
                gave_up = state.get("gave_up", False)
            if gave_up:
                try:
                    if failure is None:
                        _stop(process)
                    for connection in ends:
                        connection.close()
                finally:
                    _count_unanswered(-1)  # the server has answered (with a worker or with an error): math jobs may use it again
        finally:
            with _starting_lock:
                _starting.discard(threading.current_thread())

    helper = threading.Thread(target=start, name="job-start", daemon=True)
    helper.start()
    helper.join(max(0.0, deadline - time.monotonic()))
    with gate:
        if not state.get("done"):
            state["gave_up"] = True
            _count_unanswered(+1)
            raise JobError("job_timeout", "Tác vụ vượt thời hạn; chưa thể kiểm chứng")
        failure = state["failure"]
    if failure is not None:
        raise failure


START_ENV = "LESSONAI_JOB_START"  # "spawn" (the default) or "forkserver"
# What the forkserver imports once, so a math job starts with it already loaded instead of paying ~0.3 s to import it itself (#99).
_PRELOAD = ["lessonai.services.math.math_worker", "sympy"]


def _forkserver_for(start):
    """The forkserver context math jobs should use, or None when every job spawns. `start` beats LESSONAI_JOB_START; spawn is the default."""
    chosen = (os.environ.get(START_ENV, "") if start is None else start).strip().lower() or "spawn"
    if chosen == "spawn":
        return None
    if chosen != "forkserver":
        _log.warning("%s=%r is neither 'spawn' nor 'forkserver'; jobs use spawn", START_ENV, chosen)
        return None
    if "forkserver" not in mp.get_all_start_methods():
        _log.warning("The forkserver start method is not available on this platform; jobs use spawn")
        return None
    context = mp.get_context("forkserver")
    context.set_forkserver_preload(_PRELOAD)
    return context


class JobRunner:
    def __init__(self, concurrency=2, capacity=10, start=None):
        self._slots = threading.BoundedSemaphore(concurrency)
        self._capacity = threading.BoundedSemaphore(capacity)
        self._lock = threading.RLock()
        self._processes = set()
        self._closed = False
        self._forkserver = _forkserver_for(start)

    @staticmethod
    def _start(context, operation, payload, deadline, by_deadline):
        parent, child = context.Pipe(duplex=False)
        process = context.Process(target=_entry, args=(child, operation, payload), daemon=True)
        try:
            if by_deadline:
                _start_by(process, deadline, (parent, child))
            else:
                process.start()
        except JobError:
            raise  # gave up on the server at the deadline: the helper thread still owns the pipe and closes it
        except BaseException:
            parent.close()
            child.close()
            raise
        return process, parent, child

    def _launch(self, operation, payload, deadline):
        """Start the worker for one job: (process, our end of its pipe, its end). Math jobs fork from the server when there is one; every other job,
        and a job the server could not start, spawns. A server that does not answer by the deadline is a timeout, not a reason to spawn: the job's
        time is spent. While a start a job gave up on is still unanswered, later math jobs spawn instead of asking the same server (`_server_is_silent`), so
        a silent server costs one start in flight, not one for every job. A job that started and then timed out or crashed is never started again: that
        includes a job whose server died after forking its worker and before saying so, which is reported as crashed because the worker may be running it."""
        if self._forkserver is not None and operation.startswith("math.") and not _server_is_silent():
            try:
                return self._start(self._forkserver, operation, payload, deadline, True)
            except JobError:
                raise
            except EOFError as error:
                # The server died after it forked the worker and before it said so (its pid is the last thing the client reads): the worker has its data and may be running
                # this job, so the job is not started again. Nothing here stops or tracks that worker; the next job finds the server gone and builds a new one.
                raise JobError("job_crashed", "Bộ xử lý đã dừng trước khi có kết quả") from error
            except Exception as error:  # the server was gone or refused before it forked, so no worker exists for this job (EOFError, above, is the case where one may)
                _log.warning("The forkserver could not start a job (%s: %s); jobs use spawn from now on", type(error).__name__, error)
                self._forkserver = None
        return self._start(mp.get_context("spawn"), operation, payload, deadline, False)

    def run(self, operation, payload, *, timeout=5, wait_timeout=1):
        deadline = time.monotonic() + timeout
        if not self._capacity.acquire(blocking=False):
            raise JobError("job_busy", "Hàng đợi đã đầy, vui lòng thử lại")
        acquired = False
        process = parent = child = None
        try:
            acquired = self._slots.acquire(timeout=min(wait_timeout, timeout))
            if not acquired:
                raise JobError("job_busy", "Các tác vụ đang bận, vui lòng thử lại")
            with self._lock:
                if self._closed:
                    raise JobError("job_unavailable", "Bộ xử lý đã dừng")
                process, parent, child = self._launch(operation, payload, deadline)
                self._processes.add(process)
            child.close()
            if not parent.poll(max(0, deadline - time.monotonic())):
                raise JobError("job_timeout", "Tác vụ vượt thời hạn; chưa thể kiểm chứng")
            try:
                result = parent.recv()
            except EOFError as error:
                raise JobError("job_crashed", "Bộ xử lý đã dừng trước khi có kết quả") from error
            if "error" in result:
                raise JobError(**result["error"])
            return result["result"]
        finally:
            if process is not None and process.pid is not None:
                process.join(timeout=0.1)
                if process.is_alive():
                    process.terminate()
                    process.join(timeout=0.5)
                if process.is_alive():
                    process.kill()
                    process.join(timeout=0.5)
                with self._lock:
                    self._processes.discard(process)
                process.close()
            for connection in (parent, child):
                if connection is not None:
                    connection.close()
            if acquired:
                self._slots.release()
            self._capacity.release()

    def close(self):
        with self._lock:
            self._closed = True
            for process in list(self._processes):
                if process.is_alive():
                    process.terminate()


_runner = None
_runner_lock = threading.Lock()


def get_runner():
    global _runner
    with _runner_lock:
        if _runner is None or _runner._closed:
            _runner = JobRunner()
        return _runner


def close_runner():
    with _runner_lock:
        if _runner is not None:
            _runner.close()
