"""Background worker and executor wiring for self-study tasks (T05.2 #67)."""
import logging
import os
import threading
import time

from lessonai.services.self_study.outline_executor import OutlineExecutor
from lessonai.services.self_study.scenes import SceneExecutor
from lessonai.services.self_study.tasks import Executor, ExecutorError, Route, StepOutput

logger = logging.getLogger("lessonai.self_study")


class CompositeExecutor(Executor):
    """Routes a step to the executor of its kind. One engine; each step kind has its executor."""

    def __init__(self, by_kind):
        self.by_kind = by_kind

    def _for(self, step):
        try:
            return self.by_kind[step["kind"]]
        except KeyError:
            raise ExecutorError("configuration", "no_executor_for_step", f"Chưa có bộ xử lý cho bước {step['kind']}.") from None

    def routes(self, step):
        return self._for(step).routes(step)

    def run(self, step, route):
        return self._for(step).run(step, route)


class FakeOutlineExecutor(Executor):
    """Opt-in test provider (LESSONAI_SELF_STUDY_PROVIDER=fake): deterministic outline, no network.
    Never chosen by default; with no real route configured the task pauses with a configuration error."""

    def __init__(self, delay=0.0):
        self.delay = delay

    def routes(self, step):
        return [Route("fake", "outline-test")]

    def run(self, step, route):
        if self.delay:
            time.sleep(self.delay)
        goals = step["input"].get("goals") or ["Bài học"]
        items = [{"item_id": f"{step['step_id']}-{n}", "title": title, "points": [f"Ý chính {n + 1}"], "source_refs": [], "input_fingerprint": ""}
                 for n, title in enumerate((["Kiểm tra nền tảng"] if step["input"].get("foundation_check") else []) + [f"Mục: {goal}" for goal in goals])]
        for n, fact in enumerate(step["input"].get("source_facts", [])[:3]):  # #82: one sourced Mục per fact, citing exactly that fact
            items.append({"item_id": f"{step['step_id']}-f{n}", "title": f"Mục từ nguồn: {fact['text'][:40]}", "points": [fact["text"][:80]], "source_refs": [fact], "input_fingerprint": ""})
        return StepOutput(payload=items, input_tokens=0, output_tokens=0)


class FakeSceneExecutor(Executor):
    """Opt-in test provider for the scenes step: one gated, deterministic scene per Mục. No network."""

    def __init__(self, delay=0.0):
        self.delay = delay  # lets an acceptance run kill the process while a step is out

    def routes(self, step):
        return [Route("fake", "scenes-test")]

    def run(self, step, route):
        from lessonai.services.self_study.scenes import build_scenes
        if self.delay:
            time.sleep(self.delay)
        item = step["input"].get("item") or {"title": "Mục"}
        title = item["title"]
        # each option shows its expression, and the proved question's prompt is only the function and the words of its kind (#70, FF1.1:
        # any other word, such as the Mục title, may change what is asked, so it would leave the question as practice)
        options = [{"option_id": c, "text": f"Phương án {c.upper()}: ${shown}$"} for c, shown in zip("abcd", ("3x", "2x", "x", "x^2+1"))]
        proven = [{**o, "claim": {"function": {"variable": "x", "parameters": [], "expression": "x^2"}, "kind": "derivative",
                                   "expression": "2*x" if o["option_id"] == "b" else "3*x"}} if o["option_id"] in ("a", "b") else o for o in options]

        def quiz(prompt, choices, **extra):
            return {"kind": "question", "question": {
                "question_kind": "single_choice", "prompt": prompt, "conditions": [], "hints": ["Gợi ý 1: nhớ lại định nghĩa", "Gợi ý 2: áp dụng công thức"],
                "solution_steps": ["Bước 1: xác định đại lượng", "Bước 2: thay vào công thức"], "options": choices, "answer_option_id": "b", **extra}}
        draft = {"title": f"Cảnh: {title}", "stage": "definition", "blocks": [
            {"kind": "text", "text": "; ".join(item.get("points", [])) or title,
             # "lời giảng" in the Mục title adds a narration to this block (Learn's Lời giảng panel)
             **({"narration": f"Lời giảng thử cho {title}: đọc kỹ các ý chính, rồi nhớ $(x^2)'$ trước khi làm câu hỏi."} if "lời giảng" in title.lower() else {})},
            *([{"kind": "visual", "visual": {"kind": "graph", "data": {"expression": "x^2", "domain": ""}}}] if "đồ thị" in title.lower() else []),
            {**quiz("Đạo hàm của hàm số $y=x^2$ là", proven),
             **({"narration": "Lời giảng câu hỏi thử: hạ số mũ xuống làm hệ số."} if "lời giảng" in title.lower() else {})}, quiz(f"Câu tương đương về {title}: đạo hàm của $x^2$ bằng", options, equivalent_of_index=2 if "đồ thị" in title.lower() else 1),  # first: machine-proved, twin: unverified
            # "lỗi toán" in the Mục title adds a question whose key the gate proves wrong (#68: only that question is blocked)
            *([quiz(f"Câu có đáp án sai về {title}", [{**o, "claim": proven[0]["claim"]} if o["option_id"] == "b" else o for o in options])] if "lỗi toán" in title.lower() else [])]}
        return StepOutput(payload=build_scenes(step, [draft], step["input"].get("scene_id")))


def build_executor():
    if os.getenv("LESSONAI_SELF_STUDY_PROVIDER") == "fake":
        logger.warning("self-study: using the FAKE test provider; no real model is called")
        return CompositeExecutor({"outline": FakeOutlineExecutor(float(os.getenv("LESSONAI_SELF_STUDY_FAKE_DELAY", "0"))), "scenes": FakeSceneExecutor(float(os.getenv("LESSONAI_SELF_STUDY_FAKE_SCENE_DELAY", "0")))})
    if os.getenv("LESSONAI_SELF_STUDY_PROVIDER") == "replay":  # demo: recorded real answers through the real executors, no network
        from lessonai.services.self_study.replay import ReplayExecutor
        replay = ReplayExecutor(latency=os.getenv("LESSONAI_SELF_STUDY_REPLAY_LATENCY", "1") != "0")
        logger.warning("self-study: using the REPLAY demo provider; recorded answers «%s», no model is called", replay.set_name)
        return CompositeExecutor({"outline": replay, "scenes": replay})
    return CompositeExecutor({"outline": OutlineExecutor(), "scenes": SceneExecutor()})


class Worker:
    def __init__(self, service_provider, executor, interval, reconcile_every):
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, args=(service_provider, executor, interval, reconcile_every), daemon=True, name="self-study-worker")
        self._thread.start()

    def _loop(self, service_provider, executor, interval, reconcile_every):
        last_reconcile = time.monotonic()
        while not self._stop.is_set():
            try:
                service = service_provider()
                if time.monotonic() - last_reconcile >= reconcile_every:
                    service.reconcile()
                    last_reconcile = time.monotonic()
                while not self._stop.is_set() and service.run_next(executor):
                    pass
            except Exception:  # one bad tick must not kill the worker; state stays in the store
                logger.exception("self-study worker tick failed")
            self._stop.wait(interval)

    def stop(self):
        self._stop.set()
        self._thread.join(timeout=5)


def start_worker(service_provider, executor=None, interval=1.0, reconcile_every=15.0):
    return Worker(service_provider, executor or build_executor(), interval, reconcile_every)
