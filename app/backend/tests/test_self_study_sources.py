"""T10.1 (#77): import DOCX/PPTX/PDF-with-text, keep where each figure sits, never guess a place. Synthetic files built here."""
import hashlib
import io
import shutil
import uuid

import docx
import pytest
from docx.shared import Inches
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Emu, Inches as PInches

from lessonai.main import create_app
from lessonai.parsers import office_render
from lessonai.parsers.office_render import RenderUnavailable

BASE = "/api/v1/self-study"
needs_soffice = pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice (soffice) is not installed; the page-render checks need it")


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "config"))
    for name in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.setenv(name, "")


def enrolled():
    client = TestClient(create_app())
    assert client.post("/api/v1/session").status_code == 200
    assert client.post(f"{BASE}/recovery", json={"action": "enroll"}).status_code == 200
    return client


def picture(color):
    image = Image.new("RGB", (40, 24), color)
    draw = ImageDraw.Draw(image)
    draw.line((4, 18, 35, 18), fill="black")
    draw.line((7, 4, 7, 21), fill="black")
    stream = io.BytesIO()
    image.save(stream, "PNG")
    return stream.getvalue()


def upload(client, name, data):
    return client.post(f"{BASE}/sources", files={"file": (name, data)})


def pptx_bytes(build):
    presentation = Presentation()
    build(presentation)
    stream = io.BytesIO()
    presentation.save(stream)
    return stream.getvalue()


def docx_bytes(build):
    document = docx.Document()
    build(document)
    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


# ---------------------------------------------------------------- PPTX

def test_a_pptx_picture_keeps_slide_box_embedded_original_and_is_never_resolved_on_import():
    data = picture("#43bf69")

    def build(presentation):
        presentation.slides.add_slide(presentation.slide_layouts[6])
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        slide.shapes.add_picture(io.BytesIO(data), PInches(1), PInches(1), PInches(2), PInches(1.2))
        slide.shapes.add_textbox(PInches(1), PInches(4), PInches(3), PInches(1)).text_frame.text = "Điều kiện: x > 0"

    client = enrolled()
    reply = upload(client, "bai.pptx", pptx_bytes(build))
    assert reply.status_code == 201, reply.text
    body = reply.json()
    [ref] = body["references"]
    assert ref["locator"] == {"kind": "slide", "index": 2, "snapshot_sha256": None} and ref["figure_kind"] == "raster"
    assert ref["status"] == "needs_condition_review" and "mở slide/trang gốc" in ref["reason"]  # the condition text sits outside the picture
    crop = ref["crop"]
    assert 0 <= crop["x"] < crop["x"] + crop["width"] <= 1 and 0 <= crop["y"] < crop["y"] + crop["height"] <= 1
    asset = client.get(f"{BASE}/sources/{body['source']['source_id']}/assets/{crop['asset_id']}")
    assert asset.status_code == 200 and asset.headers["content-type"] == "image/png" and asset.content == data  # the embedded original
    assert any("Điều kiện: x > 0" in unit["text"] and unit["locator"]["index"] == 2 for unit in body["units"])
    assert all(ref["status"] != "resolved" for ref in body["references"])


def test_a_picture_inside_a_scaled_group_is_placed_through_the_group_transform():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        group = slide.shapes.add_group_shape()
        group.shapes.add_picture(io.BytesIO(picture("#5470e8")), Emu(100), Emu(100), Emu(200), Emu(200))
        group.left, group.top, group.width, group.height = Emu(1_000_000), Emu(500_000), Emu(400), Emu(400)  # child space 100..300 -> scaled x2

    from lessonai.parsers.source_extract import extract_pptx

    content = pptx_bytes(build)
    figure = extract_pptx(content)["figures"][0]
    width, height = Presentation(io.BytesIO(content)).slide_width, Presentation(io.BytesIO(content)).slide_height
    assert figure["box"] == pytest.approx({"x": 1_000_000 / width, "y": 500_000 / height, "width": 400 / width, "height": 400 / height})


def test_a_rotated_picture_has_no_region_and_needs_location_review():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        shape = slide.shapes.add_picture(io.BytesIO(picture("#bf4343")), PInches(1), PInches(1), PInches(2), PInches(1))
        shape.rotation = 30

    client = enrolled()
    [ref] = upload(client, "xoay.pptx", pptx_bytes(build)).json()["references"]
    assert ref["status"] == "needs_location_review" and ref["crop"] is None and "xoay" in ref["reason"]


@needs_soffice
def test_a_vector_group_is_cut_from_the_render_and_its_labels_are_cross_checked():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        group = slide.shapes.add_group_shape()
        for number, label in enumerate(("O", "D", "x")):
            shape = group.shapes.add_shape(MSO_SHAPE.RECTANGLE, PInches(1 + number), PInches(2), PInches(0.8), PInches(0.8))
            shape.text_frame.text = label
        slide.shapes.add_textbox(PInches(1), PInches(5), PInches(4), PInches(1)).text_frame.text = "Miền xét: ℝ"

    client = enrolled()
    body = upload(client, "do-thi.pptx", pptx_bytes(build)).json()
    [ref] = [r for r in body["references"] if r["figure_kind"] == "vector_group"]
    assert ref["status"] == "needs_condition_review" and ref["locator"]["index"] == 1 and ref["crop"] and ref["page_asset_id"]
    png = client.get(f"{BASE}/sources/{body['source']['source_id']}/assets/{ref['crop']['asset_id']}")
    assert png.headers["content-type"] == "image/png" and Image.open(io.BytesIO(png.content)).size[0] > 50
    assert body["source"]["render_snapshot"]["renderer"] == "LibreOffice"


