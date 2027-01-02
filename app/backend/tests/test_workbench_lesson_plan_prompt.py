"""Prompt Kế hoạch bài dạy ở Bàn làm việc phải dặn đúng điều hai cổng kiểm.

Lượt đo token ngày 2027-01-02 (fixtures/khbd_real_llm_2027-01-02.json): cả ba câu trả lời thật bị trả 503
invalid_ai_output, vì model làm đúng điều prompt dặn:
- `validate_5512_lesson_plan` đòi `goal` của từng hoạt động mang tên giai đoạn 5512, prompt không nói điều đó;
- `validate_workbench_plan_outline` đòi tiêu đề và từng ý của Mục dàn ý có mặt trong Hoạt động, còn prompt
  dặn «không chép nguyên văn points vào goal/expected_product».
Hai cổng giữ nguyên; chỉ prompt được sửa cho khớp.
"""
import json
from pathlib import Path

import pytest

from lessonai.schemas.schemas import LessonPlanSchema
from lessonai.schemas.workbench_slides import WorkbenchApprovedOutlineItem, WorkbenchSlidesRequest
from lessonai.services.generation import workbench_lesson_plan as wlp
from lessonai.services.quality.validation import REQUIRED_KEYWORDS, validate_5512_lesson_plan

FIXTURE = json.loads(
    (Path(__file__).parent / "fixtures" / "khbd_real_llm_2027-01-02.json").read_text(encoding="utf-8")
)
OUTLINE_ITEMS = [WorkbenchApprovedOutlineItem.model_validate(item) for item in FIXTURE["outline"]["items"]]


def _real_plan(index: int) -> LessonPlanSchema:
    return LessonPlanSchema.model_validate(json.loads(FIXTURE["responses"][index]["raw"]))


@pytest.mark.parametrize("index", range(len(FIXTURE["responses"])))
def test_real_rejected_answers_still_fail_both_gates(index):
    """Sửa prompt không được nới cổng: ba câu trả lời thật vẫn bị cả hai cổng chặn."""
    plan = _real_plan(index)

    verdict = validate_5512_lesson_plan(plan)
    assert not verdict.is_valid
    assert [error.split(" (")[0] for error in verdict.errors] == [
        f"Hoạt động {number}" for number in (1, 2, 3, 4)
    ]

    with pytest.raises(ValueError, match="Mục dàn ý «Khởi động: Đặt vấn đề về cực trị hàm số» ở Hoạt động 1"):
        wlp.validate_workbench_plan_outline(plan, OUTLINE_ITEMS)


@pytest.fixture
def sent_system_prompt(monkeypatch):
    """Chạy generate_workbench_lesson_plan với Dàn ý thật, ghi lại system prompt của bước dựng."""
    sent = {}

    def generate(**kwargs):
        if kwargs["task_type"] == "content_deepen":
            offered = json.loads(kwargs["prompt"])["mục dàn ý"]
            return {"items": [{"item_id": entry["item_id"], "new_points": []} for entry in offered]}
        sent["system_prompt"] = kwargs["system_prompt"]
        return json.loads(FIXTURE["responses"][0]["raw"])

    monkeypatch.setattr(wlp.llm_gateway, "generate_structured", generate)
    request = WorkbenchSlidesRequest.model_validate({
        "title": FIXTURE["outline"]["title"],
        "sgk": FIXTURE["outline"]["sgk"],
        "level": FIXTURE["outline"]["level"],
        "outline": {"items": FIXTURE["outline"]["items"]},
    })
    with pytest.raises(ValueError):
        wlp.generate_workbench_lesson_plan(request)
    return sent["system_prompt"]


def test_prompt_gives_each_goal_the_stage_label_the_5512_gate_checks(sent_system_prompt):
    for number, label in wlp.ACTIVITY_GOAL_LABELS.items():
        # Không bọc nhãn trong «»: model chép luôn dấu đó vào goal (lượt thật 2027-01-02), và đề mục Word
        # chỉ nhận ra goal đã có «Hoạt động n» khi goal bắt đầu bằng chính chữ đó.
        assert f"{label} <mục tiêu>" in sent_system_prompt
        assert f"«{label}" not in sent_system_prompt
        assert any(keyword in label.lower() for keyword in REQUIRED_KEYWORDS[number - 1])

    # Cùng bộ nhãn đó, gắn vào goal của câu trả lời thật, thì qua cổng 5512.
    plan = _real_plan(0)
    for activity in plan.activities:
        activity.goal = f"{wlp.ACTIVITY_GOAL_LABELS[activity.activity_number]} {activity.goal}"
    assert validate_5512_lesson_plan(plan).is_valid


def test_prompt_asks_for_the_titles_and_points_the_outline_gate_checks(sent_system_prompt):
    assert "không chép nguyên văn" not in sent_system_prompt
    # Lượt thật sau lần sửa đầu: model chép đủ ý nhưng bỏ tiêu đề Mục khi prompt không nói ghi ở đâu.
    assert "step_1_assign" in sent_system_prompt
    assert "chép nguyên văn tiêu đề Mục" in sent_system_prompt
    assert "chép nguyên văn từng ý (points)" in sent_system_prompt
    # Hai lượt thật đổi ý «…\frac{Δy}{Δx}» thành «Δy/Δx», và cổng so từng ký tự nên chặn.
    assert "\\frac{a}{b}, không đổi sang cách viết khác" in sent_system_prompt
