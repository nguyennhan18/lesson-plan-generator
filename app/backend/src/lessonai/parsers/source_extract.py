"""Text, tables and figures of a source document, with where each figure sits (T10.1 #77).

Never picks a page, region or condition by guessing: a figure whose place is ambiguous, unmatched or untestable is
returned as `needs_location_review` with its candidates, and one whose conditions may lie outside the crop is
`needs_condition_review`. Nothing leaves this module as `resolved`; a person confirms position (services/self_study/sources).
Text comes from the existing DOCX/PPTX parsers (OMML -> LaTeX included). No LLM, no OCR.
"""
import ctypes
import hashlib
import io
import unicodedata

import docx
import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_raw
from docx.oxml.ns import qn as docx_qn
from docx.text.paragraph import Paragraph
from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.oxml.ns import qn

from lessonai.parsers.docx_parser import _get_docx_paragraph_text, _iter_block_items, _table_to_rows, document_styles
from lessonai.parsers.office_math import docx_shifted_text
from lessonai.parsers.pptx_parser import parse_pptx

VECTOR_MIN_SHAPES = 3  # a top-level group needs this many drawn shapes to be offered as a vector figure
PAD_PT = 3
RENDER_SCALE = 3
CONDITION_NOTE = "Điều kiện của hình có thể nằm ngoài vùng cắt; hãy mở slide/trang gốc để đối chiếu rồi xác nhận."


class SourceUnreadable(ValueError):
    code = "source_unreadable"


class NoTextLayer(ValueError):
    code = "source_no_text_layer"


def _sha256(data):
    return hashlib.sha256(data).hexdigest()


def _unit_status(text=None, rows=None):
    """clear | unclear for a paragraph (formula text included) or a table. Unclear never gets silently repaired."""
    pieces = [text] if text is not None else [cell for row in rows for cell in row]
    if any(unicodedata.category(char) == "Co" or char == "�" for piece in pieces for char in piece):
        return "unclear", "Có ký tự công thức không đọc được chắc chắn (ký hiệu cũ của font Symbol); hãy đối chiếu với nguồn."
    if rows is not None and any(not cell.strip() for row in rows for cell in row):
        return "unclear", "Bảng có ô trống hoặc ô bị gộp; hãy đối chiếu với nguồn."
    return "clear", None


EMBEDDED_NOTE = "Có công thức hoặc đối tượng nhúng (ví dụ MathType) mà văn bản không đọc được; hãy đối chiếu với nguồn."
SHIFT_NOTE = ("Có chữ được nâng lên hoặc hạ xuống bằng vị trí chữ hoặc kiểu bảng (có thể là số mũ, chỉ số dưới) mà văn bản không giữ được; "
              "hãy đối chiếu với nguồn.")


def _embedded_objects(element):
    """Equations Word stores as OLE objects or VML pictures carry no text: they must not make a unit look clear."""
    return sum(1 for _ in element.iter(docx_qn("w:object"), docx_qn("w:pict")))


def _unit(kind, locator, text=None, rows=None, embedded=0, note=EMBEDDED_NOTE, address=None):
    """`address` is where the unit sits in the file's own structure when the format has no page or slide to say it (DOCX: the child of the body).
    It is not part of the import response: `sources` turns it into the unit's identity and drops it."""
    status, reason = _unit_status(text, rows)
    if embedded and status == "clear":
        status, reason = "unclear", note
    unit = {"kind": kind, "text": text if text is not None else "\n".join(" | ".join(row) for row in rows), "rows": rows, "locator": locator,
            "status": status, "reason": reason}
    if address is not None:
        unit["address"] = address
    return unit


# ---------------------------------------------------------------- PPTX

def _shape_box(shape, parents):
    """Box in slide EMU: own box mapped through every enclosing group's off/ext/chOff/chExt. None when a rotation or flip makes it unknowable."""
    if getattr(shape, "rotation", 0):
        return None
    left, top = shape.left, shape.top
    right, bottom = left + shape.width, top + shape.height
    for node in reversed(parents):
        transform = node._element.grpSpPr.find(qn("a:xfrm"))
        if transform is None or int(transform.get("rot", 0)) % 21600000 or any(transform.get(flag) in {"true", "1"} for flag in ("flipH", "flipV")):
            return None
        offset, extent, child_offset, child_extent = (transform.find(qn(f"a:{tag}")) for tag in ("off", "ext", "chOff", "chExt"))
        if any(item is None for item in (offset, extent, child_offset, child_extent)):
            return None
        cx, cy = int(child_extent.get("cx")), int(child_extent.get("cy"))
        if min(cx, cy) <= 0:
            return None
        sx, sy = int(extent.get("cx")) / cx, int(extent.get("cy")) / cy
        x, y = int(offset.get("x")), int(offset.get("y"))
        child_x, child_y = int(child_offset.get("x")), int(child_offset.get("y"))
        left, right = (x + (v - child_x) * sx for v in (left, right))
        top, bottom = (y + (v - child_y) * sy for v in (top, bottom))
    return left, top, right, bottom


