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
    assert any(w.startswith(f"source_reextracted: Nguồn được trích xuất lại (bản 1 → {sources.EXTRACTION_VERSION})") for w in again["warnings"])
    now = meta(source_id)
    assert now["extraction_version"] == sources.EXTRACTION_VERSION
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


def tamper_step(client_created, position, **change):
    """What a store written by an older server, or by hand, may hold: the stored facts of one step no longer say what the source says."""
    from lessonai.api.routes import self_study as routes
    with routes.get_service().store.txn() as conn:
        row = conn.execute("SELECT step_id, input_json FROM steps WHERE task_id = ? AND position = ?", (client_created["task_id"], position)).fetchone()
        data = json.loads(row["input_json"])
        data["source_facts"] = [{**data["source_facts"][0], **change}]
        conn.execute("UPDATE steps SET input_json = ? WHERE step_id = ?", (json.dumps(data, ensure_ascii=False), row["step_id"]))


def test_a_step_whose_facts_no_longer_match_stops_alone_the_other_steps_still_run_and_the_task_waits_for_the_person_at_the_end(no_render):
    """FF2 (F3): Mục 1's stored facts are refused; Mục 2's are fine. Mục 2 runs and its result is kept; only when nothing is left to run does the task
    pause as source_changed. The refused step costs no call, as before."""
    client = enrolled()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    [fact] = [fact for fact in source_facts.facts_of_response(body) if fact["text"] == PLAIN]
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact], "m2": [fact]})).json()
    tamper_step(created, 0, text="Đoạn đã bị sửa.")
    provider = Recorder()
    drain(provider)
    assert provider.given == [[fact]]  # exactly one call, for Mục 2, on the server's own fact
    task = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [(step["state"], step.get("error_code")) for step in task["steps"]] == [("failed", "fact_changed"), ("completed", None)]
    assert task["state"] == "paused" and task["pause_reason"] == "source_changed"
    assert task["budget"]["used"] == 1
    assert client.get(f"{BASE}/tasks/{created['task_id']}/results/{task['steps'][1]['result_id']}").status_code == 200  # Mục 2's result is there to apply
    refused = act(client, task, "retry")  # Mục 1 is still refused: Retry does what it did, and says so
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "source_changed" and "fact_changed" in refused.json()["detail"]["message"]
    assert client.get(f"{BASE}/tasks/{created['task_id']}").json() == task


def test_a_refused_step_does_not_hide_another_failure_a_later_step_still_pauses_the_task_for_its_own_reason(no_render):
    """FF2 (F3): the new rule only delays the pause for source facts. A step that fails for another reason pauses the task at once, as before."""
    from lessonai.services.self_study.tasks import ExecutorError

    class Refusing(Recorder):
        def run(self, step, route):
            super().run(step, route)
            raise ExecutorError("configuration", "llm_configuration_error", "Thiếu cấu hình AI.")

    client = enrolled()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    [fact] = [fact for fact in source_facts.facts_of_response(body) if fact["text"] == PLAIN]
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact], "m2": [fact], "m3": [fact]})).json()
    tamper_step(created, 0, text="Đoạn đã bị sửa.")
    provider = Refusing()
    drain(provider)
    task = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [(step["state"], step.get("error_code")) for step in task["steps"]] == [("failed", "fact_changed"), ("failed", "llm_configuration_error"), ("pending", None)]
    assert task["state"] == "paused" and task["pause_reason"] == "configuration_error"
    assert len(provider.given) == 1  # Mục 3 never ran: the task stopped at the configuration error


