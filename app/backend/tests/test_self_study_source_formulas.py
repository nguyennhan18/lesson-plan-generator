"""W10 (B1): exponents and indices of a source survive import, re-extraction, the prompt and the facts; a PDF that lost them says so.

Synthetic files built here: DOCX/PPTX with real superscript/subscript runs in their XML, PDF content streams that raise and shrink glyphs
the way PDF writers do (`Ts` text rise, a smaller `Tf`, or a scaled `Tm` with `1 Tf`), and a PDF LibreOffice renders from such a DOCX.
"""
import io
import json
import shutil
import uuid
from pathlib import Path

import docx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pptx import Presentation
from pptx.util import Inches

from lessonai.main import create_app
from lessonai.parsers import office_math, office_render
from lessonai.schemas.self_study_sources import ResolveRequest
from lessonai.services.self_study import source_facts, sources

BASE = "/api/v1/self-study"
needs_soffice = pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice (soffice) is not installed; this case renders a DOCX to PDF")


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


def upload(client, name, data):
    reply = client.post(f"{BASE}/sources", files={"file": (name, data)})
    assert reply.status_code == 201, reply.text
    return reply.json()


def pdf_with(*pages):
    """A PDF whose pages draw the given content streams with Helvetica. Offsets are exact, so any reader takes it as written."""
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    kids = []
    for stream in pages:
        objects.append(f"<< /Length {len(stream.encode('latin-1'))} >>\nstream\n{stream}\nendstream")
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {len(objects)} 0 R >>")
        kids.append(len(objects))
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(f'{kid} 0 R' for kid in kids)}] /Count {len(kids)} >>"
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    return out + f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()


SUPERSCRIPT_PAGE = "BT /F1 12 Tf 72 720 Td (Cho y = x) Tj /F1 8 Tf 4 Ts (2) Tj /F1 12 Tf 0 Ts ( + 1) Tj ET"
SUBSCRIPT_PAGE = "BT /F1 11 Tf 72 720 Td (So hang u) Tj /F1 6.4 Tf -1 Ts (1) Tj /F1 11 Tf 0 Ts ( = 3) Tj ET"  # LibreOffice lowers an index by ~1 pt only
SCALED_PAGE = "BT /F1 1 Tf 12 0 0 12 72 720 Tm (Cho y = x) Tj 8 0 0 8 125 724 Tm (2) Tj 12 0 0 12 130 720 Tm ( + 1) Tj ET"  # size in Tm, as Word and TeX write
ROTATED_PAGE = "BT /F1 12 Tf 0 1 -1 0 300 300 Tm (Truc y = x) Tj /F1 8 Tf 4 Ts (2) Tj ET"  # a label set upright along the page: the exponent is raised across the line
PLAIN_PAGE = ("BT /F1 18 Tf 72 720 Td (Bai 1 Ham so) Tj ET BT /F1 12 Tf 72 690 Td (Dong thuong, khong co so mu.) Tj ET "
              "BT /F1 12 Tf 72 660 Td (Chu ) Tj /F1 16 Tf (TO) Tj /F1 12 Tf ( cung dong, cung chan chu) Tj ET "  # a bigger word on the same baseline
              "BT /F1 12 Tf 72 600 Td (Cot A) Tj ET BT /F1 12 Tf 110 602 Td (Cot B) Tj ET "  # table cells a little off each other's baseline, same size
              "BT /F1 18 Tf 72 560 Td (Ket luan) Tj ET BT /F1 10 Tf 150 540 Td (ghi chu nho dong duoi) Tj ET "  # a small line below, starting further right
              "BT /F1 16 Tf 300 500 Td (Ben phai) Tj ET BT /F1 10 Tf 72 495 Td (ben trai nho) Tj ET "  # small text drawn next, but to the left
              "BT /F1 16 Tf 72 460 Td (Xa) Tj ET BT /F1 10 Tf 300 464 Td (chu nho o xa) Tj ET "  # small text on a raised baseline, far to the right
              "BT 0 1 -1 0 500 100 Tm /F1 12 Tf (Truc dung) Tj /F1 16 Tf ( TO) Tj ET")  # upright text, a bigger word on its own baseline