# ---------------------------------------------------------------- DOCX

def paginated_docx():
    shared, unique = picture("#43bf69"), picture("#5470e8")

    def build(document):
        for marker, data in (("P1", shared), ("P2", unique), ("P3", shared)):
            if marker != "P1":
                document.add_page_break()
            document.add_paragraph(f"Trang {marker}").add_run().add_picture(io.BytesIO(data), width=Inches(2))

    return docx_bytes(build), unique


@needs_soffice
def test_docx_pages_come_from_the_render_one_match_is_located_and_a_repeated_image_is_not_guessed():
    content, unique = paginated_docx()
    client = enrolled()
    body = upload(client, "giao-an.docx", content).json()
    snapshot = body["source"]["render_snapshot"]
    assert snapshot["renderer"] == "LibreOffice" and len(snapshot["sha256"]) == 64 and snapshot["renderer_version"]
    refs = body["references"]
    located = [r for r in refs if r["locator"]]
    ambiguous = [r for r in refs if not r["locator"]]
    assert len(located) == 1 and len(ambiguous) == 2
    assert located[0]["locator"] == {"kind": "page", "index": 2, "snapshot_sha256": snapshot["sha256"]} and located[0]["status"] == "needs_condition_review"
    assert all(r["status"] == "needs_location_review" and [c["index"] for c in r["candidates"]] == [1, 3] and r["crop"] is None for r in ambiguous)
    assert located[0]["nearby_text"] == "Trang P2"

    source_id, pick = body["source"]["source_id"], ambiguous[0]
    request = {"request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "conditions_confirmed": True,
               "reference": {**pick, "locator": {"kind": "page", "index": 3}}}
    # the person chooses page 3 from the candidates; no crop exists for an ambiguous figure, so it still cannot be used in a scene
    chosen = client.post(f"{BASE}/sources/{source_id}/resolve", json=request)
    assert chosen.status_code == 200 and chosen.json()["locator"]["index"] == 3 and chosen.json()["status"] == "needs_condition_review"
    outside = client.post(f"{BASE}/sources/{source_id}/resolve", json={**request, "reference": {**pick, "locator": {"kind": "page", "index": 2}}})
    assert outside.status_code == 422 and outside.json()["detail"]["code"] == "source_position_unresolved"


def noisy_picture(seed):
    """A photo-like picture: LibreOffice's default PDF export recompresses these (JPEG, reduced resolution), so their pixels change."""
    import random
    rng = random.Random(seed)
    image = Image.new("RGB", (320, 200))
    image.putdata([(rng.randrange(256), rng.randrange(256), rng.randrange(256)) for _ in range(320 * 200)])
    stream = io.BytesIO()
    image.save(stream, "PNG")
    return stream.getvalue()


@needs_soffice
def test_real_docx_pictures_survive_the_render_so_they_are_located_or_listed_with_candidates():
    """Regression from the real corpus (02_math12_duplicate.docx: 14 placements, 0 matched because the export recompressed them)."""
    shared, unique = noisy_picture(1), noisy_picture(2)

    def build(document):
        for marker, data in (("P1", shared), ("P2", unique), ("P3", shared)):
            if marker != "P1":
                document.add_page_break()
            document.add_paragraph(f"Trang {marker}").add_run().add_picture(io.BytesIO(data), width=Inches(3))

    body = upload(enrolled(), "anh-that.docx", docx_bytes(build)).json()
    refs = body["references"]
    located = [r for r in refs if r["locator"]]
    ambiguous = [r for r in refs if not r["locator"]]
    assert len(located) == 1 and located[0]["locator"]["index"] == 2
    assert len(ambiguous) == 2 and all([c["index"] for c in r["candidates"]] == [1, 3] for r in ambiguous)


@needs_soffice
def test_a_located_docx_figure_resolves_only_after_conditions_are_confirmed():
    content, _ = paginated_docx()
    client = enrolled()
    body = upload(client, "giao-an.docx", content).json()
    source_id, sha = body["source"]["source_id"], body["source"]["content_sha256"]
    [ref] = [r for r in body["references"] if r["locator"]]
    assert ref["crop"]
    asked = lambda **extra: client.post(f"{BASE}/sources/{source_id}/resolve", json={"request_id": str(uuid.uuid4()), "original_sha256": sha, "reference": ref, **extra})
    assert asked().json()["status"] == "needs_condition_review"
    done = asked(conditions_confirmed=True)
    assert done.status_code == 200 and done.json()["status"] == "resolved"
    again = upload(client, "giao-an.docx", content).json()  # importing the same file again keeps what the person resolved
    assert again["source"]["source_id"] == source_id and any(r["status"] == "resolved" for r in again["references"])


def test_without_a_renderer_text_is_kept_and_figures_are_marked_not_guessed(monkeypatch):
    def broken(content, suffix):
        raise RenderUnavailable("Không tìm thấy LibreOffice (soffice) trên máy để dựng bản hiển thị trang.")

    monkeypatch.setattr("lessonai.services.self_study.sources.render_pdf", broken)
    content, _ = paginated_docx()
    body = upload(enrolled(), "giao-an.docx", content).json()
    assert any("Trang P1" in unit["text"] for unit in body["units"]) and body["source"]["render_snapshot"] is None
    assert any(w.startswith("source_renderer_unavailable") for w in body["warnings"])
    assert all(r["locator"] is None and r["status"] == "needs_location_review" and r["crop"] is None for r in body["references"])


