"""What an AI draft says in words about the derivative's sign and the extrema is checked against the exact derivative.

The live demo of 2026-12-23 showed the learner a worked example with every sign reversed, marked "Sẵn sàng": the gate read formulas,
figures and questions, never the words of an example. Sentences marked "real" below are what the models wrote that day."""
import pytest

from lessonai.services.jobs import JobError
from lessonai.services.math.math_worker import execute
from lessonai.services.self_study import prose_math
from lessonai.services.self_study.scenes import SYSTEM_PROMPT, build_scenes, gate_scene

STEP = {"item_id": "i1", "input_fingerprint": "f" * 64}
CUBIC = "Tìm cực trị của hàm số $y = x^3 - 3x$."

# Real (openai/gpt-oss-120b, 2026-12-23): y' of x^3 - 3x is +, -, + and x = -1 is the maximum because the sign goes from + to -.
REAL_REVERSED = {"kind": "worked_example", "problem": "Tìm các điểm nghi ngờ và loại cực trị của hàm $y = x^3 - 3x$.", "steps": [
    "Tính đạo hàm: $y' = 3x^2 - 3$.",
    "Giải $y' = 0 \\Rightarrow 3x^2 - 3 = 0 \\Rightarrow x^2 = 1 \\Rightarrow x = -1,\\;1$.",
    "Xét dấu của $y'$ trên các khoảng $(-\\infty,-1)$, $(-1,1)$, $(1,\\infty)$. Ta có $y'<0$ trên $(-\\infty,-1)$, $y'>0$ trên $(-1,1)$, $y'<0$ trên $(1,\\infty)$.",
    "Vì $y'$ đổi dấu từ âm sang dương tại $x=-1$, $x=-1$ là điểm cực đại. $y'$ đổi dấu từ dương sang âm tại $x=1$, $x=1$ là điểm cực tiểu."]}


def text(body, **extra):
    return {"kind": "text", "text": body, **extra}


def example(*steps, problem=CUBIC, **extra):
    return {"kind": "worked_example", "problem": problem, "steps": list(steps), **extra}


def built(*blocks):
    return build_scenes(STEP, [{"title": "C", "stage": "example", "blocks": list(blocks)}])[0]


@pytest.fixture
def in_process(monkeypatch):
    """The same worker code without a process per case; the tests that do not ask for this fixture start the real worker."""
    class Runner:
        calls = 0

        def run(self, operation, payload, **_):
            Runner.calls += 1
            return execute(operation, payload)
    monkeypatch.setattr(prose_math, "get_runner", Runner)
    return Runner


# ---- the reported error, through the real worker ----


def test_the_reversed_example_of_the_live_demo_blocks_its_scene():
    scene = built(REAL_REVERSED)
    assert scene["status"] == "blocked"
    problems = " ".join(scene["problems"])
    assert "$y'<0$ trên $(-\\infty,-1)$" in problems and "Tạo lại" in problems
    assert scene["blocks"] == [REAL_REVERSED]  # kept for the author


def test_only_the_scene_with_the_wrong_example_is_blocked():
    right = example("$y'>0$ trên $(-\\infty,-1)$, $y'<0$ trên $(-1,1)$, $y'>0$ trên $(1,+\\infty)$.")
    scenes = build_scenes(STEP, [{"title": "A", "stage": "example", "blocks": [REAL_REVERSED]}, {"title": "B", "stage": "example", "blocks": [right]}])
    assert [scene["status"] for scene in scenes] == ["blocked", "ready"]


# ---- wrong statements, each alone ----