def _drawn_shapes(group):
    count = 0
    for child in group.shapes:
        if child.shape_type == MSO_SHAPE_TYPE.GROUP:
            count += _drawn_shapes(child)
        elif child.shape_type in (MSO_SHAPE_TYPE.FREEFORM, MSO_SHAPE_TYPE.AUTO_SHAPE, MSO_SHAPE_TYPE.LINE):
            count += 1
    return count


def _labels(group):
    words = set()
    for child in group.shapes:
        if child.shape_type == MSO_SHAPE_TYPE.GROUP:
            words |= _labels(child)
        elif getattr(child, "has_text_frame", False):
            words |= set(child.text_frame.text.split())
    return words


def _walk(shapes, parents):
    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
            yield "raster", shape, parents
        elif shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            if not parents and _drawn_shapes(shape) >= VECTOR_MIN_SHAPES:
                yield "vector_group", shape, parents
            yield from _walk(shape.shapes, [*parents, shape])


def _normalized(box, slide_width, slide_height):
    left, top, right, bottom = box
    x, y = max(0.0, left / slide_width), max(0.0, top / slide_height)
    return {"x": x, "y": y, "width": min(1.0, right / slide_width) - x, "height": min(1.0, bottom / slide_height) - y}


def extract_pptx(content, pdf_bytes=None):
    """units + figures of a PPTX. `pdf_bytes` (the LibreOffice render) is needed only to cut vector figures and cross-check their labels."""
    try:
        parsed = parse_pptx(content)
        presentation = Presentation(io.BytesIO(content))
    except Exception as error:
        raise SourceUnreadable("Không đọc được tệp PPTX.") from error
    units = []
    for slide in parsed["slides"]:
        locator = {"kind": "slide", "index": slide["slide_index"]}
        units += [_unit("paragraph", locator, text=text) for text in ([slide["title"]] if slide["title"] else []) + slide["paragraphs"]]
        units += [_unit("table", locator, rows=rows) for rows in slide["tables"]]
    figures, warnings = [], []
    width, height = presentation.slide_width, presentation.slide_height
    pdf = pdfium.PdfDocument(pdf_bytes) if pdf_bytes else None
    for index, slide in enumerate(presentation.slides, start=1):
        paragraphs = [unit for unit in units if unit["locator"]["index"] == index and unit["kind"] == "paragraph"]
        slide_text = " ".join(unit["text"] for unit in paragraphs)
        has_text = bool(slide_text) or any(unit["locator"]["index"] == index for unit in units)
        # The text around a figure is the slide's paragraphs whole: a cut could split a `$...$` span or drop a condition (S5.1b). None when any
        # of them is not clear, as for a DOCX paragraph: what the reader could not read never becomes part of the figure's fact.
        nearby = None if any(unit["status"] != "clear" for unit in paragraphs) else slide_text or None
        for kind, shape, parents in _walk(slide.shapes, []):
            box = _shape_box(shape, parents)
            figure = {"figure_kind": kind, "locator": {"kind": "slide", "index": index}, "candidates": [], "box": None, "image": None,
                      "crop_png": None, "page_index": index, "nearby_text": nearby}
            if box is None:
                figure.update(status="needs_location_review", reason="Hình bị xoay hoặc lật nên không xác định được vùng chính xác.")
                figures.append(figure)
                continue
            figure["box"] = _normalized(box, width, height)
            figure["status"], figure["reason"] = "needs_condition_review", (CONDITION_NOTE if has_text else None)
            if kind == "raster":
                figure["image"] = shape.image.blob
            elif pdf is None:
                figure.update(status="needs_location_review", reason="Chưa dựng được bản hiển thị slide nên chưa cắt và đối chiếu được hình vector.")
            else:
                _cut_vector(figure, pdf[index - 1], shape, box, width, height)
            figures.append(figure)
    return {"units": units, "figures": figures, "warnings": warnings, "page_count": len(presentation.slides)}