def test_formulas_and_tables_report_clear_or_unclear_with_the_reason():
    def build(document):
        document.add_paragraph("f'(x) = 2x")
        document.add_paragraph(" x = -1")  # a legacy Symbol-font code point: not safe to read as a symbol
        good = document.add_table(rows=2, cols=2)
        for cell, text in zip((c for row in good.rows for c in row.cells), ("x", "f'(x)", "-1", "-2")):
            cell.text = text
        gap = document.add_table(rows=2, cols=2)
        for cell, text in zip((c for row in gap.rows for c in row.cells), ("x", "f'(x)", "-1", "")):
            cell.text = text

    def renderer_off(content, suffix):
        raise RenderUnavailable("tắt")

    units = upload(enrolled(), "bang.docx", docx_bytes(build)).json()["units"]
    by_text = {unit["text"]: unit for unit in units}
    assert by_text["f'(x) = 2x"]["status"] == "clear"
    assert by_text[" x = -1"]["status"] == "unclear" and "Symbol" in by_text[" x = -1"]["reason"]
    tables = [unit for unit in units if unit["kind"] == "table"]
    assert [t["status"] for t in tables] == ["clear", "unclear"] and "ô trống" in tables[1]["reason"]


# ---------------------------------------------------------------- PDF

def _with_embedded_equation(paragraph):
    """What Word writes for a MathType equation: an OLE object with a picture preview, no text."""
    from docx.oxml import parse_xml
    paragraph._p.append(parse_xml('<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
                                  'xmlns:v="urn:schemas-microsoft-com:vml"><w:object><v:shape><v:imagedata/></v:shape></w:object></w:r>'))


def test_embedded_equation_objects_are_never_reported_clear_nor_dropped():
    """Regression from the real corpus (01_math12_complex.docx: 150 of 271 paragraphs held MathType objects and all read as clear)."""
    def build(document):
        document.add_paragraph("Đoạn thường, không công thức.")
        _with_embedded_equation(document.add_paragraph("Cho hàm số"))
        _with_embedded_equation(document.add_paragraph(""))  # an equation alone on its line
        table = document.add_table(rows=1, cols=2)
        table.cell(0, 0).text, table.cell(0, 1).text = "x", "y"
        _with_embedded_equation(table.cell(0, 1).paragraphs[0])

    body = upload(enrolled(), "mathtype.docx", docx_bytes(build)).json()
    by_text = {unit["text"].strip(): unit for unit in body["units"] if unit["kind"] == "paragraph"}
    assert by_text["Đoạn thường, không công thức."]["status"] == "clear"
    marked = by_text["Cho hàm số"]
    assert marked["status"] == "unclear" and "công thức" in marked["reason"] and "đối chiếu" in marked["reason"]
    alone = [unit for unit in body["units"] if unit["kind"] == "paragraph" and not unit["text"].strip()]
    assert len(alone) == 1 and alone[0]["status"] == "unclear"
    [table] = [unit for unit in body["units"] if unit["kind"] == "table"]
    assert table["status"] == "unclear" and "công thức" in table["reason"]


def test_a_pdf_without_a_text_layer_is_refused_not_ocrd():
    stream = io.BytesIO()
    Image.new("RGB", (200, 200), "white").save(stream, "PDF")
    reply = upload(enrolled(), "quet.pdf", stream.getvalue())
    assert reply.status_code == 422 and reply.json()["detail"]["code"] == "source_no_text_layer"


@needs_soffice
def test_a_pdf_with_a_text_layer_keeps_page_text_and_page_images():
    content, _ = paginated_docx()
    pdf, _ = office_render.render_pdf(content, ".docx")
    body = upload(enrolled(), "giao-an.pdf", pdf).json()
    assert body["source"]["format"] == "pdf_text"
    assert [u["locator"]["index"] for u in body["units"]] == [1, 2, 3] and "Trang P2" in body["units"][1]["text"]
    assert [r["locator"]["index"] for r in body["references"]] == [1, 2, 3] and all(r["status"] == "needs_condition_review" and r["crop"] for r in body["references"])
    assert any("PDF" in w for w in body["warnings"])


# ---------------------------------------------------------------- #94: PDF text that lacks formulas drawn as pictures

def tiny_picture(seed, size=(70, 32)):
    """A distinct small picture, like a formula typeset as an image."""
    import random
    rng = random.Random(seed)
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    for _ in range(14):
        draw.line([(rng.randrange(size[0]), rng.randrange(size[1])), (rng.randrange(size[0]), rng.randrange(size[1]))], fill="black", width=2)
    stream = io.BytesIO()
    image.save(stream, "PNG")
    return stream.getvalue()


def pdf_from(build):
    pdf, _ = office_render.render_pdf(docx_bytes(build), ".docx")
    return pdf


def page_units(pdf_bytes):
    return upload(enrolled(), f"{uuid.uuid4().hex}.pdf", pdf_bytes).json()["units"]


@needs_soffice
def test_pdf_page_with_distinct_small_pictures_inside_text_lines_is_unclear_not_clear():
    """Regression from the real corpus (03_math12_text.pdf: 22 of 23 pages had formula pictures the text layer lacks, all read clear)."""
    def build(document):
        paragraph = document.add_paragraph("Cho hàm số ")
        for seed in range(1, 5):
            paragraph.add_run().add_picture(io.BytesIO(tiny_picture(seed)), width=Inches(0.45))
            paragraph.add_run(" và ")
        document.add_page_break()
        document.add_paragraph("Trang hai chỉ có chữ, không có công thức dạng ảnh.")

    first, second = page_units(pdf_from(build))
    assert first["status"] == "unclear" and "công thức" in first["reason"] and "ảnh" in first["reason"] and "đối chiếu" in first["reason"]
    assert second["status"] == "clear" and second["reason"] is None  # an independent page stays usable


