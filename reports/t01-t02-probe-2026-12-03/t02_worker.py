"""T02 PROBE — one real OS process: claim a step, increment the persistent counter
BEFORE calling the (fake) provider, sleep to simulate the network call, then try to
save. If --slow, sleeps long enough for the supervisor's TTL reconcile to steal the
lease out from under it while it's still alive (tests the late-result path without
needing a kill).
"""
import sys
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import t02_store as store  # noqa: E402

store_path = Path(sys.argv[1])
worker_id = sys.argv[2]
step_id = sys.argv[3]
slow = "--slow" in sys.argv

lease_token = str(uuid.uuid4())
if not store.claim(store_path, worker_id, step_id, lease_token):
    print(f"[{worker_id}] LOST RACE — could not claim {step_id}")
    sys.exit(2)

counter_after_send = store.increment_counter(store_path)
print(f"[{worker_id}] claimed {step_id}, sent to provider, counter now {counter_after_send} (not saved yet)")

time.sleep(6 if slow else 2)  # the fake provider "thinking"

ok = store.save_result_if_still_owner(store_path, worker_id, step_id, lease_token, f"result-by-{worker_id}")
if ok:
    print(f"[{worker_id}] SAVED result for {step_id}")
    sys.exit(0)
else:
    print(f"[{worker_id}] LATE RESULT DISCARDED for {step_id} — no longer the owner")
    sys.exit(3)
