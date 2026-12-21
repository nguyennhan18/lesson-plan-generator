"""Demo provider that replays recorded real LLM answers (LESSONAI_SELF_STUDY_PROVIDER=replay). No network, no model.

The answers come from the smoke test of 2026-12-03 (`tests/fixtures/self_study_real_llm_2026-12-03.json`). Each one is
fed back through the product's real executors: the same JSON cleaning as the gateway, the same answer schema, the same
scene gate and Cổng toán. So what the demo shows is what the product does with those exact model answers, rejections
included.

A recording answers only the request it was made for. A request the smoke test never sent (another goal, an edited
Mục, source facts) pauses the step with `replay_not_recorded`: the demo never invents or borrows an answer.
"""
import json
import logging
import os
import time
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from lessonai.llm.gateway import fix_latex_backslashes, strip_markdown_json_fence
from lessonai.services.self_study.outline_executor import OutlineExecutor
from lessonai.services.self_study.scenes import SceneExecutor
from lessonai.services.self_study.tasks import Executor, ExecutorError, Route, StepOutput

logger = logging.getLogger("lessonai.self_study")

DEFAULT_FILE = Path(__file__).resolve().parents[4] / "tests" / "fixtures" / "self_study_real_llm_2026-12-03.json"
PROVIDER = "replay"
LATENCY_CAP = 6.0

# The one outline request the smoke test sent (its harness call, 2026-12-03), and the answer it got.
OUTLINE_REQUEST = {
    "goals": ["Đạo hàm của hàm số lũy thừa", "Cực trị của hàm số bậc ba"],
    "learner_context": "Học sinh lớp 12 ôn tập chương Ứng dụng đạo hàm",
    "foundation_check": True,
}
OUTLINE_ANSWER = ("groq/openai/gpt-oss-120b", "1")
# Scenes answers by the Mục of that outline they were asked for; "regenerate" is the one-scene answer of a Tạo lại.
SCENE_ANSWERS = {
    ("Kiểm tra nền tảng", "build"): ("groq/openai/gpt-oss-120b", "2"),  # prompt v1: its empty graph is blocked by the gate
    ("Đạo hàm của hàm số lũy thừa", "build"): ("groq/openai/gpt-oss-120b", "v2-1"),
    ("Đạo hàm của hàm số lũy thừa", "regenerate"): ("groq/openai/gpt-oss-120b", "v2-2"),
    ("Cực trị của hàm số bậc ba", "build"): ("groq/openai/gpt-oss-20b", "7"),  # schema-invalid: stays rejected
}


def _norm(text):
    return " ".join(unicodedata.normalize("NFC", text or "").split())


def _lines(value):
    return [_norm(line) for line in (value.splitlines() if isinstance(value, str) else value or []) if _norm(line)]


@dataclass(frozen=True)
class Recording:
    model: str
    call: str
    step: str
    raw: str
    input_tokens: int | None
    output_tokens: int | None
    latency_s: float


def load_recordings(path=None):
    path = Path(path or os.getenv("LESSONAI_SELF_STUDY_REPLAY_FILE") or DEFAULT_FILE)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise RuntimeError(f"Không đọc được tệp phản hồi đã ghi {path}: {error}") from None
    found = {}
    for entry in data.get("responses", []):
        usage = entry.get("usage") or {}
        found[(entry["model"], str(entry["call"]))] = Recording(
            entry["model"], str(entry["call"]), entry["step"], entry["raw"], usage.get("input"), usage.get("output"), float(entry.get("latency_s") or 0))
    for key in [OUTLINE_ANSWER, *SCENE_ANSWERS.values()]:
        if key not in found:
            raise RuntimeError(f"Tệp phản hồi đã ghi {path} thiếu lượt {key[0]}#{key[1]}.")
    return found


class _RecordedAnswer:
    """Stands in for the gateway for one call: the recorded raw text, cleaned and validated exactly like the Groq path."""

    def __init__(self, recording):
        self.recording = recording
        self.calls = 0

    def generate_structured(self, *, prompt, system_prompt, response_schema, **_):
        self.calls += 1
        return response_schema.model_validate_json(strip_markdown_json_fence(fix_latex_backslashes(self.recording.raw)))


def not_recorded(message):
    return ExecutorError("configuration", "replay_not_recorded", f"Chế độ demo: {message} Không có model nào được gọi.")


class ReplayExecutor(Executor):
    """Outline and scenes steps answered from recordings. One route per step: the model that really gave the answer."""

    def __init__(self, recordings=None, latency=True):
        self.recordings = recordings if recordings is not None else load_recordings()
        self.latency = latency
        self._points = self._outline_points()

    def _outline_points(self):
        answer = json.loads(strip_markdown_json_fence(fix_latex_backslashes(self.recordings[OUTLINE_ANSWER].raw)))
        return {_norm(item["title"]): _lines(item.get("points")) for item in answer["items"]}

    def _choose(self, step):
        data = step["input"]
        if data.get("source_facts"):
            raise not_recorded("không có phản hồi đã ghi cho yêu cầu kèm dữ kiện nguồn.")
        if step["kind"] == "outline":
            asked = (_lines(data.get("goals")), _norm(data.get("learner_context")), bool(data.get("foundation_check")))
            recorded = (_lines(OUTLINE_REQUEST["goals"]), _norm(OUTLINE_REQUEST["learner_context"]), OUTLINE_REQUEST["foundation_check"])
            if asked != recorded:
                raise not_recorded("chỉ có phản hồi đã ghi cho yêu cầu mẫu (bấm «Điền yêu cầu mẫu đã ghi»).")
            return self.recordings[OUTLINE_ANSWER]
        if step["kind"] == "scenes":
            item = data.get("item") or {}
            title = _norm(item.get("title"))
            if self._points.get(title) != _lines(item.get("points")):
                raise not_recorded(f"không có phản hồi đã ghi cho Mục «{item.get('title', '')}» với đúng các ý này.")
            key = SCENE_ANSWERS.get((title, "regenerate" if data.get("scene_id") else "build"))
            if not key:
                raise not_recorded(f"lượt ghi ngày 2026-12-03 không dựng Cảnh cho Mục «{item.get('title', '')}».")
            return self.recordings[key]
        raise ExecutorError("configuration", "no_executor_for_step", f"Chưa có bộ xử lý cho bước {step['kind']}.")

    def routes(self, step):
        return [Route(PROVIDER, self._choose(step).model)]

    def run(self, step, route):
        recording = self._choose(step)
        if self.latency and recording.latency_s:
            time.sleep(min(recording.latency_s, LATENCY_CAP))  # the time the real model took, so the task panel shows a run
        answer = _RecordedAnswer(recording)
        real = OutlineExecutor(gateway=answer) if step["kind"] == "outline" else SceneExecutor(gateway=answer)
        logger.info("self-study replay: %s#%s for a %s step (no model called)", recording.model, recording.call, step["kind"])
        output = real.run(step, route)
        return StepOutput(payload=output.payload, input_tokens=recording.input_tokens, output_tokens=recording.output_tokens)