@needs_soffice
def test_pdf_repeated_icons_standalone_logos_and_large_figures_are_not_taken_for_formulas():
    icon = tiny_picture(99)

    def build(document):
        for at in range(5):  # the same bullet icon five times, inside text lines
            paragraph = document.add_paragraph()
            paragraph.add_run().add_picture(io.BytesIO(icon), width=Inches(0.3))
            paragraph.add_run(f" Ý chính số {at + 1}")
        document.add_page_break()
        document.add_paragraph("Trang có logo đứng riêng")
        document.add_paragraph().add_run().add_picture(io.BytesIO(tiny_picture(5)), width=Inches(0.5))  # alone on its own line
        document.add_page_break()
        paragraph = document.add_paragraph("Hình lớn trong dòng ")
        paragraph.add_run().add_picture(io.BytesIO(noisy_picture(3)), width=Inches(2.5))

    assert [unit["status"] for unit in page_units(pdf_from(build))] == ["clear", "clear", "clear"]


# ---------------------------------------------------------------- #95: re-extract an already imported source

import json
import threading
from concurrent.futures import ThreadPoolExecutor

from lessonai.core.signing import config_dir
from lessonai.services.self_study import sources as sources_service


def meta_path():
    return next((config_dir() / "self_study_sources").rglob("meta.json"))


def load_meta():
    return json.loads(meta_path().read_text(encoding="utf-8"))


def store_meta(meta):
    meta_path().write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")


def downgrade(keep_fingerprints=False):
    """What a source stored before #95 looks like: no extraction_version (and no figure fingerprints)."""
    meta = load_meta()
    meta.pop("extraction_version", None)
    if not keep_fingerprints:
        meta.pop("fingerprints", None)
    store_meta(meta)


def asset_files():
    return sorted(path.name for path in (meta_path().parent / "assets").iterdir())


def resolved_twins(client):
    """TWINS imported, with one located figure resolved, one twin resolved by candidate, the other twin only chosen."""
    body = upload(client, "giong-nhau.docx", TWINS).json()
    located = next(r for r in body["references"] if r["locator"])
    twins_ = [r for r in body["references"] if not r["locator"]]
    assert resolve_with_plain(client, body, located, conditions_confirmed=True).json()["status"] == "resolved"
    assert resolve_with(client, body, twins_[0], twins_[0]["candidates"][0]["candidate_id"], conditions_confirmed=True).json()["status"] == "resolved"
    assert resolve_with(client, body, twins_[1], twins_[1]["candidates"][1]["candidate_id"]).json()["status"] == "needs_condition_review"
    return body, located, twins_


def resolve_with_plain(client, body, ref, **extra):
    return client.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json={
        "request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": ref, **extra})


def statuses(body):
    return {ref["ref_id"]: ref["status"] for ref in body["references"]}


@needs_soffice
def test_a_current_source_is_not_extracted_again(monkeypatch):
    client = enrolled()
    upload(client, "giong-nhau.docx", TWINS)
    calls = []
    original = sources_service._extract
    monkeypatch.setattr(sources_service, "_extract", lambda *args: calls.append(1) or original(*args))
    again = upload(client, "giong-nhau.docx", TWINS).json()
    assert calls == [] and not any(w.startswith("source_reextract") for w in again["warnings"])
    assert load_meta()["extraction_version"] == sources_service.EXTRACTION_VERSION


@needs_soffice
def test_an_old_source_is_extracted_again_keeping_equivalent_resolved_figures_and_the_old_snapshot():
    client = enrolled()
    body, located, twins_ = resolved_twins(client)
    old_meta = load_meta()
    old_snapshot = body["source"]["render_snapshot"]["asset_id"]
    old_crops = [r["crop"]["asset_id"] for r in body["references"] if r["crop"]]
    downgrade()
    again = upload(client, "giong-nhau.docx", TWINS).json()
    assert [r["ref_id"] for r in again["references"]] == [r["ref_id"] for r in body["references"]]  # the same figures keep their identity
    after = statuses(again)
    assert after[located["ref_id"]] == "resolved" and after[twins_[0]["ref_id"]] == "resolved"
    assert after[twins_[1]["ref_id"]] == "needs_location_review"  # only chosen, never confirmed: the choice is not carried over
    kept = next(r for r in again["references"] if r["ref_id"] == twins_[0]["ref_id"])
    assert kept["locator"]["index"] == 1 and kept["crop"] and kept["locator"]["snapshot_sha256"] == again["source"]["render_snapshot"]["sha256"]
    assert any(w.startswith("source_reextracted") for w in again["warnings"])
    meta = load_meta()
    assert meta["extraction_version"] == sources_service.EXTRACTION_VERSION
    assert set(old_meta["assets"]) <= set(meta["assets"])  # nothing of the old extraction is overwritten or dropped
    assert meta["previous_extractions"][0]["render_snapshot"]["asset_id"] == old_snapshot
    for asset in [old_snapshot, *old_crops]:  # a Bài học that copied these ids still opens them
        assert client.get(f"{BASE}/sources/{body['source']['source_id']}/assets/{asset}").status_code == 200
    assert resolve_with(client, again, kept, twins_[0]["candidates"][1]["candidate_id"]).status_code == 422  # and the claim on the kept region survived