def test_a_pdf_page_whose_text_layer_flattened_a_raised_or_lowered_glyph_is_unclear_and_its_text_is_not_rewritten():
    body = upload(enrolled(), "mu.pdf", pdf_with(SUPERSCRIPT_PAGE, SUBSCRIPT_PAGE, SCALED_PAGE, ROTATED_PAGE, PLAIN_PAGE))
    superscript, subscript, scaled, rotated, plain = body["units"]
    for unit in (superscript, subscript, scaled, rotated):
        assert unit["status"] == "unclear", unit
        assert "số mũ" in unit["reason"] and "chỉ số dưới" in unit["reason"] and "đối chiếu" in unit["reason"]
    assert superscript["text"] == "Cho y = x2\r\n + 1"  # what the text layer holds, as it holds it: no LaTeX is guessed
    assert "$" not in subscript["text"] and "^" not in scaled["text"]
    assert plain["status"] == "clear" and plain["reason"] is None  # each layout on that page looks like a script in one way only: none is one


def docx_bytes(build):
    document = docx.Document()
    build(document)
    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


def scripted_paragraphs(document):
    """Word's own superscript and subscript runs: y = x², then u₁ = 3."""
    paragraph = document.add_paragraph("Cho hàm số y = x")
    paragraph.add_run("2").font.superscript = True
    paragraph.add_run(" + 1.")
    paragraph = document.add_paragraph("Số hạng u")
    paragraph.add_run("1").font.subscript = True
    paragraph.add_run(" = 3.")


@needs_soffice
@pytest.mark.parametrize("script", ["superscript", "subscript"])
def test_a_pdf_exported_by_an_office_suite_from_a_word_superscript_or_subscript_is_unclear(script):
    def build(document):
        document.add_heading("Bài 1. Hàm số", 1)
        document.add_paragraph("Dòng chữ thường đứng trước, không có số mũ.")
        paragraph = document.add_paragraph("Cho y = x" if script == "superscript" else "Số hạng u")
        setattr(paragraph.add_run("2" if script == "superscript" else "1").font, script, True)
        paragraph.add_run(" là ví dụ.")
        document.add_page_break()
        document.add_heading("Trang hai", 1)
        document.add_paragraph("Chỉ có chữ thường, cỡ chữ khác nhau ở tiêu đề và thân bài.")

    pdf, _ = office_render.render_pdf(docx_bytes(build), ".docx")
    first, second = upload(enrolled(), f"{script}.pdf", pdf)["units"]
    assert first["status"] == "unclear" and "số mũ" in first["reason"]
    assert second["status"] == "clear"


# ---------------------------------------------------------------- AC3: version 2 extracts stored sources again and keeps the old ones whole

OWNER = "owner-w10"


def as_version_one():
    """What version 1 stored: the same extractor, blind to raised and lowered runs (its output for x² was x2)."""
    patch = pytest.MonkeyPatch()
    patch.setattr(sources, "EXTRACTION_VERSION", 1)
    patch.setattr(office_math, "SCRIPT_MARKS", {})
    patch.setattr(office_math, "_baseline_mark", lambda properties: None)
    return patch


def one_picture():
    stream = io.BytesIO()
    Image.new("RGB", (40, 24), "#43bf69").save(stream, "PNG")
    return stream.getvalue()


def scripted_docx_with_a_figure():
    def build(document):
        scripted_paragraphs(document)
        document.add_paragraph("Đoạn không có số mũ.")
        document.add_paragraph("Hình P1").add_run().add_picture(io.BytesIO(one_picture()), width=docx.shared.Inches(2))
    return docx_bytes(build)


def meta(source_id):
    return json.loads((sources._folder(OWNER, source_id) / "meta.json").read_text(encoding="utf-8"))


