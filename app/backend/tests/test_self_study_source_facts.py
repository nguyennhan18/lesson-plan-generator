"""#82/#86: facts taken from a stored source, and the server re-check of every fact a client sends. Synthetic files only.

A fact is a piece of a stored source the person can rely on: a clear paragraph or table, or a figure the person
resolved. Unclear text and unresolved figures are never facts. Nothing here upgrades a pending item.
"""
import io
import uuid

import pytest

from lessonai.parsers.office_render import RenderUnavailable
from lessonai.schemas.self_study_sources import ResolveRequest
from lessonai.services.self_study import source_facts, sources
from pptx.util import Inches as PInches
from test_self_study_sources import BASE, docx_bytes, enrolled, picture, pptx_bytes, upload

OWNER, OTHER = "owner-a", "owner-b"


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "config"))
    for name in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.setenv(name, "")

    def no_render(content, suffix):  # facts come from text and from what the person resolved; none needs the page render (each render starts LibreOffice)
        raise RenderUnavailable("tắt trong test đơn vị")

    monkeypatch.setattr("lessonai.services.self_study.sources.render_pdf", no_render)


def text_pptx():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        slide.shapes.add_textbox(PInches(1), PInches(1), PInches(6), PInches(1)).text_frame.text = "Hàm số $y=x^3-3x$ có hai điểm cực trị"
        slide.shapes.add_picture(io.BytesIO(picture("#43bf69")), PInches(1), PInches(3), PInches(2), PInches(1.2))
        second = presentation.slides.add_slide(presentation.slide_layouts[6])
        second.shapes.add_textbox(PInches(1), PInches(1), PInches(6), PInches(1)).text_frame.text = "Đạo hàm y' = 3x^2 - 3"

    return pptx_bytes(build)


PPTX = text_pptx()  # one fixed byte string: a rebuilt file differs by its timestamp and would be another source


def imported(owner=OWNER, data=None, name="bai.pptx"):
    return sources.import_source(owner, name, data or PPTX)


def test_clear_units_are_facts_with_their_provenance_and_unresolved_figures_are_not():
    body = imported()
    facts = source_facts.facts_of_response(body)
    assert [f["text"] for f in facts] == ["Hàm số $y=x^3-3x$ có hai điểm cực trị", "Đạo hàm y' = 3x^2 - 3"]
    assert facts[0] == {
        "fact_id": body["units"][0]["unit_id"], "source_id": body["source"]["source_id"], "original_sha256": body["source"]["content_sha256"],
        "display_name": "bai.pptx", "kind": "paragraph", "text": "Hàm số $y=x^3-3x$ có hai điểm cực trị",
        "locator": {"kind": "slide", "index": 1}, "status": "clear",
    }
    assert body["references"][0]["status"] != "resolved"  # the picture has not been confirmed by a person
    assert all(f["kind"] != "figure" for f in facts)


def test_unclear_text_is_never_a_fact():
    def build(document):
        document.add_paragraph("f'(x) = 2x")
        document.add_paragraph("\uf0db x = -1")  # a legacy Symbol-font code point: unclear

    body = imported(data=docx_bytes(build), name="bang.docx")
    assert [u["status"] for u in body["units"]] == ["clear", "unclear"]
    assert [f["text"] for f in source_facts.facts_of_response(body)] == ["f'(x) = 2x"]


def test_a_docx_fact_without_a_page_keeps_a_null_locator_instead_of_an_invented_one():
    body = imported(data=docx_bytes(lambda d: d.add_paragraph("Tập xác định là R")), name="a.docx")
    [fact] = source_facts.facts_of_response(body)
    assert fact["locator"] is None and fact["kind"] == "paragraph" and fact["status"] == "clear"


def test_a_table_fact_carries_its_rows():
    def build(document):
        table = document.add_table(rows=2, cols=2)
        for cell, text in zip((c for row in table.rows for c in row.cells), ("x", "y'", "-1", "0")):
            cell.text = text

    [fact] = source_facts.facts_of_response(imported(data=docx_bytes(build), name="b.docx"))
    assert fact["kind"] == "table" and fact["rows"] == [["x", "y'"], ["-1", "0"]]


