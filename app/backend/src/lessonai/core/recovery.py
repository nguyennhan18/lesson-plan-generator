"""Durable owner for self-study tasks (ADR 0016).

The 24 h owner session (core.ownership) stays as it is. A separate recovery credential, kept as a hash
on the server and as a host-only HttpOnly cookie in the browser, links each new session to the same
durable owner for 180 days after the last successful use. No transfer between profiles.
"""
import hashlib
import secrets
import threading
import time

from fastapi import Depends, HTTPException, Request, Response

from lessonai.core.ownership import require_owner
from lessonai.core.signing import config_dir
from lessonai.core.task_store import TaskStore, new_id, utc_now

COOKIE = "lessonai_recovery"
COOKIE_PATH = "/api/v1/self-study"
TTL_SECONDS = 180 * 86400

_stores = {}
_stores_lock = threading.Lock()  # opening a store migrates its file: one caller does it, the others wait for that store


def get_store():
    """The one store of this configuration directory. Requests run on separate threads: the first ones at once still create
    (and migrate) the file exactly once, and a store that failed to open is never cached, so the next caller tries again."""
    path = (config_dir() / "self_study.sqlite3").resolve()
    with _stores_lock:
        if path not in _stores:
            _stores[path] = TaskStore(path)
        return _stores[path]


def digest(secret):
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def _error(status, code, message):
    return HTTPException(status, detail={"code": code, "message": message})


def _set_cookie(request, response, credential):
    response.set_cookie(COOKIE, credential, max_age=TTL_SECONDS, path=COOKIE_PATH, httponly=True,
                        samesite="strict", secure=request.url.scheme == "https")


def owner_of_session(store, session_token):
    with store.read() as conn:
        row = conn.execute(
            "SELECT o.owner_id FROM session_links l JOIN owners o ON o.owner_id = l.owner_id"
            " WHERE l.session_hash = ? AND o.revoked_at IS NULL AND (o.expires_at IS NULL OR o.expires_at > ?)",
            (digest(session_token), time.time())).fetchone()
    return row["owner_id"] if row else None


def enroll(request: Request, response: Response, session_token: str):
    store = get_store()
    credential = secrets.token_urlsafe(32)
    owner_id = new_id()
    with store.txn() as conn:
        linked = conn.execute(
            "SELECT 1 FROM session_links l JOIN owners o ON o.owner_id = l.owner_id"
            " WHERE l.session_hash = ? AND o.revoked_at IS NULL AND (o.expires_at IS NULL OR o.expires_at > ?)",
            (digest(session_token), time.time())).fetchone()
        if linked:  # a second tab on the same session gets the same link, not a second owner
            return "enrolled"
        conn.execute("INSERT INTO owners (owner_id, recovery_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (owner_id, digest(credential), utc_now(), time.time() + TTL_SECONDS))
        conn.execute("INSERT OR REPLACE INTO session_links (session_hash, owner_id, created_at) VALUES (?, ?, ?)",
                     (digest(session_token), owner_id, utc_now()))
    _set_cookie(request, response, credential)
    return "enrolled"


def bind(request: Request, response: Response, session_token: str):
    credential = request.cookies.get(COOKIE)
    if not credential:
        raise _error(401, "recovery_required", "Trình duyệt này chưa có quyền khôi phục. Hãy bắt đầu mới nếu muốn tạo tác vụ.")
    store = get_store()
    with store.txn() as conn:
        row = conn.execute("SELECT owner_id, expires_at FROM owners WHERE recovery_hash = ? AND revoked_at IS NULL",
                           (digest(credential),)).fetchone()
        if not row or row["expires_at"] is None or row["expires_at"] <= time.time():
            response_error = _error(401, "recovery_unavailable", "Quyền khôi phục đã hết hạn, bị thu hồi hoặc không hợp lệ. Tác vụ cũ không mở lại được từ trình duyệt này.")
            response_error.headers = {"Set-Cookie": f"{COOKIE}=; Max-Age=0; Path={COOKIE_PATH}; HttpOnly; SameSite=strict"}
            raise response_error
        conn.execute("UPDATE owners SET expires_at = ? WHERE owner_id = ?", (time.time() + TTL_SECONDS, row["owner_id"]))
        conn.execute("INSERT OR REPLACE INTO session_links (session_hash, owner_id, created_at) VALUES (?, ?, ?)",
                     (digest(session_token), row["owner_id"], utc_now()))
    _set_cookie(request, response, credential)
    return "bound"


def revoke(response: Response, session_token: str):
    store = get_store()
    owner_id = owner_of_session(store, session_token)
    if not owner_id:
        raise _error(401, "recovery_required", "Phiên này chưa liên kết với quyền khôi phục nào.")
    with store.txn() as conn:
        conn.execute("UPDATE owners SET revoked_at = ?, recovery_hash = NULL WHERE owner_id = ?", (utc_now(), owner_id))
        conn.execute("DELETE FROM session_links WHERE owner_id = ?", (owner_id,))
    response.delete_cookie(COOKIE, path=COOKIE_PATH)
    return "revoked"


def require_durable_owner(session_token: str = Depends(require_owner)):
    owner_id = owner_of_session(get_store(), session_token)
    if not owner_id:
        raise _error(401, "recovery_required", "Phiên này chưa liên kết với quyền khôi phục. Hãy khôi phục hoặc bắt đầu mới.")
    return owner_id