@pytest.mark.parametrize("step", [
    "Ta có $y'<0$ trên $(-\\infty,-1)$.",
    "$y' > 0$ trên $(-1; 1)$.",
    "Hàm số đồng biến trên các khoảng $(-\\infty;-1)$ và $(-1;1)$.",
    "Hàm số nghịch biến trên khoảng $(1;+\\infty)$ vì $y'>0$.",
    "Hàm số đồng biến trên khoảng $(1;+\\infty)$ vì $y'<0$.",
    "Hàm số giảm trên $(-\\infty;-1)$.",
    "Hàm số đồng biến trên $\\mathbb{R}$.",
    "Khi $x < -1$, $y' < 0$.",
    "Khi $-1 < x < 1$, $y' > 0$ nên hàm số tăng.",
    "Trên khoảng $(-1, 1)$: Chọn $x=0$, $y' = 3$. Hàm số đồng biến.",
    "$y' > 0 \\Leftrightarrow -1 < x < 1$.",
    "$y' < 0, \\forall x \\in (1; +\\infty)$.",
    "$f'(-2) = -9 < 0$.",
    "Tại $x=-1$, $y'$ đổi từ $-$ sang $+$.",
    "$y'$ đổi dấu từ dương sang âm khi $x$ đi qua $1$.",
    "$y'$ đổi dấu từ âm sang dương tại $x=0$.",
    "$x = 1$ là điểm cực đại.",
    "Hàm số đạt cực tiểu tại $x=-1$.",
    "Tại $x=1$, hàm số đạt cực đại.",
    "Hàm số đạt cực đại tại $x=0$.",
    "Điểm cực đại của đồ thị hàm số là $(1; -2)$.",
    "Đồ thị có điểm cực đại $A(-1; 4)$.",  # the point is right, its value is not
    "$x_{CĐ} = 1$.",
    "Nếu $y'$ đổi dấu từ âm sang dương thì hàm số đạt cực đại.",
    "Vì $f''(1) = 6 > 0$ nên hàm số đạt cực đại tại điểm đó.",
])
def test_a_wrong_statement_blocks_the_scene(step, in_process):
    scene = built(example(step))
    assert scene["status"] == "blocked", scene["problems"]


def test_the_message_quotes_the_sentence_and_says_what_is_right(in_process):
    problems = built(example("Hàm số đạt cực đại tại $x=1$. Xong."))["problems"]
    assert problems == ["Câu «Hàm số đạt cực đại tại $x=1$.» sai: $x=1$ là điểm cực tiểu.", "Hãy bấm «Tạo lại» ở Cảnh này."]


def test_the_rule_itself_is_checked_without_any_function(in_process):
    assert built(text("Nếu $f'(x)$ đổi dấu từ âm sang dương khi $x$ đi qua $x_0$ thì $x_0$ là điểm cực đại."))["status"] == "blocked"
    formula = {"kind": "formula", "latex": "f''(x_0)>0\\Rightarrow x_0\\ \\text{là cực đại}", "conditions": []}
    assert built(formula)["status"] == "blocked"
    assert in_process.calls == 0


# ---- right statements: nothing may be blocked (real sentences first) ----


