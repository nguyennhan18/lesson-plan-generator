"""Import and resolve source documents (T10.1 #77).

Files live under the per-user config dir (next to the task store), one folder per owner and source. The owner is the
durable recovery owner, so a source is never readable from another profile: ownership is the owner's own folder, not the
id. The id belongs to the DOCUMENT (W8): the same file is the same `source_id` for every owner, and a unit or figure keeps
its id (derived from the file's own structure) across imports and owners. A folder named by the id this module minted
before W8 (bound to the owner) still opens and is reused when the same file comes again. Import never marks a position
`resolved`; `resolve` does, only after the identity, the position and the conditions have been confirmed by a person.
"""
import hashlib
import io
import json
import os
import threading
import uuid
from collections import defaultdict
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


class SourceOutdated(Exception):
    """A source stored by an older extraction that could not be extracted again from its stored original: its old text is never served."""


def _owner_key(owner):
    return hashlib.sha256(owner.encode()).hexdigest()[:32]


def _root(owner):
    return Path(config_dir()) / "self_study_sources" / _owner_key(owner)


def document_source_id(digest):
    """The id of a file: its SHA-256 and nothing else, so every owner who imports the same bytes names it the same."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"lessonai-source:{digest}"))


def legacy_source_id(owner, digest):
    """The id minted before W8 (bound to the owner). Only read: a folder with this name still opens and is reused."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"lessonai-source:{_owner_key(owner)}:{digest}"))


def _folder(owner, source_id):
    uuid.UUID(source_id)  # a path component never comes from free text
    return _root(owner) / source_id