def test_no_step_waits_forever_when_the_last_step_to_finish_is_a_refused_one_or_the_task_was_left_running(no_render):
    """FF2 (F3): the pause is decided where the last step ends, and again when the service starts, so a task never stays `running` with nothing to run."""
    from lessonai.api.routes import self_study as routes
    client = enrolled()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    [fact] = [fact for fact in source_facts.facts_of_response(body) if fact["text"] == PLAIN]
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact], "m2": [fact]})).json()
    tamper_step(created, 1, text="Đoạn đã bị sửa.")  # the LAST step is the refused one
    drain(Recorder())
    task = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [step["state"] for step in task["steps"]] == ["completed", "failed"]
    assert task["state"] == "paused" and task["pause_reason"] == "source_changed"

    service = routes.get_service()  # a task left `running` with a refused step and nothing else to run (the process ended between the two writes)
    with service.store.txn() as conn:
        conn.execute("UPDATE tasks SET state = 'running', pause_reason = NULL WHERE task_id = ?", (created["task_id"],))
    service.reconcile(startup=True)
    again = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert again["state"] == "paused" and again["pause_reason"] == "source_changed"


def test_a_refused_step_does_not_pause_the_task_while_another_step_is_still_running_the_last_one_to_end_does(no_render):
    """FF2 (F3), two workers: Mục 2 is refused while Mục 1 is in flight. Pausing then would make Mục 1's own call fail to reserve, so the task keeps
    running; the pause comes when Mục 1 ends."""
    from lessonai.api.routes import self_study as routes
    client = enrolled()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    [fact] = [fact for fact in source_facts.facts_of_response(body) if fact["text"] == PLAIN]
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact], "m2": [fact]})).json()
    tamper_step(created, 1, text="Đoạn đã bị sửa.")
    service = routes.get_service()
    first, second = service._claim(), service._claim()  # both steps are in flight, held by two workers
    provider = Recorder()
    service._drive(second, provider)  # the refused one ends first
    mid = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [step["state"] for step in mid["steps"]] == ["in_flight", "failed"]
    assert mid["state"] == "running" and "pause_reason" not in mid
    service._drive(first, provider)  # Mục 1 still reserves and runs, then the task waits
    done = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert [step["state"] for step in done["steps"]] == ["completed", "failed"] and len(provider.given) == 1
    assert done["state"] == "paused" and done["pause_reason"] == "source_changed"


def test_retry_checks_the_steps_still_waiting_too_not_only_the_one_that_failed(no_render):
    """Mục 1 and Mục 2 stop because their source cannot be extracted again (FF2: Mục 2 is tried too, not left waiting); Mục 2 also holds an input the
    server would refuse once that cause is gone. A retry would only run into Mục 2's stored text: it is refused before anything is queued again."""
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
    assert [(step["state"], step.get("error_code")) for step in task["steps"]] == [("failed", "source_outdated"), ("failed", "source_outdated")]  # FF2 (F3): Mục 2 is tried too and refused for the same cause (the source cannot be extracted again), before the task waits

    original.write_bytes(kept)
    refused = act(client, task, "retry")
    assert refused.status_code == 409 and "fact_changed" in refused.json()["detail"]["message"]
    assert client.get(f"{BASE}/tasks/{task['task_id']}").json() == task and provider.given == []


# ---------------------------------------------------------------- S5.1b (W10.2): Word styles, w:position, the text around a figure, version 3

from docx.enum.style import WD_STYLE_TYPE  # noqa: E402
from docx.oxml.ns import qn  # noqa: E402
from lxml import etree  # noqa: E402

from lessonai.parsers import source_extract  # noqa: E402


def styled_docx(build):
    """A DOCX whose raised/lowered text is declared in styles.xml (as Word writes "Superscript" character styles), not on the run."""
    def with_styles(document):
        styles = document.styles
        raised = styles.add_style("SoMu", WD_STYLE_TYPE.CHARACTER)
        raised.font.superscript = True
        styles.add_style("SoMuNhan", WD_STYLE_TYPE.CHARACTER).base_style = raised  # inherits the superscript through basedOn
        styles.add_style("ChiSoDoan", WD_STYLE_TYPE.PARAGRAPH).font.subscript = True
        build(document)
    return docx_bytes(with_styles)


def styled_run(paragraph, text, style_id):
    run = paragraph.add_run(text)
    run._r.get_or_add_rPr().insert(0, run._r.makeelement(qn("w:rStyle"), {qn("w:val"): style_id}))
    return run