@pytest.mark.parametrize("problem, steps", [
    ("Xác định các điểm cực trị của hàm $f(x)=x^3-3x$.", [
        "Kiểm tra dấu $f'(x)$ trên các khoảng $(-\\infty,-1)$, $(-1,1)$, $(1,\\infty)$: $f'(x)>0$ trên $(-\\infty,-1)$, $f'(x)<0$ trên $(-1,1)$, $f'(x)>0$ trên $(1,\\infty)$.",
        "Do $f'(x)$ đổi dấu từ dương sang âm tại $x=-1$, $x=-1$ là cực đại. Tại $x=1$, $f'(x)$ đổi dấu từ âm sang dương, $x=1$ là cực tiểu.",
        "Tính $f''(x)=6x$, $f''(-1)=-6<0$ xác nhận cực đại, $f''(1)=6>0$ xác nhận cực tiểu.",
        "$f'(-2)=9>0$, $f'(0)=-3<0$, $f'(2)=9>0$."]),
    ("Xét dấu $y' = 3x(x-2)$ trên các khoảng $(-\\infty, 0)$, $(0, 2)$, và $(2, +\\infty)$.", [  # only the derivative is given
        "Trên khoảng $(-\\infty, 0)$: Chọn $x=-1$, $y' = 3(-1)(-3) = 9 > 0$. Hàm số đồng biến.",
        "Trên khoảng $(0, 2)$: Chọn $x=1$, $y' = 3(1)(-1) = -3 < 0$. Hàm số nghịch biến.",
        "Trên khoảng $(2, +\\infty)$: Chọn $x=3$, $y' = 3(3)(1) = 9 > 0$. Hàm số đồng biến."]),
    ("Dựa vào bảng biến thiên, hãy xác định các khoảng đơn điệu và điểm cực trị của hàm số $y=x^3-3x^2+2$.", [
        "Đạo hàm $y'=3x^2-6x$ đổi dấu tại $x=0$ và $x=2$.",
        "Hàm số đồng biến trên các khoảng $(-\\infty, 0)$ và $(2, +\\infty)$ vì $y' > 0$.",
        "Hàm số nghịch biến trên khoảng $(0, 2)$ vì $y' < 0$.",
        "Điểm cực đại tại $(0, 2)$ và điểm cực tiểu tại $(2, -2)$."]),
    ("Tìm các điểm tới hạn và xác định loại cực trị của hàm $y = x^3 - 6x^2 + 9x$.", [
        "Thay $x=1$: $y''(1) = -6 < 0$ nên $x=1$ là cực đại địa phương.", "Thay $x=3$: $y''(3) = 6 > 0$ nên $x=3$ là cực tiểu địa phương."]),
    ("Tìm các điểm cực trị của hàm số $f(x)=2x^{3}-3x^{2}-12x+5$.", [
        "Thay $x=2$ vào $f''$: $f''(2)=24-6=18>0$, nên $x=2$ là điểm cực tiểu.", "Thay $x=-1$ vào $f''$: $f''(-1)=-18<0$, nên $x=-1$ là điểm cực đại."]),
    ("Phân tích bảng biến thiên và tìm cực trị của hàm số $y = x^3 - 3x + 1$.", [
        "Bước 4: Lập bảng biến thiên. Khi $x < -1$, $y' > 0$. Khi $-1 < x < 1$, $y' < 0$. Khi $x > 1$, $y' > 0$.",
        "Bước 5: Quan sát dấu $y'$: Tại $x = -1$, $y'$ đổi từ $+$ sang $-$ nên đây là điểm cực đại. Tại $x = 1$, $y'$ đổi từ $-$ sang $+$ nên đây là điểm cực tiểu."]),
    ("Tìm các điểm cực trị của hàm số $y = x^3 - 3x + 2$.", [
        "Bước 4: Lập bảng biến thiên cho $y'$:\n- Khi $x < -1$, chọn $x=-2$: $y'(-2) = 3(4)-3 = 9 > 0$.\n- Khi $-1 < x < 1$, chọn $x=0$: $y'(0) = -3 < 0$.\n"
        "- Khi $x > 1$, chọn $x=2$: $y'(2) = 3(4)-3 = 9 > 0$.\nDo đó, $y'$ đổi dấu từ dương sang âm tại $x=-1$ và từ âm sang dương tại $x=1$.",
        "Kết luận:\n- Hàm số đạt cực đại tại $x = -1$, giá trị cực đại $y_{CD} = 4$.\n- Hàm số đạt cực tiểu tại $x = 1$, giá trị cực tiểu $y_{CT} = 0$."]),
])
def test_right_examples_the_models_wrote_stay_ready(problem, steps, in_process):
    scene = built(example(*steps, problem=problem))
    assert (scene["status"], scene["problems"]) == ("ready", [])
    assert in_process.calls == 1  # read and checked, not skipped


