"""Các ô trên slide không được đè nhau, dù AI điền tổ hợp nội dung nào vào Bố cục mẫu nào (ADR 0004)."""
from itertools import combinations

import pytest

from lessonai.schemas.workbench_slides import GeneratedSlideContent
from lessonai.services.generation.workbench_slides import LAYOUT_CATALOG, MIN_FONT, _assemble_slide_elements

SHORT = {
    "paragraph": "Hàm số bậc ba có dạng tổng quát.",
    "items": ["Tính đạo hàm", "Xét dấu đạo hàm", "Kết luận"],
    "formula": "y' = 3ax^2 + 2bx + c",
    "caption": "Toán 12, Chương I",
    "table": {"headers": ["x", "y"], "rows": [["0", "1"], ["1", "3"]]},
    "quiz": {
        "question": "Hàm số nào đồng biến trên R?",
        "options": [
            {"label": label, "text": f"Phương án {label}", "correct": label == "A", "why": "Xét dấu đạo hàm."}
            for label in "ABCD"
        ],
    },
}
LONG = {
    **SHORT,
    "paragraph": "Cho hàm số xác định và có đạo hàm trên khoảng K, ta xét dấu của đạo hàm trên khoảng đó. " * 4,
    "items": ["Nếu đạo hàm dương với mọi x thuộc K thì hàm số đồng biến trên khoảng K đã cho. " * 2] * 5,
    "caption": "Lưu ý: điều kiện áp dụng định lý là hàm số có đạo hàm trên khoảng. " * 2,
}
VISUALS = {"v1": ("m1", "graph")}


def build(layout, content, fields, visual):
    raw = GeneratedSlideContent(
        item_id="m1", layout=layout, title="Giới thiệu khái niệm điểm cực trị",
        visual_id="v1" if visual else None, **{name: content[name] for name in fields},
    )
    return _assemble_slide_elements(raw, VISUALS)


def overlapping(elements):
    return [
        f"{a.type}/{b.type}" for a, b in combinations(elements, 2)
        if a.x < b.x + b.w and b.x < a.x + a.w and a.y < b.y + b.h and b.y < a.y + a.h
    ]


@pytest.mark.parametrize("visual", [False, True], ids=["khong_hinh", "co_hinh"])
@pytest.mark.parametrize("content", [SHORT, LONG], ids=["chu_ngan", "chu_dai"])
@pytest.mark.parametrize("layout", LAYOUT_CATALOG)
def test_no_combination_of_content_puts_one_element_on_top_of_another(layout, content, visual):
    problems = {}
    for size in range(len(SHORT) + 1):
        for fields in combinations(SHORT, size):
            if layout == "Câu hỏi trắc nghiệm" and "quiz" not in fields:
                continue  # Bố cục này bắt buộc có câu hỏi, thiếu thì bị từ chối.
            elements = build(layout, content, fields, visual)
            found = overlapping(elements)
            found += [
                f"{el.type} ngoài khung hoặc lệch lưới" for el in elements
                if min(el.x, el.y) < 0 or el.x + el.w > 1600 or el.y + el.h > 900
                or el.w < 160 or el.h < 40 or any(value % 20 for value in (el.x, el.y, el.w, el.h))
            ]
            if found:
                problems["+".join(fields)] = found
    assert problems == {}


@pytest.mark.parametrize("count", range(1, 9))
@pytest.mark.parametrize("extra", ["formula", "table", "quiz"])
def test_steps_get_room_for_the_circles_around_their_numbers(extra, count):
    # Canvas vẽ mỗi bước cao ít nhất bằng vòng tròn đánh số (1,53 lần cỡ chữ) và cách bước sau 0,53 lần (workbench.css, measureElementTextFit).
    # Ước lượng của máy chủ phải chừa đủ chừng đó ở cỡ chữ nhỏ nhất, nếu không slide nhiều bước bị báo «Tràn chữ» oan.
    raw = GeneratedSlideContent(
        item_id="m1", layout="Nội dung", title="Lời giải", list_style="steps", items=["Xét dấu"] * count, **{extra: SHORT[extra]},
    )
    steps = next(el for el in _assemble_slide_elements(raw, {}) if el.type == "steps")
    needed = 16 + (count * 1.53 + (count - 1) * 0.53) * MIN_FONT
    left = 680 - 20 - {"formula": 100, "table": 200, "quiz": 280}[extra]  # phần thân trừ khoảng cách và chiều cao ít nhất của ô kia
    assert steps.h >= min(needed, left)


def test_opening_slide_with_a_list_keeps_title_paragraph_and_list_in_reading_order():
    # Slide thật chủ dự án gặp ngày 2026-12-23: danh sách nằm đè lên tiêu đề và đoạn văn.
    raw = GeneratedSlideContent(
        item_id="m1", layout="Mở đầu", title="Giới thiệu khái niệm điểm cực trị",
        paragraph="Cực trị là những điểm mà tại đó hàm số đạt giá trị lớn nhất hoặc nhỏ nhất trong một khoảng lân cận. "
                  "Chúng giúp mô tả hình dáng đồ thị hàm số.",
        items=[
            "Điểm cực đại: x₀ là điểm cực đại nếu tồn tại khoảng (x₀ - δ, x₀ + δ) sao cho f(x) ≤ f(x₀) với mọi x trong khoảng đó.",
            "Điểm cực tiểu: x₀ là điểm cực tiểu nếu tồn tại khoảng (x₀ - δ, x₀ + δ) sao cho f(x) ≥ f(x₀) với mọi x trong khoảng đó.",
            "Điểm tới hạn: Là điểm x₀ thuộc tập xác định mà tại đó f'(x₀) = 0 hoặc f'(x₀) không tồn tại.",
        ],
    )
    title, paragraph, items = _assemble_slide_elements(raw, {})
    assert [title.type, paragraph.type, items.type] == ["title", "paragraph", "text"]
    assert title.y + title.h <= paragraph.y and paragraph.y + paragraph.h <= items.y
    # Đủ chỗ cho 2 dòng đoạn văn cỡ 38 và 6 dòng danh sách cỡ 36 (giãn dòng 1,42), không phải thu nhỏ chữ.
    assert paragraph.h >= 2 * 38 * 1.42 and items.h >= 6 * 36 * 1.42


@pytest.mark.parametrize("layout,fields,visual", [
    ("Mở đầu", ("caption",), False),
    ("Kiến thức trọng tâm", ("paragraph", "items", "formula", "caption"), False),
    ("Chữ trái, hình phải", ("paragraph", "items", "caption"), True),
    ("Hình tương tác ở giữa", ("paragraph", "caption"), True),
    ("Nội dung", ("paragraph", "items", "formula", "caption"), False),
])
def test_a_slide_whose_boxes_do_not_collide_keeps_the_catalog_positions(layout, fields, visual):
    spec = LAYOUT_CATALOG[layout]
    boxes = {el.type: (el.x, el.y, el.w, el.h) for el in build(layout, SHORT, fields, visual)}
    names = {"title": "title", "paragraph": "paragraph", "formula": "formula", "caption": "caption", "graph": "visual",
             "text": "list_below_paragraph" if "paragraph" in fields and "list_below_paragraph" in spec else "list"}
    assert boxes == {el_type: tuple(spec[names[el_type]][k] for k in "xywh") for el_type in boxes}