def _meta(owner, source_id):
    try:
        return json.loads((_folder(owner, source_id) / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise SourceNotFound() from None


def stored_response(owner, source_id):
    """The import response as stored for this owner (what the person resolved included); SourceNotFound for another owner's or an unknown source."""
    return _meta(owner, source_id)["response"]


def _document_id_or_none(value):
    """`value` when it is a version 5 UUID (what every version of this module mints for a source), else None."""
    try:
        return value if isinstance(value, str) and uuid.UUID(value).version == 5 else None
    except ValueError:
        return None


def stored_source(owner, source_id, digest=None):
    """(source_id, response, fact_aliases) of a source of THIS owner, or SourceNotFound. The claimed `source_id` is looked up in the owner's own folder.
    A claim of a backup made under another owner names an id that owner's folder does not have; then, and only then, the id the same file has
    for this owner (document id, or the old owner-bound id) is tried, and only if it holds a file of the very digest the claim names."""
    claimed = _document_id_or_none(source_id)
    candidates = [source_id] if isinstance(source_id, str) else []
    if claimed and isinstance(digest, str):
        candidates += [document_source_id(digest), legacy_source_id(owner, digest)]
    for candidate in dict.fromkeys(candidates):
        try:
            meta = _meta(owner, candidate)
        except (SourceNotFound, ValueError):
            continue
        if candidate != source_id and meta["response"]["source"]["content_sha256"] != digest:
            continue
        if meta.get("extraction_version", 0) < EXTRACTION_VERSION:
            meta = _brought_up_to_date(owner, candidate)
        return candidate, meta["response"], meta.get("fact_aliases", {})
    raise SourceNotFound()


def _brought_up_to_date(owner, source_id):
    """The meta of a source an older extraction stored, extracted again by `_reextract` from the original file this folder keeps (S5.1a):
    what a re-import of the same file does, without the person. Under the source's lock, so a check and an import never extract at once.
    SourceOutdated when the original is gone or not the file the source names, or the extraction fails: then nothing stored changes."""
    with _lock_for(owner, source_id):
        meta = _meta(owner, source_id)
        if meta.get("extraction_version", 0) >= EXTRACTION_VERSION:  # another request brought it up to date while this one waited
            return meta
        source = meta["response"]["source"]
        content = _asset_bytes(_folder(owner, source_id), source["original_asset_id"])
        if content is None or hashlib.sha256(content).hexdigest() != source["content_sha256"]:
            raise SourceOutdated("Không còn tệp gốc đúng của nguồn này trên máy chủ.")
        _reextract(owner, source_id, meta, content)
        meta = _meta(owner, source_id)
        if meta.get("extraction_version", 0) < EXTRACTION_VERSION:  # `_reextract` kept the stored source as it was
            raise SourceOutdated("Không trích xuất lại được nguồn từ tệp gốc đã lưu.")
        return meta


def _write_meta(folder, meta):
    """Replace meta.json whole. The temporary name is this write's own, and the bytes reach the disk before the replace."""
    temporary = folder / f"meta.json.{uuid.uuid4().hex}.tmp"
    try:
        with open(temporary, "w", encoding="utf-8") as stream:
            stream.write(json.dumps(meta, ensure_ascii=False))
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, folder / "meta.json")
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


class _Assets:
    """Append-only store of one source. `created` lets a failed extraction remove exactly what it wrote and nothing else."""

    def __init__(self, folder, index=None):
        self.folder, self.index, self.created = folder / "assets", dict(index or {}), []
        self.folder.mkdir(parents=True, exist_ok=True)

    def add(self, data, media_type):
        asset_id = uuid.uuid4().hex
        (self.folder / asset_id).write_bytes(data)
        self.created.append(asset_id)
        self.index[asset_id] = {"media_type": media_type, "sha256": hashlib.sha256(data).hexdigest()}
        return asset_id

    def discard(self):
        for asset_id in self.created:
            (self.folder / asset_id).unlink(missing_ok=True)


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


# Bump when extraction changes what a source yields (the same file then gets extracted again, see `_reextract`).
# 2 (W10): DOCX/PPTX runs keep their superscript and subscript (`x$^{2}$`), a PDF page whose text layer flattened them is unclear.
# 3 (S5.1b): Word styles (rStyle, pStyle with basedOn, docDefaults) raise and lower text too; `w:position` or a table style that shifts text makes it
# unclear; the text around a figure is its whole DOCX paragraph or slide text as read (None when not clear) and None for a PDF page.
EXTRACTION_VERSION = 3
_LOCKS, _LOCKS_GUARD = defaultdict(threading.Lock), threading.Lock()


def _lock_for(owner, source_id):
    """One lock per (owner, source): two owners who import the same file share an id but never wait for each other. A lock is only ever
    asked for a source that exists for this owner or is being imported by them (never for an unknown, foreign or malformed id). Not released (backlog)."""
    with _LOCKS_GUARD:
        return _LOCKS[(_owner_key(owner), source_id)]


def _unit_addresses(fmt, units):
    """Where each unit sits in its file, as a string that depends on the file alone: DOCX the child of the body (given by the parser),
    PDF the page, PPTX the slide, the kind and the order among that kind on the slide. Removes the parser's `address` from the units."""
    counted, addresses = {}, []
    for unit in units:
        given = unit.pop("address", None)
        if given:
            addresses.append(given)
            continue
        page = unit["locator"]["index"]
        key = (page, unit["kind"])
        order = counted[key] = counted.get(key, -1) + 1
        if fmt == "pdf_text":
            addresses.append(f"page:{page}" if order == 0 else f"page:{page}:{order}")
        else:
            addresses.append(f"slide:{page}:{unit['kind']}:{order}")
    return addresses


def _figure_addresses(fmt, figures):
    """DOCX: the order among all pictures (a page is only known after a render, which may be missing). PPTX and PDF: the slide or page, then the order on it."""
    counted, addresses = {}, []
    for number, figure in enumerate(figures):
        if fmt == "docx":
            addresses.append(f"figure:{number}")
            continue
        page = figure["page_index"]
        order = counted[page] = counted.get(page, -1) + 1
        addresses.append(f"{'slide' if fmt == 'pptx' else 'page'}:{page}:figure:{order}")
    return addresses


def _build(source_id, digest, fmt, display_name, content, assets, original_id=None, old_units=None, old_refs=None):
    """(response, page_count, fingerprints) of one extraction of `content`. Assets are appended, never replaced."""
    warnings = []
    extracted, pdf, pdf_sha = _extract(content, fmt, warnings)
    original_id = original_id or assets.add(content, MEDIA[fmt])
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
    references, fingerprints = [], {}
    root = uuid.UUID(source_id)
    for figure, address in zip(extracted["figures"], _figure_addresses(fmt, extracted["figures"])):
        data = figure["image"] or figure["crop_png"]
        crop = None
        if data and figure["box"]:
            crop = {"asset_id": assets.add(data, _image_media(data)), **figure["box"]}
        ref_id = str(uuid.uuid5(root, address))
        fingerprints[ref_id] = {"image_sha256": hashlib.sha256(figure["image"]).hexdigest() if figure["image"] else None}
        references.append({
            "ref_id": ref_id, "source_id": source_id, "original_sha256": digest, "figure_kind": figure["figure_kind"],
            "locator": figure["locator"], "candidates": [_candidate(digest, c, pages) for c in figure["candidates"]], "crop": crop, "page_asset_id": pages.get(figure["page_index"]),
            "condition_locators": [], "status": figure["status"], "reason": figure["reason"], "nearby_text": figure["nearby_text"],
        })
    units = [{**unit, "unit_id": str(uuid.uuid5(root, address))} for unit, address in zip(extracted["units"], _unit_addresses(fmt, extracted["units"]))]
    response = {"source": {"source_id": source_id, "content_sha256": digest, "format": fmt, "display_name": display_name,
                           "original_asset_id": original_id, "render_snapshot": snapshot},
                "references": references, "units": units, "warnings": warnings + extracted["warnings"]}
    return response, extracted["page_count"], fingerprints


def _looks_like(fmt, content):
    """A cheap look at the first bytes, before any lock exists: Office files are zip archives, a PDF says so near its start."""
    return b"%PDF" in content[:1024] if fmt == "pdf_text" else content[:4] == b"PK\x03\x04"


def _import_id(owner, digest):
    """The document id, unless this owner already holds this file under the old owner-bound id: then that folder is the source."""
    document_id = document_source_id(digest)
    if not (_folder(owner, document_id) / "meta.json").exists():
        legacy = legacy_source_id(owner, digest)
        if (_folder(owner, legacy) / "meta.json").exists():
            return legacy
    return document_id


def import_source(owner, filename, content):
    extension = os.path.splitext(filename or "")[1].lower()
    if extension not in FORMATS:
        raise UnsupportedSource("Chỉ nhập được DOCX, PPTX hoặc PDF có lớp văn bản.")
    fmt, digest = FORMATS[extension], hashlib.sha256(content).hexdigest()
    if not _looks_like(fmt, content):
        raise source_extract.SourceUnreadable(f"Không đọc được tệp {extension[1:].upper()}.")
    source_id = _import_id(owner, digest)
    folder = _folder(owner, source_id)
    with _lock_for(owner, source_id):  # two imports of one file never extract or write at once
        if (folder / "meta.json").exists():  # same file again: the same source, with whatever the person already resolved
            meta = _meta(owner, source_id)
            if meta.get("extraction_version", 0) >= EXTRACTION_VERSION:
                return meta["response"]
            return _reextract(owner, source_id, meta, content)
        folder.mkdir(parents=True, exist_ok=True)
        assets = _Assets(folder)
        response, page_count, fingerprints = _build(source_id, digest, fmt, os.path.basename(filename), content, assets)
        _write_meta(folder, {"response": response, "assets": assets.index, "page_count": page_count, "fingerprints": fingerprints, "extraction_version": EXTRACTION_VERSION})
        return response


# ---------------------------------------------------------------- extracting a stored source again (#95)

REEXTRACT_NOTE = "Nguồn được trích xuất lại bằng bản mới nên xác nhận cũ của hình này không được giữ; hãy đối chiếu lại."
SAME_REGION_IOU = 0.9      # necessary, never sufficient
SAME_PICTURE_BITS = 20     # of 256: how far a re-cut region may differ from the one the person confirmed


def _iou(a, b):
    left, top = max(a["x"], b["x"]), max(a["y"], b["y"])
    right, bottom = min(a["x"] + a["width"], b["x"] + b["width"]), min(a["y"] + a["height"], b["y"] + b["height"])
    inter = max(0.0, right - left) * max(0.0, bottom - top)
    union = a["width"] * a["height"] + b["width"] * b["height"] - inter
    return inter / union if union > 0 else 0.0


def _ahash(data):
    try:
        image = Image.open(io.BytesIO(data)).convert("L").resize((16, 16))
    except Exception:
        return None
    pixels = list(image.tobytes())
    mean = sum(pixels) / len(pixels)
    return [value > mean for value in pixels]


def _same_picture(old_bytes, new_bytes):
    old, new = _ahash(old_bytes), _ahash(new_bytes)
    return old is not None and new is not None and sum(x != y for x, y in zip(old, new)) <= SAME_PICTURE_BITS


def _asset_bytes(folder, asset_id):
    try:
        return (folder / "assets" / asset_id).read_bytes()
    except OSError:
        return None


def _box(crop):
    return {key: crop[key] for key in ("x", "y", "width", "height")}


def _keeps_resolved(folder, old, new, old_fingerprint, new_fingerprint, source_format, page_count, snapshot_asset_id, assets):
    """The refreshed fields when the figure, its place, its region and its conditions are all still the same; None otherwise.
    Anything unclear returns None and the person looks again. This never makes a figure `resolved` the person did not confirm."""
    if old["status"] != "resolved" or not old["locator"] or not old["crop"]:
        return None
    if old_fingerprint.get("image_sha256") and old_fingerprint["image_sha256"] != new_fingerprint.get("image_sha256"):
        return None  # the picture is not the one that was confirmed
    kind = "slide" if source_format == "pptx" else "page"
    if any(not _valid_locator(loc, kind, page_count) for loc in old["condition_locators"]):
        return None  # the place the conditions were linked to is gone
    old_crop = _asset_bytes(folder, old["crop"]["asset_id"])
    if old_crop is None:
        return None
    if new["locator"] and new["crop"]:
        if (new["locator"]["kind"], new["locator"]["index"]) != (old["locator"]["kind"], old["locator"]["index"]):
            return None
        if _iou(_box(old["crop"]), _box(new["crop"])) < SAME_REGION_IOU or not _same_picture(old_crop, _asset_bytes(folder, new["crop"]["asset_id"]) or b""):
            return None
        return {"locator": new["locator"], "crop": new["crop"], "page_asset_id": new["page_asset_id"], "candidate_id": None}
    matches = [c for c in new["candidates"] if c.get("box") and c["index"] == old["locator"]["index"] and _iou(_box(old["crop"]), c["box"]) >= SAME_REGION_IOU]
    if len(matches) != 1 or not snapshot_asset_id:
        return None  # no such place, or several: not sure which one it was
    chosen = matches[0]
    try:
        crop = _cut_region(folder, snapshot_asset_id, chosen, assets)
    except PositionUnresolved:
        return None
    if not _same_picture(old_crop, _asset_bytes(folder, crop["asset_id"]) or b""):
        return None
    return {"locator": {"kind": "page", "index": chosen["index"], "snapshot_sha256": chosen["snapshot_sha256"]}, "crop": crop,
            "page_asset_id": chosen.get("page_asset_id"), "candidate_id": chosen["candidate_id"]}


def _link_fact_ids(aliases, old_units, new_units):
    """`fact_aliases` (old id -> id now): what a lesson saved before this extraction names still leads to the same unit. Units are paired only when the
    two lists line up (same count, kind and place); otherwise nothing is linked and an old id is found again only by an exact match of its content.
    An alias made earlier is moved on to the newest id; an id that is live again is never an alias."""
    linked = dict(aliases)
    if len(old_units) == len(new_units) and all(o["kind"] == n["kind"] and o["locator"] == n["locator"] for o, n in zip(old_units, new_units)):
        moved = {o["unit_id"]: n["unit_id"] for o, n in zip(old_units, new_units) if o["unit_id"] != n["unit_id"]}
        linked = {old: moved.get(new, new) for old, new in linked.items()}
        linked.update(moved)
    for unit in new_units:
        linked.pop(unit["unit_id"], None)
    return linked


def _reextract(owner, source_id, meta, content):
    """Extract a stored source again with the current code. All or nothing: any failure returns the stored source unchanged with a notice.
    Old assets (render snapshot, crops, pages) stay where they are: a Bài học that copied their ids keeps opening them."""
    folder = _folder(owner, source_id)
    old = meta["response"]
    assets = _Assets(folder, meta["assets"])
    try:
        source = old["source"]
        response, page_count, fingerprints = _build(source_id, source["content_sha256"], source["format"], source["display_name"], content, assets, original_id=source["original_asset_id"])
        snapshot = response["source"]["render_snapshot"]
        if source["render_snapshot"] and not snapshot:
            raise RenderUnavailable("không dựng lại được bản hiển thị trang")
        old_refs, new_refs = old["references"], response["references"]
        aligned = len(old_refs) == len(new_refs) and all(o["figure_kind"] == n["figure_kind"] and o["nearby_text"] == n["nearby_text"] for o, n in zip(old_refs, new_refs))
        claims, kept, refs, kept_fingerprints = {}, 0, [], {}
        taken = {ref["ref_id"] for ref in old_refs}
        for at, new in enumerate(new_refs):
            if not aligned:  # the two lists do not line up with each other: nothing is trusted, so no new figure takes the id of an old one
                if new["ref_id"] in taken:
                    renamed = str(uuid.uuid4())
                    fingerprints[renamed] = fingerprints.pop(new["ref_id"])
                    new = {**new, "ref_id": renamed}
                refs.append(new)
                kept_fingerprints[new["ref_id"]] = fingerprints[new["ref_id"]]
                continue
            previous = old_refs[at]
            new_fingerprint = fingerprints[new["ref_id"]]
            kept_fingerprints[previous["ref_id"]] = new_fingerprint
            new = {**new, "ref_id": previous["ref_id"]}
            outcome = _keeps_resolved(folder, previous, new, meta.get("fingerprints", {}).get(previous["ref_id"], {}), new_fingerprint, source["format"], page_count,
                                      snapshot["asset_id"] if snapshot else None, assets)
            if outcome:
                new = {**new, "locator": outcome["locator"], "crop": outcome["crop"], "page_asset_id": outcome["page_asset_id"],
                       "candidates": new["candidates"] if outcome["candidate_id"] else [], "condition_locators": previous["condition_locators"], "status": "resolved", "reason": None}
                if outcome["candidate_id"]:
                    claims[outcome["candidate_id"]] = new["ref_id"]
                kept += 1
            elif previous["status"] == "resolved":
                new = {**new, "reason": f'{REEXTRACT_NOTE} {new["reason"] or ""}'.strip()}
            refs.append(new)
        response["references"] = refs
        aliases = _link_fact_ids(meta.get("fact_aliases", {}), old["units"], response["units"])
        review = sum(1 for ref in old_refs if ref["status"] == "resolved") - kept
        response["warnings"] = [*response["warnings"], f"source_reextracted: Nguồn được trích xuất lại (bản {meta.get('extraction_version', 0)} → {EXTRACTION_VERSION}): "
                                f"{kept} hình đã đối chiếu được giữ nguyên, {review} hình cần đối chiếu lại. Bài học đã tạo không bị đổi."]
        previous_runs = [*meta.get("previous_extractions", []), {"version": meta.get("extraction_version", 0), "render_snapshot": source["render_snapshot"]}]
        _write_meta(folder, {"response": response, "assets": assets.index, "page_count": page_count, "claims": claims, "fingerprints": kept_fingerprints,
                             "extraction_version": EXTRACTION_VERSION, "previous_extractions": previous_runs, "fact_aliases": aliases})
        return response
    except Exception as error:  # zero-fallback: the stored source stays exactly as it was
        assets.discard()
        return {**old, "warnings": [*old["warnings"], f"source_reextract_failed: Không trích xuất lại được nguồn ({str(error) or error.__class__.__name__}); đang dùng bản trích xuất cũ."]}


def read_asset(owner, source_id, asset_id):
    meta = _meta(owner, source_id)
    entry = meta["assets"].get(asset_id)
    if not entry or not asset_id.isalnum():
        raise SourceNotFound()
    try:
        return (_folder(owner, source_id) / "assets" / asset_id).read_bytes(), entry["media_type"]
    except FileNotFoundError:
        raise SourceNotFound() from None  # listed but gone from disk: not found. Any other read error stays a server fault, never hidden


def _valid_locator(locator, kind, page_count):
    return bool(locator) and locator["kind"] == kind and 1 <= locator["index"] and (page_count is None or locator["index"] <= page_count)


def _cut_region(folder, snapshot_asset_id, candidate, assets):
    """The crop of a candidate, cut by the server from the stored render of this very file. Nothing the client sent is used."""
    try:
        import pypdfium2 as pdfium
        pdf = (folder / "assets" / snapshot_asset_id).read_bytes()
        page = pdfium.PdfDocument(pdf)[candidate["index"] - 1].render(scale=PAGE_SCALE).to_pil()
        box = candidate["box"]
        left, top = round(box["x"] * page.width), round(box["y"] * page.height)
        region = page.crop((left, top, max(left + 1, round((box["x"] + box["width"]) * page.width)), max(top + 1, round((box["y"] + box["height"]) * page.height))))
        stream = io.BytesIO()
        region.save(stream, "PNG")
    except Exception as error:  # zero-fallback: no page, no crop
        raise PositionUnresolved("Không cắt được vùng từ bản hiển thị đã lưu của tài liệu này.") from error
    return {"asset_id": assets.add(stream.getvalue(), "image/png"), **candidate["box"]}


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
    assets = _Assets(_folder(owner, source_id), meta["assets"])
    crop = _cut_region(_folder(owner, source_id), snapshot["asset_id"], candidate, assets)
    meta["assets"] = assets.index
    for taken in [key for key, ref_id in claims.items() if ref_id == stored["ref_id"]]:
        del claims[taken]
    claims[candidate_id] = stored["ref_id"]
    return {"kind": "page", "index": candidate["index"], "snapshot_sha256": snapshot["sha256"]}, crop, candidate.get("page_asset_id")


def resolve(owner, source_id, request):
    """Validate the person's choice; `resolved` only with a known identity, a valid position and conditions confirmed or linked.
    Read, change and write meta.json under the source's lock: two answers at once never overwrite each other."""
    uuid.UUID(source_id)
    _meta(owner, source_id)  # the source must exist for THIS owner before any lock does: an unknown, foreign or malformed id never makes one
    with _lock_for(owner, source_id):
        return _resolve_locked(owner, source_id, request)


def _resolve_locked(owner, source_id, request):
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