@needs_soffice
def test_a_source_stored_by_version_one_is_extracted_again_keeping_its_snapshot_crops_resolved_figures_and_unit_ids():
    content = scripted_docx_with_a_figure()
    patch = as_version_one()
    try:
        first = sources.import_source(OWNER, "mu.docx", content)
        [figure] = first["references"]
        assert sources.resolve(OWNER, first["source"]["source_id"], ResolveRequest(
            request_id="r1", original_sha256=first["source"]["content_sha256"], reference=figure, conditions_confirmed=True))["status"] == "resolved"
    finally:
        patch.undo()
    source_id = first["source"]["source_id"]
    stored = meta(source_id)
    assert stored["extraction_version"] == 1 and [u["text"] for u in first["units"]][:2] == ["Cho hàm số y = x2 + 1.", "Số hạng u1 = 3."]

    again = sources.import_source(OWNER, "mu.docx", content)
    assert [u["text"] for u in again["units"]] == ["Cho hàm số y = x$^{2}$ + 1.", "Số hạng u$_{1}$ = 3.", "Đoạn không có số mũ.", "Hình P1"]
    assert [u["unit_id"] for u in again["units"]] == [u["unit_id"] for u in first["units"]]  # the same places: the same ids, only the text is new
    assert any(w.startswith("source_reextracted: Nguồn được trích xuất lại (bản 1 → 2)") for w in again["warnings"])
    now = meta(source_id)
    assert now["extraction_version"] == 2
    assert now["previous_extractions"] == [{"version": 1, "render_snapshot": first["source"]["render_snapshot"]}]
    assert set(stored["assets"]) <= set(now["assets"])  # nothing of version 1 is overwritten or dropped
    for asset in (first["source"]["render_snapshot"]["asset_id"], figure["crop"]["asset_id"]):
        assert sources.read_asset(OWNER, source_id, asset)[0]  # a Bài học that copied these ids still opens them
    [kept] = again["references"]
    assert kept["ref_id"] == figure["ref_id"] and kept["status"] == "resolved"

    # A Mục that rests on the flattened text is refused for that Mục only, pointing at the same fact; the untouched paragraph still counts.
    old = {fact["text"]: fact for fact in source_facts.facts_of_response(first)}
    accepted, rejected = source_facts.verify_item_facts(OWNER, [{**old["Cho hàm số y = x2 + 1."], "item_id": "m1"}, {**old["Đoạn không có số mũ."], "item_id": "m2"}], {"m1", "m2"})
    assert rejected == [{"item_id": "m1", "code": "fact_changed", "message": source_facts.MESSAGES["fact_changed"],
                         "fact_id": old["Cho hàm số y = x2 + 1."]["fact_id"], "replacement_fact_id": old["Cho hàm số y = x2 + 1."]["fact_id"]}]
    assert [fact["text"] for fact in accepted] == ["Đoạn không có số mũ."]
    current = {fact["fact_id"]: fact for fact in source_facts.facts_of_response(again)}
    assert current[old["Cho hàm số y = x2 + 1."]["fact_id"]]["text"] == "Cho hàm số y = x$^{2}$ + 1."  # what "Cập nhật dữ kiện từ nguồn" shows as the new text


# ---------------------------------------------------------------- AC4 (a) + (c): import -> facts -> task -> the prompt the model receives


def scripted_pptx():
    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[5])
    slide.shapes.title.text = "Diện tích hình vuông"
    paragraph = slide.shapes.add_textbox(Inches(1), Inches(2), Inches(6), Inches(1)).text_frame.paragraphs[0]
    for content, baseline in (("S = a", None), ("2", "30000"), (" với cạnh a", None), ("1", "-25000")):
        run = paragraph.add_run()
        run.text = content
        if baseline:
            run.font._rPr.set("baseline", baseline)
    stream = io.BytesIO()
    presentation.save(stream)
    return stream.getvalue()


def quoted_text(gateway):
    prompt = json.loads(gateway.calls[0]["prompt"])
    return [fact["nội dung"] for fact in next(value for key, value in prompt.items() if "dữ kiện nguồn" in key)]


