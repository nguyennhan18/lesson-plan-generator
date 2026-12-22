"""T02 PROBE orchestrator — real subprocesses, real kill -9, real file-based store.
Run: python t02_run_probe.py
"""
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import t02_store as store  # noqa: E402

PY = sys.executable


def fresh_store(name: str) -> Path:
    p = HERE / f"{name}.json"
    if p.exists():
        p.unlink()
    return p


def dump(label, path):
    print(f"--- {label}: {json.dumps(store.read(path), ensure_ascii=False)}")


def scenario_crash_before_save():
    print("\n=== Kịch bản 1: crash THẬT (SIGKILL) sau khi gửi, trước khi lưu ===")
    p = fresh_store("scn1")
    proc = subprocess.Popen([PY, str(HERE / "t02_worker.py"), str(p), "A", "s1"],
                             stdout=subprocess.PIPE, text=True)
    time.sleep(0.8)  # let it claim + send + increment counter, then kill mid-"network call"
    dump("state right before kill", p)
    os.kill(proc.pid, signal.SIGKILL)
    proc.wait()
    print(f"worker A pid {proc.pid} killed with SIGKILL (real OS signal, not simulated)")
    dump("state right after kill (counter must still show the sent call)", p)

    reverted = store.reconcile(p, lease_ttl_sec=3600)
    print(f"reconcile() reverted: {reverted}")
    dump("state after reconcile", p)

    proc2 = subprocess.Popen([PY, str(HERE / "t02_worker.py"), str(p), "A2", "s1"],
                              stdout=subprocess.PIPE, text=True)
    out, _ = proc2.communicate()
    print(out.strip())
    final = store.read(p)
    dump("FINAL state", p)
    assert final["counter"] == 2, f"expected counter=2 (sent twice), got {final['counter']}"
    assert final["steps"]["s1"]["status"] == "done"
    print("VERDICT: counter đúng = 2 lượt gửi thật (không hoàn lại lượt đã mất); step done đúng 1 lần, không chạy trùng.")


def scenario_two_workers_race():
    print("\n=== Kịch bản 2: hai TIẾN TRÌNH THẬT tranh một bước cùng lúc ===")
    p = fresh_store("scn2")
    procA = subprocess.Popen([PY, str(HERE / "t02_worker.py"), str(p), "A", "s1"],
                              stdout=subprocess.PIPE, text=True)
    procB = subprocess.Popen([PY, str(HERE / "t02_worker.py"), str(p), "B", "s1"],
                              stdout=subprocess.PIPE, text=True)
    outA, _ = procA.communicate()
    outB, _ = procB.communicate()
    print("A:", outA.strip())
    print("B:", outB.strip())
    final = store.read(p)
    dump("FINAL state", p)
    winners = [x for x in (procA.returncode, procB.returncode) if x == 0]
    losers = [x for x in (procA.returncode, procB.returncode) if x == 2]
    assert len(winners) == 1 and len(losers) == 1, f"expected exactly one winner (0) and one loser (2), got A={procA.returncode} B={procB.returncode}"
    assert final["counter"] == 1, f"only the winner should ever have sent — counter must be 1, got {final['counter']}"
    print("VERDICT: đúng một tiến trình giành được quyền xử lý (claim atomically qua revision), tiến trình kia bị từ chối ngay, không gửi provider, không tốn lượt gọi.")


def scenario_late_result_after_ttl_steal():
    print("\n=== Kịch bản 3: worker CHẬM nhưng còn sống — bị thu hồi quyền theo TTL, kết quả về sau bị bỏ ===")
    p = fresh_store("scn3")
    procA = subprocess.Popen([PY, str(HERE / "t02_worker.py"), str(p), "A", "s1", "--slow"],
                              stdout=subprocess.PIPE, text=True)
    time.sleep(0.8)
    dump("state after A claims (A is alive, just slow)", p)
    reverted = store.reconcile(p, lease_ttl_sec=1.0)  # short TTL: A's lease (age ~0.8s so far) will expire shortly
    time.sleep(0.5)
    reverted = store.reconcile(p, lease_ttl_sec=1.0)
    print(f"reconcile() (TTL-based, A still alive pid={procA.pid}) reverted: {reverted}")
    dump("state after TTL reconcile", p)

    procB = subprocess.Popen([PY, str(HERE / "t02_worker.py"), str(p), "B", "s1"],
                              stdout=subprocess.PIPE, text=True)
    outB, _ = procB.communicate()
    print("B:", outB.strip())
    dump("state after B saves", p)

    outA, _ = procA.communicate()  # A wakes up from its sleep(6) now, tries to save — should be discarded
    print("A (woke up late):", outA.strip())
    final = store.read(p)
    dump("FINAL state", p)
    assert final["steps"]["s1"]["result"] == "result-by-B", f"B's result must win, got {final['steps']['s1']['result']}"
    assert procA.returncode == 3, f"A's late save must be discarded (exit 3), got {procA.returncode}"
    print("VERDICT: A vẫn SỐNG (không bị kill) nhưng lease đã bị thu hồi theo TTL; khi kết quả của A về sau, bị phát hiện không còn là owner và bị BỎ QUA — không ghi đè kết quả của B.")


if __name__ == "__main__":
    scenario_crash_before_save()
    scenario_two_workers_race()
    scenario_late_result_after_ttl_steal()
    print("\n✅ Cả 3 kịch bản PASS với tiến trình OS thật + file lock thật + SIGKILL thật.")