def _tamper(kind, ref_id):
    meta = load_meta()
    ref = next(r for r in meta["response"]["references"] if r["ref_id"] == ref_id)
    if kind == "box":
        ref["crop"]["x"] = min(0.9, ref["crop"]["x"] + 0.05)
    elif kind == "crop_pixels":
        folder = meta_path().parent / "assets" / ref["crop"]["asset_id"]
        folder.write_bytes(noisy_picture(42))
    elif kind == "figure_fingerprint":
        meta["fingerprints"][ref_id] = {"image_sha256": "0" * 64}
    elif kind == "condition_locator":
        ref["condition_locators"] = [{"kind": "page", "index": 99}]
    elif kind == "page":
        ref["locator"] = {**ref["locator"], "index": ref["locator"]["index"] + 1}
    elif kind == "nearby_text":
        ref["nearby_text"] = "đoạn khác hẳn"
    elif kind == "missing_figure":
        meta["response"]["references"] = [r for r in meta["response"]["references"] if r["ref_id"] != ref_id]
    store_meta(meta)


@needs_soffice
@pytest.mark.parametrize("fault", ["box", "crop_pixels", "figure_fingerprint", "condition_locator", "page", "nearby_text", "missing_figure"])
def test_a_resolved_figure_is_kept_only_when_everything_still_matches_otherwise_it_is_reviewed_again(fault):
    client = enrolled()
    body, located, twins_ = resolved_twins(client)
    downgrade(keep_fingerprints=(fault == "figure_fingerprint"))
    if fault == "figure_fingerprint":
        meta = load_meta()
        meta["fingerprints"] = {located["ref_id"]: {"image_sha256": "1" * 64}}  # the stored fingerprint of the figure differs from the file's
        store_meta(meta)
    else:
        _tamper(fault, located["ref_id"])
    again = upload(client, "giong-nhau.docx", TWINS).json()
    moved = next((r for r in again["references"] if r["ref_id"] == located["ref_id"]), None)
    if fault in ("nearby_text", "missing_figure"):
        # the list no longer lines up with the file: nothing is trusted, not even the other resolved figure
        assert all(r["status"] != "resolved" for r in again["references"])
        return
    assert moved["status"] in ("needs_condition_review", "needs_location_review") and "trích xuất lại" in (moved["reason"] or "")
    assert statuses(again)[twins_[0]["ref_id"]] == "resolved"  # an equivalent, untouched figure is still kept


@needs_soffice
def test_a_failed_extraction_keeps_the_old_source_untouched_and_says_so(monkeypatch):
    client = enrolled()
    body, located, twins_ = resolved_twins(client)
    downgrade()
    before_meta, before_files = meta_path().read_text(encoding="utf-8"), asset_files()
    stored = statuses({"references": load_meta()["response"]["references"]})
    assert sorted(stored.values()) == ["needs_condition_review", "resolved", "resolved"]
    original = sources_service._extract
    for failure in ("raises", "renderer_missing", "cannot_write"):
        if failure == "raises":
            monkeypatch.setattr(sources_service, "_extract", lambda *args: (_ for _ in ()).throw(RuntimeError("boom")))
        elif failure == "renderer_missing":
            def degraded(content, fmt, warnings):
                warnings.append("source_renderer_unavailable: không có LibreOffice")
                return original(content, fmt, [])[0], None, None
            monkeypatch.setattr(sources_service, "_extract", degraded)
        else:
            monkeypatch.setattr(sources_service, "_extract", original)
            monkeypatch.setattr(sources_service, "_write_meta", lambda *args: (_ for _ in ()).throw(OSError("disk full")))
        again = upload(client, "giong-nhau.docx", TWINS).json()
        assert any(w.startswith("source_reextract_failed") for w in again["warnings"]), failure
        assert statuses(again) == stored, failure  # the old answers, resolved ones included
        assert meta_path().read_text(encoding="utf-8") == before_meta and asset_files() == before_files, failure  # nothing written, nothing orphaned


@needs_soffice
def test_two_imports_at_once_extract_a_source_exactly_once(monkeypatch):
    import time
    client = enrolled()
    resolved_twins(client)
    downgrade()
    calls = []
    original = sources_service._extract

    def slow(*args):
        calls.append(threading.get_ident())
        time.sleep(0.5)  # widen the window in which the second import arrives
        return original(*args)

    monkeypatch.setattr(sources_service, "_extract", slow)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = [future.result().json() for future in [pool.submit(upload, client, "giong-nhau.docx", TWINS) for _ in range(2)]]
    assert len(calls) == 1
    assert statuses(first) == statuses(second)
    meta = load_meta()
    assert meta["extraction_version"] == sources_service.EXTRACTION_VERSION and len(meta["previous_extractions"]) == 1
    assert asset_files() == sorted(meta["assets"])  # no half-written or duplicated assets


@needs_soffice
def test_a_pdf_source_is_extracted_again_with_new_page_statuses_and_resolved_figures_kept():
    client = enrolled()
    pdf, _ = office_render.render_pdf(paginated_docx()[0], ".docx")
    body = upload(client, "giao-an.pdf", pdf).json()
    figure = body["references"][1]
    assert resolve_with_plain(client, body, figure, conditions_confirmed=True).json()["status"] == "resolved"
    downgrade()
    again = upload(client, "giao-an.pdf", pdf).json()
    assert statuses(again)[figure["ref_id"]] == "resolved" and [u["unit_id"] for u in again["units"]] == [u["unit_id"] for u in body["units"]]
    assert any(w.startswith("source_reextracted") for w in again["warnings"])


