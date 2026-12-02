"""Probe-only: nested vector provenance, DOCX picture pagination, source ambiguity."""
import argparse
import hashlib
import io
import math
import subprocess
import unicodedata
from pathlib import Path

import docx
import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_raw
import pptx
from docx.oxml.ns import qn as docx_qn
from docx.shared import Inches
from lxml import etree
from PIL import Image, ImageDraw
from pptx.oxml.ns import qn

from lessonai.parsers.office_math import omml_to_latex


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def render_pdf(source, working):
    subprocess.run(
        ["soffice", f"-env:UserInstallation={(working / 'profile').as_uri()}",
         "--headless", "--convert-to", "pdf", "--outdir", str(working), str(source)],
        check=True, capture_output=True, timeout=60,
    )
    return pdfium.PdfDocument(working / f"{source.stem}.pdf")


def group_box(group, parents):
    left, top = group.left, group.top
    right, bottom = left + group.width, top + group.height
    for node in (group, *reversed(parents)):
        transform = node._element.grpSpPr.find(qn("a:xfrm"))
        if transform is None or int(transform.get("rot", 0)) % 21600000:
            return None
        if any(transform.get(flag) in {"true", "1"} for flag in ("flipH", "flipV")):
            return None
        if node is group:
            continue
        offset, extent, child_offset, child_extent = (
            transform.find(qn(f"a:{tag}")) for tag in ("off", "ext", "chOff", "chExt")
        )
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


def probe_pptx(source, working):
    presentation = pptx.Presentation(source)
    slide_number = 3
    slide = presentation.slides[slide_number - 1]
    outer = next(shape for shape in slide.shapes if shape.shape_id == 74)
    target = next(shape for shape in outer.shapes if shape.shape_id == 68)
    coords = group_box(target, [outer])
    assert coords is not None
    assert 0 <= coords[0] < coords[2] <= presentation.slide_width
    assert 0 <= coords[1] < coords[3] <= presentation.slide_height
    with render_pdf(source, working) as rendered:
        page = rendered[slide_number - 1]
        width, height = page.get_size()
        x0, y0, x1, y1 = coords
        x0, x1 = (v * width / presentation.slide_width for v in (x0, x1))
        y0, y1 = (v * height / presentation.slide_height for v in (y0, y1))
        assert math.isclose(width / height, presentation.slide_width / presentation.slide_height, rel_tol=0.001)
        expected = {
            shape.text.strip()
            for shape in target.shapes if shape.has_text_frame and shape.text.strip()
        }
        assert expected == {"D", "O", "f(x)", "m", "x", "x0", "y"}
        # Include stroke width/glyph overhang. Bounded PDF text checks the rendered
        # labels, independently of the source group properties.
        pad = 3
        x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
        x1, y1 = min(width, x1 + pad), min(height, y1 + pad)
        recovered = page.get_textpage().get_text_bounded(x0, height - y1, x1, height - y0)
        assert expected.issubset(set(recovered.split())), repr(recovered)
        scale = 3
        bitmap = page.render(scale=scale)
        crop = bitmap.to_pil().crop((
            math.floor(x0 * scale), math.floor(y0 * scale),
            math.ceil(x1 * scale), math.ceil(y1 * scale),
        ))
        crop.save(working / "private-vector-crop.png")
        print(f"PPTX slide={slide_number} shapes={outer.shape_id}/{target.shape_id} "
              f"source_sha256={sha256(source.read_bytes())} labels={len(expected)}/{len(expected)} "
              f"crop_pixels={crop.width}x{crop.height} crop_pt={tuple(round(v, 2) for v in (x0, y0, x1, y1))}")
    target._element.grpSpPr.find(qn("a:xfrm")).set("rot", "5400000")
    assert group_box(target, [outer]) is None
    print("PPTX rotated group: unknown location; condition outside group must be linked separately")


def picture_bytes(color):
    image = Image.new("RGB", (40, 24), color)
    drawing = ImageDraw.Draw(image)
    drawing.line((4, 18, 35, 18), fill="black")
    drawing.line((7, 4, 7, 21), fill="black")
    drawing.line((8, 17, 34, 6), fill="black", width=2)
    stream = io.BytesIO()
    image.save(stream, "PNG")
    return stream.getvalue()


def raster_fingerprint(image):
    rgb = image.convert("RGB")
    return rgb.size, sha256(rgb.tobytes())