def on_baseline(run):
    """The run's own w:vertAlign="baseline" (python-docx removes the element instead of writing it)."""
    run._r.get_or_add_rPr().append(run._r.makeelement(qn("w:vertAlign"), {qn("w:val"): "baseline"}))
    return run


def texts(content):
    return [(unit["text"], unit["status"]) for unit in source_extract.extract_docx(content)["units"]]


def test_a_superscript_or_subscript_declared_in_a_word_style_is_kept_like_one_on_the_run():
    def build(document):
        paragraph = document.add_paragraph("Cho y = x")
        styled_run(paragraph, "2", "SoMu")
        paragraph.add_run(" + 1.")
        paragraph = document.add_paragraph("Cho y = x")
        styled_run(paragraph, "3", "SoMuNhan")
        paragraph = document.add_paragraph("chỉ số cả đoạn", style="ChiSoDoan")
        paragraph = document.add_paragraph("Đoạn ChiSoDoan, run trực tiếp baseline: ", style="ChiSoDoan")
        on_baseline(paragraph.runs[0])  # the run's own value wins over its style
        paragraph = document.add_paragraph("x")
        on_baseline(styled_run(paragraph, "4", "SoMu"))
    assert texts(styled_docx(build)) == [("Cho y = x$^{2}$ + 1.", "clear"), ("Cho y = x$^{3}$", "clear"), ("$_{chỉ số cả đoạn}$", "clear"),
                                         ("Đoạn ChiSoDoan, run trực tiếp baseline:", "clear"), ("x4", "clear")]


def test_a_basedon_loop_or_an_unknown_style_id_ends_the_chain_and_document_defaults_apply_last():
    def looped(document):
        styles = document.styles
        first, second = styles.add_style("VongA", WD_STYLE_TYPE.CHARACTER), styles.add_style("VongB", WD_STYLE_TYPE.CHARACTER)
        second.font.superscript = True
        first.base_style, second.base_style = second, first  # VongA -> VongB -> VongA: Word would never write it, a broken file may
        paragraph = document.add_paragraph("y = x")
        styled_run(paragraph, "2", "VongA")
        paragraph = document.add_paragraph("u")
        styled_run(paragraph, "1", "KhongCoStyleNay")  # an id styles.xml does not have: no style, the run reads as written
        document.add_paragraph("Đoạn có style lạ", style=None)._p.get_or_add_pPr().insert(0, document.element.makeelement(qn("w:pStyle"), {qn("w:val"): "KhongCo"}))
    assert texts(docx_bytes(looped)) == [("y = x$^{2}$", "clear"), ("u1", "clear"), ("Đoạn có style lạ", "clear")]

    def lowered_by_default(document):
        defaults = document.styles.element.find(f"{qn('w:docDefaults')}/{qn('w:rPrDefault')}/{qn('w:rPr')}")
        defaults.append(defaults.makeelement(qn("w:vertAlign"), {qn("w:val"): "subscript"}))
        document.add_paragraph("chân")
        on_baseline(document.add_paragraph().add_run("thường"))
        document.add_paragraph("thường", style="ChiSoDoan").runs[0].font.superscript = True  # the run's own value before any default
    assert texts(styled_docx(lowered_by_default)) == [("$_{chân}$", "clear"), ("thường", "clear"), ("$^{thường}$", "clear")]

    def raised_normal(document):  # the default paragraph style applies to a paragraph naming no style, or a style the file lacks
        document.styles["Normal"].font.superscript = True
        document.add_paragraph("không tên")
        document.add_paragraph("tên lạ")._p.get_or_add_pPr().insert(0, document.element.makeelement(qn("w:pStyle"), {qn("w:val"): "KhongCo"}))
        document.add_paragraph("có tên", style="ChiSoDoan")  # a style of its own: its subscript, not Normal's superscript
    assert texts(styled_docx(raised_normal)) == [("$^{không tên}$", "clear"), ("$^{tên lạ}$", "clear"), ("$_{có tên}$", "clear")]


def positioned(run, half_points):
    run._r.get_or_add_rPr().append(run._r.makeelement(qn("w:position"), {qn("w:val"): str(half_points)}))
    return run