def resolve_first_figure(owner=OWNER):
    body = imported(owner)
    [ref] = body["references"]
    updated = sources.resolve(owner, body["source"]["source_id"], ResolveRequest(
        request_id="r1", original_sha256=body["source"]["content_sha256"], reference=ref, conditions_confirmed=True))
    assert updated["status"] == "resolved"
    return imported(owner), ref  # the same file returns the stored source with what was resolved


def test_a_resolved_figure_becomes_a_figure_fact_only_after_the_person_resolved_it():
    again, ref = resolve_first_figure()
    figures = [f for f in source_facts.facts_of_response(again) if f["kind"] == "figure"]
    assert len(figures) == 1 and figures[0]["fact_id"] == ref["ref_id"] and figures[0]["status"] == "resolved"
    assert figures[0]["locator"] == {"kind": "slide", "index": 1} and figures[0]["figure_kind"] == "raster"


# ---------------------------------------------------------------- the server never trusts what the client sends

def test_the_server_returns_the_canonical_fact_for_a_fact_it_stored_for_this_owner():
    sent = source_facts.facts_of_response(imported())
    assert source_facts.verify_facts(OWNER, sent) == sent
    assert source_facts.verify_facts(OWNER, []) == []


@pytest.mark.parametrize("tamper", [
    lambda f: {**f, "text": f["text"] + " (đã sửa)"},                 # content differs from what was extracted
    lambda f: {**f, "status": "resolved"},                            # a state the person never gave
    lambda f: {**f, "original_sha256": "0" * 64},                     # another file's identity
    lambda f: {**f, "locator": {"kind": "slide", "index": 2}},        # another place
    lambda f: {**f, "kind": "figure"},
    lambda f: {**f, "extra": "x"},                                    # extra keys are not part of a fact
    lambda f: {k: v for k, v in f.items() if k != "display_name"},    # a missing key
    lambda f: {**f, "fact_id": "not-a-unit"},
    lambda f: {**f, "source_id": "not-a-uuid"},
])
def test_a_fact_that_differs_from_the_stored_source_is_rejected(tamper):
    [first, *_] = source_facts.facts_of_response(imported())
    with pytest.raises(source_facts.FactRejected):
        source_facts.verify_facts(OWNER, [tamper(first)])


def test_a_fact_of_another_owners_source_or_of_an_unknown_source_is_rejected():
    mine = source_facts.facts_of_response(imported(OWNER))
    with pytest.raises(source_facts.FactRejected):
        source_facts.verify_facts(OTHER, mine)  # OTHER has not imported this file: it is not in OTHER's folder
    imported(OTHER)  # W8: the id belongs to the file, so once OTHER holds the same file these facts are OTHER's to use too (test_self_study_source_identity.py)
    assert source_facts.verify_facts(OTHER, mine) == mine
    with pytest.raises(source_facts.FactRejected):
        source_facts.verify_facts("owner-c", mine)  # an owner who never imported it still has nothing


def test_a_pending_item_cannot_be_smuggled_in_as_a_fact():
    def build(document):
        document.add_paragraph("f'(x) = 2x")
        document.add_paragraph("\uf0db x = -1")

    body = imported(data=docx_bytes(build), name="c.docx")
    unclear = body["units"][1]
    forged = {"fact_id": unclear["unit_id"], "source_id": body["source"]["source_id"], "original_sha256": body["source"]["content_sha256"],
              "display_name": "c.docx", "kind": "paragraph", "text": unclear["text"], "locator": None, "status": "clear"}
    with pytest.raises(source_facts.FactRejected):
        source_facts.verify_facts(OWNER, [forged])
    body = imported()  # and an unresolved figure, claimed as resolved
    ref = body["references"][0]
    forged_figure = {"fact_id": ref["ref_id"], "source_id": body["source"]["source_id"], "original_sha256": body["source"]["content_sha256"],
                     "display_name": "bai.pptx", "kind": "figure", "figure_kind": "raster", "text": ref["nearby_text"] or "",
                     "locator": {"kind": "slide", "index": 1}, "status": "resolved"}
    with pytest.raises(source_facts.FactRejected):
        source_facts.verify_facts(OWNER, [forged_figure])


def test_too_many_or_too_long_facts_are_refused_before_any_source_is_read():
    [fact] = source_facts.facts_of_response(imported(data=docx_bytes(lambda d: d.add_paragraph("Đoạn ngắn")), name="d.docx"))
    with pytest.raises(source_facts.FactRejected, match="tối đa"):
        source_facts.verify_facts(OWNER, [fact] * (source_facts.MAX_FACTS + 1))
    with pytest.raises(source_facts.FactRejected, match="tối đa"):
        source_facts.verify_facts(OWNER, [{**fact, "text": "x" * (source_facts.MAX_FACT_CHARS + 1)}])


