"""W8 (B3): a source and its facts are identified by the DOCUMENT, never by the owner or by one extraction. Synthetic files only.

What stays true while the identity moves off the owner:
- every owner still has their own folder: a source is reachable only by an owner who imported that file (checked over HTTP);
- a source stored under the old owner-bound id keeps opening, and its old fact ids keep verifying (aliases after a re-extraction);
- facts of a backup made under another owner come back usable for an owner who imported the same file, and for nobody else;
- one Mục that cannot be verified never blocks the others, and says why in a machine-readable way;
- a lock exists only for a source that really exists for that owner.
"""
import hashlib
import io
import json
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import pytest
from pptx.util import Inches as PInches

from lessonai.core.signing import config_dir
from lessonai.parsers import office_render
from lessonai.parsers.office_render import RenderUnavailable
from lessonai.parsers.source_extract import SourceUnreadable
from lessonai.schemas.self_study_sources import ResolveRequest
from lessonai.services.self_study import source_facts, sources
from test_self_study_source_facts import PPTX
from test_self_study_sources import BASE, docx_bytes, enrolled, picture, pptx_bytes, upload

OWNER, OTHER, THIRD = "owner-a", "owner-b", "owner-c"
LESSON = str(uuid.uuid4())


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path / "config"))
    for name in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.setenv(name, "")

    def no_render(content, suffix):  # identity comes from the file's structure, not from a page render (each render starts LibreOffice)
        raise RenderUnavailable("tắt trong test đơn vị")

    monkeypatch.setattr("lessonai.services.self_study.sources.render_pdf", no_render)


def imported(owner=OWNER, data=None, name="bai.pptx"):
    return sources.import_source(owner, name, data or PPTX)


def expected_id(source_id, address):
    return str(uuid.uuid5(uuid.UUID(source_id), address))


