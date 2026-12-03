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
        for number in sorted({f["page_index"] for f in extracted["figures"] if f["page_index"]}):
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
            "locator": figure["locator"], "candidates": figure["candidates"], "crop": crop, "page_asset_id": pages.get(figure["page_index"]),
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


def resolve(owner, source_id, request):
    """Validate the person's choice; `resolved` only with a known identity, a valid position and conditions confirmed or linked."""
    meta = _meta(owner, source_id)
    source = meta["response"]["source"]
    if request.original_sha256 != source["content_sha256"] or request.reference.source_id != source_id:
        raise SourceIdentityMismatch("Tệp nguồn không khớp với bản đã nhập.")
    stored = next((ref for ref in meta["response"]["references"] if ref["ref_id"] == request.reference.ref_id), None)
    if stored is None:
        raise PositionUnresolved("Không có hình này trong nguồn đã nhập.")
    chosen = request.reference.locator.model_dump() if request.reference.locator else None
    kind = "slide" if source["format"] == "pptx" else "page"
    allowed = ([stored["locator"]] if stored["locator"] else []) + stored["candidates"]
    if not _valid_locator(chosen, kind, meta["page_count"]) or (allowed and not any(
            chosen["kind"] == a["kind"] and chosen["index"] == a["index"] for a in allowed)):
        raise PositionUnresolved("Vị trí được chọn không hợp lệ hoặc không nằm trong các vị trí tìm thấy của hình này.")
    if source["render_snapshot"] and source["format"] == "docx":
        chosen["snapshot_sha256"] = source["render_snapshot"]["sha256"]  # the page number belongs to this render
    crop = stored["crop"]
    linked = [loc.model_dump() for loc in request.reference.condition_locators]
    if any(not _valid_locator(loc, kind, meta["page_count"]) for loc in linked):
        raise PositionUnresolved("Vị trí điều kiện được liên kết không hợp lệ.")
    resolved = bool(crop) and (request.conditions_confirmed or bool(linked))
    updated = {**stored, "locator": chosen, "candidates": [], "condition_locators": linked,
               "status": "resolved" if resolved else "needs_condition_review",
               "reason": None if resolved else ("Chưa có vùng cắt đáng tin để dùng trong cảnh." if not crop else "Hãy xác nhận điều kiện của hình đã nằm trong vùng cắt hoặc liên kết tới nơi chứa điều kiện.")}
    meta["response"]["references"] = [updated if ref["ref_id"] == stored["ref_id"] else ref for ref in meta["response"]["references"]]
    _write_meta(_folder(owner, source_id), meta)
    return updated