def test_attached_facts_name_the_muc_they_belong_to_and_only_that_muc():
    facts = source_facts.facts_of_response(imported())
    attached = [{**facts[0], "item_id": "a"}, {**facts[1], "item_id": "b"}]
    assert source_facts.verify_facts(OWNER, attached, item_ids=["a", "b"]) == attached
    with pytest.raises(source_facts.FactRejected):  # a Mục that is not in this request
        source_facts.verify_facts(OWNER, [{**facts[0], "item_id": "zzz"}], item_ids=["a", "b"])
    with pytest.raises(source_facts.FactRejected):  # a fact for a scenes request must say which Mục
        source_facts.verify_facts(OWNER, [facts[0]], item_ids=["a"])
    with pytest.raises(source_facts.FactRejected):  # an outline request has no Mục yet
        source_facts.verify_facts(OWNER, attached)


def test_plan_steps_give_each_muc_only_the_facts_attached_to_it():
    from lessonai.services.self_study.tasks import plan_steps
    a, b = source_facts.facts_of_response(imported())
    target = {"kind": "scenes", "lesson_id": "L", "outline_version_id": "V", "item_ids": ["a", "b", "c"], "items": [],
              "source_facts": [{**a, "item_id": "a"}, {**b, "item_id": "a"}, {**b, "item_id": "b"}]}
    by_item = {step["item_id"]: step["input"]["source_facts"] for step in plan_steps([target])}
    assert by_item == {"a": [a, b], "b": [b], "c": []}  # a Mục with no source gets none; the attachment key is not part of the fact


# ---------------------------------------------------------------- #82: the same path for DOCX, PPTX and a PDF with a text layer

def docx_with_pending():
    def build(document):
        document.add_paragraph("Hàm số bậc ba có đồ thị cắt trục hoành tại ba điểm")
        document.add_paragraph(" x = -1")  # unclear: waits for the person, never reaches the model

    return docx_bytes(build)


def pdf_with_text():
    from lessonai.parsers import office_render
    pdf, _ = office_render.render_pdf(docx_bytes(lambda d: d.add_paragraph("Tích phân của hàm số trên đoạn")), ".docx")
    return pdf


@pytest.mark.parametrize("name, build", [
    ("giao-an.docx", docx_with_pending),
    ("bai.pptx", lambda: PPTX),
    pytest.param("bai.pdf", pdf_with_text, marks=pytest.mark.skipif(__import__("shutil").which("soffice") is None, reason="needs LibreOffice to render the PDF fixture")),
])
def test_an_outline_is_drafted_from_the_reconciled_facts_of_each_format_and_pending_text_never_reaches_the_model(name, build):
    from test_self_study_outline_executor import STEP, SpyGateway
    from lessonai.services.self_study.outline_executor import OutlineExecutor
    from lessonai.services.self_study.tasks import Route
    body = imported(data=build(), name=name)
    facts = source_facts.verify_facts(OWNER, source_facts.facts_of_response(body))
    assert facts and all(f["status"] in ("clear", "resolved") for f in facts)
    gateway = SpyGateway(answer={"items": [{"title": "Mục từ tài liệu", "points": ["ý"], "fact_ids": [f["fact_id"] for f in facts]}]})
    output = OutlineExecutor(gateway).run({**STEP, "input": {**STEP["input"], "source_facts": facts}}, Route("google", "gemini-text-a"))
    assert output.payload[0]["source_refs"] == facts
    assert all(ref["source_id"] == body["source"]["source_id"] and ref["display_name"] == name for ref in output.payload[0]["source_refs"])
    assert "x = -1" not in gateway.calls[0]["prompt"]  # the unclear paragraph is pending, not a fact


# ---------------------------------------------------------------- the task API checks facts for the caller's own sources

LESSON = str(uuid.uuid4())


def outline_body(facts):
    return {"targets": [{"kind": "outline", "lesson_id": LESSON, "goals": ["Cực trị"], "source_facts": facts}], "initial_cap": 4, "request_id": str(uuid.uuid4())}


def facts_for(client):
    return source_facts.facts_of_response(upload(client, "bai.pptx", PPTX).json())