@pytest.mark.parametrize("name, build, expected", [
    ("mu.docx", lambda: docx_bytes(scripted_paragraphs), ["Cho hàm số y = x$^{2}$ + 1.", "Số hạng u$_{1}$ = 3."]),
    ("mu.pptx", scripted_pptx, ["Diện tích hình vuông", "S = a$^{2}$ với cạnh a$_{1}$"]),
])
def test_the_exponents_and_indices_of_a_source_reach_its_facts_the_task_and_the_prompt_unflattened(monkeypatch, name, build, expected):
    from test_self_study_outline_executor import STEP, SpyGateway
    from test_self_study_scenes import ROUTE, Spy, step
    from lessonai.parsers.office_render import RenderUnavailable
    from lessonai.services.self_study.outline_executor import OutlineExecutor
    from lessonai.services.self_study.scenes import SceneExecutor
    from lessonai.services.self_study.tasks import plan_steps

    def no_render(content, suffix):  # the text is what this case is about; a page render would only start LibreOffice
        raise RenderUnavailable("tắt trong test")

    monkeypatch.setattr(sources, "render_pdf", no_render)
    client = enrolled()
    body = upload(client, name, build())
    assert [(unit["text"], unit["status"]) for unit in body["units"]] == [(text, "clear") for text in expected]  # (a) the extraction chain
    facts = source_facts.facts_of_response(body)
    assert [fact["text"] for fact in facts] == expected

    lesson = str(uuid.uuid4())
    outline = client.post(f"{BASE}/tasks", json={"targets": [{"kind": "outline", "lesson_id": lesson, "goals": ["Lũy thừa"], "source_facts": facts}],
                                                  "initial_cap": 4, "request_id": str(uuid.uuid4())})
    assert outline.status_code == 202, outline.text
    [outline_step] = plan_steps(outline.json()["targets"])
    gateway = SpyGateway(answer={"items": [{"title": "Lũy thừa", "points": ["ý"], "fact_ids": [fact["fact_id"] for fact in facts]}]})
    OutlineExecutor(gateway).run({**STEP, "input": outline_step["input"]}, ROUTE)
    assert quoted_text(gateway) == expected  # (c) what the outline model is given, exactly as the document has it
    assert "x2 +" not in gateway.calls[0]["prompt"] and "a2 " not in gateway.calls[0]["prompt"]

    scenes = client.post(f"{BASE}/tasks", json={"targets": [{"kind": "scenes", "lesson_id": lesson, "outline_version_id": str(uuid.uuid4()), "item_ids": ["m1"],
                                                             "items": [{"item_id": "m1", "title": "Lũy thừa", "points": []}],
                                                             "source_facts": [{**fact, "item_id": "m1"} for fact in facts]}],
                                                "initial_cap": 4, "request_id": str(uuid.uuid4())})
    assert scenes.status_code == 202, scenes.text
    [scene_step] = plan_steps(scenes.json()["targets"])
    spy = Spy()
    SceneExecutor(spy).run(step(**scene_step["input"]), ROUTE)
    assert quoted_text(spy) == expected  # (c) and what the scenes model is given


# ---------------------------------------------------------------- S5.1a (W10.1): the text of an older extraction never reaches a prompt

FLAT, INDEX, PLAIN = "Cho hàm số y = x2 + 1.", "Số hạng u1 = 3.", "Đoạn không có số mũ."


def plain_and_scripted_docx():
    def build(document):
        scripted_paragraphs(document)
        document.add_paragraph(PLAIN)
    return docx_bytes(build)


@pytest.fixture
def no_render(monkeypatch):
    def refuse(content, suffix):  # the text is what these cases are about; a page render would only start LibreOffice
        raise office_render.RenderUnavailable("tắt trong test")
    monkeypatch.setattr(sources, "render_pdf", refuse)


def stored_by_version_one(client):
    """The import response and facts of a source that version 1 stored (x2, u1), with the patch still on: the caller undoes it."""
    patch = as_version_one()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    facts = {fact["text"]: fact for fact in source_facts.facts_of_response(body)}
    assert list(facts) == [FLAT, INDEX, PLAIN]
    return patch, body, facts


def folder_of(source_id):
    [meta_file] = Path(sources.config_dir()).glob(f"self_study_sources/*/{source_id}/meta.json")
    return meta_file.parent


def the_owner():
    """The durable owner of the one enrolled client of a case (sources are filed under it)."""
    from lessonai.api.routes import self_study as routes
    with routes.get_service().store.read() as conn:
        [row] = conn.execute("SELECT owner_id FROM owners").fetchall()
    return row["owner_id"]


def snapshot_of(folder):
    """Every byte of the stored source: meta.json and each asset, by name."""
    return {path.relative_to(folder).as_posix(): path.read_bytes() for path in sorted(folder.rglob("*")) if path.is_file()}