def probe_docx(working):
    source = working / "synthetic-pagination.docx"
    document = docx.Document()
    shared, unique = picture_bytes("#43bf69"), picture_bytes("#5470e8")
    for marker, data in (("PROBE-P1", shared), ("PROBE-P2", unique), ("PROBE-P3", shared)):
        if marker != "PROBE-P1":
            document.add_page_break()
        paragraph = document.add_paragraph(marker)
        paragraph.add_run().add_picture(io.BytesIO(data), width=Inches(2))
    document.save(source)
    document = docx.Document(source)
    anchors = {}
    for ordinal, paragraph in enumerate(document.paragraphs, 1):
        for blip in paragraph._p.xpath(".//a:blip"):
            relation = blip.get(docx_qn("r:embed"))
            media = document.part.related_parts[relation].blob
            anchors[paragraph.text] = (ordinal, relation, raster_fingerprint(Image.open(io.BytesIO(media))))
    assert len(anchors) == 3 and len(document.inline_shapes) == 3
    assert anchors["PROBE-P1"][1] == anchors["PROBE-P3"][1]

    locations = {}
    with render_pdf(source, working) as rendered:
        assert len(rendered) == 3
        for index, page in enumerate(rendered, 1):
            rendered_text = page.get_textpage().get_text_range()
            assert f"PROBE-P{index}" in rendered_text
            for obj in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE]):
                fingerprint = raster_fingerprint(obj.get_bitmap().to_pil())
                locations.setdefault(fingerprint, []).append((index, obj.get_bounds()))
    # The marker supplies fixture ground truth only. Match by raster fingerprint;
    # when there are two hits, the probe must not pick one arbitrarily.
    assert sorted(page for page, _ in locations[anchors["PROBE-P1"][2]]) == [1, 3]
    [(page, box)] = locations[anchors["PROBE-P2"][2]]
    assert page == 2 and box[0] < box[2] and box[1] < box[3]
    print(f"DOCX anchors=3 unique: paragraph={anchors['PROBE-P2'][0]}, "
          f"page={page}, pdf_box_pt={tuple(round(v, 2) for v in box)}; duplicate: pages=[1, 3], unknown")


def formula(markup):
    node = etree.fromstring(
        ('<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">'
         + markup + '</m:oMath>').encode()
    )
    try:
        return omml_to_latex(node)
    except ValueError:
        return None


def probe_math(working):
    numerator = "<m:num><m:r><m:t>1</m:t></m:r></m:num>"
    denominator = "<m:den><m:r><m:t>x</m:t></m:r></m:den>"
    assert formula(f"<m:f>{numerator}{denominator}</m:f>") == r"\frac{1}{x}"
    assert formula(f"<m:f>{numerator}</m:f>") is None
    legacy = formula("<m:r><m:t>&#xF0DB;</m:t></m:r>")
    assert legacy and any(unicodedata.category(char) == "Co" for char in legacy)
    print("OMML: fraction exact; missing denominator rejected; legacy PUA emitted by parser, probe flags unknown")

    # Synthetic variation table for f(x)=x² on [-1, 1]. The expected row
    # follows f'(x)=2x; cell shape/completeness alone cannot detect a sign error.
    expected = ("-", "0", "+")
    cases = (
        ("correct", ("-", "0", "+"), "[-1,1]", "matches_reference"),
        ("wrong_sign", ("+", "0", "+"), "[-1,1]", "contradicts_reference"),
        ("missing_sign", ("-", "", "+"), "[-1,1]", "unknown"),
        ("missing_domain", ("-", "0", "+"), "", "unknown"),
    )
    source = working / "synthetic-variation-tables.docx"
    document = docx.Document()
    for name, row, domain, _ in cases:
        table = document.add_table(rows=2, cols=4)
        for cell, value in zip(table.rows[0].cells, (name, domain, "x", "0"), strict=True):
            cell.text = value
        for cell, value in zip(table.rows[1].cells, ("f'(x)", *row), strict=True):
            cell.text = value
    document.save(source)
    for table, (name, _, _, wanted) in zip(docx.Document(source).tables, cases, strict=True):
        case, domain, variable, critical = (cell.text for cell in table.rows[0].cells)
        derivative, *row = (cell.text for cell in table.rows[1].cells)
        assert (case, variable, critical, derivative) == (name, "x", "0", "f'(x)")
        has_inputs = bool(domain) and all(row)
        outcome = "unknown"
        if has_inputs:
            outcome = "matches_reference" if tuple(row) == expected else "contradicts_reference"
        assert outcome == wanted
        print(f"table {name}: {outcome}; structurally complete={has_inputs}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--work", required=True, type=Path)
    args = parser.parse_args()
    working = args.work.resolve()
    assert not any(working.iterdir()), "Use an empty, private scratch directory"
    print(f"python-pptx={pptx.__version__} python-docx={docx.__version__} "
          f"pypdfium2={pdfium.PYPDFIUM_INFO} pdfium={pdfium.PDFIUM_INFO}")
    print(subprocess.check_output(["soffice", "--version"], text=True).strip())
    probe_pptx(args.source.resolve(), working)
    probe_docx(working)
    probe_math(working)
    print("PASS: targeted probe assertions")


if __name__ == "__main__":
    main()
