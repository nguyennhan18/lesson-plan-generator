"""Công thức trong tệp PowerPoint và Word (`exporters/office_formula.py`), đọc lại từ chính tệp đã xuất.

Các ca này giữ cấu trúc đã xem là đúng trong PowerPoint và Word 16.78 ngày 2026-12-26. Test chỉ đọc cấu trúc: đổi cấu trúc thì phải mở
tệp bằng Office thật để xem lại, vì LibreOffice bỏ qua công thức nằm trong câu của PowerPoint.
"""
import pytest
from docx import Document
from docx.shared import RGBColor
from pptx import Presentation

from lessonai.exporters.docx_exporter import add_text_with_latex, export_lesson_plan_to_docx
from lessonai.exporters.slide_exporter import export_workbench_pptx
from lessonai.parsers.office_math import omml_to_latex

pytestmark = pytest.mark.critical_regressions

M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def slide(*elements):
    boxes = [{"element_id": f"e{i}", "x": 80, "y": 60 + 200 * i, "w": 1400, "h": 90, **element} for i, element in enumerate(elements)]
    payload = {"project_id": "p", "title": "Bài", "outline": {"items": []}, "deck": {"slides": [{"slide_id": "s1", "title": "", "elements": boxes}]}}
    return Presentation(export_workbench_pptx(payload)).slides[0].shapes._spTree


def word(text, **options):
    paragraph = Document().add_paragraph()
    add_text_with_latex(paragraph, text, **options)
    return paragraph._p


@pytest.fixture(params=["pptx", "docx"])
def export(request):
    """The formulas of a sentence, as one of the two files holds them."""
    def formulas(text):
        root = slide({"type": "paragraph", "text": text}) if request.param == "pptx" else word(text)
        assert "LaTeX" not in "".join(root.itertext())
        return list(root.iter(M + "oMath"))
    return formulas


def text(node):
    return "".join(node.itertext())


def rows(formula):
    return [text(row) for row in [*formula.iterfind(f".//{M}eqArr/{M}e"), *formula.iterfind(f".//{M}mr")]]


@pytest.mark.parametrize("latex, tag, read_back", [
    (r"\vec{u}", "acc", r"\vec{u}"),
    (r"\overrightarrow{AB}", "acc", r"\vec{AB}"),
    (r"\widehat{ABC}", "acc", r"\hat{ABC}"),
    (r"\bar{x}", "bar", r"\overline{x}"),
    (r"\overline{A}", "bar", r"\overline{A}"),
    (r"\tilde{x}", "acc", r"\tilde{x}"),
    (r"\check{x}", "acc", r"\check{x}"),
    (r"\dot{x}", "acc", r"\dot{x}"),
    (r"\overleftarrow{AB}", "acc", r"\overleftarrow{AB}"),
])
def test_a_mark_over_letters_is_an_office_accent(export, latex, tag, read_back):
    [formula] = export(f"Cho ${latex}$ bất kì.")
    assert len(list(formula.iter(M + tag))) == 1
    assert omml_to_latex(formula) == read_back


@pytest.mark.parametrize("latex, expected", [
    (r"\begin{cases} x = 1 + 2t \\ y = -t \\ z = 3 + t \end{cases}", ["&x=1+2t", "&y=−t", "&z=3+t"]),
    (r"\begin{cases} x^2 & \text{khi } x \ge 0 \\ 1 & \text{khi } x < 0 \end{cases}", ["&x2&&\u2003khi\xa0x≥0", "&1&&\u2003khi\xa0x<0"]),
    (r"\left\{\begin{aligned} x+y=3 \\ x-y=1 \end{aligned}\right.", ["x+y=3", "x−y=1"]),
    (r"\left\{\begin{aligned} & x+y=3 \\ & x-y=1 \end{aligned}\right.", ["&x+y=3", "&x−y=1"]),
    (r"\begin{aligned} V &= 2 + 1 \\ &= 3 \end{aligned}", ["V&=2+1", "&=3"]),
    (r"a = b \\ c = d", ["a=b", "c=d"]),
])
def test_every_row_stays_a_row(export, latex, expected):
    [formula] = export(f"Ta có ${latex}$ nên xong.")
    assert rows(formula) == expected


def test_a_system_read_back_from_an_exported_file_keeps_its_rows(export):
    [first] = export(r"Hệ $\begin{cases} x+y=3 \\ x-y=1 \end{cases}$ có nghiệm.")
    [again] = export(f"Hệ ${omml_to_latex(first)}$ có nghiệm.")
    assert rows(again) == rows(first) == ["&x+y=3", "&x−y=1"]


def test_rows_that_cannot_be_kept_are_shown_as_source_not_glued():
    source = r"\begin{rcases} a = 1 \\ b = 2 \end{rcases}"
    for root in (slide({"type": "paragraph", "text": f"${source}$"}), word(f"${source}$")):
        assert not list(root.iter(M + "oMath"))
        assert source in text(root)


def test_the_condition_of_a_limit_is_below_only_on_a_line_of_its_own(export):
    limit = r"\lim_{x \to 0} f(x)"
    [inline], [alone] = export(f"Vì ${limit}$ nên"), export(f"$${limit}$$")
    assert inline.find(M + "sSub") is not None and inline.find(M + "limLow") is None
    assert alone.find(M + "limLow") is not None and alone.find(M + "sSub") is None


