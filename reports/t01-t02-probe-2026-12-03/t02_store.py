"""T02 PROBE — throwaway. Minimal persistent store, same shape of guarantee as
lessonai.core.provider_settings: atomic write + optimistic-concurrency revision,
so two real OS processes racing to claim the same step can't both win.
"""
import json
import os
import time
import fcntl
from pathlib import Path


class Conflict(RuntimeError):
    pass


def _empty():
    return {"revision": 0, "counter": 0, "steps": {"s1": {"status": "pending", "owner": None,
                                                           "pid": None, "lease_token": None,
                                                           "claimed_at": None, "result": None}}}


def read(path: Path) -> dict:
    if not path.exists():
        return _empty()
    with open(path, "r", encoding="utf-8") as f:
        fcntl.flock(f, fcntl.LOCK_SH)
        try:
            return json.load(f)
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def write(path: Path, expected_revision: int, mutate) -> dict:
    """Read-modify-write under an exclusive lock; `mutate(state)` edits state in place.
    Raises Conflict if `expected_revision` went stale between caller's read and this write."""
    path.touch(exist_ok=True)
    with open(path, "r+", encoding="utf-8") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            raw = f.read()
            current = json.loads(raw) if raw.strip() else _empty()
            if current["revision"] != expected_revision:
                raise Conflict(f"expected {expected_revision}, got {current['revision']}")
            mutate(current)
            current["revision"] += 1
            f.seek(0)
            f.truncate()
            json.dump(current, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
            return current
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def claim(path: Path, worker_id: str, step_id: str, lease_token: str) -> bool:
    """Atomic compare-and-swap claim. Retries a few times on revision conflict
    (another process wrote in between), like a real client would."""
    for _ in range(10):
        current = read(path)
        step = current["steps"][step_id]
        if step["status"] != "pending":
            return False
        try:
            def mutate(s, step_id=step_id, worker_id=worker_id, lease_token=lease_token):
                s["steps"][step_id].update(status="in_flight", owner=worker_id,
                                            pid=os.getpid(), lease_token=lease_token,
                                            claimed_at=time.time())
            write(path, current["revision"], mutate)
            return True
        except Conflict:
            continue
    return False


def increment_counter(path: Path) -> int:
    for _ in range(10):
        current = read(path)
        try:
            def mutate(s):
                s["counter"] += 1
            new = write(path, current["revision"], mutate)
            return new["counter"]
        except Conflict:
            continue
    raise RuntimeError("could not increment counter after 10 tries")


def save_result_if_still_owner(path: Path, worker_id: str, step_id: str, lease_token: str, result: str) -> bool:
    """Only commits if this worker/token still owns the lease. Returns False (discard) otherwise —
    this is the exact check that rejects a late/duplicate result after ownership moved on."""
    for _ in range(10):
        current = read(path)
        step = current["steps"][step_id]
        if step["owner"] != worker_id or step["lease_token"] != lease_token:
            return False
        if step["status"] == "done":
            return False
        try:
            def mutate(s, step_id=step_id, result=result):
                s["steps"][step_id].update(status="done", result=result)
            write(path, current["revision"], mutate)
            return True
        except Conflict:
            continue
    return False


def reconcile(path: Path, lease_ttl_sec: float) -> list[str]:
    """Run by a 'supervisor' after restart: any in_flight step whose owning PID is dead,
    OR whose lease is older than lease_ttl_sec (covers a slow-but-alive worker that should
    be presumed lost), goes back to pending so someone else can claim it. Returns reverted step ids."""
    reverted = []
    for _ in range(10):
        current = read(path)
        to_revert = []
        for step_id, step in current["steps"].items():
            if step["status"] != "in_flight":
                continue
            pid = step["pid"]
            pid_alive = pid is not None and _pid_alive(pid)
            lease_expired = step["claimed_at"] is not None and (time.time() - step["claimed_at"]) > lease_ttl_sec
            if (not pid_alive) or lease_expired:
                to_revert.append(step_id)
        if not to_revert:
            return []
        try:
            def mutate(s, ids=to_revert):
                for sid in ids:
                    s["steps"][sid].update(status="pending", owner=None, pid=None, lease_token=None, claimed_at=None)
            write(path, current["revision"], mutate)
            return to_revert
        except Conflict:
            continue
    return reverted


def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True
