"""Trang ghi chú của tệp PowerPoint đã xuất: thứ giáo viên thấy ở View > Notes Page và khi in slide kèm ghi chú.

python-pptx và LibreOffice đọc được cả tệp thiếu khai báo mẫu trang, PowerPoint thì không. Các ca này giữ cấu trúc đã xem là đúng trong
PowerPoint 16.78 ngày 2026-12-26; đổi cấu trúc thì phải mở tệp bằng PowerPoint để xem lại.
"""
import pytest
from pptx import Presentation
from pptx.enum.shapes import PP_PLACEHOLDER
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml.ns import qn

from lessonai.exporters.slide_exporter import export_slide_deck_to_pptx

pytestmark = pytest.mark.critical_regressions


def workbench(*notes):
    return {"schema_version": 3, "project_id": "p", "title": "Bài", "outline": {"items": []}, "deck": {"slides": [
        {"slide_id": f"s{number}", "title": "", "notes": text,
         "elements": [{"element_id": f"e{number}", "type": "title", "text": "Bài", "x": 80, "y": 60, "w": 1400, "h": 90}]}
        for number, text in enumerate(notes, 1)]}}


VERSION_2 = {"subject": "Toán học", "grade": 12, "presentation_title": "Bài", "slides": [
    {"slide_index": number, "title": f"Bài {number}", "bullet_points": ["Tính tổng $1+1$."], "teacher_note": "Nhắc lại phép cộng."} for number in (1, 2)]}


@pytest.mark.parametrize("lesson, numbers", [(workbench("Nhắc lại định nghĩa.", "", "Hỏi nhanh."), [1, 3]), (VERSION_2, [1, 2])], ids=["ban-lam-viec", "ban-2"])
def test_a_notes_page_shows_the_slide_in_its_own_shape_then_the_notes_and_the_number(lesson, numbers):
    exported = Presentation(export_slide_deck_to_pptx(lesson))
    assert [child.tag for child in exported.element][:3] == [qn("p:sldMasterIdLst"), qn("p:notesMasterIdLst"), qn("p:sldIdLst")]
    [declared] = exported.element.find(qn("p:notesMasterIdLst"))
    master = exported.part.related_part(declared.get(qn("r:id")))

    places = {shape.placeholder_format.type: shape for shape in master.notes_master.placeholders}
    picture, text = places[PP_PLACEHOLDER.SLIDE_IMAGE], places[PP_PLACEHOLDER.BODY]
    assert picture.width / picture.height == pytest.approx(exported.slide_width / exported.slide_height, rel=0.001)
    assert (picture.left, picture.width) == (text.left, text.width)
    assert 0 < picture.top < picture.top + picture.height < text.top

    pages = {number: slide.notes_slide for number, slide in enumerate(exported.slides, 1) if slide.has_notes_slide}
    assert list(pages) == numbers
    for number, page in pages.items():
        assert page.part.part_related_by(RT.NOTES_MASTER) is master
        assert [(field.get("type"), field.findtext(qn("a:t"))) for field in page.element.iter(qn("a:fld"))] == [("slidenum", str(number))]


def test_a_deck_without_notes_gets_no_notes_master():
    exported = Presentation(export_slide_deck_to_pptx(workbench("", "")))
    assert exported.element.find(qn("p:notesMasterIdLst")) is None
    assert RT.NOTES_MASTER not in {relation.reltype for relation in exported.part.rels.values()}