def scenes_body(facts_by_item):
    items = list(facts_by_item)
    return {"targets": [{"kind": "scenes", "lesson_id": str(uuid.uuid4()), "outline_version_id": str(uuid.uuid4()), "item_ids": items,
                         "items": [{"item_id": item, "title": f"Mục {item}", "points": []} for item in items],
                         "source_facts": [{**fact, "item_id": item} for item, facts in facts_by_item.items() for fact in facts]}],
            "initial_cap": 6, "request_id": str(uuid.uuid4())}


def outline_body(facts):
    return {"targets": [{"kind": "outline", "lesson_id": str(uuid.uuid4()), "goals": ["Lũy thừa"], "source_facts": facts}], "initial_cap": 4, "request_id": str(uuid.uuid4())}


def test_checking_the_facts_of_a_source_stored_by_version_one_extracts_it_again_from_the_stored_original_without_a_new_import(no_render):
    client = enrolled()
    patch, body, facts = stored_by_version_one(client)
    patch.undo()
    source_id = body["source"]["source_id"]
    folder = folder_of(source_id)
    before = snapshot_of(folder)
    assert json.loads(before["meta.json"])["extraction_version"] == 1

    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [facts[FLAT]], "m2": [facts[INDEX]], "m3": [facts[PLAIN]]}))
    assert created.status_code == 202, created.text
    [target] = created.json()["targets"]
    assert [(entry["item_id"], entry["code"], entry["replacement_fact_id"]) for entry in target["rejected_items"]] == [
        ("m1", "fact_changed", facts[FLAT]["fact_id"]), ("m2", "fact_changed", facts[INDEX]["fact_id"])]
    assert [fact["text"] for fact in target["source_facts"]] == [PLAIN]  # only the fact whose text did not change goes on to the model

    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    assert meta["extraction_version"] == sources.EXTRACTION_VERSION
    assert meta["previous_extractions"] == [{"version": 1, "render_snapshot": None}]
    assert [unit["text"] for unit in meta["response"]["units"]] == ["Cho hàm số y = x$^{2}$ + 1.", "Số hạng u$_{1}$ = 3.", PLAIN]
    after = snapshot_of(folder)
    assert all(after[name] == data for name, data in before.items() if name != "meta.json")  # every asset of version 1 is still there, byte for byte

    refused = client.post(f"{BASE}/tasks", json=outline_body([facts[FLAT]]))  # an outline request with the flat text is refused whole
    assert refused.status_code == 422 and refused.json()["detail"]["message"] == source_facts.MESSAGES["fact_changed"]
    current = {fact["text"]: fact for fact in source_facts.facts_of_response(meta["response"])}
    accepted = client.post(f"{BASE}/tasks", json=outline_body([current["Cho hàm số y = x$^{2}$ + 1."]]))
    assert accepted.status_code == 202 and accepted.json()["targets"][0]["source_facts"][0]["text"] == "Cho hàm số y = x$^{2}$ + 1."


def drop_original(folder, body):
    (folder / "assets" / body["source"]["original_asset_id"]).unlink()


def tamper_original(folder, body):
    path = folder / "assets" / body["source"]["original_asset_id"]
    path.write_bytes(path.read_bytes() + b"\0")


def break_extraction(folder, body):
    def fail(*args, **kwargs):
        raise RuntimeError("bộ trích xuất lỗi")
    sources._build = fail  # the case restores it (monkeypatch)


@pytest.mark.parametrize("damage", [drop_original, tamper_original, break_extraction], ids=["original_missing", "original_changed", "extraction_fails"])
def test_a_source_that_cannot_be_extracted_again_is_refused_as_outdated_and_nothing_stored_changes(no_render, monkeypatch, damage):
    client = enrolled()
    patch, body, facts = stored_by_version_one(client)
    patch.undo()
    folder = folder_of(body["source"]["source_id"])
    monkeypatch.setattr(sources, "_build", sources._build)  # restored after the case even when `damage` replaces it
    damage(folder, body)
    before = snapshot_of(folder)

    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [facts[PLAIN]], "m2": [facts[FLAT]]}))
    assert created.status_code == 422, created.text  # every Mục refused: the request is refused, the flat text reaches no task
    assert source_facts.MESSAGES["source_outdated"] in created.json()["detail"]["message"]
    accepted, rejected = source_facts.verify_item_facts(the_owner(), [{**facts[PLAIN], "item_id": "m1"}], {"m1"})
    assert accepted == [] and [entry["code"] for entry in rejected] == ["source_outdated"]
    refused = client.post(f"{BASE}/tasks", json=outline_body([facts[PLAIN]]))
    assert refused.status_code == 422 and refused.json()["detail"]["message"] == source_facts.MESSAGES["source_outdated"]
    assert snapshot_of(folder) == before  # meta.json, the snapshot and every asset: byte for byte, and no file left behind