def _cut_vector(figure, page, shape, box, slide_width, slide_height):
    """Crop the vector group from the render and check the group's own labels really appear inside the cut."""
    page_width, page_height = page.get_size()
    left, top, right, bottom = box
    x0, x1 = (v * page_width / slide_width for v in (left, right))
    y0, y1 = (v * page_height / slide_height for v in (top, bottom))
    x0, y0, x1, y1 = max(0, x0 - PAD_PT), max(0, y0 - PAD_PT), min(page_width, x1 + PAD_PT), min(page_height, y1 + PAD_PT)
    expected = _labels(shape)
    if expected:
        recovered = set(page.get_textpage().get_text_bounded(x0, page_height - y1, x1, page_height - y0).split())
        if not expected <= recovered:
            figure.update(status="needs_location_review", reason="Nhãn trong hình không khớp vùng cắt từ bản hiển thị nên chưa tin vùng này.")
            return
    else:
        figure["reason"] = "Hình không có chữ nên chưa đối chiếu được nhãn trong vùng cắt. " + CONDITION_NOTE
    image = page.render(scale=RENDER_SCALE).to_pil()
    crop = image.crop((int(x0 * RENDER_SCALE), int(y0 * RENDER_SCALE), int(x1 * RENDER_SCALE) + 1, int(y1 * RENDER_SCALE) + 1))
    stream = io.BytesIO()
    crop.save(stream, "PNG")
    figure["crop_png"] = stream.getvalue()


# ---------------------------------------------------------------- DOCX

def _nearby_text(document, paragraph, styles):
    """The text of the paragraph a picture sits in, read exactly as its unit is (formulas and scripts included) and whole (S5.1b). None when that
    text is not clear (it would carry what the reader could not read into the figure's fact) or the paragraph holds an embedded object."""
    text = _get_docx_paragraph_text(Paragraph(paragraph, document._body))
    tables = [table for table in paragraph.iterancestors(docx_qn("w:tbl")) if styles.table_shifted(table)]
    if not text or _embedded_objects(paragraph) or docx_shifted_text(paragraph, styles) or tables or _unit_status(text)[0] != "clear":
        return None
    return text


def _notes(embedded, shifted):
    """Why a DOCX paragraph or table is not clear: embedded objects carry no text, shifted text lost its place (S5.1b)."""
    return [note for found, note in ((embedded, EMBEDDED_NOTE), (shifted, SHIFT_NOTE)) if found]


def _fingerprint(image):
    rgb = image.convert("RGB")
    return rgb.size, _sha256(rgb.tobytes())


