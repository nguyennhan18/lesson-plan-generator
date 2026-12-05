"""Import and resolve source documents (T10.1 #77).

Files live under the per-user config dir (next to the task store), one folder per owner and source. The owner is the
durable recovery owner, so a source is never readable from another profile. Import never marks a position `resolved`;
`resolve` does, only after the identity, the position and the conditions have been confirmed by a person.
"""
import hashlib
import io
import json
import os
import uuid
from pathlib import Path

from PIL import Image

from lessonai.core.signing import config_dir
from lessonai.parsers import source_extract
from lessonai.parsers.office_render import RenderUnavailable, render_pdf, renderer_version

FORMATS = {".docx": "docx", ".pptx": "pptx", ".pdf": "pdf_text"}
MEDIA = {"docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pdf_text": "application/pdf"}
PAGE_SCALE = 2


class UnsupportedSource(ValueError):
    code = "unsupported_source"


class SourceNotFound(LookupError):
    code = "not_found"


class SourceIdentityMismatch(ValueError):
    code = "source_identity_mismatch"


class PositionUnresolved(ValueError):
    code = "source_position_unresolved"


def _root(owner):
    return Path(config_dir()) / "self_study_sources" / hashlib.sha256(owner.encode()).hexdigest()[:32]


def _folder(owner, source_id):
    uuid.UUID(source_id)  # a path component never comes from free text
    return _root(owner) / source_id


def _meta(owner, source_id):
    try:
        return json.loads((_folder(owner, source_id) / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise SourceNotFound() from None


def _write_meta(folder, meta):
    temporary = folder / "meta.json.tmp"
    temporary.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, folder / "meta.json")


class _Assets:
    def __init__(self, folder):
        self.folder, self.index = folder / "assets", {}
        self.folder.mkdir(parents=True, exist_ok=True)

    def add(self, data, media_type):
        asset_id = uuid.uuid4().hex
        (self.folder / asset_id).write_bytes(data)
        self.index[asset_id] = {"media_type": media_type, "sha256": hashlib.sha256(data).hexdigest()}
        return asset_id


def _image_media(data):
    try:
        return Image.open(io.BytesIO(data)).get_format_mimetype()
    except Exception:
        return "application/octet-stream"


def _candidate(digest, candidate, pages):
    """A place the server offers. The id is stable for the same file, render and region, so it survives re-import and a reload."""
    box = candidate["box"]
    key = f'{digest}|{candidate["snapshot_sha256"]}|{candidate["index"]}|' + "|".join(f"{box[name]:.5f}" for name in ("x", "y", "width", "height"))
    return {**candidate, "candidate_id": hashlib.sha256(key.encode()).hexdigest()[:32], "original_sha256": digest, "page_asset_id": pages.get(candidate["index"])}


def _extract(content, fmt, warnings):
    """Extraction with one render when it is needed. A missing renderer degrades only the parts that depend on it."""
    pdf = sha = None
    if fmt == "pdf_text":
        return source_extract.extract_pdf(content), content, hashlib.sha256(content).hexdigest()
    suffix = ".docx" if fmt == "docx" else ".pptx"

    def render():
        try:
            return render_pdf(content, suffix)
        except RenderUnavailable as error:
            warnings.append(f"{error.code}: {error}")
            return None, None

    if fmt == "docx":
        pdf, sha = render()
        return source_extract.extract_docx(content, pdf, sha), pdf, sha
    result = source_extract.extract_pptx(content)
    if result["figures"]:  # the rendered slide is also what lets a person open the source and see the conditions around a figure
        pdf, sha = render()
        if pdf and any(f["figure_kind"] == "vector_group" and f["box"] for f in result["figures"]):
            result = source_extract.extract_pptx(content, pdf)
    return result, pdf, sha


def import_source(owner, filename, content):
    extension = os.path.splitext(filename or "")[1].lower()
    if extension not in FORMATS:
        raise UnsupportedSource("Chỉ nhập được DOCX, PPTX hoặc PDF có lớp văn bản.")
    fmt, digest = FORMATS[extension], hashlib.sha256(content).hexdigest()
    source_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"lessonai-source:{hashlib.sha256(owner.encode()).hexdigest()[:32]}:{digest}"))
    folder = _folder(owner, source_id)
    if (folder / "meta.json").exists():  # same file again: the same source, with whatever the person already resolved
        return _meta(owner, source_id)["response"]
    warnings = []
    extracted, pdf, pdf_sha = _extract(content, fmt, warnings)
    folder.mkdir(parents=True, exist_ok=True)
    assets = _Assets(folder)
    original_id = assets.add(content, MEDIA[fmt])
    snapshot = None
    if pdf and fmt != "pdf_text":
        snapshot = {"asset_id": assets.add(pdf, "application/pdf"), "sha256": pdf_sha, "renderer": "LibreOffice", "renderer_version": renderer_version()}
    pages = {}
    if pdf and fmt != "pdf_text":
        import pypdfium2 as pdfium
        document = pdfium.PdfDocument(pdf)
        shown = {f["page_index"] for f in extracted["figures"] if f["page_index"]} | {c["index"] for f in extracted["figures"] for c in f["candidates"]}
        for number in sorted(shown):
            stream = io.BytesIO()
            document[number - 1].render(scale=PAGE_SCALE).to_pil().save(stream, "PNG")
            pages[number] = assets.add(stream.getvalue(), "image/png")
    references = []
    for figure in extracted["figures"]:
        data = figure["image"] or figure["crop_png"]
        crop = None
        if data and figure["box"]:
            crop = {"asset_id": assets.add(data, _image_media(data)), **figure["box"]}
        references.append({
            "ref_id": str(uuid.uuid4()), "source_id": source_id, "original_sha256": digest, "figure_kind": figure["figure_kind"],
            "locator": figure["locator"], "candidates": [_candidate(digest, c, pages) for c in figure["candidates"]], "crop": crop, "page_asset_id": pages.get(figure["page_index"]),
            "condition_locators": [], "status": figure["status"], "reason": figure["reason"], "nearby_text": figure["nearby_text"],
        })
    units = [{**unit, "unit_id": str(uuid.uuid4())} for unit in extracted["units"]]
    response = {"source": {"source_id": source_id, "content_sha256": digest, "format": fmt, "display_name": os.path.basename(filename),
                           "original_asset_id": original_id, "render_snapshot": snapshot},
                "references": references, "units": units, "warnings": warnings + extracted["warnings"]}
    _write_meta(folder, {"response": response, "assets": assets.index, "page_count": extracted["page_count"]})
    return response