def test_text_raised_or_lowered_by_w_position_or_a_table_style_is_unclear_and_never_rewritten_as_latex():
    def build(document):
        paragraph = document.add_paragraph("Cho y = x")
        positioned(paragraph.add_run("2"), 6)  # raised 3 pt: an exponent Word users make by hand
        paragraph.add_run(" + 1.")
        paragraph = document.add_paragraph("Vị trí 0 không nâng hạ: ")
        positioned(paragraph.add_run("a"), 0)
        positioned(document.add_paragraph().add_run("   "), -4)  # only blanks are lowered: no text moves
        lowered = document.styles.add_style("HaThap", WD_STYLE_TYPE.CHARACTER).element.get_or_add_rPr()
        lowered.append(lowered.makeelement(qn("w:position"), {qn("w:val"): "-4"}))
        paragraph = document.add_paragraph("u")
        styled_run(paragraph, "1", "HaThap")  # the same shift declared in a style
        table = document.add_table(rows=1, cols=2)
        table.cell(0, 0).text, table.cell(0, 1).text = "x", "y"
        positioned(table.cell(0, 1).paragraphs[0].add_run("2"), 6)
        raised = document.styles.add_style("BangSoMu", WD_STYLE_TYPE.TABLE)
        raised.font.superscript = True  # a table style that raises the text of its cells
        styled = document.add_table(rows=1, cols=2)
        styled.style = raised
        styled.cell(0, 0).text, styled.cell(0, 1).text = "a", "b"
        plain = document.add_table(rows=1, cols=2)
        plain.cell(0, 0).text, plain.cell(0, 1).text = "c", "d"
    units = source_extract.extract_docx(docx_bytes(build))["units"]
    assert [(unit["kind"], unit["text"], unit["status"]) for unit in units] == [
        ("paragraph", "Cho y = x2 + 1.", "unclear"), ("paragraph", "Vị trí 0 không nâng hạ: a", "clear"), ("paragraph", "u1", "unclear"),
        ("table", "x | y2", "unclear"), ("table", "a | b", "unclear"), ("table", "c | d", "clear")]
    for unit in (units[0], units[2], units[3], units[4]):
        assert "nâng lên hoặc hạ xuống" in unit["reason"] and "đối chiếu" in unit["reason"] and "$" not in unit["text"]


OMML = "http://schemas.openxmlformats.org/officeDocument/2006/math"
LONG = "Cho hàm số y = f(x) xác định và liên tục trên đoạn [−2; 3], có đồ thị như hình bên; biết f(−2) = 1, f(3) = 4 và hàm số đồng biến trên khoảng (0; 3) với mọi x."


def picture_paragraph(document, build_text):
    paragraph = document.add_paragraph()
    build_text(paragraph)
    paragraph.add_run().add_picture(io.BytesIO(one_picture()), width=docx.shared.Inches(1))
    return paragraph


def test_the_text_around_a_docx_figure_is_its_paragraph_as_read_whole_or_none_when_that_paragraph_is_not_clear():
    def build(document):
        def scripted(paragraph):
            paragraph.add_run("Đồ thị y = x")
            paragraph.add_run("2").font.superscript = True
        picture_paragraph(document, scripted)
        picture_paragraph(document, lambda paragraph: paragraph.add_run(LONG))  # longer than the old 120-character cut
        def formula(paragraph):
            paragraph.add_run("Hình của ")
            paragraph._p.append(etree.fromstring(f'<m:oMath xmlns:m="{OMML}"><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>x</m:t></m:r></m:den></m:f></m:oMath>'))
        picture_paragraph(document, formula)
        picture_paragraph(document, lambda paragraph: positioned(paragraph.add_run("Hình u1"), 6))  # shifted text: unclear
        picture_paragraph(document, lambda paragraph: paragraph.add_run("Hình có ký hiệu  cũ"))  # a Symbol-font glyph: unclear
        def embedded(paragraph):
            paragraph.add_run("Hình có MathType ")._r.append(paragraph._p.makeelement(qn("w:object"), {}))
        picture_paragraph(document, embedded)
        picture_paragraph(document, lambda paragraph: None)  # the picture alone in its paragraph
        raised = document.styles.add_style("BangSoMu", WD_STYLE_TYPE.TABLE)
        raised.font.superscript = True
        for style in (None, raised):  # a picture in a cell: the cell's paragraph, unless the table's style shifts its text
            table = document.add_table(rows=1, cols=1)
            table.style = style
            cell = table.cell(0, 0)
            cell.paragraphs[0].add_run("Hình trong bảng")
            cell.paragraphs[0].add_run().add_picture(io.BytesIO(one_picture()), width=docx.shared.Inches(1))
    figures = source_extract.extract_docx(docx_bytes(build))["figures"]
    assert [figure["nearby_text"] for figure in figures] == ["Đồ thị y = x$^{2}$", LONG, "Hình của $\\frac{1}{x}$", None, None, None, None, "Hình trong bảng", None]