# ---------------------------------------------------------------- API rules

def test_bad_files_get_structured_errors_and_nothing_is_stored():
    client = enrolled()
    assert upload(client, "a.txt", b"x").status_code == 415
    broken = upload(client, "hong.docx", b"khong phai docx")
    assert broken.status_code == 422 and broken.json()["detail"]["code"] == "source_unreadable"
    assert client.post(f"{BASE}/sources", files={"file": ("rong.pptx", b"")}).status_code == 400


def test_sources_need_the_recovery_owner_and_are_private_to_it():
    anonymous = TestClient(create_app())
    assert anonymous.post("/api/v1/session").status_code == 200
    assert upload(anonymous, "a.pptx", b"x").status_code == 401

    mine, theirs = enrolled(), enrolled()
    content = pptx_bytes(lambda p: p.slides.add_slide(p.slide_layouts[6]).shapes.add_picture(io.BytesIO(picture("#111111")), PInches(1), PInches(1)))
    body = upload(mine, "bai.pptx", content).json()
    asset = body["references"][0]["crop"]["asset_id"]
    url = f"{BASE}/sources/{body['source']['source_id']}/assets/{asset}"
    assert mine.get(url).status_code == 200 and theirs.get(url).status_code == 404
    assert theirs.get(f"{BASE}/sources/{body['source']['source_id']}/assets/../meta.json").status_code in (404, 422)
    again = upload(theirs, "bai.pptx", content).json()  # W8: the same file has the same id for everyone, and still a folder of its own for each owner
    assert again["source"]["source_id"] == body["source"]["source_id"]
    own = f"{BASE}/sources/{body['source']['source_id']}/assets/{again['references'][0]['crop']['asset_id']}"
    assert theirs.get(own).status_code == 200 and theirs.get(url).status_code == 404 and mine.get(own).status_code == 404  # the same source id opens nothing of the other owner's folder


def test_resolve_rejects_another_file_identity_and_unknown_figures():
    client = enrolled()
    content = pptx_bytes(lambda p: p.slides.add_slide(p.slide_layouts[6]).shapes.add_picture(io.BytesIO(picture("#222222")), PInches(1), PInches(1)))
    body = upload(client, "bai.pptx", content).json()
    source_id, [ref] = body["source"]["source_id"], body["references"]
    request = {"request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": ref, "conditions_confirmed": True}
    wrong = client.post(f"{BASE}/sources/{source_id}/resolve", json={**request, "original_sha256": hashlib.sha256(b"khac").hexdigest()})
    assert wrong.status_code == 409 and wrong.json()["detail"]["code"] == "source_identity_mismatch"
    unknown = client.post(f"{BASE}/sources/{source_id}/resolve", json={**request, "reference": {**ref, "ref_id": str(uuid.uuid4())}})
    assert unknown.status_code == 422
    good = client.post(f"{BASE}/sources/{source_id}/resolve", json=request)
    assert good.status_code == 200 and good.json()["status"] == "resolved"
    assert client.post(f"{BASE}/sources/{uuid.uuid4()}/resolve", json=request).status_code == 404


def test_no_llm_is_involved_in_importing():
    import inspect

    from lessonai.parsers import source_extract
    from lessonai.services.self_study import sources

    for module in (source_extract, sources):
        text = inspect.getsource(module)
        assert "llm_gateway" not in text and "generate_structured" not in text


@needs_soffice
def test_a_pptx_raster_figure_also_gets_its_rendered_slide_so_conditions_around_it_can_be_read():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        slide.shapes.add_picture(io.BytesIO(picture("#43bf69")), PInches(1), PInches(1), PInches(2), PInches(1.2))
        slide.shapes.add_textbox(PInches(1), PInches(4), PInches(5), PInches(1)).text_frame.text = "Điều kiện: x > 0"

    client = enrolled()
    body = upload(client, "bai.pptx", pptx_bytes(build)).json()
    [ref] = body["references"]
    assert ref["nearby_text"] == "Điều kiện: x > 0" and ref["page_asset_id"] and body["source"]["render_snapshot"]
    page = client.get(f"{BASE}/sources/{body['source']['source_id']}/assets/{ref['page_asset_id']}")
    assert page.headers["content-type"] == "image/png" and Image.open(io.BytesIO(page.content)).size[0] > 200


# ---------------------------------------------------------------- #72: candidates with a region; the server cuts the crop

def same_page_twins_docx():
    """The same picture twice on page 1 (two regions of one page), and a different one on page 2."""
    twin, other = noisy_picture(7), noisy_picture(8)

    def build(document):
        document.add_paragraph("Hai hình giống nhau trên trang 1").add_run().add_picture(io.BytesIO(twin), width=Inches(2))
        document.add_paragraph("Hình lặp").add_run().add_picture(io.BytesIO(twin), width=Inches(2))
        document.add_page_break()
        document.add_paragraph("Trang 2").add_run().add_picture(io.BytesIO(other), width=Inches(2))

    return docx_bytes(build)


TWINS = same_page_twins_docx()


def twins(client):
    body = upload(client, "giong-nhau.docx", TWINS).json()
    refs = [r for r in body["references"] if not r["locator"]]
    assert len(refs) == 2 and all(len(r["candidates"]) == 2 for r in refs)
    return body, refs


def resolve_with(client, body, ref, candidate_id, **extra):
    return client.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json={
        "request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": ref, "candidate_id": candidate_id, **extra})