def test_two_checks_at_once_extract_a_version_one_source_once(no_render, monkeypatch):
    import threading
    client = enrolled()
    patch, body, facts = stored_by_version_one(client)
    patch.undo()
    built, original_build, gate = [], sources._build, threading.Barrier(2)

    def counted(*args, **kwargs):
        built.append(1)
        return original_build(*args, **kwargs)

    monkeypatch.setattr(sources, "_build", counted)
    owner, outcomes = the_owner(), []

    def check():
        gate.wait()
        outcomes.append(source_facts.verify_item_facts(owner, [{**facts[PLAIN], "item_id": "m1"}], {"m1"}))

    threads = [threading.Thread(target=check) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(built) == 1  # the second check waited for the first and found the source already current
    assert [[fact["text"] for fact in accepted] for accepted, _ in outcomes] == [[PLAIN], [PLAIN]]


class Recorder:
    """A provider that records what each step it runs was given; it never fails."""

    def __init__(self):
        self.given = []

    def routes(self, step):
        from lessonai.services.self_study.tasks import Route
        return [Route("fake", "primary")]

    def run(self, step, route):
        from lessonai.services.self_study.tasks import StepOutput
        self.given.append(step["input"].get("source_facts"))
        return StepOutput(payload=[{"title": "kết quả"}])


def drain(provider):
    from lessonai.api.routes import self_study as routes
    while routes.get_service().run_next(provider):
        pass


def act(client, task, action):
    return client.post(f"{BASE}/tasks/{task['task_id']}/actions", json={"request_id": str(uuid.uuid4()), "expected_revision": task["revision"], "action": action})


def test_a_task_created_before_the_upgrade_pauses_as_source_changed_before_any_call_when_its_facts_no_longer_match(no_render):
    client = enrolled()
    patch, body, facts = stored_by_version_one(client)
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [facts[FLAT]]}))  # the server of version 1 accepted the flat text
    patch.undo()
    assert created.status_code == 202, created.text
    provider = Recorder()
    drain(provider)

    task = client.get(f"{BASE}/tasks/{created.json()['task_id']}")
    assert task.status_code == 200, task.text
    task = task.json()
    assert task["state"] == "paused" and task["pause_reason"] == "source_changed"
    assert [(step["state"], step["error_code"]) for step in task["steps"]] == [("failed", "fact_changed")]
    assert provider.given == [] and task["budget"]["used"] == 0  # no call reserved, sent or counted
    from lessonai.api.routes import self_study as routes
    with routes.get_service().store.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM attempts").fetchone()[0] == 0

    # Retry on the same input would only fail again: it is refused, with the way on, and the task stays exactly as it was.
    retried = act(client, task, "retry")
    assert retried.status_code == 409 and retried.json()["detail"]["code"] == "source_changed"
    assert "fact_changed" in retried.json()["detail"]["message"] and "Hủy tác vụ" in retried.json()["detail"]["message"]
    assert client.get(f"{BASE}/tasks/{task['task_id']}").json() == task
    drain(provider)
    assert provider.given == []

    # The way on: cancel, take the server's current fact (what "Cập nhật dữ kiện từ nguồn" shows), ask again.
    assert act(client, task, "cancel").json()["state"] == "cancelled"
    current = {fact["fact_id"]: fact for fact in source_facts.facts_of_response(sources.stored_response(the_owner(), body["source"]["source_id"]))}
    again = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [current[facts[FLAT]["fact_id"]]]}))
    assert again.status_code == 202 and "rejected_items" not in again.json()["targets"][0]
    drain(provider)
    assert [[fact["text"] for fact in given] for given in provider.given] == [["Cho hàm số y = x$^{2}$ + 1."]]
    assert client.get(f"{BASE}/tasks/{again.json()['task_id']}").json()["state"] == "completed"


