#!/usr/bin/env python3
"""#99: hai cách khởi động worker tốn bao nhiêu bộ nhớ, với một lượt SymPy thật được giữ mở để lấy mẫu. Chạy nó trên Ubuntu (con số #99 còn thiếu) và nơi khác để so sánh.
Linux đọc /proc (RSS, VmSize, và PSS từ smaps_rollup: chia đều các trang copy-on-write cho các tiến trình dùng chung, nên tổng PSS là dấu chân thật); hệ khác dùng `ps`
(chỉ RSS và VSZ).
Dùng (từ thư mục gốc kho):  PYTHONPATH=app/backend/src python3 scripts/quality/job_memory_probe.py [--workers 2] [--hold 2.0] > memory.json
Thân worker đặt cùng các trần mà `_entry` đặt trên Linux (RLIMIT_AS 1536 MiB, RLIMIT_CPU 20 s), chạy một lượt đạo hàm thật (nạp SymPy, đúng như một lượt Cổng toán)
rồi báo pid của nó và ngủ `hold` giây để tiến trình còn sống lúc được đo; công cụ chỉ đo khi mọi worker đã báo. Cần `ps` (hệ không có /proc). Không gọi mạng; chỉ ghi
tệp tạm (xóa khi xong), kết quả ra stdout."""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import threading
import time


def hold_entry(connection, operation, payload):
    try:
        if sys.platform.startswith("linux"):
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (1536 * 1024 * 1024,) * 2)
            resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
        from lessonai.services.math.math_worker import execute
        result = execute("math.derivative", {"function": "x^3+2*x", "label": "3*x^2+2", "variable": "x", "parameters": []})
        with open(payload["ready"], "a", encoding="utf-8") as ready:  # SymPy is loaded and the job is done: from here the worker only holds, and can be sampled
            ready.write(f"{os.getpid()}\n")
        time.sleep(payload["hold"])
        connection.send({"result": result["status"]})
    except Exception as error:
        connection.send({"error": {"code": "job_failed", "message": f"{type(error).__name__}: {error}"[:300]}})
    finally:
        connection.close()


def kib(text, key):
    for line in text.splitlines():
        if line.startswith(key + ":"):
            return int(line.split()[1])
    return None


def memory(pid):
    """MiB: rss, vsz (VmSize) and, on Linux, pss."""
    if sys.platform.startswith("linux"):
        status = open(f"/proc/{pid}/status").read()
        out = {"rss_mib": kib(status, "VmRSS") / 1024, "vsz_mib": kib(status, "VmSize") / 1024, "peak_rss_mib": kib(status, "VmHWM") / 1024}
        try:
            out["pss_mib"] = kib(open(f"/proc/{pid}/smaps_rollup").read(), "Pss") / 1024
        except OSError:
            pass
        return {key: round(value, 1) for key, value in out.items()}
    rss, vsz = subprocess.run(["ps", "-o", "rss=,vsz=", "-p", str(pid)], capture_output=True, text=True).stdout.split()
    return {"rss_mib": round(int(rss) / 1024, 1), "vsz_mib": round(int(vsz) / 1024, 1)}


def measure(start, workers, hold):
    from multiprocessing import forkserver
    from lessonai.services import jobs
    jobs._entry = hold_entry
    runner = jobs.JobRunner(start=start, concurrency=workers)
    with tempfile.TemporaryDirectory() as folder:
        runner.run("math.hold", {"hold": 0.0, "ready": os.path.join(folder, "warm")}, timeout=60)  # warm: the server (if any) is up and preloaded; imports are paid
        server = forkserver._forkserver._forkserver_pid if start == "forkserver" else None
        ready = os.path.join(folder, "ready")
        results = []
        threads = [threading.Thread(target=lambda: results.append(runner.run("math.hold", {"hold": hold, "ready": ready}, timeout=60))) for _ in range(workers)]
        for thread in threads:
            thread.start()
        pids = []
        give_up = time.monotonic() + hold + 30
        while len(pids) < workers and time.monotonic() < give_up:  # every worker reports when it is inside its hold; it stays there for `hold` seconds
            time.sleep(0.05)
            pids = [int(line) for line in open(ready).read().split()] if os.path.exists(ready) else []
        sampled = {"workers": {pid: memory(pid) for pid in pids}}
        if server:
            sampled["server"] = memory(server)
        for thread in threads:
            thread.join()
        sampled["server_idle_after_jobs"] = memory(server) if server else None
    keys = ("rss_mib", "pss_mib")
    sampled["footprint_while_running"] = {k: round(sum(m.get(k, 0) for m in [*sampled["workers"].values(), *([sampled["server"]] if server else [])]), 1) for k in keys if any(k in m for m in sampled["workers"].values())}
    sampled["all_jobs_ok"] = results == ["verified"] * workers
    return sampled


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--hold", type=float, default=2.0)
    args = parser.parse_args()
    report = {"platform": sys.platform, "python": sys.version.split()[0], "workers": args.workers, "hold_seconds": args.hold,
              "method": "proc+smaps_rollup" if sys.platform.startswith("linux") else "ps (rss, vsz only)"}
    for start in ("spawn", "forkserver"):
        report[start] = measure(start, args.workers, args.hold)
    print(json.dumps(report, indent=1, ensure_ascii=False))