@pytest.mark.parametrize("step", [
    "Hàm số đạt cực đại tại $x=-1$, tại $x=1$ thì $y'$ đổi dấu từ âm sang dương.",
    "Hàm số đạt cực đại tại $x=-1$ và $x=1$ là điểm cực tiểu.",
    "Trên $(-\\infty;-1)$ thì $y'>0$, trên $(-1;1)$ thì $y'<0$, trên $(1;+\\infty)$ thì $y'>0$.",
    "Hàm số đồng biến trên $(-\\infty;-1)$ và $(1;+\\infty)$, nghịch biến trên $(-1;1)$.",
    "$y' > 0 \\Leftrightarrow x < -1 \\text{ hoặc } x > 1$; $y' < 0 \\Leftrightarrow -1 < x < 1$.",
    "Các điểm $x=-1$ và $x=1$ lần lượt là điểm cực đại và cực tiểu.",
    "Hàm số đạt cực đại khi $y'$ đổi dấu từ dương sang âm, cực tiểu khi $y'$ đổi dấu từ âm sang dương.",
    "Hãy xét xem $x=1$ là điểm cực đại hay cực tiểu.",
    "Cực đại hoặc cực tiểu tại $x=0$ đều cần $y'$ đổi dấu.",
    "$x=0$ không phải là điểm cực đại. Hàm số không đạt cực đại tại $x=1$.",
    "Sai lầm thường gặp: cho rằng $x=1$ là điểm cực đại.",
    "Nếu $x=1$ là điểm cực đại thì $y'$ phải đổi dấu từ dương sang âm tại đó.",
    "Hàm số đồng biến trên nửa khoảng $(-\\infty;-1]$.",
    "Hàm số nghịch biến trên $(-0,5; 0,5)$.",
    "Đồ thị có điểm cực đại $A(-1; 2)$ và điểm cực tiểu $B(1; -2)$.",
    "Đạo hàm $y'$ đạt cực tiểu tại $x=0$.",  # about y', not y
    "Hàm số $g(x) = f(x^2)$ có $g'(x) > 0$ trên $(-1; 1)$.",  # another function
    "Hàm số $y = f(x-1)$ đạt cực tiểu tại $x=0$.",
    "Hàm số $|f(x)|$ đạt cực tiểu tại $x=0$.",
    "Hàm số tăng trên $(-\\infty;-1)$, giảm trên $(-1;1)$ và tăng trên $(1;+\\infty)$.",
    "Hàm số xác định trên $\\mathbb{R}$. Ta có $y'=3x^2-3$. $y'<0$ khi $-1<x<1$.",
    "Trên khoảng $(-1;1)$ hàm số nghịch biến, còn trên hai khoảng $(-\\infty;-1)$ và $(1;+\\infty)$ hàm số đồng biến.",
    "Với $x=0$ thuộc $(-1;1)$ ta có $y'(0)=-3<0$ nên $y'<0$ trên cả khoảng; với $x=2$ ta có $y'(2)=9>0$.",
    "Chọn $x=-2 \\in (-\\infty;-1)$, ta được $y'>0$; chọn $x=0 \\in (-1;1)$, ta được $y'<0$.",
    "Giá trị cực đại là $2$ tại $x=-1$, giá trị cực tiểu là $-2$ tại $x=1$.",
    "Điểm cực đại, cực tiểu của hàm số là $x=-1$, $x=1$.",
    "$y'$ đổi dấu hai lần: từ $+$ sang $-$ tại $-1$, từ $-$ sang $+$ tại $1$.",
    "Hàm số đạt cực đại tại $x=-1$ vì $f'(x)>0$ trên $(-2;-1)$ và $f'(x)<0$ trên $(-1;0)$.",
    "Đường thẳng đi qua điểm cực đại $(-1;2)$ và điểm cực tiểu $(1;-2)$.",
    "Đạo hàm cấp hai $y''=6x$: $y''<0$ trên $(-\\infty;0)$, $y''>0$ trên $(0;+\\infty)$.",
    "$f(x) > 0$ khi $-\\sqrt{3}<x<0$ hoặc $x>\\sqrt{3}$; hàm số đồng biến trên $(\\sqrt{3};+\\infty)$.",
    "Điểm $x=0$ nằm giữa điểm cực đại và điểm cực tiểu.",
    "Sau khi qua điểm cực đại, hàm số giảm dần cho tới khi đạo hàm đổi dấu từ âm sang dương.",
])
def test_statements_that_are_right_or_not_readable_for_sure_block_nothing(step, in_process):
    scene = built(example(step))
    assert (scene["status"], scene["problems"]) == ("ready", [])


@pytest.mark.parametrize("problem, step", [
    ("Cho hàm số $y = x^3$.", "Hàm số đồng biến trên $\\mathbb{R}$."),  # y' = 0 at one point does not stop it
    ("Cho hàm số $y = \\frac{x-1}{x+1}$.", "$y' > 0$ trên $(-\\infty;-1)$ và $(-1;+\\infty)$."),
    ("Cho hàm số $y = \\frac{x-1}{x+1}$.", "$y' > 0$ trên $(-\\infty;3) \\setminus \\{-1\\}$, hay $y' > 0$ khi $x<3$ và $x \\neq -1$."),
    ("Cho hàm số $y = x^3 - 2x$.", "Hàm số nghịch biến trên $(-0.82; 0.82)$."),  # ±sqrt(6)/3 rounded
    ("Cho hàm số $y = x^3 - x$.", "Hàm số đạt cực tiểu tại $x = \\frac{\\sqrt{3}}{3}$."),
    ("Cho hàm số $y = ax^3 + bx$ với $a<0$.", "Hàm số đồng biến trên $\\mathbb{R}$."),  # a function the machine does not know
    ("Cho hai hàm số $y = x^2$ và $y = -x^2$.", "Hàm số đạt cực đại tại $x=0$."),  # which one?
    ("Cho hàm số $y = \\sin x$.", "Hàm số đồng biến trên $(0; 1)$."),
])
def test_other_functions(problem, step, in_process):
    assert built(example(step, problem=problem))["status"] == "ready"


