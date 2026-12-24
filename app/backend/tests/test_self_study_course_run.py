"""T12 (#74): one task over several Bài học uses the T05 engine unchanged: shared cap, checkpoints and takeover. Fake provider."""
import threading
import uuid

import pytest

from lessonai.core.task_store import TaskStore
from lessonai.services.self_study.tasks import ExecutorError, TaskService, TransitionError
from test_self_study_tasks import Crash, FakeProvider, crash_at, new_owner, run_all  # same fixtures as the single-lesson tests

LESSONS = [str(uuid.uuid4()) for _ in range(3)]
ITEMS = ["a", "b"]


class LessonProvider(FakeProvider):
    """Remembers which Bài học each call served, in call order."""
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.served = []

    def run(self, step, route):
        self.served.append((step["lesson_id"], step["item_id"]))
        return super().run(step, route)


@pytest.fixture
def store(tmp_path):
    return TaskStore(tmp_path / "course.sqlite3")


def course_input(cap, lessons=LESSONS, request_id=None):
    return {
        "targets": [{"kind": "scenes", "lesson_id": lesson, "outline_version_id": str(uuid.uuid4()), "item_ids": ITEMS, "source_facts": []} for lesson in lessons],
        "initial_cap": cap, "request_id": request_id or str(uuid.uuid4()),
    }


def pending(task):
    """What the course screen lists as not created: (lesson, Mục) of every step that is not done."""
    return [(step["lesson_id"], step["item_id"]) for step in task["steps"] if step["state"] != "completed"]


def test_estimate_counts_every_selected_lesson_and_one_lesson_is_the_same_engine(store):
    service = TaskService(store)
    assert service.estimate(course_input(1)["targets"]) == {"estimated": 6, "suggested_cap": 12, "max_cap": 100}
    assert service.estimate(course_input(1, LESSONS[:1])["targets"])["estimated"] == 2  # a single lesson, a group and a whole course share one path
    owner = new_owner(service)
    task = service.create_task(owner, course_input(12, LESSONS[:2]))
    assert [(s["lesson_id"], s["item_id"]) for s in task["steps"]] == [(l, i) for l in LESSONS[:2] for i in ITEMS]


def test_the_cap_covers_all_lessons_pauses_at_the_exact_step_and_names_what_is_missing(store):
    service = TaskService(store)
    owner, provider = new_owner(service), LessonProvider()
    task = service.create_task(owner, course_input(cap=4))
    run_all(service, provider)
    paused = service.get_task(owner, task["task_id"])
    assert (paused["state"], paused["pause_reason"]) == ("paused", "cap_reached") and paused["budget"]["used"] == 4
    assert provider.served == [(LESSONS[0], "a"), (LESSONS[0], "b"), (LESSONS[1], "a"), (LESSONS[1], "b")]
    assert pending(paused) == [(LESSONS[2], "a"), (LESSONS[2], "b")]  # lessons 1 and 2 are whole; lesson 3 is named as not created
    with pytest.raises(TransitionError) as caught:
        service.act(owner, task["task_id"], str(uuid.uuid4()), paused["revision"], "retry")
    assert caught.value.code == "cap_reached" and len(provider.served) == 4  # Retry alone neither resets the counter nor calls

    granted = service.act(owner, task["task_id"], str(uuid.uuid4()), paused["revision"], "grant_calls", additional_calls=2)
    resumed = service.act(owner, task["task_id"], str(uuid.uuid4()), granted["revision"], "retry")
    run_all(service, provider)
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "completed" and done["budget"]["used"] == 6
    assert provider.served[4:] == [(LESSONS[2], "a"), (LESSONS[2], "b")], "the finished lessons were not run again"


def test_a_restart_in_the_middle_keeps_finished_lessons_and_takes_over_only_the_running_step(store):
    first = TaskService(store)
    owner, provider = new_owner(first), LessonProvider()
    task = first.create_task(owner, course_input(cap=20))
    for _ in range(3):  # lesson 1 whole, then lesson 2's first Mục
        first.run_next(provider)
    crash_at(first, "after_dispatch")
    with pytest.raises(Crash):  # the process dies while lesson 2's second Mục is out
        first.run_next(provider)

    restarted = TaskService(store)
    restarted.reconcile(startup=True)
    after = restarted.get_task(owner, task["task_id"])
    done = [(s["lesson_id"], s["item_id"]) for s in after["steps"] if s["state"] == "completed"]
    assert done == [(LESSONS[0], "a"), (LESSONS[0], "b"), (LESSONS[1], "a")], "finished work is kept as it was"
    assert [(s["lesson_id"], s["item_id"]) for s in after["steps"] if s["state"] == "pending"][0] == (LESSONS[1], "b")
    assert after["budget"]["used"] == 4, "the call that was out stays counted"

    run_all(restarted, provider)
    final = restarted.get_task(owner, task["task_id"])
    assert final["state"] == "completed" and final["budget"]["used"] == 7  # six steps plus the one recovered call
    reran = [pair for pair in provider.served[3:]]
    assert reran == [(LESSONS[1], "b"), (LESSONS[2], "a"), (LESSONS[2], "b")]
    assert [a["kind"] for a in restarted.list_attempts(task["task_id"]) if (a["step_id"] == next(s["step_id"] for s in final["steps"] if (s["lesson_id"], s["item_id"]) == (LESSONS[1], "b")))] == ["initial", "recovery"]


def test_two_workers_never_run_the_same_lesson_step_twice(store):
    one, two = TaskService(store), TaskService(store)
    owner = new_owner(one)
    provider = LessonProvider()
    provider.sleep = 0.02
    task = one.create_task(owner, course_input(cap=20))

    def work(service):
        while service.run_next(provider):
            pass

    threads = [threading.Thread(target=work, args=(service,)) for service in (one, two)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert sorted(provider.served) == sorted((l, i) for l in LESSONS for i in ITEMS)  # each step exactly once, across both workers
    assert one.get_task(owner, task["task_id"])["budget"]["used"] == 6


def test_a_bad_answer_in_one_lesson_pauses_the_run_and_the_finished_lessons_stay_as_they_were(store):
    service = TaskService(store)
    owner = new_owner(service)
    provider = LessonProvider()
    provider.script = [None, None, ExecutorError("invalid_output", "scenes_invalid"), ExecutorError("invalid_output", "scenes_invalid")]
    task = service.create_task(owner, course_input(cap=20))
    run_all(service, provider)
    state = service.get_task(owner, task["task_id"])
    assert state["state"] == "paused" and len(provider.served) == 4  # the bad answer was asked again once
    assert [(s["lesson_id"], s["item_id"]) for s in state["steps"] if s["state"] == "completed"] == [(LESSONS[0], "a"), (LESSONS[0], "b")]
    assert (LESSONS[1], "a") in pending(state) and (LESSONS[2], "b") in pending(state)  # named for the person, nothing silently dropped