def extract_docx(content, pdf_bytes=None, pdf_sha256=None):
    """units + figures of a DOCX. A page is assigned only when the rendered PDF holds exactly one match for the picture."""
    try:
        document = docx.Document(io.BytesIO(content))
    except Exception as error:
        raise SourceUnreadable("Không đọc được tệp DOCX.") from error
    units = []
    styles = document_styles(document.part)
    body_index = {child: number for number, child in enumerate(document.element.body.iterchildren())}
    for item in _iter_block_items(document):
        if hasattr(item, "rows"):
            rows = _table_to_rows(item)
            if rows:
                shifted = styles.table_shifted(item._tbl) or any(docx_shifted_text(p, styles) for p in item._tbl.iter(docx_qn("w:p")))
                notes = _notes(_embedded_objects(item._tbl), shifted)
                units.append(_unit("table", None, rows=rows, embedded=len(notes), note=" ".join(notes), address=f"body:{body_index[item._tbl]}"))
        else:
            text = _get_docx_paragraph_text(item)
            embedded = _embedded_objects(item._p)
            if text or embedded:
                notes = _notes(embedded, docx_shifted_text(item._p, styles))
                units.append(_unit("paragraph", None, text=text, embedded=len(notes), note=" ".join(notes), address=f"body:{body_index[item._p]}"))
    pictures = []
    for paragraph in document.element.body.iter(docx_qn("w:p")):
        relations = [blip.get(docx_qn("r:embed")) for blip in paragraph.iter(docx_qn("a:blip"))]
        relations = [relation for relation in relations if relation in document.part.related_parts]
        if not relations:
            continue
        nearby = _nearby_text(document, paragraph, styles)
        layout = "anchor" if any(True for _ in paragraph.iter(docx_qn("wp:anchor"))) else "inline"
        pictures += [{"blob": document.part.related_parts[relation].blob, "nearby_text": nearby, "layout": layout} for relation in relations]
    matches = {}
    if pdf_bytes:
        rendered = pdfium.PdfDocument(pdf_bytes)
        for number, page in enumerate(rendered, start=1):
            width, height = page.get_size()
            for obj in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE]):
                left, bottom, right, top = obj.get_bounds()
                box = {"x": left / width, "y": 1 - top / height, "width": (right - left) / width, "height": (top - bottom) / height}
                matches.setdefault(_fingerprint(obj.get_bitmap().to_pil()), []).append((number, box))
    prints = []
    for picture in pictures:
        try:
            prints.append(_fingerprint(Image.open(io.BytesIO(picture["blob"]))))
        except Exception:
            prints.append(None)
    figures = []
    for picture, fp in zip(pictures, prints):
        figure = {"figure_kind": "raster", "locator": None, "candidates": [], "box": None, "image": picture["blob"], "crop_png": None,
                  "page_index": None, "nearby_text": picture["nearby_text"], "layout": picture["layout"]}
        found = matches.get(fp, []) if fp else []
        if not pdf_bytes:
            figure.update(status="needs_location_review", reason="Chưa dựng được bản hiển thị nên chưa biết ảnh nằm ở trang nào.")
        elif not found:
            figure.update(status="needs_location_review", reason="Không tìm thấy ảnh này trong bản hiển thị (ảnh có thể đã được nén lại); hãy mở trang để chọn.")
        elif len(found) > 1 or prints.count(fp) > 1:
            figure["candidates"] = [{"kind": "page", "index": number, "snapshot_sha256": pdf_sha256, "box": box} for number, box in found]
            figure.update(status="needs_location_review", reason="Ảnh xuất hiện ở nhiều vị trí; hãy mở trang và chọn đúng vị trí.")
        else:
            number, box = found[0]
            figure.update(locator={"kind": "page", "index": number, "snapshot_sha256": pdf_sha256}, box=box, page_index=number,
                          status="needs_condition_review", reason=CONDITION_NOTE)
        figures.append(figure)
    page_count = len(pdfium.PdfDocument(pdf_bytes)) if pdf_bytes else None
    return {"units": units, "figures": figures, "warnings": [], "page_count": page_count}


# ---------------------------------------------------------------- PDF with a text layer

# A PDF page whose text line holds small pictures may have formulas the text layer lacks. Only pictures that sit INSIDE a text line
# and differ from each other count: a small picture on its own line, a large figure, or one icon repeated down the page
# (bullets, logos) is not taken for a formula. Measured on one real Math PDF plus controls (docs/architecture/self-study-source-corpus-evidence-2026-12-05.md).
SMALL_PICTURE_AREA = 0.01      # of the page
SAME_LINE_OVERLAP = 0.5        # of the shorter of picture and line height that they share (a tall fraction still sits on its line)
SAME_LINE_GAP = 0.02           # of the page width between picture and text
DECORATION_REPEATS = 3         # the same pixels this many times on a page: an icon, not a formula
PDF_FORMULA_NOTE = "Trang có ảnh nhỏ nằm trong dòng chữ (có thể là công thức dạng ảnh) mà lớp văn bản không chứa; hãy đối chiếu với trang gốc."


def _inline_picture_count(page, textpage, width, height):
    lines = [textpage.get_rect(index) for index in range(textpage.count_rects())]
    seen = {}
    for obj in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE]):
        left, bottom, right, top = obj.get_bounds()
        tall = top - bottom
        if tall <= 0 or (right - left) * tall / (width * height) >= SMALL_PICTURE_AREA:
            continue
        if not any(min(top, line_top) - max(bottom, line_bottom) >= SAME_LINE_OVERLAP * min(tall, line_top - line_bottom) and max(line_left - right, left - line_right, 0) <= SAME_LINE_GAP * width
                   for line_left, line_bottom, line_right, line_top in lines):
            continue
        key = _fingerprint(obj.get_bitmap().to_pil())
        seen[key] = seen.get(key, 0) + 1
    return sum(1 for count in seen.values() if count < DECORATION_REPEATS)


