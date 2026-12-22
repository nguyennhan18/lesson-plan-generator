"""Probe-only: competing OS processes reserve one shared budget before sending."""
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory


def attempt(root, attempt_id, kind, step):
    with closing(sqlite3.connect(root / "budget.db", timeout=5)) as budget:
        with budget:
            budget.execute("BEGIN IMMEDIATE")
            admission = budget.execute(
                "UPDATE budget SET used = used + 1 WHERE used < cap"
            )
            if admission.rowcount == 0:
                print(f"{kind} {step} rejected: cap_reached")
                return 2
            budget.execute("INSERT INTO attempts VALUES (?, ?, ?)", (attempt_id, kind, step))

    # Independent fake-provider receipt. Verify the reservation is visible to
    # a new connection before the receipt. No network or real LLM.
    with closing(sqlite3.connect(root / "budget.db")) as budget:
        assert budget.execute("SELECT 1 FROM attempts WHERE id = ?", (attempt_id,)).fetchone()
    with closing(sqlite3.connect(root / "provider.db", timeout=5)) as provider, provider:
        provider.execute("INSERT INTO receipts VALUES (?)", (attempt_id,))
    print(f"{kind} {step} sent: {attempt_id}")
    return 0


def start(root, attempt_id, kind, step):
    return subprocess.Popen(
        [sys.executable, __file__, str(root), attempt_id, kind, step],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
    )


def release(worker):
    assert worker.stdin is not None
    worker.stdin.write("go\n")
    worker.stdin.flush()


def finish(worker):
    output, _ = worker.communicate(timeout=10)
    print(output.strip())
    return worker.returncode


def main():
    print(f"Python {sys.version.split()[0]}, SQLite {sqlite3.sqlite_version}, fake provider")
    with TemporaryDirectory(prefix="lessonai-cap-") as folder:
        root = Path(folder)
        with closing(sqlite3.connect(root / "budget.db")) as budget, budget:
            budget.executescript("""
                CREATE TABLE budget (cap INTEGER, used INTEGER CHECK (used BETWEEN 0 AND cap));
                INSERT INTO budget VALUES (3, 0);
                CREATE TABLE attempts (id TEXT PRIMARY KEY, kind TEXT, step TEXT);
            """)
        with closing(sqlite3.connect(root / "provider.db")) as provider, provider:
            provider.execute("CREATE TABLE receipts (id TEXT PRIMARY KEY)")

        for attempt_id, kind in (("call-1", "initial"), ("call-2", "fallback")):
            with start(root, attempt_id, kind, "s1") as worker:
                assert worker.stdout.readline() == "ready\n"
                release(worker)
                assert finish(worker) == 0

        # Use different steps so lease contention cannot mask a budget race.
        with start(root, "call-3a", "retry", "s1") as first, start(root, "call-3b", "retry", "s2") as second:
            assert first.stdout.readline() == second.stdout.readline() == "ready\n"
            release(first)
            release(second)
            assert sorted([finish(first), finish(second)]) == [0, 2]

        # A fresh process represents Retry with no cached state.
        with start(root, "call-4", "retry", "s1") as worker:
            assert worker.stdout.readline() == "ready\n"
            release(worker)
            assert finish(worker) == 2

        with closing(sqlite3.connect(root / "budget.db")) as budget:
            cap, used = budget.execute("SELECT cap, used FROM budget").fetchone()
            attempts = dict(budget.execute("SELECT id, kind FROM attempts"))
        with closing(sqlite3.connect(root / "provider.db")) as provider:
            receipts = {row[0] for row in provider.execute("SELECT id FROM receipts")}
        assert used == cap == len(attempts) == len(receipts) == 3
        assert sorted(attempts.values()) == ["fallback", "initial", "retry"]
        assert attempts.keys() == receipts and "call-4" not in receipts
        print(f"PASS: cap={cap}, used={used}, reservations={len(attempts)}, receipts={len(receipts)}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        _, root, attempt_id, kind, step = sys.argv
        print("ready", flush=True)
        assert sys.stdin.readline() == "go\n"
        sys.exit(attempt(Path(root), attempt_id, kind, step))
    main()
