"""Self-study task engine (T05.1 #67, contract: docs/architecture/self-study-mvp-t03.md).

Durable state machine on SQLite: a call is counted when it is reserved, before it is sent, and given back only when it
certainly produced nothing (never sent, or refused by the provider with a 429); the sending
right is taken with a conditional reserved -> dispatched change; a worker may only write a result while
it still holds the step's lease token. Later tickets (T06 scenes, T12 many lessons) add steps and an
Executor, not another engine.
"""
import hashlib
import json
import os
import threading
import time
import uuid
from dataclasses import dataclass, field

from lessonai.core.task_store import TaskStore, new_id, utc_now
from lessonai.services.self_study import source_facts

MAX_CAP = 100
STEP_CALLS = 4  # most calls one step can spend in a run: the first route twice, an overloaded fallback twice (a 429 spends none)
LEASE_TTL = 60.0
BACKOFF_CAP = 30.0  # longest wait before the one retry on the same route; well inside LEASE_TTL (the heartbeat renews through it)
BACKOFF_DEFAULT = 5.0  # a 429 that names no wait, and the wait before an overloaded fallback route is tried again
BACKOFF_SLICE = 1.0  # the wait is taken in slices so a cancel, a pause or a lost lease ends it
ACTIONS = ("pause", "retry", "cancel", "grant_calls")
NON_TERMINAL = ("queued", "running", "reconciling", "paused")


class TaskConflict(Exception):
    """Same idempotency key, different content."""