# A PDF writer draws an exponent or an index as a smaller glyph raised or lowered on its line; the text layer keeps only the characters
# ("x2"), so such a page must not read as clear. Two neighbouring characters (blanks and pdfium's inserted breaks aside) mark a flattened
# script when, measured along the first one's own text direction, the second continues the line forward, sits off its baseline and is
# drawn smaller. Size and direction come from each character's matrix, so `1 Tf` with the size in `Tm` (as Word and TeX write it) and
# upright or rotated text are measured the same way. Measured on synthetic content streams and on LibreOffice's export of Word
# superscript/subscript (an index there is lowered by ~0.09 em only).
SCRIPT_SMALLER = 0.85       # the smaller glyph is at most this share of the other's size
SCRIPT_SHIFT = (0.05, 0.8)  # its baseline is off by this share of the larger size: less is the same baseline, more is another line
SCRIPT_REACH = 1.5          # of the larger size: how far forward the next glyph may start and still continue the same run of text
PDF_SCRIPT_NOTE = ("Trang có chữ nhỏ nâng lên hoặc hạ xuống trong dòng (số mũ, chỉ số dưới hoặc công thức) mà lớp văn bản đã làm phẳng thành chữ thường; "
                   "hãy đối chiếu với trang gốc.")


def _glyphs(textpage):
    """(origin, size, along, across) of each non-blank character in reading order: `along` and `across` are the unit vectors of its text line."""
    glyphs = []
    for index in range(textpage.count_chars()):
        if chr(pdfium_raw.FPDFText_GetUnicode(textpage.raw, index)).isspace():
            continue
        matrix, x, y = pdfium_raw.FS_MATRIX(), ctypes.c_double(), ctypes.c_double()
        scale = abs(matrix.a * matrix.d - matrix.b * matrix.c) ** 0.5 if pdfium_raw.FPDFText_GetMatrix(textpage.raw, index, matrix) else 0
        if not scale or not pdfium_raw.FPDFText_GetCharOrigin(textpage.raw, index, x, y):
            glyphs.append(None)
            continue
        glyphs.append(((x.value, y.value), pdfium_raw.FPDFText_GetFontSize(textpage.raw, index) * scale,
                       (matrix.a / scale, matrix.b / scale), (matrix.c / scale, matrix.d / scale)))
    return glyphs


def _flattened_scripts(textpage):
    glyphs = _glyphs(textpage)
    for before, after in zip(glyphs, glyphs[1:]):
        if before is None or after is None:
            continue
        (origin, size, along, across), larger = before, max(before[1], after[1])
        delta = (after[0][0] - origin[0], after[0][1] - origin[1])
        forward, rise = delta[0] * along[0] + delta[1] * along[1], delta[0] * across[0] + delta[1] * across[1]
        if (min(size, after[1]) <= SCRIPT_SMALLER * larger and SCRIPT_SHIFT[0] * larger <= abs(rise) <= SCRIPT_SHIFT[1] * larger
                and 0 < forward <= SCRIPT_REACH * larger):
            return True
    return False


def extract_pdf(content):
    try:
        pdf = pdfium.PdfDocument(content)
    except Exception as error:
        raise SourceUnreadable("Không đọc được tệp PDF.") from error
    units, figures, any_text = [], [], False
    for number, page in enumerate(pdf, start=1):
        locator = {"kind": "page", "index": number}
        text = page.get_textpage().get_text_range().strip()
        width, height = page.get_size()
        if text:
            any_text = True
            textpage = page.get_textpage()
            notes = [note for found, note in ((_flattened_scripts(textpage), PDF_SCRIPT_NOTE), (_inline_picture_count(page, textpage, width, height), PDF_FORMULA_NOTE)) if found]
            units.append(_unit("paragraph", locator, text=text, embedded=len(notes), note=" ".join(notes)))
        for obj in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE]):
            left, bottom, right, top = obj.get_bounds()
            stream = io.BytesIO()
            obj.get_bitmap().to_pil().save(stream, "PNG")
            figures.append({"figure_kind": "raster", "locator": locator, "candidates": [], "image": None, "crop_png": stream.getvalue(), "page_index": number,
                            "box": {"x": left / width, "y": 1 - top / height, "width": (right - left) / width, "height": (top - bottom) / height},
                            "status": "needs_condition_review", "reason": CONDITION_NOTE, "nearby_text": None})  # the page is no paragraph of the figure (S5.1b)
    if not any_text:
        raise NoTextLayer("PDF này không có lớp văn bản (có thể là bản quét). Quét/OCR nằm ngoài phạm vi nên chưa nhập được.")
    return {"units": units, "figures": figures, "page_count": len(pdf),
            "warnings": ["Hình vector trong PDF chưa được tách riêng; hãy mở trang gốc để lấy đồ thị."]}