@needs_soffice
def test_a_pdf_figure_never_has_text_around_it():
    pdf, _ = office_render.render_pdf(scripted_docx_with_a_figure(), ".docx")
    extracted = source_extract.extract_pdf(pdf)
    assert extracted["figures"] and [figure["nearby_text"] for figure in extracted["figures"]] == [None]  # the page text was its first 120 characters
    assert "Hình P1" in extracted["units"][0]["text"]


# 156 characters: version 2 cut the slide text at 160, inside the exponent that follows and before the condition
HEAD = "Cho hàm số bậc ba y = f(x) xác định trên ℝ, có đồ thị như hình bên, đi qua các điểm A(0; 1), B(1; 3), C(−1; −1) và D(2; 9); hệ số của số hạng bậc cao bằng a"


def slide_with_picture(presentation, *paragraphs):
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    frame = slide.shapes.add_textbox(Inches(0.5), Inches(0.5), Inches(9), Inches(2)).text_frame
    for at, runs in enumerate(paragraphs):
        paragraph = frame.paragraphs[0] if at == 0 else frame.add_paragraph()
        for content, baseline in runs:
            run = paragraph.add_run()
            run.text = content
            if baseline:
                run.font._rPr.set("baseline", baseline)
    slide.shapes.add_picture(io.BytesIO(one_picture()), Inches(1), Inches(3))


def test_the_text_around_a_pptx_figure_is_its_whole_slide_text_and_none_when_any_of_it_is_not_clear():
    head = HEAD
    presentation = Presentation()
    slide_with_picture(presentation, [(head, None), ("3", "30000"), (" với điều kiện a > 0.", None)], [("Tìm giá trị của a.", None)])
    slide_with_picture(presentation, [("Ký hiệu cũ  trên slide", None)], [("Đồ thị bên.", None)])
    stream = io.BytesIO()
    presentation.save(stream)
    first, second = source_extract.extract_pptx(stream.getvalue())["figures"]
    assert len(head) < 160 < len(first["nearby_text"])  # the old cut fell inside the span and dropped the condition
    assert first["nearby_text"] == f"{head}$^{{3}}$ với điều kiện a > 0. Tìm giá trị của a."
    assert second["nearby_text"] is None


def quoted(gateway):
    prompt = json.loads(gateway.calls[0]["prompt"])
    return next(value for key, value in prompt.items() if "dữ kiện nguồn" in key)