def legacy_source_id(owner_folder_name, digest):
    """The id this repository minted before W8: bound to the owner."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"lessonai-source:{owner_folder_name}:{digest}"))


def make_legacy_in(folder):
    """Rewrite one stored source folder the way it looked before W8: owner-bound source id, random unit and figure ids, no aliases."""
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    response = meta["response"]
    legacy = legacy_source_id(folder.parent.name, response["source"]["content_sha256"])
    response["source"]["source_id"] = legacy
    renamed = {}
    for ref in response["references"]:
        renamed[ref["ref_id"]] = ref["ref_id"] = str(uuid.uuid4())
        ref["source_id"] = legacy
    for unit in response["units"]:
        unit["unit_id"] = str(uuid.uuid4())
    meta["fingerprints"] = {renamed.get(key, key): value for key, value in meta.get("fingerprints", {}).items()}
    meta["claims"] = {candidate: renamed.get(ref, ref) for candidate, ref in meta.get("claims", {}).items()}
    meta.pop("fact_aliases", None)
    (folder / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    folder.rename(folder.with_name(legacy))
    return legacy, response


def make_legacy(owner, source_id):
    return make_legacy_in(sources._folder(owner, source_id))


def stored_meta(owner, source_id):
    return json.loads((sources._folder(owner, source_id) / "meta.json").read_text(encoding="utf-8"))


def resolve_figure(owner, body):
    [ref] = body["references"]
    updated = sources.resolve(owner, body["source"]["source_id"], ResolveRequest(
        request_id="r1", original_sha256=body["source"]["content_sha256"], reference=ref, conditions_confirmed=True))
    assert updated["status"] == "resolved"


def reextract_with(monkeypatch, change=None):
    """The next import of a stored source extracts it again (the next version), optionally with `change(extracted)` applied to what the parser found."""
    monkeypatch.setattr(sources, "EXTRACTION_VERSION", sources.EXTRACTION_VERSION + 1)  # one past whatever the stored source has, also after W10's bump to 2
    if change:
        original = sources._extract

        def changed(content, fmt, warnings):
            extracted, pdf, sha = original(content, fmt, warnings)
            change(extracted)
            return extracted, pdf, sha

        monkeypatch.setattr(sources, "_extract", changed)


# ---------------------------------------------------------------- AC1: the id belongs to the document

def test_the_same_file_is_one_source_id_for_every_owner_and_each_owner_keeps_their_own_copy():
    mine, theirs = imported(OWNER), imported(OTHER)
    digest = hashlib.sha256(PPTX).hexdigest()
    assert mine["source"]["source_id"] == theirs["source"]["source_id"] == str(uuid.uuid5(uuid.NAMESPACE_URL, f"lessonai-source:{digest}"))
    assert sources._folder(OWNER, mine["source"]["source_id"]) != sources._folder(OTHER, theirs["source"]["source_id"])
    with pytest.raises(sources.SourceNotFound):  # an owner who never imported it has no such source, whatever the id
        sources.stored_response(THIRD, mine["source"]["source_id"])


def test_a_source_stored_under_the_old_owner_bound_id_still_opens_and_the_same_file_reuses_it():
    body = imported()
    legacy, stored = make_legacy(OWNER, body["source"]["source_id"])
    assert legacy != body["source"]["source_id"]
    assert sources.stored_response(OWNER, legacy) == stored  # opens by its old id, no new import needed
    again = imported()
    assert again == stored and again["source"]["source_id"] == legacy  # the same file is that source, not a second copy
    assert [path.name for path in sources._root(OWNER).iterdir()] == [legacy]
    asset_id = stored["source"]["original_asset_id"]
    assert sources.read_asset(OWNER, legacy, asset_id)[0] == PPTX


# ---------------------------------------------------------------- AC2: fact ids come from the file's structure

def test_ids_of_facts_and_figures_do_not_depend_on_the_owner_or_on_importing_twice():
    first, second, other = imported(OWNER), imported(OWNER), imported(OTHER)
    ids = lambda body: ([u["unit_id"] for u in body["units"]], [r["ref_id"] for r in body["references"]])  # noqa: E731
    assert ids(first) == ids(second) == ids(other)
    source_id = first["source"]["source_id"]
    assert ids(first) == ([expected_id(source_id, "slide:1:paragraph:0"), expected_id(source_id, "slide:2:paragraph:0")],
                          [expected_id(source_id, "slide:1:figure:0")])


def test_a_docx_fact_id_names_its_child_of_the_body_so_a_skipped_empty_paragraph_does_not_shift_it():
    def build(document):
        document.add_paragraph("Tập xác định là R")
        document.add_paragraph("")  # no unit, but still child 1 of the body
        document.add_paragraph("Đạo hàm y' = 2x")

    body = imported(data=docx_bytes(build), name="a.docx")
    source_id = body["source"]["source_id"]
    assert [u["unit_id"] for u in body["units"]] == [expected_id(source_id, "body:0"), expected_id(source_id, "body:2")]
    assert all(set(unit) == {"unit_id", "kind", "text", "rows", "locator", "status", "reason"} for unit in body["units"])  # the address is not part of the response


def test_a_docx_figure_id_names_its_order_among_the_pictures_not_a_page_that_needs_a_render():
    def build(document):
        document.add_paragraph("Hình thứ nhất")
        document.add_picture(io.BytesIO(picture("#43bf69")))
        document.add_picture(io.BytesIO(picture("#bf4343")))

    body = imported(data=docx_bytes(build), name="a.docx")
    source_id = body["source"]["source_id"]
    assert [r["ref_id"] for r in body["references"]] == [expected_id(source_id, "figure:0"), expected_id(source_id, "figure:1")]


@pytest.mark.skipif(shutil.which("soffice") is None, reason="needs LibreOffice to render the PDF fixture")
def test_a_pdf_fact_id_names_its_page():
    def build(document):
        document.add_paragraph("Trang một: hàm số bậc ba")
        document.add_page_break()
        document.add_paragraph("Trang hai: tích phân")

    pdf, _ = office_render.render_pdf(docx_bytes(build), ".docx")
    body = imported(data=pdf, name="a.pdf")
    source_id = body["source"]["source_id"]
    assert [u["unit_id"] for u in body["units"]] == [expected_id(source_id, "page:1"), expected_id(source_id, "page:2")]


# ---------------------------------------------------------------- AC3, AC6: extracting again

def test_extracting_a_stored_source_again_links_its_old_fact_ids_to_the_new_ones_and_old_facts_still_verify(monkeypatch):
    body = imported()
    legacy, stored = make_legacy(OWNER, body["source"]["source_id"])
    old_facts = source_facts.facts_of_response(stored)
    reextract_with(monkeypatch)
    again = imported()
    assert again["source"]["source_id"] == legacy
    new_ids = [u["unit_id"] for u in again["units"]]
    assert new_ids == [expected_id(legacy, "slide:1:paragraph:0"), expected_id(legacy, "slide:2:paragraph:0")]
    assert stored_meta(OWNER, legacy)["fact_aliases"] == {u["unit_id"]: new for u, new in zip(stored["units"], new_ids)}
    verified = source_facts.verify_facts(OWNER, old_facts)  # a lesson saved before the extraction still names the old ids
    assert [f["fact_id"] for f in verified] == new_ids and [f["text"] for f in verified] == [f["text"] for f in old_facts]
    assert [r["ref_id"] for r in again["references"]] == [r["ref_id"] for r in stored["references"]]  # a figure keeps the identity the person already confirmed


def test_an_alias_written_earlier_keeps_pointing_at_the_newest_id(monkeypatch):
    body = imported()
    legacy, stored = make_legacy(OWNER, body["source"]["source_id"])
    reextract_with(monkeypatch)
    imported()
    meta = stored_meta(OWNER, legacy)
    first_old, newest = stored["units"][0]["unit_id"], expected_id(legacy, "slide:1:paragraph:0")
    middle = str(uuid.uuid4())  # an id the source had in between, as if the address scheme had moved once
    meta["response"]["units"][0]["unit_id"], meta["fact_aliases"][first_old], meta["extraction_version"] = middle, middle, 1
    sources._write_meta(sources._folder(OWNER, legacy), meta)
    imported()
    aliases = stored_meta(OWNER, legacy)["fact_aliases"]
    assert aliases[first_old] == newest and aliases[middle] == newest  # the first alias was not left pointing at an id that no longer exists


def test_units_that_do_not_line_up_with_the_old_ones_are_not_linked_and_an_old_id_is_then_found_only_by_exact_content(monkeypatch):
    legacy, stored = make_legacy(OWNER, imported()["source"]["source_id"])
    first, second = source_facts.facts_of_response(stored)
    reextract_with(monkeypatch, lambda extracted: extracted["units"][0].update(locator={"kind": "slide", "index": 5}))  # the first text moved to another slide
    imported()
    assert stored_meta(OWNER, legacy).get("fact_aliases") == {}  # nothing is paired by position when the positions disagree
    accepted, rejected = source_facts.verify_item_facts(OWNER, [{**first, "item_id": "a"}, {**second, "item_id": "b"}], ["a", "b"])
    assert [f["item_id"] for f in accepted] == ["b"] and [(r["item_id"], r["code"]) for r in rejected] == [("a", "fact_not_found")]


def test_a_folder_whose_file_is_not_the_one_its_id_names_is_never_used_for_a_claim_about_that_file():
    first_file, other_file = imported(OWNER), imported(OTHER, data=_other_file(), name="khac.pptx")
    facts = source_facts.facts_of_response(make_legacy(OWNER, first_file["source"]["source_id"])[1])  # a claim whose id is not in OTHER's folder: the digest decides
    claimed_digest = first_file["source"]["content_sha256"]
    wrong = sources._folder(OTHER, sources.document_source_id(claimed_digest))
    sources._folder(OTHER, other_file["source"]["source_id"]).rename(wrong)  # a copy gone wrong: this folder holds another file
    _, rejected = source_facts.verify_item_facts(OTHER, [{**facts[0], "item_id": "a"}], ["a"])
    assert [r["code"] for r in rejected] == ["source_not_found"]


def test_an_id_that_is_live_is_never_kept_as_an_alias(monkeypatch):
    legacy, stored = make_legacy(OWNER, imported()["source"]["source_id"])
    live = expected_id(legacy, "slide:1:paragraph:0")
    meta = stored_meta(OWNER, legacy)
    meta["fact_aliases"] = {live: stored["units"][1]["unit_id"]}  # stale: this id will be a real unit again
    sources._write_meta(sources._folder(OWNER, legacy), meta)
    reextract_with(monkeypatch)
    imported()
    assert live not in stored_meta(OWNER, legacy)["fact_aliases"]


def test_a_fact_whose_text_changed_after_extracting_again_is_not_accepted_and_the_other_Muc_still_is(monkeypatch):
    body = imported()
    legacy, stored = make_legacy(OWNER, body["source"]["source_id"])
    first, second = source_facts.facts_of_response(stored)
    reextract_with(monkeypatch, lambda extracted: extracted["units"][0].update(text=extracted["units"][0]["text"] + " mũ đã đổi"))
    again = imported()
    accepted, rejected = source_facts.verify_item_facts(OWNER, [{**first, "item_id": "a"}, {**second, "item_id": "b"}], ["a", "b"])
    assert [f["item_id"] for f in accepted] == ["b"] and accepted[0]["fact_id"] == again["units"][1]["unit_id"]
    assert len(rejected) == 1 and rejected[0]["item_id"] == "a" and rejected[0]["code"] == "fact_changed"
    assert rejected[0]["fact_id"] == first["fact_id"] and rejected[0]["replacement_fact_id"] == again["units"][0]["unit_id"]  # the person can compare old and new
    with pytest.raises(source_facts.FactRejected) as error:
        source_facts.verify_facts(OWNER, [first])
    assert error.value.reason == "fact_changed"


def test_a_figure_that_lost_its_confirmation_in_a_new_extraction_is_no_longer_a_fact(monkeypatch):
    body = imported()
    resolve_figure(OWNER, body)
    [figure_fact] = [f for f in source_facts.facts_of_response(imported()) if f["kind"] == "figure"]
    monkeypatch.setattr(sources, "_keeps_resolved", lambda *args: None)  # the new extraction could not prove it is the same figure
    reextract_with(monkeypatch)
    again = imported()
    assert [r["status"] for r in again["references"]] != ["resolved"]
    with pytest.raises(source_facts.FactRejected) as error:
        source_facts.verify_facts(OWNER, [figure_fact])
    assert error.value.reason == "fact_not_reconciled"


def test_an_extraction_that_does_not_line_up_never_gives_a_new_figure_the_id_of_an_old_one(monkeypatch):
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        slide.shapes.add_picture(io.BytesIO(picture("#43bf69")), PInches(1), PInches(1), PInches(2), PInches(1.2))
        slide.shapes.add_picture(io.BytesIO(picture("#bf4343")), PInches(4), PInches(1), PInches(2), PInches(1.2))

    data = pptx_bytes(build)
    old_ids = {r["ref_id"] for r in imported(data=data)["references"]}
    assert len(old_ids) == 2
    reextract_with(monkeypatch, lambda extracted: extracted["figures"].pop(0))  # one figure fewer: the lists no longer line up
    again = imported(data=data)
    assert len(again["references"]) == 1 and not ({r["ref_id"] for r in again["references"]} & old_ids)


# ---------------------------------------------------------------- AC5: a Mục is refused alone

def test_each_Muc_is_verified_on_its_own_and_a_refused_one_names_its_reason():
    first, second = source_facts.facts_of_response(imported())
    sent = [{**first, "item_id": "a"}, {**second, "text": "chữ khác", "item_id": "b"}, {**second, "item_id": "c"}]
    accepted, rejected = source_facts.verify_item_facts(OWNER, sent, ["a", "b", "c"])
    assert accepted == [{**first, "item_id": "a"}, {**second, "item_id": "c"}]
    assert [(r["item_id"], r["code"], r["fact_id"]) for r in rejected] == [("b", "fact_changed", second["fact_id"])]
    assert rejected[0]["message"]


def test_a_caller_that_needs_every_Muc_gets_an_error_naming_the_reason_when_one_is_refused():
    first, second = source_facts.facts_of_response(imported())
    assert source_facts.verify_facts(OWNER, [{**first, "item_id": "a"}], item_ids=["a"]) == [{**first, "item_id": "a"}]
    with pytest.raises(source_facts.FactRejected) as error:
        source_facts.verify_facts(OWNER, [{**first, "item_id": "a"}, {**second, "text": "khác", "item_id": "b"}], item_ids=["a", "b"])
    assert error.value.reason == "fact_changed"


def test_a_Muc_with_one_bad_fact_gets_none_of_its_facts():
    first, second = source_facts.facts_of_response(imported())
    accepted, rejected = source_facts.verify_item_facts(OWNER, [{**first, "item_id": "a"}, {**second, "text": "khác", "item_id": "a"}], ["a"])
    assert accepted == [] and [r["item_id"] for r in rejected] == ["a"]


@pytest.mark.parametrize("make, code", [
    (lambda f: {**f, "source_id": str(uuid.uuid5(uuid.NAMESPACE_URL, "khong-co")), "original_sha256": "1" * 64}, "source_not_found"),
    (lambda f: {**f, "fact_id": expected_id(f["source_id"], "slide:9:paragraph:0")}, "fact_not_found"),
    (lambda f: {**f, "text": "khác"}, "fact_changed"),
])
def test_a_refused_Muc_carries_a_machine_readable_code(make, code):
    [first, *_] = source_facts.facts_of_response(imported())
    _, rejected = source_facts.verify_item_facts(OWNER, [{**make(first), "item_id": "a"}], ["a"])
    assert [r["code"] for r in rejected] == [code]


def test_a_refused_fact_is_reported_by_a_short_id_never_by_a_blob_the_client_chose():
    [first, *_] = source_facts.facts_of_response(imported())
    for huge in ("x" * 5000, 7, ["a"]):
        _, rejected = source_facts.verify_item_facts(OWNER, [{**first, "fact_id": huge, "item_id": "a"}], ["a"])
        assert [r["code"] for r in rejected] == ["fact_not_found"] and rejected[0]["fact_id"] is None


def scenes_body(facts, items=("a", "b")):
    return {"targets": [{"kind": "scenes", "lesson_id": LESSON, "outline_version_id": str(uuid.uuid4()), "item_ids": list(items),
                         "items": [{"item_id": i, "title": i.upper(), "points": []} for i in items], "source_facts": facts}],
            "initial_cap": 4, "request_id": str(uuid.uuid4())}


def facts_of(client):
    return source_facts.facts_of_response(upload(client, "bai.pptx", PPTX).json())


def test_a_scenes_task_runs_the_valid_Muc_and_reports_the_refused_one_without_a_422():
    client = enrolled()
    first, second = facts_of(client)
    reply = client.post(f"{BASE}/tasks", json=scenes_body([{**first, "item_id": "a"}, {**second, "text": "chữ khác", "item_id": "b"}]))
    assert reply.status_code == 202, reply.text
    task = reply.json()
    [target] = task["targets"]
    assert target["item_ids"] == ["a"] and [i["item_id"] for i in target["items"]] == ["a"]
    assert [f["item_id"] for f in target["source_facts"]] == ["a"]
    assert [(r["item_id"], r["code"]) for r in target["rejected_items"]] == [("b", "fact_changed")]
    assert [s["item_id"] for s in task["steps"]] == ["a"] and task["budget"]["estimated"] == 1


def test_a_request_with_every_Muc_refused_is_a_422_and_creates_no_task():
    client = enrolled()
    first, second = facts_of(client)
    reply = client.post(f"{BASE}/tasks", json=scenes_body([{**first, "text": "x", "item_id": "muc-mot"}, {**second, "text": "y", "item_id": "muc-hai"}], items=("muc-mot", "muc-hai")))
    assert reply.status_code == 422 and reply.json()["detail"]["code"] == "invalid_request", reply.text
    assert "muc-mot" in reply.json()["detail"]["message"] and "muc-hai" in reply.json()["detail"]["message"]  # the person can see which Mục and why
    assert client.get(f"{BASE}/tasks").json()["items"] == []


def test_a_fact_that_names_no_selected_Muc_still_refuses_the_whole_request():
    client = enrolled()
    first, second = facts_of(client)
    for bad in ([{**first, "item_id": "a"}, {**second, "item_id": "zzz"}], [{**first, "item_id": "a"}, second]):
        reply = client.post(f"{BASE}/tasks", json=scenes_body(bad, items=("a",)))
        assert reply.status_code == 422 and reply.json()["detail"]["code"] == "invalid_request", reply.text
    assert client.get(f"{BASE}/tasks").json()["items"] == []


def test_an_outline_task_still_refuses_the_whole_request_for_one_bad_fact():
    client = enrolled()
    first, second = facts_of(client)
    body = {"targets": [{"kind": "outline", "lesson_id": LESSON, "goals": ["g"], "source_facts": [first, {**second, "text": "khác"}]}],
            "initial_cap": 4, "request_id": str(uuid.uuid4())}
    reply = client.post(f"{BASE}/tasks", json=body)
    assert reply.status_code == 422 and reply.json()["detail"]["code"] == "invalid_request"


# ---------------------------------------------------------------- AC4: owners are isolated over HTTP

def lock_table():
    return set(sources._LOCKS)


def test_another_owner_cannot_read_resolve_or_build_on_a_source_even_with_every_id_in_hand():
    mine, theirs = enrolled(), enrolled()
    body = upload(mine, "bai.pptx", PPTX).json()
    source_id, [ref] = body["source"]["source_id"], body["references"]
    facts = source_facts.facts_of_response(body)
    before = lock_table()
    asset = f"{BASE}/sources/{source_id}/assets/{body['source']['original_asset_id']}"
    assert mine.get(asset).status_code == 200 and theirs.get(asset).status_code == 404
    request = {"request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": ref, "conditions_confirmed": True}
    assert theirs.post(f"{BASE}/sources/{source_id}/resolve", json=request).status_code == 404
    assert theirs.post(f"{BASE}/tasks", json=scenes_body([{**facts[0], "item_id": "a"}], items=("a",))).status_code == 422
    assert theirs.post(f"{BASE}/tasks", json={"targets": [{"kind": "outline", "lesson_id": LESSON, "goals": ["g"], "source_facts": facts}],
                                              "initial_cap": 4, "request_id": str(uuid.uuid4())}).status_code == 422
    assert theirs.get(f"{BASE}/tasks").json()["items"] == []
    assert lock_table() == before  # nothing the refused owner did made a lock
    assert upload(mine, "bai.pptx", PPTX).json()["references"][0]["status"] == "needs_condition_review"  # and nothing changed for the owner


def test_after_importing_the_same_file_another_owner_can_use_the_same_facts_and_a_third_still_cannot():
    first_owner, second_owner, third_owner = enrolled(), enrolled(), enrolled()
    facts = facts_of(first_owner)
    assert facts_of(second_owner) == facts  # same file, same source id, same fact ids, same content
    for client, status in ((first_owner, 202), (second_owner, 202), (third_owner, 422)):
        reply = client.post(f"{BASE}/tasks", json=scenes_body([{**facts[0], "item_id": "a"}], items=("a",)))
        assert reply.status_code == status, reply.text


# ---------------------------------------------------------------- AC8: locks follow (owner, source)

def test_two_owners_importing_the_same_file_do_not_wait_for_each_other(monkeypatch):
    entered, release = threading.Event(), threading.Event()
    original = sources._build

    def build(*args, **kwargs):
        if threading.current_thread().name.startswith("slow-owner"):
            entered.set()
            assert release.wait(10)
        return original(*args, **kwargs)

    monkeypatch.setattr(sources, "_build", build)
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="slow-owner") as pool:
        slow = pool.submit(imported, OWNER)
        assert entered.wait(10)
        started = time.monotonic()
        fast = imported(OTHER)  # same file, same source id, another owner: must not queue behind the first
        waited = time.monotonic() - started
        assert not slow.done() and waited < 5
        release.set()
        assert slow.result(timeout=20)["source"]["source_id"] == fast["source"]["source_id"]
    source_id = fast["source"]["source_id"]
    assert {(sources._owner_key(OWNER), source_id), (sources._owner_key(OTHER), source_id)} <= set(sources._LOCKS)  # one lock per (owner, source)


def test_resolving_an_unknown_foreign_or_malformed_source_creates_no_lock():
    body = imported(OWNER)
    [ref] = body["references"]
    request = ResolveRequest(request_id="r", original_sha256=body["source"]["content_sha256"], reference=ref, conditions_confirmed=True)
    before = lock_table()
    for owner, source_id, error in ((OWNER, str(uuid.uuid4()), sources.SourceNotFound), (OTHER, body["source"]["source_id"], sources.SourceNotFound),
                                    (OWNER, "not-a-uuid", ValueError)):
        with pytest.raises(error):
            sources.resolve(owner, source_id, request)
    assert lock_table() == before


def test_resolve_over_http_for_an_unknown_foreign_or_malformed_source_creates_no_lock():
    mine, theirs = enrolled(), enrolled()
    body = upload(mine, "bai.pptx", PPTX).json()
    [ref] = body["references"]
    request = {"request_id": str(uuid.uuid4()), "original_sha256": body["source"]["content_sha256"], "reference": ref, "conditions_confirmed": True}
    before = lock_table()
    for client, source_id in ((mine, str(uuid.uuid4())), (theirs, body["source"]["source_id"]), (mine, "not-a-uuid")):
        assert client.post(f"{BASE}/sources/{source_id}/resolve", json=request).status_code == 404
    assert lock_table() == before
    assert mine.post(f"{BASE}/sources/{body['source']['source_id']}/resolve", json=request).status_code == 200  # the real one still works
    assert lock_table() == before  # and its lock was made by the import


def test_an_upload_that_is_not_a_document_of_its_kind_creates_no_lock():
    client = enrolled()
    before = lock_table()
    for name in ("hong.docx", "hong.pptx", "hong.pdf"):
        reply = upload(client, name, b"day khong phai tai lieu")
        assert reply.status_code == 422 and reply.json()["detail"]["code"] == "source_unreadable", reply.text
    assert upload(client, "bai.txt", b"x").status_code == 415
    assert lock_table() == before
    for name in ("hong.docx", "hong.pptx", "hong.pdf"):
        with pytest.raises(SourceUnreadable):
            sources.import_source(OWNER, name, b"day khong phai tai lieu")
    assert lock_table() == before


# ---------------------------------------------------------------- AC7: a backup made under another owner

def test_facts_saved_under_the_old_ids_of_another_owner_work_for_an_owner_who_imported_the_file_and_for_nobody_else():
    old_owner, new_owner, stranger = enrolled(), enrolled(), enrolled()
    body = upload(old_owner, "bai.pptx", PPTX).json()
    root = next((config_dir() / "self_study_sources").iterdir())  # the only owner so far
    make_legacy_in(root / body["source"]["source_id"])
    backup = source_facts.facts_of_response(upload(old_owner, "bai.pptx", PPTX).json())  # what the old owner's browser saved
    assert backup[0]["source_id"] != body["source"]["source_id"]  # genuinely old-style
    ask = lambda client, facts: client.post(f"{BASE}/tasks", json=scenes_body([{**f, "item_id": "a"} for f in facts], items=("a",)))  # noqa: E731
    assert ask(old_owner, backup).status_code == 202  # the old owner's own old ids still work
    new_body = upload(new_owner, "bai.pptx", PPTX).json()  # the backup brought the file; the new owner imports it again
    reply = ask(new_owner, backup)
    assert reply.status_code == 202, reply.text
    canonical = source_facts.facts_of_response(new_body)
    assert [{k: v for k, v in f.items() if k != "item_id"} for f in reply.json()["targets"][0]["source_facts"]] == canonical  # the server's own facts, not the old ids
    assert ask(stranger, backup).status_code == 422  # never imported: no source, whatever the ids say
    assert stranger.get(f"{BASE}/sources/{backup[0]['source_id']}/assets/{body['source']['original_asset_id']}").status_code == 404
    assert new_owner.get(f"{BASE}/sources/{backup[0]['source_id']}/assets/{body['source']['original_asset_id']}").status_code == 404  # the old id is not a key to the old owner's folder


@lru_cache
def _other_file():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        slide.shapes.add_textbox(PInches(1), PInches(1), PInches(6), PInches(1)).text_frame.text = "Một tệp khác hẳn"

    return pptx_bytes(build)


def test_old_style_facts_are_matched_by_content_so_a_changed_or_unknown_one_is_refused():
    old_facts = source_facts.facts_of_response(make_legacy(OWNER, imported()["source"]["source_id"])[1])
    imported(OTHER)  # the new owner has the same file
    accepted, rejected = source_facts.verify_item_facts(OTHER, [{**old_facts[0], "item_id": "a"}, {**old_facts[1], "text": "đã sửa", "item_id": "b"}], ["a", "b"])
    assert [f["text"] for f in accepted] == [old_facts[0]["text"]] and [(r["item_id"], r["code"]) for r in rejected] == [("b", "fact_not_found")]
    unknown_file = imported(OTHER, data=_other_file(), name="khac.pptx")
    assert unknown_file["source"]["content_sha256"] != old_facts[0]["original_sha256"]
    # the digest names the file: a fact that claims the digest of ANOTHER file the owner imported is looked for in that file and is not there,
    # and one that claims a file the owner never imported has no source at all
    _, rejected = source_facts.verify_item_facts(OTHER, [{**old_facts[0], "original_sha256": unknown_file["source"]["content_sha256"], "item_id": "a"}], ["a"])
    assert [r["code"] for r in rejected] == ["fact_not_found"]
    _, rejected = source_facts.verify_item_facts(OTHER, [{**old_facts[0], "original_sha256": "2" * 64, "item_id": "a"}], ["a"])
    assert [r["code"] for r in rejected] == ["source_not_found"]


def test_old_style_facts_that_cannot_be_told_apart_by_content_are_refused_not_guessed():
    def build(presentation):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        for top in (1, 3):
            slide.shapes.add_textbox(PInches(1), PInches(top), PInches(6), PInches(1)).text_frame.text = "Hai đoạn giống hệt nhau"

    data = pptx_bytes(build)
    old_facts = source_facts.facts_of_response(make_legacy(OWNER, imported(data=data)["source"]["source_id"])[1])
    imported(OTHER, data=data)
    assert len(old_facts) == 2 and old_facts[0]["text"] == old_facts[1]["text"]
    _, rejected = source_facts.verify_item_facts(OTHER, [{**old_facts[0], "item_id": "a"}], ["a"])
    assert [r["code"] for r in rejected] == ["fact_not_found"]


def test_a_fact_with_a_source_id_that_is_not_a_document_id_is_never_matched_by_digest():
    [first, *_] = source_facts.facts_of_response(imported())
    for bad in (str(uuid.uuid4()), "not-a-uuid", None, 7):  # uuid4 is not what any version of this repository mints for a source
        with pytest.raises(source_facts.FactRejected) as error:
            source_facts.verify_facts(OWNER, [{**first, "source_id": bad}])
        assert error.value.reason == "source_not_found"


def test_a_figure_of_the_old_kind_is_never_matched_by_content_because_resolving_is_each_owners_own_decision():
    body = imported(OWNER)
    resolve_figure(OWNER, body)
    legacy, stored = make_legacy(OWNER, body["source"]["source_id"])
    [old_figure] = [f for f in source_facts.facts_of_response(stored) if f["kind"] == "figure"]
    resolve_figure(OTHER, imported(OTHER))  # the new owner resolved the same picture themselves
    _, rejected = source_facts.verify_item_facts(OTHER, [{**old_figure, "item_id": "a"}], ["a"])
    assert [r["code"] for r in rejected] == ["fact_not_found"]
    [own] = [f for f in source_facts.facts_of_response(imported(OTHER)) if f["kind"] == "figure"]
    accepted, rejected = source_facts.verify_item_facts(OTHER, [{**own, "item_id": "a"}], ["a"])  # their own fact, with the shared id, works
    assert rejected == [] and accepted[0]["fact_id"] == own["fact_id"]


def test_the_same_file_under_another_name_is_the_same_fact_and_the_owners_own_name_is_what_comes_back():
    first = source_facts.facts_of_response(imported(OWNER, name="bai-cua-co-A.pptx"))
    imported(OTHER, name="bai (1).pptx")
    verified = source_facts.verify_facts(OTHER, first)
    assert [f["display_name"] for f in verified] == ["bai (1).pptx"] * len(first)
    assert [{k: v for k, v in f.items() if k != "display_name"} for f in verified] == [{k: v for k, v in f.items() if k != "display_name"} for f in first]
