"""SQLite store for self-study tasks, steps, attempts, results and recovery owners (ADR 0016).

One short transaction per operation, a fresh connection each time, so several processes and threads
can share the file. A migration runs in one transaction after a consistent copy of an existing file;
if it fails nothing is half-applied and the store refuses to open (StoreMigrationError).
"""
import sqlite3
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

BUSY_TRIES = 4

MIGRATIONS = [
    (
        """CREATE TABLE owners (
            owner_id TEXT PRIMARY KEY,
            recovery_hash TEXT UNIQUE,
            created_at TEXT NOT NULL,
            expires_at REAL,
            revoked_at TEXT)""",
        """CREATE TABLE session_links (
            session_hash TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL REFERENCES owners(owner_id),
            created_at TEXT NOT NULL)""",
        """CREATE TABLE tasks (
            task_id TEXT PRIMARY KEY,
            seq INTEGER UNIQUE,
            owner_id TEXT NOT NULL REFERENCES owners(owner_id),
            revision INTEGER NOT NULL,
            state TEXT NOT NULL,
            pause_reason TEXT,
            targets_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            estimated INTEGER NOT NULL,
            cap INTEGER NOT NULL,
            used INTEGER NOT NULL CHECK (used >= 0),
            max_cap INTEGER NOT NULL)""",
        "CREATE INDEX tasks_owner ON tasks(owner_id, seq)",
        """CREATE TABLE steps (
            step_id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL REFERENCES tasks(task_id),
            position INTEGER NOT NULL,
            lesson_id TEXT NOT NULL,
            item_id TEXT,
            kind TEXT NOT NULL,
            depends_on_json TEXT NOT NULL,
            input_fingerprint TEXT NOT NULL,
            input_json TEXT NOT NULL,
            state TEXT NOT NULL,
            result_id TEXT,
            error_code TEXT,
            lease_token TEXT,
            lease_boot TEXT,
            lease_pid INTEGER,
            lease_expires REAL,
            retries_used INTEGER NOT NULL DEFAULT 0,
            fallbacks_used INTEGER NOT NULL DEFAULT 0,
            takeovers_used INTEGER NOT NULL DEFAULT 0,
            run_attempts INTEGER NOT NULL DEFAULT 0)""",
        "CREATE INDEX steps_task ON steps(task_id, position)",
        """CREATE TABLE attempts (
            attempt_id TEXT PRIMARY KEY,
            step_id TEXT NOT NULL REFERENCES steps(step_id),
            task_id TEXT NOT NULL REFERENCES tasks(task_id),
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            kind TEXT NOT NULL,
            state TEXT NOT NULL,
            reserved_at TEXT NOT NULL,
            dispatched_at TEXT,
            finished_at TEXT,
            input_tokens INTEGER,
            output_tokens INTEGER,
            cost REAL,
            error_code TEXT)""",
        """CREATE TABLE results (
            result_id TEXT PRIMARY KEY,
            step_id TEXT NOT NULL REFERENCES steps(step_id),
            task_id TEXT NOT NULL REFERENCES tasks(task_id),
            input_fingerprint TEXT NOT NULL,
            created_at TEXT NOT NULL,
            payload_json TEXT,
            payload_removed INTEGER NOT NULL DEFAULT 0,
            disposition TEXT)""",
        """CREATE TABLE idempotency (
            owner_id TEXT NOT NULL,
            scope TEXT NOT NULL,
            request_id TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            task_id TEXT,
            response_json TEXT,
            PRIMARY KEY (owner_id, scope, request_id))""",
    ),
]


class StoreMigrationError(RuntimeError):
    pass


class StoreBusy(RuntimeError):
    pass


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def new_id():
    return str(uuid.uuid4())


def _is_busy(error):
    text = str(error).lower()
    return "locked" in text or "busy" in text


class TaskStore:
    def __init__(self, path, migrations=None):
        self.path = Path(path)
        self.migrations = MIGRATIONS if migrations is None else migrations
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._migrate()

    def _connect(self):
        conn = sqlite3.connect(self.path, timeout=5.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def schema_version(self):
        conn = self._connect()
        try:
            return conn.execute("PRAGMA user_version").fetchone()[0]
        finally:
            conn.close()

    def _migrate(self):
        conn = self._connect()
        try:
            conn.execute("PRAGMA journal_mode = WAL")
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            target = len(self.migrations)
            if version >= target:
                return
            has_content = conn.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0] > 0
            if has_content:
                stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
                backup = self.path.with_name(f"{self.path.name}.bak-v{version}-{stamp}")
                copy = sqlite3.connect(backup)
                try:
                    conn.backup(copy)  # consistent snapshot, safe while others write
                finally:
                    copy.close()
            try:
                conn.execute("BEGIN IMMEDIATE")
                for number in range(version, target):
                    for statement in self.migrations[number]:
                        conn.execute(statement)
                conn.execute(f"PRAGMA user_version = {target}")
                conn.execute("COMMIT")
            except sqlite3.Error as error:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise StoreMigrationError(f"Không nâng cấp được kho tác vụ từ bản {version} lên {target}: {error}") from error
        finally:
            conn.close()

    @contextmanager
    def txn(self):
        """BEGIN IMMEDIATE ... COMMIT. A busy file is retried a few times, then StoreBusy."""
        conn = self._connect()
        try:
            for attempt in range(BUSY_TRIES):
                try:
                    conn.execute("BEGIN IMMEDIATE")
                    break
                except sqlite3.OperationalError as error:
                    if not _is_busy(error):
                        raise
                    if attempt == BUSY_TRIES - 1:
                        raise StoreBusy("Kho tác vụ đang bận. Hãy thử lại sau ít giây.") from error
                    time.sleep(0.05 * (attempt + 1))
            try:
                yield conn
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
            else:
                conn.execute("COMMIT")
        finally:
            conn.close()

    @contextmanager
    def read(self):
        conn = self._connect()
        try:
            yield conn
        finally:
            conn.close()

    def create_owner(self):
        """A durable owner with no recovery credential yet (see core.recovery)."""
        owner_id = new_id()
        with self.txn() as conn:
            conn.execute("INSERT INTO owners (owner_id, created_at) VALUES (?, ?)", (owner_id, utc_now()))
        return owner_id