@needs_soffice
def test_identical_pictures_on_one_page_get_distinct_stable_candidates_with_regions_bound_to_the_snapshot():
    client = enrolled()
    body, refs = twins(client)
    snapshot = body["source"]["render_snapshot"]["sha256"]
    first = refs[0]["candidates"]
    assert len({c["candidate_id"] for c in first}) == 2 and all(c["candidate_id"] for c in first)
    assert [c["index"] for c in first] == [1, 1] and first[0]["box"] != first[1]["box"]  # same page, two regions
    assert all(c["snapshot_sha256"] == snapshot and c["original_sha256"] == body["source"]["content_sha256"] and c["page_asset_id"] for c in first)
    assert all(0 <= c["box"]["x"] <= 1 and 0 < c["box"]["width"] <= 1 for c in first)
    again = upload(client, "giong-nhau.docx", TWINS).json()  # the same file again: the same ids
    assert [c["candidate_id"] for c in again["references"][0]["candidates"]] == [c["candidate_id"] for c in first]


@needs_soffice
def test_choosing_a_candidate_makes_the_server_cut_the_region_and_never_confirms_by_itself():
    client = enrolled()
    body, refs = twins(client)
    pick = refs[0]["candidates"][1]
    forged = {**refs[0], "locator": {"kind": "page", "index": 2}, "crop": {"asset_id": "x" * 8, "x": 0, "y": 0, "width": 1, "height": 1}}
    reply = resolve_with(client, body, forged, pick["candidate_id"])  # the client's own locator/crop are ignored
    assert reply.status_code == 200, reply.text
    chosen = reply.json()
    assert chosen["locator"] == {"kind": "page", "index": 1, "snapshot_sha256": body["source"]["render_snapshot"]["sha256"]}
    assert chosen["status"] == "needs_condition_review"  # choosing a place is not an expert or condition confirmation
    assert {k: chosen["crop"][k] for k in ("x", "y", "width", "height")} == pick["box"]
    asset = client.get(f"{BASE}/sources/{body['source']['source_id']}/assets/{chosen['crop']['asset_id']}")
    cut = Image.open(io.BytesIO(asset.content))
    page = Image.open(io.BytesIO(client.get(f"{BASE}/sources/{body['source']['source_id']}/assets/{pick['page_asset_id']}").content))
    assert cut.width < page.width * 0.7 and cut.height < page.height * 0.3  # a region, not the whole page
    assert chosen["page_asset_id"] == pick["page_asset_id"]
    confirmed = resolve_with(client, body, refs[0], pick["candidate_id"], conditions_confirmed=True)
    assert confirmed.json()["status"] == "resolved"


@needs_soffice
def test_a_candidate_is_checked_against_owner_source_snapshot_and_other_figures():
    client = enrolled()
    body, refs = twins(client)
    a, b = refs[0]["candidates"]
    assert resolve_with(client, body, refs[0], "no-such-candidate").status_code == 422
    assert resolve_with(client, body, refs[0], a["candidate_id"], conditions_confirmed=True).status_code == 200
    taken = resolve_with(client, body, refs[1], a["candidate_id"])  # the same region cannot belong to two figures
    assert taken.status_code == 422 and taken.json()["detail"]["code"] == "source_position_unresolved"
    assert resolve_with(client, body, refs[1], b["candidate_id"]).status_code == 200
    wrong_file = client.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json={
        "request_id": str(uuid.uuid4()), "original_sha256": "0" * 64, "reference": refs[1], "candidate_id": b["candidate_id"]})
    assert wrong_file.status_code == 409
    stranger = enrolled()  # another owner never reaches it
    assert resolve_with(stranger, body, refs[1], b["candidate_id"]).status_code == 404


@needs_soffice
def test_stored_candidates_without_ids_keep_the_old_page_only_behavior():
    """Data imported before #72 holds bare page candidates: still pickable by page, still no region, never resolved."""
    import json
    from lessonai.core.signing import config_dir
    client = enrolled()
    body, refs = twins(client)
    meta_path = next((config_dir() / "self_study_sources").rglob("meta.json"))
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    for ref in meta["response"]["references"]:
        ref["candidates"] = [{"kind": "page", "index": c["index"], "snapshot_sha256": c["snapshot_sha256"]} for c in ref["candidates"]]
    meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    old = {**refs[0], "candidates": [{"kind": "page", "index": 1, "snapshot_sha256": body["source"]["render_snapshot"]["sha256"]}] * 2}
    reply = client.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json={
        "request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": {**old, "locator": {"kind": "page", "index": 1}}, "conditions_confirmed": True})
    assert reply.status_code == 200 and reply.json()["crop"] is None and reply.json()["status"] == "needs_condition_review"


# #96: an asset the source lists but whose file is gone from disk is "not found", not a server error.
def one_picture_source(client):
    content = pptx_bytes(lambda p: p.slides.add_slide(p.slide_layouts[6]).shapes.add_picture(io.BytesIO(picture("#333333")), PInches(1), PInches(1)))
    body = upload(client, "mat-tep.pptx", content).json()
    return body, f"{BASE}/sources/{body['source']['source_id']}/assets/"