def read_asset(owner, source_id, asset_id):
    meta = _meta(owner, source_id)
    entry = meta["assets"].get(asset_id)
    if not entry or not asset_id.isalnum():
        raise SourceNotFound()
    return (_folder(owner, source_id) / "assets" / asset_id).read_bytes(), entry["media_type"]


def _valid_locator(locator, kind, page_count):
    return bool(locator) and locator["kind"] == kind and 1 <= locator["index"] and (page_count is None or locator["index"] <= page_count)


def _cut_region(owner, source_id, meta, candidate):
    """The crop of a candidate, cut by the server from the stored render of this very file. Nothing the client sent is used."""
    snapshot = meta["response"]["source"]["render_snapshot"]
    try:
        import pypdfium2 as pdfium
        pdf, _ = read_asset(owner, source_id, snapshot["asset_id"])
        page = pdfium.PdfDocument(pdf)[candidate["index"] - 1].render(scale=PAGE_SCALE).to_pil()
        box = candidate["box"]
        left, top = round(box["x"] * page.width), round(box["y"] * page.height)
        region = page.crop((left, top, max(left + 1, round((box["x"] + box["width"]) * page.width)), max(top + 1, round((box["y"] + box["height"]) * page.height))))
        stream = io.BytesIO()
        region.save(stream, "PNG")
    except Exception as error:  # zero-fallback: no page, no crop
        raise PositionUnresolved("Không cắt được vùng từ bản hiển thị đã lưu của tài liệu này.") from error
    data = stream.getvalue()
    asset_id = uuid.uuid4().hex
    (_folder(owner, source_id) / "assets" / asset_id).write_bytes(data)
    meta["assets"][asset_id] = {"media_type": "image/png", "sha256": hashlib.sha256(data).hexdigest()}
    return {"asset_id": asset_id, **candidate["box"]}