def test_a_figure_without_text_around_it_is_a_fact_only_once_resolved_and_the_model_is_told_that_text_is_missing(no_render):
    from test_self_study_outline_executor import STEP, SpyGateway
    from test_self_study_scenes import ROUTE, Spy, step
    from lessonai.services.self_study.outline_executor import OutlineExecutor
    from lessonai.services.self_study.scenes import SceneExecutor
    from lessonai.services.self_study.tasks import plan_steps

    presentation = Presentation()
    slide_with_picture(presentation, [("Đồ thị  cũ", None)])  # its slide text is not clear: the figure has no text around it
    stream = io.BytesIO()
    presentation.save(stream)
    client = enrolled()
    body = upload(client, "hinh.pptx", stream.getvalue())
    [ref] = body["references"]
    assert ref["nearby_text"] is None and ref["status"] == "needs_condition_review"
    assert source_facts.facts_of_response(body) == []  # missing text is no sign the figure has no conditions: it waits like any other
    request = {"request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": ref}
    place_only = client.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json={**request, "conditions_confirmed": False})
    assert place_only.status_code == 200 and place_only.json()["status"] == "needs_condition_review"
    assert source_facts.facts_of_response(sources.stored_response(the_owner(), body["source"]["source_id"])) == []
    confirmed = client.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json={**request, "request_id": str(uuid.uuid4()), "conditions_confirmed": True})
    assert confirmed.json()["status"] == "resolved"
    [fact] = source_facts.facts_of_response(sources.stored_response(the_owner(), body["source"]["source_id"]))
    assert (fact["kind"], fact["text"]) == ("figure", "")

    outline = client.post(f"{BASE}/tasks", json=outline_body([fact]))
    assert outline.status_code == 202, outline.text
    [outline_step] = plan_steps(outline.json()["targets"])
    gateway = SpyGateway(answer={"items": [{"title": "Đồ thị", "points": ["ý"], "fact_ids": [fact["fact_id"]]}]})
    OutlineExecutor(gateway).run({**STEP, "input": outline_step["input"]}, ROUTE)
    scenes = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact]}))
    assert scenes.status_code == 202, scenes.text
    spy = Spy()
    SceneExecutor(spy).run(step(**plan_steps(scenes.json()["targets"])[0]["input"]), ROUTE)
    for given in (quoted(gateway), quoted(spy)):
        [entry] = given
        assert entry["loại"] == "figure" and entry["nội dung"] is None  # never an empty text that reads like "nothing to know about this figure"
        assert entry["ghi chú"] == source_facts_note()


def source_facts_note():
    return ("Không trích được chữ quanh hình này. Thiếu chữ không có nghĩa là hình không có điều kiện: điều kiện nằm trong hình ở tài liệu gốc, "
            "người dùng đã đối chiếu; không suy đoán hay tự thêm điều kiện của hình.")