def test_retry_of_a_source_changed_task_runs_on_once_its_facts_match_again(no_render):
    client = enrolled()
    patch, body, facts = stored_by_version_one(client)
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [facts[PLAIN]]}))
    patch.undo()
    folder = folder_of(body["source"]["source_id"])
    original = folder / "assets" / body["source"]["original_asset_id"]
    kept = original.read_bytes()
    original.unlink()  # the source cannot be extracted again for now
    provider = Recorder()
    drain(provider)
    task = client.get(f"{BASE}/tasks/{created.json()['task_id']}").json()
    assert task["pause_reason"] == "source_changed" and task["steps"][0]["error_code"] == "source_outdated" and provider.given == []
    refused = act(client, task, "retry")
    assert refused.status_code == 409 and "source_outdated" in refused.json()["detail"]["message"]

    original.write_bytes(kept)  # the cause is gone: the plain paragraph reads the same in the new version
    resumed = act(client, task, "retry")
    assert resumed.status_code == 200 and resumed.json()["state"] == "queued" and "pause_reason" not in resumed.json()  # null fields are left out
    drain(provider)
    assert [[fact["text"] for fact in given] for given in provider.given] == [[PLAIN]]
    assert client.get(f"{BASE}/tasks/{task['task_id']}").json()["state"] == "completed"


def test_a_step_runs_on_the_servers_own_facts_not_on_what_its_stored_input_says(no_render):
    from lessonai.api.routes import self_study as routes
    client = enrolled()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    [fact] = [fact for fact in source_facts.facts_of_response(body) if fact["text"] == PLAIN]
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact], "m2": [fact]})).json()
    with routes.get_service().store.txn() as conn:  # what a store written by an older server, or by hand, may hold
        for position, change in ((0, {"display_name": "tên khác.docx"}), (1, {"text": "Đoạn đã bị sửa."})):
            row = conn.execute("SELECT step_id, input_json FROM steps WHERE task_id = ? AND position = ?", (created["task_id"], position)).fetchone()
            data = json.loads(row["input_json"])
            data["source_facts"] = [{**data["source_facts"][0], **change}]
            conn.execute("UPDATE steps SET input_json = ? WHERE step_id = ?", (json.dumps(data, ensure_ascii=False), row["step_id"]))
    provider = Recorder()
    drain(provider)
    [given] = provider.given
    assert given == [{key: value for key, value in fact.items()}]  # the label it was stored with is replaced by the server's own
    task = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [(step["state"], step.get("error_code")) for step in task["steps"]] == [("completed", None), ("failed", "fact_changed")]  # a null error_code is left out
    assert task["pause_reason"] == "source_changed"


def test_retry_checks_the_steps_still_waiting_too_not_only_the_one_that_failed(no_render):
    """Mục 1 stops because its source cannot be extracted again; Mục 2 still waits with an input the server would refuse. Once Mục 1's cause
    is gone, a retry would only run into Mục 2: it is refused before anything is queued again."""
    from lessonai.api.routes import self_study as routes
    client = enrolled()
    patch, body, facts = stored_by_version_one(client)
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [facts[PLAIN]], "m2": [facts[PLAIN]]})).json()
    patch.undo()
    with routes.get_service().store.txn() as conn:  # the waiting step holds a text the source never had
        row = conn.execute("SELECT step_id, input_json FROM steps WHERE task_id = ? AND position = 1", (created["task_id"],)).fetchone()
        data = json.loads(row["input_json"])
        data["source_facts"] = [{**data["source_facts"][0], "text": "Đoạn đã bị sửa."}]
        conn.execute("UPDATE steps SET input_json = ? WHERE step_id = ?", (json.dumps(data, ensure_ascii=False), row["step_id"]))
    original = folder_of(body["source"]["source_id"]) / "assets" / body["source"]["original_asset_id"]
    kept = original.read_bytes()
    original.unlink()
    provider = Recorder()
    drain(provider)
    task = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [(step["state"], step.get("error_code")) for step in task["steps"]] == [("failed", "source_outdated"), ("pending", None)]

    original.write_bytes(kept)
    refused = act(client, task, "retry")
    assert refused.status_code == 409 and "fact_changed" in refused.json()["detail"]["message"]
    assert client.get(f"{BASE}/tasks/{task['task_id']}").json() == task and provider.given == []