def _choose_candidate(owner, source_id, meta, stored, candidate_id):
    """(locator, crop, page_asset_id) for a candidate the server offered for THIS figure, of THIS file and render, not taken by another figure."""
    source = meta["response"]["source"]
    candidate = next((c for c in stored["candidates"] if c.get("candidate_id") == candidate_id), None)
    snapshot = source["render_snapshot"]
    if candidate is None or not candidate.get("box") or not snapshot or source["format"] != "docx":
        raise PositionUnresolved("Vị trí được chọn không phải một ứng viên của hình này.")
    if candidate.get("original_sha256") != source["content_sha256"] or candidate["snapshot_sha256"] != snapshot["sha256"]:
        raise PositionUnresolved("Ứng viên không thuộc bản tệp hoặc bản hiển thị hiện có; hãy nhập lại tài liệu.")
    claims = meta.setdefault("claims", {})
    if claims.get(candidate_id, stored["ref_id"]) != stored["ref_id"]:
        raise PositionUnresolved("Vùng này đã được gắn cho một hình khác của tài liệu.")
    crop = _cut_region(owner, source_id, meta, candidate)
    for taken in [key for key, ref_id in claims.items() if ref_id == stored["ref_id"]]:
        del claims[taken]
    claims[candidate_id] = stored["ref_id"]
    return {"kind": "page", "index": candidate["index"], "snapshot_sha256": snapshot["sha256"]}, crop, candidate.get("page_asset_id")


def resolve(owner, source_id, request):
    """Validate the person's choice; `resolved` only with a known identity, a valid position and conditions confirmed or linked."""
    meta = _meta(owner, source_id)
    source = meta["response"]["source"]
    if request.original_sha256 != source["content_sha256"] or request.reference.source_id != source_id:
        raise SourceIdentityMismatch("Tệp nguồn không khớp với bản đã nhập.")
    stored = next((ref for ref in meta["response"]["references"] if ref["ref_id"] == request.reference.ref_id), None)
    if stored is None:
        raise PositionUnresolved("Không có hình này trong nguồn đã nhập.")
    kind = "slide" if source["format"] == "pptx" else "page"
    if request.candidate_id:
        chosen, crop, page_asset_id = _choose_candidate(owner, source_id, meta, stored, request.candidate_id)
        return _finish(owner, source_id, meta, stored, request, chosen, crop, page_asset_id, keep_candidates=True)
    chosen = request.reference.locator.model_dump() if request.reference.locator else None
    allowed = ([stored["locator"]] if stored["locator"] else []) + stored["candidates"]
    if not _valid_locator(chosen, kind, meta["page_count"]) or (allowed and not any(
            chosen["kind"] == a["kind"] and chosen["index"] == a["index"] for a in allowed)):
        raise PositionUnresolved("Vị trí được chọn không hợp lệ hoặc không nằm trong các vị trí tìm thấy của hình này.")
    if source["render_snapshot"] and source["format"] == "docx":
        chosen["snapshot_sha256"] = source["render_snapshot"]["sha256"]  # the page number belongs to this render
    return _finish(owner, source_id, meta, stored, request, chosen, stored["crop"], stored["page_asset_id"], keep_candidates=False)


def _finish(owner, source_id, meta, stored, request, chosen, crop, page_asset_id, keep_candidates):
    """Conditions are the person's separate statement: choosing a place alone never makes a figure `resolved`."""
    kind = "slide" if meta["response"]["source"]["format"] == "pptx" else "page"
    linked = [loc.model_dump() for loc in request.reference.condition_locators]
    if any(not _valid_locator(loc, kind, meta["page_count"]) for loc in linked):
        raise PositionUnresolved("Vị trí điều kiện được liên kết không hợp lệ.")
    resolved = bool(crop) and (request.conditions_confirmed or bool(linked))
    updated = {**stored, "locator": chosen, "candidates": stored["candidates"] if keep_candidates else [], "condition_locators": linked,
               "crop": crop, "page_asset_id": page_asset_id,
               "status": "resolved" if resolved else "needs_condition_review",
               "reason": None if resolved else ("Chưa có vùng cắt đáng tin để dùng trong cảnh." if not crop else "Hãy xác nhận điều kiện của hình đã nằm trong vùng cắt hoặc liên kết tới nơi chứa điều kiện.")}
    meta["response"]["references"] = [updated if ref["ref_id"] == stored["ref_id"] else ref for ref in meta["response"]["references"]]
    _write_meta(_folder(owner, source_id), meta)
    return updated