def as_stored_by_version_two(source_id, unit_texts=None, nearby_texts=None):
    """meta.json as version 2 left it: what it read for these units and figures (no Word styles, the slide text cut at 160 characters)."""
    folder = folder_of(source_id)
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    meta["extraction_version"] = 2
    for unit in meta["response"]["units"]:
        unit["text"] = (unit_texts or {}).get(unit["text"], unit["text"])
    for ref in meta["response"]["references"]:
        ref["nearby_text"] = (nearby_texts or {}).get(ref["nearby_text"], ref["nearby_text"])
    (folder / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return meta["response"]


def test_a_source_stored_by_version_two_is_extracted_again_on_its_first_check_its_old_facts_are_refused_and_the_figures_to_check_again_are_counted(no_render):
    def build(document):
        paragraph = document.add_paragraph("Cho y = x")
        styled_run(paragraph, "2", "SoMu")
        document.add_paragraph(PLAIN)
    client = enrolled()
    text_source = upload(client, "kieu.docx", styled_docx(build))
    assert [unit["text"] for unit in text_source["units"]] == ["Cho y = x$^{2}$", PLAIN]
    old_text = as_stored_by_version_two(text_source["source"]["source_id"], unit_texts={"Cho y = x$^{2}$": "Cho y = x2"})

    head = HEAD
    presentation = Presentation()
    slide_with_picture(presentation, [(head, None), ("3", "30000"), (" với điều kiện a > 0.", None)])
    stream = io.BytesIO()
    presentation.save(stream)
    figure_source = upload(client, "hinh.pptx", stream.getvalue())
    [ref] = figure_source["references"]
    assert client.post(f"{BASE}/sources/{figure_source['source']['source_id']}/resolve", json={
        "request_id": str(uuid.uuid4()), "original_sha256": figure_source["source"]["content_sha256"], "reference": ref, "conditions_confirmed": True}).json()["status"] == "resolved"
    cut = ref["nearby_text"][:160]  # version 2's cut: inside the `$^{3}$` span, before the condition
    assert len(HEAD) == 156 and cut == f"{HEAD}$^{{3" and "a > 0" not in cut
    old_figure = as_stored_by_version_two(figure_source["source"]["source_id"], nearby_texts={ref["nearby_text"]: cut})

    old = {fact["text"]: fact for fact in source_facts.facts_of_response(old_text)}
    [old_figure_fact] = [fact for fact in source_facts.facts_of_response(old_figure) if fact["kind"] == "figure"]
    assert list(old) == ["Cho y = x2", PLAIN] and old_figure_fact["text"] == cut
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [old["Cho y = x2"]], "m2": [old[PLAIN]], "m3": [old_figure_fact]}))
    assert created.status_code == 202, created.text
    [target] = created.json()["targets"]
    assert [(entry["item_id"], entry["code"]) for entry in target["rejected_items"]] == [("m1", "fact_changed"), ("m3", "fact_not_found")]
    assert [fact["text"] for fact in target["source_facts"]] == [PLAIN]  # only the paragraph version 3 reads the same goes on

    text_meta = json.loads((folder_of(text_source["source"]["source_id"]) / "meta.json").read_text(encoding="utf-8"))
    figure_meta = json.loads((folder_of(figure_source["source"]["source_id"]) / "meta.json").read_text(encoding="utf-8"))
    assert text_meta["extraction_version"] == figure_meta["extraction_version"] == sources.EXTRACTION_VERSION == 3
    assert [unit["text"] for unit in text_meta["response"]["units"]] == ["Cho y = x$^{2}$", PLAIN]
    assert any(w == "source_reextracted: Nguồn được trích xuất lại (bản 2 → 3): 0 hình đã đối chiếu được giữ nguyên, 1 hình cần đối chiếu lại. Bài học đã tạo không bị đổi."
               for w in figure_meta["response"]["warnings"])
    [again] = figure_meta["response"]["references"]
    assert again["status"] == "needs_condition_review" and again["nearby_text"] == f"{head}$^{{3}}$ với điều kiện a > 0."  # #95 unchanged: its text moved, so it is checked again


def test_workbench_ingest_reads_word_styles_too_and_leaves_positioned_text_as_written():
    """S5.1b, a deliberate change of the Workbench import (`POST /api/v1/ingest/parse-document` shares `_get_docx_paragraph_text`): a superscript
    or subscript declared in a style comes out as `$^{…}$`/`$_{…}$`; text moved by `w:position` stays as written (the Workbench has no unclear state)."""
    def build(document):
        paragraph = document.add_paragraph("Cho y = x")
        styled_run(paragraph, "2", "SoMu")
        document.add_paragraph("chỉ số", style="ChiSoDoan")
        positioned(document.add_paragraph("Vị trí u").add_run("1"), -4)
        document.add_paragraph("Đoạn thường không đổi.")
        table = document.add_table(rows=1, cols=2)
        table.cell(0, 0).text = "a"
        styled_run(table.cell(0, 1).paragraphs[0], "2", "SoMu")
    reply = TestClient(create_app()).post("/api/v1/ingest/parse-document", files={"file": ("kieu.docx", styled_docx(build), "application/octet-stream")})
    assert reply.status_code == 200, reply.text
    assert reply.json()["paragraphs"] == ["Cho y = x$^{2}$", "$_{chỉ số}$", "Vị trí u1", "Đoạn thường không đổi."]
    assert reply.json()["tables"] == [[["a", "$^{2}$"]]]  # a cell's paragraph reads its styles the same way


