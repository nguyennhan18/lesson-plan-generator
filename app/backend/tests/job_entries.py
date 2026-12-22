"""Thân của worker dùng trong tests/test_jobs_runner.py.

Nằm trong một module nhẹ riêng (chỉ nạp thư viện chuẩn) để tiến trình `spawn` hay `forkserver` import được nó mà không kéo theo pytest.
Tên không bắt đầu bằng `test_` nên pytest không thu thập.
"""
import os
import sys
import time

STATE = []  # worker nào để lại gì ở đây sẽ rò sang lượt sau nếu worker được dùng lại; mỗi lượt phải thấy nó rỗng


def _note(payload):
    path = payload.get("note")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(f"{os.getpid()}\n")


def report(connection, operation, payload):
    """Trả lời điều worker thấy về tiến trình của chính nó."""
    _note(payload)
    STATE.append(1)
    connection.send({"result": {
        "pid": os.getpid(), "ppid": os.getppid(), "sympy_loaded": "sympy" in sys.modules,
        "env": os.environ.get(payload.get("env", ""), None), "state": len(STATE),
    }})
    connection.close()


def report_unless_abandoned(connection, operation, payload):
    """Như `report`, nhưng im lặng khi bên kia đã đóng ống: worker của một lượt mà runner không còn chờ (lượt đã bị báo hỏng mà worker vẫn chạy nốt)."""
    _note(payload)
    try:
        connection.send({"result": {"pid": os.getpid(), "ppid": os.getppid(), "sympy_loaded": "sympy" in sys.modules}})
    except OSError:  # BrokenPipeError: không ai đọc câu trả lời nữa
        pass
    finally:
        connection.close()


def hang(connection, operation, payload):
    """Ghi pid rồi treo ở vòng lặp tính toán (như một phép chứng minh không dừng)."""
    _note(payload)
    while True:
        pass


def stubborn(connection, operation, payload):
    """Như `hang`, nhưng bỏ qua SIGTERM: chỉ SIGKILL mới dừng được nó."""
    import signal

    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    _note(payload)
    while True:
        pass


def crash(connection, operation, payload):
    _note(payload)
    os._exit(7)


def sleep(connection, operation, payload):
    _note(payload)
    time.sleep(payload["seconds"])
    connection.send({"result": {"slept": payload["seconds"]}})
    connection.close()


def limits(connection, operation, payload):
    """Chạy `_entry` thật, nhưng việc của worker được thay bằng một báo cáo các trần tài nguyên nó đã đặt (chỉ Linux đặt trần)."""
    import resource
    from lessonai.services import jobs
    from lessonai.services.math import math_worker

    math_worker.execute = lambda op, data: {"as": resource.getrlimit(resource.RLIMIT_AS), "cpu": resource.getrlimit(resource.RLIMIT_CPU)}
    jobs._entry(connection, operation, payload)