def test_an_asset_listed_in_meta_but_missing_on_disk_is_not_found_in_the_usual_error_envelope():
    mine, theirs = enrolled(), enrolled()
    body, url = one_picture_source(mine)
    crop, original = body["references"][0]["crop"]["asset_id"], body["source"]["original_asset_id"]
    assert mine.get(url + crop).status_code == 200
    (meta_path().parent / "assets" / crop).unlink()
    gone = mine.get(url + crop)
    assert gone.status_code == 404
    detail = gone.json()["detail"]
    assert detail["code"] == "not_found" and detail["request_id"] and gone.headers["X-Request-ID"] == detail["request_id"]
    assert str(meta_path().parent) not in gone.text and crop not in detail["message"]  # nothing about the disk leaks
    assert mine.get(url + original).status_code == 200  # the other assets of the source are untouched
    assert theirs.get(url + crop).status_code == 404  # and another owner still sees the same answer as before


def test_other_read_errors_of_an_asset_are_not_hidden_as_not_found():
    client = TestClient(create_app(), raise_server_exceptions=False)
    assert client.post("/api/v1/session").status_code == 200
    assert client.post(f"{BASE}/recovery", json={"action": "enroll"}).status_code == 200
    body, url = one_picture_source(client)
    crop = body["references"][0]["crop"]["asset_id"]
    path = meta_path().parent / "assets" / crop
    path.unlink()
    path.mkdir()  # the file cannot be read, yet it is not "missing": that is a fault of the server, not an answer to hide
    assert client.get(url + crop).status_code == 500


# ---------------------------------------------------------------- W4 (B5): resolve and meta.json under real concurrency

def many_pictures_source(client, count):
    def build(presentation):
        for at in range(count):
            slide = presentation.slides.add_slide(presentation.slide_layouts[6])
            slide.shapes.add_picture(io.BytesIO(picture(f"#{40 + at * 9:02x}8844")), PInches(1), PInches(1), PInches(2), PInches(1.2))

    return upload(client, "nhieu-hinh.pptx", pptx_bytes(build)).json()


def widen_the_write_window(monkeypatch, seconds=0.15):
    """Real threads, real files: only the time between reading meta.json and replacing it is made longer, so a missing lock shows every time."""
    import time
    original = sources_service._write_meta

    def slow(folder, meta):
        time.sleep(seconds)
        return original(folder, meta)

    monkeypatch.setattr(sources_service, "_write_meta", slow)


def test_concurrent_resolves_of_one_source_lose_no_answer_and_leave_valid_meta(monkeypatch):
    client = enrolled()
    body = many_pictures_source(client, 6)
    refs = body["references"]
    assert len(refs) == 6
    widen_the_write_window(monkeypatch)
    barrier = threading.Barrier(len(refs))

    def answer(ref):
        barrier.wait()  # all six arrive together
        return resolve_with_plain(client, body, ref, conditions_confirmed=True)

    with ThreadPoolExecutor(max_workers=len(refs)) as pool:
        replies = list(pool.map(answer, refs))
    assert [reply.status_code for reply in replies] == [200] * len(refs), [reply.text for reply in replies if reply.status_code != 200]
    stored = load_meta()  # valid JSON, whatever the order was
    assert sorted(ref["status"] for ref in stored["response"]["references"]) == ["resolved"] * len(refs)  # no answer was overwritten by another
    assert not list(meta_path().parent.glob("meta.json.*")), "no temporary file is left behind"


def test_writing_meta_uses_a_temporary_name_of_its_own_and_syncs_before_replacing(tmp_path, monkeypatch):
    events = []
    real_fsync, real_replace = sources_service.os.fsync, sources_service.os.replace

    def fsync(descriptor):
        events.append("fsync")
        return real_fsync(descriptor)

    def replace(source, destination):
        events.append(("replace", os_path_name(source)))
        return real_replace(source, destination)

    def os_path_name(path):
        return getattr(path, "name", str(path).rsplit("/", 1)[-1])

    monkeypatch.setattr(sources_service.os, "fsync", fsync)
    monkeypatch.setattr(sources_service.os, "replace", replace)
    sources_service._write_meta(tmp_path, {"a": 1})
    sources_service._write_meta(tmp_path, {"a": 2})
    assert json.loads((tmp_path / "meta.json").read_text(encoding="utf-8")) == {"a": 2}
    assert events[0] == "fsync" and events[1][0] == "replace" and events[2] == "fsync" and events[3][0] == "replace"  # synced before every replace
    assert events[1][1] != "meta.json.tmp" and events[1][1] != events[3][1], "each write has a temporary name of its own"
    assert sorted(path.name for path in tmp_path.iterdir()) == ["meta.json"]


def test_unlocked_writers_of_meta_do_not_trip_over_each_others_temporary_file(tmp_path):
    barrier = threading.Barrier(8)

    def write(number):
        barrier.wait()
        for round_ in range(20):
            sources_service._write_meta(tmp_path, {"writer": number, "round": round_})

    with ThreadPoolExecutor(max_workers=8) as pool:
        for future in [pool.submit(write, number) for number in range(8)]:
            future.result()  # a FileNotFoundError from a shared temporary name would surface here
    assert "writer" in json.loads((tmp_path / "meta.json").read_text(encoding="utf-8"))
    assert sorted(path.name for path in tmp_path.iterdir()) == ["meta.json"]


def test_a_failed_meta_write_leaves_the_old_meta_and_no_temporary_file(tmp_path, monkeypatch):
    sources_service._write_meta(tmp_path, {"before": True})

    def broken(source, destination):
        raise OSError("disk full")

    monkeypatch.setattr(sources_service.os, "replace", broken)
    with pytest.raises(OSError, match="disk full"):
        sources_service._write_meta(tmp_path, {"after": True})
    assert json.loads((tmp_path / "meta.json").read_text(encoding="utf-8")) == {"before": True}
    assert sorted(path.name for path in tmp_path.iterdir()) == ["meta.json"]