@pytest.mark.parametrize("latex, expected", [
    (r"2\cos x + 3\ln|x|", "2 cos x+3 ln |x|"),
    (r"(\sin x, \cos(2x), |\tan x|)", "(sin x,cos(2x),|tan x|)"),
    (r"x\ln\sin x", "x ln sin x"),
    (r"f(x) \, dx", "f(x) dx"),
    (r"P = 0{,}4", "P=0,4"),
])
def test_letters_are_spaced_as_the_app_shows_them(export, latex, expected):
    [formula] = export(f"Cho ${latex}$ hết.")
    assert text(formula) == expected.replace(" ", "\u2009")


@pytest.mark.parametrize("latex, read_back", [
    (r"\sin x + \ln 2", r"\sin x+\ln 2"),
    (r"\sin^2 x + \log_2 x", r"\sin^{2} x+\log_{2} x"),
    (r"\lim_{x \to 0} f(x)", r"\lim_{x\to 0} f(x)"),
])
def test_function_names_survive_export_and_import(export, latex, read_back):
    [formula] = export(f"Cho ${latex}$ hết.")
    assert omml_to_latex(formula) == read_back


def test_no_dotted_square_and_no_bar_in_a_binomial(export):
    [formula] = export(r"$\sqrt{x} + \int_D f + \binom{n}{k}$")
    for name in ("degHide", "supHide"):
        assert formula.find(f".//{M}{name}").get(M + "val") == "on"  # PowerPoint ignores «1»
    assert formula.find(f".//{M}f/{M}fPr/{M}type").get(M + "val") == "noBar"
    assert r"\binom{n}{k}" in omml_to_latex(formula)


@pytest.mark.parametrize("element, size, colour", [
    ({"type": "title", "text": r"Hàm $\frac{1}{\sqrt{x}}$"}, "2600", "000000"),
    ({"type": "caption", "text": r"Hình $\frac{1}{\sqrt{x}}$"}, "1400", "6E6E6E"),
    ({"type": "table", "headers": [r"$\frac{1}{\sqrt{x}}$"], "rows": [["1"]]}, "1500", "000000"),
])
def test_a_powerpoint_formula_takes_the_size_and_colour_of_its_text(element, size, colour):
    [formula] = slide(element).iter(M + "oMath")
    looks = list(formula.iter(A + "rPr"))
    assert {(look.get("sz"), look.find(f"{A}solidFill/{A}srgbClr").get("val")) for look in looks} == {(size, colour)}
    # The fraction bar and the root sign are drawn by their structure, not by a run.
    assert all(formula.find(f".//{M}{name}Pr/{M}ctrlPr/{A}rPr") is not None for name in ("f", "rad"))


def test_a_word_formula_takes_the_size_of_its_text():
    [formula] = word(r"Cỡ 20 $\frac{1}{x}$", font_size=20.0).iter(M + "oMath")
    assert {size.get(W + "val") for size in formula.iter(W + "sz")} == {"40"}


def test_a_formula_in_a_word_heading_stays_a_formula():
    latex = r"$y = \frac{x+1}{x-1}$"
    step = {"step_1_assign": "a", "step_2_excute": "b", "step_3_report": "c", "step_4_conclusion": "d"}
    document = Document(export_lesson_plan_to_docx({
        "lesson_title": f"Khảo sát {latex}", "subject": "Toán", "grade": 12, "duration_minutes": 45, "knowledge_goals": ["Biết vẽ đồ thị"],
        "activities": [
            {"activity_number": 1, "goal": f"Vẽ đồ thị {latex}", "expected_product": "Bài làm", "time_minutes": 10, "execution": step}],
    }))
    headings = [p for p in document.paragraphs if "KHẢO SÁT" in p.text or "VẼ ĐỒ THỊ" in p.text]
    assert len(headings) == 2
    for heading, colour in zip(headings, ("1E3A8A", "0F172A")):
        assert not set("$\\") & set(heading.text)
        [formula] = heading._p.iter(M + "oMath")
        assert omml_to_latex(formula) == r"y=\frac{x+1}{x-1}"
        assert {found.get(W + "val") for found in formula.iter(W + "color")} == {colour}
        assert all(run.font.bold and run.font.color.rgb == RGBColor.from_string(colour) for run in heading.runs if "KHẢO" in run.text or "VẼ" in run.text)


def test_word_activity_headings_carry_their_own_number_and_name_the_activity_once():
    step = {"step_1_assign": "a", "step_2_excute": "b", "step_3_report": "c", "step_4_conclusion": "d"}
    goals = ["Hoạt động 1 (Khởi động): Nhắc lại đạo hàm", "Hình thành kiến thức: Cực trị", "Hoạt động 3: Luyện tập", "Vận dụng trong hoạt động 1"]
    document = Document(export_lesson_plan_to_docx({
        "lesson_title": "Cực trị", "subject": "Toán", "grade": 12, "duration_minutes": 45, "knowledge_goals": ["Biết tìm cực trị"],
        "activities": [{"activity_number": number, "goal": goal, "expected_product": "Bài làm", "time_minutes": 10, "execution": step}
                       for number, goal in enumerate(goals, 1)],
    }))
    assert [p.text.strip() for p in document.paragraphs if "(10 phút)" in p.text] == [
        "1. HOẠT ĐỘNG 1 (KHỞI ĐỘNG): NHẮC LẠI ĐẠO HÀM (10 phút)",
        "2. HOẠT ĐỘNG 2: HÌNH THÀNH KIẾN THỨC: CỰC TRỊ (10 phút)",
        "3. HOẠT ĐỘNG 3: LUYỆN TẬP (10 phút)",
        "4. HOẠT ĐỘNG 4: VẬN DỤNG TRONG HOẠT ĐỘNG 1 (10 phút)",
    ]