def test_a_rational_function_is_not_increasing_across_its_pole(in_process):
    scene = built(example("Hàm số đồng biến trên $(-\\infty; +\\infty)$.", problem="Cho hàm số $y = \\frac{x-1}{x+1}$."))
    assert scene["status"] == "blocked" and "không xác định" in scene["problems"][0]


# ---- where the words are ----


def test_a_text_block_takes_the_only_function_of_its_scene(in_process):
    graph = {"kind": "visual", "visual": {"kind": "graph", "data": {"expression": "x^3-3*x^2+2"}}}
    assert built(graph, text("Ta thấy $x=2$ là điểm cực đại."))["status"] == "blocked"
    assert built(graph, text("Ta thấy $x=0$ là điểm cực đại và $x=2$ là điểm cực tiểu."))["status"] == "ready"
    assert built(graph, text("Xét thêm $y = -x^3$."), text("Ta thấy $x=2$ là điểm cực đại."))["status"] == "ready"  # two functions: not read


def question(**changes):
    return {"kind": "question", "question": {"question_kind": "self_check", "prompt": "Tìm điểm cực đại của $y = x^3 - 3x$.", "conditions": [], "hints": [],
                                             "solution_steps": [], "options": None, "answer_option_id": None, "equivalent_of_index": None, **changes}}


def test_a_wrong_solution_blocks_only_its_question(in_process):
    scene = built(text(CUBIC), question(solution_steps=["$x=1$ là điểm cực đại."]), question(solution_steps=["$x=-1$ là điểm cực đại."]))
    assert scene["status"] == "needs_review"
    assert [block["question"].get("blocked", False) for block in scene["blocks"][1:]] == [True, False]
    assert "$x=1$ là điểm cực đại" in scene["blocks"][1]["question"]["problems"][0]


def test_what_a_question_supposes_is_not_a_statement(in_process):
    assert built(question(prompt="Cho $y = x^3 - 3x$. Mệnh đề «hàm số đồng biến trên $(-1;1)$» đúng hay sai?"))["status"] == "ready"


def test_a_wrong_narration_is_dropped_and_the_block_stays(in_process):
    scene = built(example("$x=-1$ là điểm cực đại.", narration="Em nhớ: $x=1$ là điểm cực đại."), text("Ý chính", narration="Lời đúng."))
    assert scene["status"] == "needs_review" and "Lời giảng" in scene["problems"][0]
    assert [block.get("narration") for block in scene["blocks"]] == [None, "Lời đúng."]


# ---- the machine did not run ----


def test_a_busy_machine_leaves_the_scene_for_review_never_blocked(monkeypatch):
    class Busy:
        def run(self, *_, **__):
            raise JobError("job_busy", "Các tác vụ đang bận, vui lòng thử lại")
    monkeypatch.setattr(prose_math, "get_runner", Busy)
    scenes = build_scenes(STEP, [{"title": "A", "stage": "example", "blocks": [example("$x=-1$ là điểm cực đại.")]}, {"title": "B", "stage": "example", "blocks": [text("Ý")]}])
    assert [scene["status"] for scene in scenes] == ["needs_review", "ready"]
    assert "Chưa kiểm được bằng máy" in scenes[0]["problems"][0]


def test_one_worker_call_covers_every_scene_of_the_step(in_process):
    drafts = [{"title": "A", "stage": "example", "blocks": [example("$x=-1$ là điểm cực đại.")]},
              {"title": "B", "stage": "example", "blocks": [example("$x=0$ là điểm cực tiểu.", problem="Cho $y = x^2$.")]}]
    in_process.calls = 0
    assert [scene["status"] for scene in build_scenes(STEP, drafts)] == ["ready", "ready"]
    assert in_process.calls == 1


def test_a_text_a_person_wrote_does_not_stop_the_figures_of_its_scene():
    # The renderer re-runs gate_scene on scenes a teacher edited: like the tables, the words are judged only when the AI writes them.
    assert gate_scene({"blocks": [REAL_REVERSED]}) == ("ready", [])


def test_the_prompt_asks_for_a_test_value_before_a_sign():
    assert "thử một giá trị" in SYSTEM_PROMPT