def test_an_unexpected_fault_while_checking_a_steps_facts_stops_it_before_any_call_as_source_check_failed(no_render, monkeypatch):
    """S5.1a's `source_check_failed`: the re-check itself fails (here the disk refuses to read the stored source), not a refused fact."""
    client = enrolled()
    body = upload(client, "mu.docx", plain_and_scripted_docx())
    [fact] = [fact for fact in source_facts.facts_of_response(body) if fact["text"] == PLAIN]
    created = client.post(f"{BASE}/tasks", json=scenes_body({"m1": [fact]})).json()
    real = sources.stored_source

    def unreadable(*args, **kwargs):
        raise PermissionError("không đọc được meta.json")

    monkeypatch.setattr(sources, "stored_source", unreadable)
    provider = Recorder()
    drain(provider)
    task = client.get(f"{BASE}/tasks/{created['task_id']}").json()
    assert task["state"] == "paused" and task["pause_reason"] == "source_changed"
    assert [(step["state"], step["error_code"]) for step in task["steps"]] == [("failed", "source_check_failed")]
    assert provider.given == [] and task["budget"]["used"] == 0  # nothing reserved, sent or counted
    from lessonai.api.routes import self_study as routes
    with routes.get_service().store.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM attempts").fetchone()[0] == 0

    refused = act(client, task, "retry")  # the fault is still there: the retry is refused and the task stays exactly as it was
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "source_changed"
    assert "source_check_failed" in refused.json()["detail"]["message"] and "Retry" in refused.json()["detail"]["message"]
    assert client.get(f"{BASE}/tasks/{task['task_id']}").json() == task and provider.given == []

    monkeypatch.setattr(sources, "stored_source", real)  # the fault is gone: the same retry runs on with the server's own fact
    resumed = act(client, task, "retry")
    assert resumed.status_code == 200 and resumed.json()["state"] == "queued"
    drain(provider)
    assert [[given["text"] for given in facts] for facts in provider.given] == [[PLAIN]]
    assert client.get(f"{BASE}/tasks/{task['task_id']}").json()["state"] == "completed"


def test_only_text_that_moves_makes_a_paragraph_unclear_and_every_part_of_a_table_style_counts():
    def build(document):
        paragraph = document.add_paragraph("a")
        positioned(paragraph.add_run(" "), 6)  # a moved blank: nothing to misread
        paragraph.add_run("b")
        paragraph = document.add_paragraph("Hình MathType ")  # Word lowers the run of an equation object, which holds no text (426 such runs in corpus file 01)
        positioned(paragraph.add_run(), -10)._r.append(paragraph._p.makeelement(qn("w:object"), {}))
        paragraph = document.add_paragraph("Liên kết ")
        link = paragraph._p.makeelement(qn("w:hyperlink"), {})
        run = paragraph.add_run("x1")
        positioned(run, -4)
        link.append(run._r)
        paragraph._p.append(link)  # a run inside a hyperlink is read like any other
        positioned(document.add_paragraph("Strict ").add_run("y2"), "3pt")  # OOXML Strict writes a measure with its unit: not a number, so taken as moved
        for name, rpr_parent in (("BangDongDau", "tblStylePr"), ("BangViTri", None)):
            style = document.styles.add_style(name, WD_STYLE_TYPE.TABLE)
            holder = style.element
            if rpr_parent:  # only the first row of the table is raised (conditional formatting)
                holder = holder.makeelement(qn("w:tblStylePr"), {qn("w:type"): "firstRow"})
                style.element.append(holder)
            rpr = holder.makeelement(qn("w:rPr"), {})
            rpr.append(rpr.makeelement(qn("w:vertAlign"), {qn("w:val"): "superscript"}) if rpr_parent else rpr.makeelement(qn("w:position"), {qn("w:val"): "6"}))
            holder.append(rpr)
            table = document.add_table(rows=1, cols=1)
            table.style = style
            table.cell(0, 0).text = name
    units = source_extract.extract_docx(docx_bytes(build))["units"]
    assert [(unit["text"], unit["status"]) for unit in units] == [("a b", "clear"), ("Hình MathType", "unclear"), ("Liên kết x1", "unclear"),
                                                                  ("Strict y2", "unclear"), ("BangDongDau", "unclear"), ("BangViTri", "unclear")]
    assert units[1]["reason"] == source_extract.EMBEDDED_NOTE  # unclear for its object, not for a moved text it does not have
    assert [unit["reason"] for unit in units[2:]] == [source_extract.SHIFT_NOTE] * 4