def test_an_outline_task_accepts_facts_of_the_callers_own_source_and_keeps_them():
    client = enrolled()
    facts = facts_for(client)
    reply = client.post(f"{BASE}/tasks", json=outline_body(facts))
    assert reply.status_code == 202, reply.text
    assert reply.json()["targets"][0]["source_facts"] == facts


def test_a_tampered_or_foreign_fact_is_refused_with_the_existing_error_code_and_creates_no_task():
    mine, stranger = enrolled(), enrolled()
    facts = facts_for(mine)
    tampered = [{**facts[0], "text": "nội dung khác"}]
    for client, sent in ((mine, tampered), (stranger, facts)):  # `stranger` never imported the file: no source of theirs, whatever the ids say
        reply = client.post(f"{BASE}/tasks", json=outline_body(sent))
        assert reply.status_code == 422 and reply.json()["detail"]["code"] == "invalid_request", reply.text
        assert client.get(f"{BASE}/tasks").json()["items"] == []


def test_an_outline_fact_cannot_carry_anything_beyond_a_fact():
    client = enrolled()
    facts = facts_for(client)
    reply = client.post(f"{BASE}/tasks", json=outline_body([{**facts[0], "item_id": "a"}]))
    assert reply.status_code == 422 and reply.json()["detail"]["code"] == "invalid_request"


def test_a_scenes_task_needs_each_fact_attached_to_a_selected_muc_and_checks_it_like_an_outline_fact():
    client = enrolled()
    facts = facts_for(client)
    body = {"targets": [{"kind": "scenes", "lesson_id": LESSON, "outline_version_id": str(uuid.uuid4()), "item_ids": ["a"],
                         "items": [{"item_id": "a", "title": "A", "points": []}], "source_facts": [{**facts[0], "item_id": "a"}]}],
            "initial_cap": 4, "request_id": str(uuid.uuid4())}
    assert client.post(f"{BASE}/tasks", json=body).status_code == 202
    for bad in ([facts[0]], [{**facts[0], "item_id": "other"}], [{**facts[0], "text": "khác", "item_id": "a"}]):
        body["targets"][0]["source_facts"], body["request_id"] = bad, str(uuid.uuid4())
        reply = client.post(f"{BASE}/tasks", json=body)
        assert reply.status_code == 422 and reply.json()["detail"]["code"] == "invalid_request"
    assert len(client.get(f"{BASE}/tasks").json()["items"]) == 1  # the refused requests created nothing


def test_estimate_takes_an_outline_target_that_carries_facts_and_still_counts_one_call():
    client = enrolled()
    reply = client.post(f"{BASE}/tasks/estimate", json={"targets": outline_body(facts_for(client))["targets"]})
    assert reply.status_code == 200 and reply.json()["estimated"] == 1


# ---------------------------------------------------------------- #82: interruption and failure keep the checked facts and never invent a result

def test_a_failed_outline_call_is_retried_with_the_very_same_facts_and_keeps_provenance(tmp_path):
    from lessonai.core.task_store import TaskStore
    from lessonai.services.self_study.tasks import Executor, ExecutorError, Route, StepOutput, TaskService
    seen = []

    class Flaky(Executor):
        def routes(self, step):
            return [Route("fake", "a"), Route("fake", "b")]

        def run(self, step, route):
            seen.append(step["input"]["source_facts"])
            if len(seen) == 1:
                raise ExecutorError("transient", "provider_unavailable", "503")
            return StepOutput(payload=[{"item_id": "i", "title": "Mục", "points": [], "source_refs": step["input"]["source_facts"], "input_fingerprint": ""}])

    service = TaskService(TaskStore(tmp_path / "t.sqlite3"))
    owner = service.store.create_owner()
    facts = source_facts.facts_of_response(imported(owner))  # the task's own owner: each step checks its facts again against that owner's sources (S5.1a)
    task = service.create_task(owner, {"targets": [{"kind": "outline", "lesson_id": "L", "goals": ["g"], "source_facts": facts}], "initial_cap": 5, "request_id": "r1"})
    while service.run_next(Flaky()):
        pass
    done = service.get_task(owner, task["task_id"])
    assert done["state"] == "completed" and seen == [facts, facts]
    [step] = done["steps"]
    assert service.get_result(owner, task["task_id"], step["result_id"])["payload"][0]["source_refs"] == facts