class TransitionError(Exception):
    """Business refusal with a stable, snake_case code (maps to HTTP 409/410/422)."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


class ExecutorError(Exception):
    """kind: 'transient' (retry/fallback allowed), 'invalid_output' (one retry, then pause) or 'configuration' (pause).
    retry_after: seconds a 429 asked us to wait (internal; never part of an API envelope), None for any other failure.
    overloaded: the provider answered 503/504 or timed out (internal too): the one case that gives the fallback route a second try.
    input_tokens, output_tokens: what the provider reported for an answer we refused (it was still paid for), None when unknown."""

    def __init__(self, kind, code, message="", retry_after=None, overloaded=False, input_tokens=None, output_tokens=None):
        super().__init__(message or code)
        self.kind = kind
        self.code = code
        self.retry_after = retry_after
        self.overloaded = overloaded
        self.input_tokens = input_tokens
        self.output_tokens = output_tokens


@dataclass(frozen=True)
class Route:
    provider: str
    model: str


@dataclass
class StepOutput:
    payload: list
    input_tokens: int | None = None
    output_tokens: int | None = None
    cost: float | None = None


class Executor:
    """Boundary to the model provider. routes(): primary first, at most one fallback after it."""

    def routes(self, step) -> list[Route]:
        raise NotImplementedError

    def run(self, step, route: Route) -> StepOutput:
        raise NotImplementedError


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def fingerprint(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


def plan_steps(targets):
    """One step per outline target, one per selected Mục of a scenes target."""
    plan = []
    for target in targets:
        if target["kind"] == "outline":
            plan.append({"lesson_id": target["lesson_id"], "item_id": None, "kind": "outline", "input": target})
        elif target["kind"] == "scenes":
            contents = {item["item_id"]: item for item in target.get("items", [])}
            for item_id in target["item_ids"]:
                step_input = {
                    "lesson_id": target["lesson_id"], "outline_version_id": target["outline_version_id"], "item_id": item_id,
                    # #86: a Mục gets only the facts attached to it; `item_id` is the attachment, not part of the fact
                    "source_facts": [{key: value for key, value in fact.items() if key != "item_id"} for fact in target.get("source_facts", []) if fact.get("item_id") == item_id],
                }
                if item_id in contents:  # the server never reads the browser's lesson: the Mục travels with the task
                    content = contents[item_id]
                    step_input["item"] = {"item_id": item_id, "title": content["title"], "points": content["points"]}
                    if content.get("scene_id"):
                        step_input["scene_id"] = content["scene_id"]
                plan.append({"lesson_id": target["lesson_id"], "item_id": item_id, "kind": "scenes", "input": step_input})
        else:
            raise TransitionError("invalid_request", f"Loại mục tiêu không hỗ trợ: {target['kind']}")
    return plan


@dataclass
class TaskService:
    store: TaskStore
    lease_ttl: float = LEASE_TTL
    heartbeat: bool = True
    clock: callable = time.time
    sleep: callable = time.sleep  # test seam: the 429 wait
    boot_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    fault_hook: callable = None  # test seam: raise at a named boundary to model a crash

    def _fault(self, point):
        if self.fault_hook:
            self.fault_hook(point)

    # ---- reads -------------------------------------------------------------------------------

    def estimate(self, targets):
        estimated = len(plan_steps(targets))
        return {"estimated": estimated, "suggested_cap": min(max(2 * estimated, STEP_CALLS), MAX_CAP), "max_cap": MAX_CAP}

    def _task_dict(self, conn, row):
        steps = conn.execute("SELECT * FROM steps WHERE task_id = ? ORDER BY position", (row["task_id"],)).fetchall()
        task = {
            "task_id": row["task_id"], "revision": row["revision"], "state": row["state"],
            "targets": json.loads(row["targets_json"]), "created_at": row["created_at"], "updated_at": row["updated_at"],
            "budget": {"estimated": row["estimated"], "cap": row["cap"], "used": row["used"], "max_cap": row["max_cap"]},
            "steps": [{
                "step_id": s["step_id"], "lesson_id": s["lesson_id"], "item_id": s["item_id"], "kind": s["kind"],
                "depends_on_step_ids": json.loads(s["depends_on_json"]), "input_fingerprint": s["input_fingerprint"],
                "state": s["state"], "result_id": s["result_id"], "error_code": s["error_code"],
            } for s in steps],
        }
        if row["pause_reason"]:
            task["pause_reason"] = row["pause_reason"]
        return task

    def get_task(self, owner_id, task_id):
        with self.store.read() as conn:
            row = conn.execute("SELECT * FROM tasks WHERE task_id = ? AND owner_id = ?", (task_id, owner_id)).fetchone()
            return self._task_dict(conn, row) if row else None

    def list_tasks(self, owner_id, cursor=None, limit=20):
        limit = max(1, min(int(limit), 100))
        try:
            before = int(cursor) if cursor else 2**62
        except ValueError:
            raise TransitionError("invalid_request", "Con trỏ phân trang không hợp lệ.") from None
        with self.store.read() as conn:
            rows = conn.execute(
                "SELECT * FROM tasks WHERE owner_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?",
                (owner_id, before, limit + 1)).fetchall()
            page = rows[:limit]
            result = {"items": [self._task_dict(conn, row) for row in page]}
            if len(rows) > limit:
                result["next_cursor"] = str(page[-1]["seq"])
            return result

    def list_attempts(self, task_id):
        with self.store.read() as conn:
            rows = conn.execute("SELECT * FROM attempts WHERE task_id = ? ORDER BY reserved_at, rowid", (task_id,)).fetchall()
            return [dict(row) for row in rows]

    # ---- writes by the owner -------------------------------------------------------------------

    @staticmethod
    def _touch(conn, task_id, **fields):
        fields["updated_at"] = utc_now()
        names = ", ".join(f"{name} = ?" for name in fields)
        conn.execute(f"UPDATE tasks SET {names}, revision = revision + 1 WHERE task_id = ?", (*fields.values(), task_id))

    def create_task(self, owner_id, task_input):
        targets = task_input["targets"]
        plan = plan_steps(targets)
        if not plan:
            raise TransitionError("invalid_request", "Cần ít nhất một mục tiêu để tạo tác vụ.")
        if len(plan) > MAX_CAP:
            raise TransitionError("cap_reached", f"Kế hoạch cần {len(plan)} lượt gọi đầu tiên, vượt trần {MAX_CAP}. Hãy giảm phạm vi trước khi tạo.")
        cap = task_input["initial_cap"]
        if not isinstance(cap, int) or cap < 1 or cap > MAX_CAP:
            raise TransitionError("cap_reached", f"Hạn mức ban đầu phải từ 1 đến {MAX_CAP} lượt.")
        request_id = task_input["request_id"]
        content = fingerprint({"targets": targets, "initial_cap": cap})
        with self.store.txn() as conn:
            seen = conn.execute(
                "SELECT fingerprint, task_id FROM idempotency WHERE owner_id = ? AND scope = 'tasks.create' AND request_id = ?",
                (owner_id, request_id)).fetchone()
            if seen:
                if seen["fingerprint"] != content:
                    raise TaskConflict("Mã yêu cầu này đã dùng cho nội dung khác.")
                return self._task_dict(conn, conn.execute("SELECT * FROM tasks WHERE task_id = ?", (seen["task_id"],)).fetchone())
            task_id, now = new_id(), utc_now()
            seq = (conn.execute("SELECT COALESCE(MAX(seq), 0) FROM tasks").fetchone()[0]) + 1
            conn.execute(
                "INSERT INTO tasks (task_id, seq, owner_id, revision, state, targets_json, created_at, updated_at, estimated, cap, used, max_cap)"
                " VALUES (?, ?, ?, 1, 'queued', ?, ?, ?, ?, ?, 0, ?)",
                (task_id, seq, owner_id, canonical(targets), now, now, len(plan), cap, MAX_CAP))
            for position, step in enumerate(plan):
                conn.execute(
                    "INSERT INTO steps (step_id, task_id, position, lesson_id, item_id, kind, depends_on_json, input_fingerprint, input_json, state)"
                    " VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, 'pending')",
                    (new_id(), task_id, position, step["lesson_id"], step["item_id"], step["kind"],
                     fingerprint(step["input"]), canonical(step["input"])))
            conn.execute("INSERT INTO idempotency (owner_id, scope, request_id, fingerprint, task_id) VALUES (?, 'tasks.create', ?, ?, ?)",
                         (owner_id, request_id, content, task_id))
            return self._task_dict(conn, conn.execute("SELECT * FROM tasks WHERE task_id = ?", (task_id,)).fetchone())

    def act(self, owner_id, task_id, request_id, expected_revision, action, additional_calls=None):
        if action not in ACTIONS:
            raise TransitionError("invalid_request", f"Hành động không hỗ trợ: {action}")
        checked = self._source_check(owner_id, task_id) if action == "retry" else None  # outside the transaction: it may extract a source again
        scope = f"task:{task_id}:action"
        content = fingerprint({"action": action, "additional_calls": additional_calls, "expected_revision": expected_revision})
        with self.store.txn() as conn:
            row = conn.execute("SELECT * FROM tasks WHERE task_id = ? AND owner_id = ?", (task_id, owner_id)).fetchone()
            if not row:
                raise LookupError(task_id)
            seen = conn.execute("SELECT fingerprint, response_json FROM idempotency WHERE owner_id = ? AND scope = ? AND request_id = ?",
                                (owner_id, scope, request_id)).fetchone()
            if seen:
                if seen["fingerprint"] != content:
                    raise TaskConflict("Mã yêu cầu này đã dùng cho thao tác khác.")
                return json.loads(seen["response_json"])
            if row["revision"] != expected_revision:
                raise TransitionError("task_conflict", "Tác vụ đã thay đổi. Hãy tải lại trạng thái rồi thử lại.")
            self._apply_action(conn, row, action, additional_calls, checked)
            task = self._task_dict(conn, conn.execute("SELECT * FROM tasks WHERE task_id = ?", (task_id,)).fetchone())
            conn.execute("INSERT INTO idempotency (owner_id, scope, request_id, fingerprint, response_json) VALUES (?, ?, ?, ?, ?)",
                         (owner_id, scope, request_id, content, canonical(task)))
            return task

    def _source_check(self, owner_id, task_id):
        """(revision, refusal or None) for a task paused because its sources changed, else None. The facts of every step not completed are
        checked again BEFORE a retry may queue them, so a retry never loops on a stored input the server would refuse again (S5.1a)."""
        with self.store.read() as conn:
            row = conn.execute("SELECT revision, pause_reason FROM tasks WHERE task_id = ? AND owner_id = ?", (task_id, owner_id)).fetchone()
            if not row or row["pause_reason"] != "source_changed":
                return None
            inputs = [json.loads(step["input_json"]) for step in conn.execute(
                "SELECT input_json FROM steps WHERE task_id = ? AND state != 'completed' ORDER BY position", (task_id,)).fetchall()]
        for data in inputs:
            try:
                if data.get("source_facts"):
                    source_facts.verify_facts(owner_id, data["source_facts"])
            except source_facts.FactRejected as error:
                return row["revision"], error
            except Exception:  # the check itself failed (a disk fault, S5.1b): refused like a refused fact, never queued on an unchecked input
                return row["revision"], source_facts.FactRejected(
                    "Máy chủ chưa kiểm lại được dữ kiện nguồn vì lỗi khi đọc nguồn đã lưu; tác vụ giữ nguyên, hãy bấm Retry sau.", "source_check_failed")
        return row["revision"], None

    def _apply_action(self, conn, row, action, additional_calls, checked=None):
        task_id, state = row["task_id"], row["state"]
        wrong = TransitionError("task_conflict", f"Không thể {action} khi tác vụ đang ở trạng thái {state}.")
        if action == "pause":
            if state not in ("queued", "running", "reconciling"):
                raise wrong
            self._touch(conn, task_id, state="paused", pause_reason="user")
        elif action == "cancel":
            if state not in NON_TERMINAL:
                raise wrong
            conn.execute(
                "UPDATE steps SET state = 'cancelled', lease_token = NULL, lease_expires = NULL"
                " WHERE task_id = ? AND state != 'completed'", (task_id,))
            self._touch(conn, task_id, state="cancelled", pause_reason=None)
        elif action == "grant_calls":
            if state not in NON_TERMINAL:
                raise wrong
            if not isinstance(additional_calls, int) or isinstance(additional_calls, bool) or not 1 <= additional_calls <= MAX_CAP:
                raise TransitionError("invalid_request", f"Số lượt cấp thêm phải là số nguyên từ 1 đến {MAX_CAP}.")
            self._touch(conn, task_id, cap=row["cap"] + additional_calls)
        else:  # retry
            if state != "paused":
                raise wrong
            if row["pause_reason"] == "cap_reached" and row["used"] >= row["cap"]:
                raise TransitionError("cap_reached", "Đã hết lượt gọi. Hãy cấp thêm lượt rồi thử lại.")
            if row["pause_reason"] == "source_changed":
                if checked is None or checked[0] != row["revision"]:
                    raise TransitionError("task_conflict", "Tác vụ đã thay đổi. Hãy tải lại trạng thái rồi thử lại.")
                if checked[1] is not None:
                    raise TransitionError("source_changed", (
                        f"Dữ kiện nguồn lưu trong tác vụ này không còn khớp nguồn đã lưu ({checked[1].reason}): {checked[1]} "
                        "Tác vụ chưa chạy tiếp. Nếu chữ nguồn đã đổi, hãy Hủy tác vụ, cập nhật dữ kiện của Mục rồi tạo yêu cầu mới; "
                        "nếu chỉ cần đối chiếu lại hình hoặc nhập lại tệp nguồn, làm việc đó rồi bấm Retry."))
            conn.execute(
                "UPDATE steps SET state = 'pending', error_code = NULL, lease_token = NULL, lease_expires = NULL,"
                " retries_used = 0, fallbacks_used = 0, takeovers_used = 0, run_attempts = 0"
                " WHERE task_id = ? AND state IN ('failed', 'unknown', 'cancelled')", (task_id,))
            self._touch(conn, task_id, state="queued", pause_reason=None)

    # ---- results ---------------------------------------------------------------------------------

    def _result_row(self, conn, owner_id, task_id, result_id):
        row = conn.execute(
            "SELECT r.* FROM results r JOIN tasks t ON t.task_id = r.task_id"
            " WHERE r.result_id = ? AND r.task_id = ? AND t.owner_id = ?", (result_id, task_id, owner_id)).fetchone()
        if not row:
            raise LookupError(result_id)
        return row

    def get_result(self, owner_id, task_id, result_id):
        with self.store.read() as conn:
            row = self._result_row(conn, owner_id, task_id, result_id)
            if row["payload_removed"]:
                raise TransitionError("result_payload_removed", "Nội dung kết quả đã được dọn sau khi xác nhận nhận.")
            return {"result_id": row["result_id"], "step_id": row["step_id"], "input_fingerprint": row["input_fingerprint"],
                    "created_at": row["created_at"], "payload": json.loads(row["payload_json"])}

    def receipt(self, owner_id, task_id, result_id, disposition, input_fingerprint):
        if disposition not in ("applied", "discarded"):
            raise TransitionError("invalid_request", "disposition phải là applied hoặc discarded.")
        with self.store.txn() as conn:
            row = self._result_row(conn, owner_id, task_id, result_id)
            if row["input_fingerprint"] != input_fingerprint:
                raise TransitionError("task_conflict", "Dấu vân tay đầu vào không khớp kết quả đã lưu.")
            if row["disposition"]:
                if row["disposition"] != disposition:
                    raise TransitionError("task_conflict", f"Kết quả đã được ghi nhận là {row['disposition']}.")
                return {"disposition": disposition}
            # No dependent step reads this payload yet (T05.1 has no dependencies), so it can be cleaned now.
            conn.execute("UPDATE results SET disposition = ?, payload_json = NULL, payload_removed = 1 WHERE result_id = ?",
                         (disposition, result_id))
            return {"disposition": disposition}

    # ---- worker ----------------------------------------------------------------------------------

    def reconcile(self, startup=False):
        """Close dead leases. startup=True: every lease of another service object is dead (a restart);
        otherwise only expired leases are. A reserved or dispatched call that never closed is `unknown`
        and stays counted. Each step gets one takeover per run; a second loss pauses the task."""
        now = self.clock()
        with self.store.txn() as conn:
            rows = conn.execute("SELECT * FROM steps WHERE state = 'in_flight'").fetchall()
            for step in rows:
                dead = step["lease_expires"] is None or step["lease_expires"] <= now
                if startup and step["lease_boot"] != self.boot_id and not self._owner_alive(step):
                    dead = True
                if not dead:
                    continue
                unclosed = conn.execute(
                    "UPDATE attempts SET state = 'unknown', finished_at = ? WHERE step_id = ? AND state IN ('reserved', 'dispatched')",
                    (utc_now(), step["step_id"])).rowcount
                task = conn.execute("SELECT * FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
                if task["state"] == "cancelled":
                    continue
                if not unclosed:
                    conn.execute("UPDATE steps SET state = 'pending', lease_token = NULL, lease_expires = NULL WHERE step_id = ?", (step["step_id"],))
                elif step["takeovers_used"] < 1:
                    conn.execute(
                        "UPDATE steps SET state = 'pending', lease_token = NULL, lease_expires = NULL, takeovers_used = takeovers_used + 1,"
                        " run_attempts = 0 WHERE step_id = ?", (step["step_id"],))
                else:
                    conn.execute("UPDATE steps SET state = 'unknown', lease_token = NULL, lease_expires = NULL WHERE step_id = ?", (step["step_id"],))
                    if task["state"] != "paused" or task["pause_reason"] == "user":
                        self._touch(conn, task["task_id"], state="paused", pause_reason="recovery_exhausted")
            # After a restart nothing is running any more: an unpaused task waits in the queue again.
            for task in conn.execute("SELECT * FROM tasks WHERE state IN ('running', 'reconciling')").fetchall():
                live = conn.execute("SELECT 1 FROM steps WHERE task_id = ? AND state = 'in_flight'", (task["task_id"],)).fetchone()
                if live and not startup:
                    continue
                self._settle_task(conn, task["task_id"])

    @staticmethod
    def _owner_alive(step):
        """A lease of another service object is live only if its process still exists. The same pid
        with another boot id is a previous object of this process (a restart), so it is dead."""
        pid = step["lease_pid"]
        if not pid or pid == os.getpid():
            return False
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True  # exists, owned by someone else
        return True

    def _settle_task(self, conn, task_id):
        """completed if every step is, queued if work remains, paused (source_changed) if only refused steps are left, else leave the state alone."""
        task = conn.execute("SELECT state, pause_reason FROM tasks WHERE task_id = ?", (task_id,)).fetchone()
        steps = [row["state"] for row in conn.execute("SELECT state FROM steps WHERE task_id = ?", (task_id,)).fetchall()]
        if task["state"] in ("cancelled", "completed"):
            return
        if steps and all(state == "completed" for state in steps):
            self._touch(conn, task_id, state="completed", pause_reason=None)
        elif task["state"] in ("running", "reconciling") and "failed" in steps and not any(state in ("pending", "in_flight") for state in steps):
            # A step that stopped on its source facts leaves the task running (FF2, F3), so the other steps still run; every other failure paused the
            # task when it happened. Once nothing is left to run, the task waits for the person.
            self._touch(conn, task_id, state="paused", pause_reason="source_changed")
        elif task["state"] in ("running", "reconciling") and any(state == "pending" for state in steps):
            self._touch(conn, task_id, state="queued")

    def _claim(self):
        now = self.clock()
        with self.store.txn() as conn:
            row = conn.execute(
                "SELECT s.*, t.task_id AS tid FROM steps s JOIN tasks t ON t.task_id = s.task_id"
                " WHERE t.state IN ('queued', 'running') AND s.state = 'pending' ORDER BY t.seq, s.position LIMIT 1").fetchone()
            if not row:
                return None
            token = new_id()
            conn.execute(
                "UPDATE steps SET state = 'in_flight', lease_token = ?, lease_boot = ?, lease_pid = ?, lease_expires = ?, error_code = NULL"
                " WHERE step_id = ?", (token, self.boot_id, os.getpid(), now + self.lease_ttl, row["step_id"]))
            task = conn.execute("SELECT state FROM tasks WHERE task_id = ?", (row["task_id"],)).fetchone()
            if task["state"] != "running":
                self._touch(conn, row["task_id"], state="running")
            step = dict(row)
            step.pop("tid")
            step["lease_token"] = token
            step["input"] = json.loads(step["input_json"])
            return step

    def _renew(self, step):
        """Extend a lease that is still ours and still running. An expired lease is lost: it is never revived."""
        now = self.clock()
        with self.store.txn() as conn:
            return conn.execute(
                "UPDATE steps SET lease_expires = ? WHERE step_id = ? AND lease_token = ? AND state = 'in_flight' AND lease_expires > ?",
                (now + self.lease_ttl, step["step_id"], step["lease_token"], now)).rowcount == 1

    def _renewer(self, step):
        stop = threading.Event()

        def beat():
            while not stop.wait(self.lease_ttl / 3):
                try:
                    if not self._renew(step):
                        return  # lost: the next boundary (reserve, dispatch, commit) refuses this worker
                except Exception:  # a busy store must not end the heartbeat; the next beat retries
                    continue
        thread = threading.Thread(target=beat, daemon=True)
        if self.heartbeat:
            thread.start()
        return stop

    def _holds(self, conn, step):
        """The token is ours, the step still runs and the lease has not expired at this instant, even if
        reconcile has not looked at it yet (#67): a worker past its lease must not send, extend or write."""
        return conn.execute("SELECT 1 FROM steps WHERE step_id = ? AND lease_token = ? AND state = 'in_flight' AND lease_expires > ?",
                            (step["step_id"], step["lease_token"], self.clock())).fetchone() is not None

    def _release(self, conn, step):
        """Give the step back (still ours): used when sending is blocked by a pause or the cap."""
        if self._holds(conn, step):
            conn.execute("UPDATE steps SET state = 'pending', lease_token = NULL, lease_expires = NULL WHERE step_id = ?", (step["step_id"],))

    def _reserve(self, step, kind, route):
        """One transaction: lease valid, task running, cap not reached -> count the call and record it."""
        with self.store.txn() as conn:
            if not self._holds(conn, step):
                return "lost", None
            task = conn.execute("SELECT * FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
            if task["state"] != "running":
                self._release(conn, step)
                self._settle_task(conn, step["task_id"])
                return "blocked", None
            if task["used"] >= task["cap"]:
                self._release(conn, step)
                self._touch(conn, step["task_id"], state="paused", pause_reason="cap_reached")
                return "cap", None
            attempt_id = new_id()
            conn.execute(
                "INSERT INTO attempts (attempt_id, step_id, task_id, provider, model, kind, state, reserved_at)"
                " VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?)",
                (attempt_id, step["step_id"], step["task_id"], route.provider, route.model, kind, utc_now()))
            bump = {"retry": "retries_used = retries_used + 1,", "fallback": "fallbacks_used = fallbacks_used + 1,"}.get(kind, "")
            conn.execute(f"UPDATE steps SET {bump} run_attempts = run_attempts + 1 WHERE step_id = ?", (step["step_id"],))
            self._touch(conn, step["task_id"], used=task["used"] + 1)
            return "ok", attempt_id

    def _dispatch(self, step, attempt_id):
        """reserved -> dispatched, only while the lease holds and the task still runs. Else nothing was sent."""
        with self.store.txn() as conn:
            task = conn.execute("SELECT state, pause_reason FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
            # A pause by the user or a failure stops sending; a pause because the cap is reached does not
            # cancel calls already reserved within it.
            open_to_send = task["state"] == "running" or (task["state"] == "paused" and task["pause_reason"] == "cap_reached")
            if self._holds(conn, step) and open_to_send:
                conn.execute("UPDATE attempts SET state = 'dispatched', dispatched_at = ? WHERE attempt_id = ? AND state = 'reserved'",
                             (utc_now(), attempt_id))
                return True
            # Certain not to have been sent: close the attempt and give the call back.
            closed = conn.execute("UPDATE attempts SET state = 'failed', finished_at = ?, error_code = 'aborted_before_dispatch' WHERE attempt_id = ? AND state = 'reserved'",
                                  (utc_now(), attempt_id)).rowcount
            if closed:  # reconcile may already have made it `unknown`: that call stays counted
                task = conn.execute("SELECT used FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
                if task["used"] > 0:
                    self._touch(conn, step["task_id"], used=task["used"] - 1)
            self._release(conn, step)
            self._settle_task(conn, step["task_id"])
            return False

    def _commit_success(self, step, attempt_id, output):
        with self.store.txn() as conn:
            now = utc_now()
            conn.execute("UPDATE attempts SET state = 'succeeded', finished_at = ?, input_tokens = ?, output_tokens = ?, cost = ? WHERE attempt_id = ?",
                         (now, output.input_tokens, output.output_tokens, output.cost, attempt_id))
            if not self._holds(conn, step):
                return False  # late or cancelled: the provider answered (counted), the result is dropped
            result_id = new_id()
            conn.execute("INSERT INTO results (result_id, step_id, task_id, input_fingerprint, created_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)",
                         (result_id, step["step_id"], step["task_id"], step["input_fingerprint"], now, canonical(output.payload)))
            conn.execute("UPDATE steps SET state = 'completed', result_id = ?, lease_token = NULL, lease_expires = NULL, error_code = NULL WHERE step_id = ?",
                         (result_id, step["step_id"]))
            self._settle_task(conn, step["task_id"])
            return True

    def _commit_failure(self, step, attempt_id, error, routes, route, refused=0, bad=0):
        """Close the attempt on `route`, then decide: retry, fallback, or pause. Returns the next (kind, route, wait) or None.
        refused, bad: 429s and unusable answers this worker has seen on the step so far, this one included. On the first route each of
        the two gets a retry of its own, because a large answer thrown away is often followed by a 429. A 429 costs no call, so a step
        still spends at most STEP_CALLS. After a takeover the counts restart at 0 and the stored counters only allow less."""
        with self.store.txn() as conn:
            open_call = conn.execute("SELECT 1 FROM attempts WHERE attempt_id = ? AND state = 'dispatched'", (attempt_id,)).fetchone()
            conn.execute("UPDATE attempts SET state = 'failed', finished_at = ?, error_code = ?, input_tokens = ?, output_tokens = ? WHERE attempt_id = ?",
                         (utc_now(), error.code, error.input_tokens, error.output_tokens, attempt_id))
            if error.retry_after is not None and open_call:
                # A 429 is a refusal: no answer was generated, so the call goes back to the budget (owner's decision 2026-12-24).
                # A call reconcile already closed as `unknown` stays counted. The tries of a step stay bounded by its own counters.
                self._touch(conn, step["task_id"], used=conn.execute("SELECT used FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()["used"] - 1)
            if not self._holds(conn, step):
                return None
            fresh = conn.execute("SELECT retries_used, fallbacks_used FROM steps WHERE step_id = ?", (step["step_id"],)).fetchone()
            if error.kind == "transient":
                # A provider that asked for longer than BACKOFF_CAP is never retried sooner than it asked: skip the
                # retry (no call, no wait) and fall back, or pause. A fallback also ends the retry's chance, so the
                # asked route is not called again right after.
                too_long = error.retry_after is not None and error.retry_after > BACKOFF_CAP
                own_retry = error.retry_after is not None and refused == 1 and fresh["retries_used"] <= bad
                if (fresh["retries_used"] < 1 or own_retry) and fresh["fallbacks_used"] < 1 and not too_long:
                    return "retry", routes[0], min(error.retry_after or 0.0, BACKOFF_CAP)
                if len(routes) > 1 and fresh["fallbacks_used"] < 1:
                    return "fallback", routes[1], 0.0
                # Nothing is left after the fallback, so an overloaded one gets a second and last try (owner's decision
                # 2026-12-23). Counted in fallbacks_used, which survives a restart. Without a call left in the cap the
                # step pauses on the outage itself, not on the cap.
                task = conn.execute("SELECT used, cap FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
                if error.overloaded and len(routes) > 1 and route == routes[1] and fresh["fallbacks_used"] < 2 and task["used"] < task["cap"]:
                    return "fallback", route, BACKOFF_DEFAULT
                reason = "provider_error"
            elif error.kind == "invalid_output":
                # One automatic retry on the first route (owner's decision 2026-12-24), unless an outage already used the step's retry.
                # Without a call left in the cap the step pauses on the bad answer itself, not on the cap.
                task = conn.execute("SELECT used, cap FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
                if bad == 1 and fresh["retries_used"] <= refused and fresh["fallbacks_used"] < 1 and task["used"] < task["cap"]:
                    return "retry", routes[0], 0.0
                reason = "invalid_output"
            else:
                reason = "configuration_error"
            self._fail_step(conn, step, error.code, reason)
            return None

    @staticmethod
    def _fail_step(conn, step, code, reason):
        conn.execute("UPDATE steps SET state = 'failed', error_code = ?, lease_token = NULL, lease_expires = NULL WHERE step_id = ?",
                     (code, step["step_id"]))
        task = conn.execute("SELECT state FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
        if task["state"] in ("queued", "running", "reconciling"):
            TaskService._touch(conn, step["task_id"], state="paused", pause_reason=reason)

    def _stop_step_on_source(self, conn, step, code):
        """The step's source facts are refused: it fails with the refusal's code (no call was reserved), and only it. The task is not paused here, so the
        steps that do not depend on it still run; `_settle_task` pauses it as `source_changed` when none is left (FF2, F3)."""
        conn.execute("UPDATE steps SET state = 'failed', error_code = ?, lease_token = NULL, lease_expires = NULL WHERE step_id = ?", (code, step["step_id"]))
        self._settle_task(conn, step["task_id"])

    def _still_running(self, step):
        with self.store.txn() as conn:
            task = conn.execute("SELECT state FROM tasks WHERE task_id = ?", (step["task_id"],)).fetchone()
            return self._holds(conn, step) and task["state"] == "running"

    def _wait(self, step, seconds):
        """The backoff before a retry or a second fallback try: no call and no budget while it lasts; it ends at once when the step is cancelled, paused or
        loses its lease (the reserve that follows then sends nothing and settles the step)."""
        remaining = seconds
        while remaining > 1e-9 and self._still_running(step):
            part = min(remaining, BACKOFF_SLICE)
            self.sleep(part)
            remaining -= part

    def run_next(self, executor):
        """Claim one pending step and drive it to a checkpoint. False when nothing is runnable."""
        step = self._claim()
        if step is None:
            return False
        self._fault("before_reserve")
        stop = self._renewer(step)
        try:
            self._drive(step, executor)
        finally:
            stop.set()
        return True

    def _owner_of(self, task_id):
        with self.store.read() as conn:
            return conn.execute("SELECT owner_id FROM tasks WHERE task_id = ?", (task_id,)).fetchone()["owner_id"]

    def _with_current_facts(self, step):
        """The step as it runs: its source facts checked again now and replaced by the server's own (S5.1a). A task stored before its source
        was extracted again, or with an input changed on disk, carries text the server may no longer vouch for."""
        facts = step["input"].get("source_facts")
        if not facts:
            return step
        return {**step, "input": {**step["input"], "source_facts": source_facts.verify_facts(self._owner_of(step["task_id"]), facts)}}

    def _drive(self, step, executor):
        try:
            step = self._with_current_facts(step)
        except Exception as error:  # nothing was reserved or sent: the step stops before any call, the task waits for the person
            code = error.reason if isinstance(error, source_facts.FactRejected) else "source_check_failed"
            with self.store.txn() as conn:
                if self._holds(conn, step):
                    self._stop_step_on_source(conn, step, code)
            return
        try:
            routes = executor.routes(step)
            if not routes:
                raise ExecutorError("configuration", "llm_configuration_error", "Không có tuyến nhà cung cấp khả dụng.")
        except Exception as error:  # nothing was reserved or sent: stop without spending a call
            code = error.code if isinstance(error, ExecutorError) else "executor_failed"
            with self.store.txn() as conn:
                if self._holds(conn, step):
                    self._fail_step(conn, step, code, "configuration_error")
            return
        kind, route = ("recovery" if step["takeovers_used"] > 0 and step["run_attempts"] == 0 else "initial"), routes[0]
        wait, refused, bad = 0.0, 0, 0
        while True:
            if wait:
                self._wait(step, wait)
            outcome, attempt_id = self._reserve(step, kind, route)
            if outcome != "ok":
                return
            self._fault("after_reserve")
            if not self._dispatch(step, attempt_id):
                return
            self._fault("after_dispatch")
            try:
                output = executor.run(step, route)
            except ExecutorError as error:
                failure = error
            except Exception as error:  # unexpected provider/adapter failure: stop, never improvise
                failure = ExecutorError("configuration", "executor_failed", type(error).__name__)
            else:
                self._fault("before_commit")
                self._commit_success(step, attempt_id, output)
                self._fault("after_commit")
                return
            refused += failure.retry_after is not None
            bad += failure.kind == "invalid_output"
            following = self._commit_failure(step, attempt_id, failure, routes, route, refused, bad)
            if following is None:
                return
            kind, route, wait = following
