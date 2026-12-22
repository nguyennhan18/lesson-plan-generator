"""T01 PROBE — throwaway, not production. Tests the EXISTING parsers
(lessonai.parsers.docx_parser/pptx_parser/office_math) against real teacher
documents to answer: can embedded images be traced to doc/page+position, and
how well does OMML->LaTeX formula extraction hold up. Uses only already
approved libraries (python-docx, python-pptx) — no new dependency added.

Run: app/backend/venv/bin/python <this file>
"""
import sys
import json
from pathlib import Path

sys.path.insert(0, "app/backend/src")

from pptx import Presentation
from docx import Document
from lessonai.parsers.pptx_parser import parse_pptx
from lessonai.parsers.docx_parser import parse_docx
from lessonai.parsers.office_math import omml_to_latex
from lxml import etree

PPTX_SAMPLES = [
    "data/raw/Giáo án PPT-GT12 HKI/Tiết-9-bài-3-Chương-1-GT12_Nguyễn Thanh Thảo pb.pptx",
    "data/raw/Giáo án PPT-GT12 HKI/Tiết-19-khảo-sát-sự-biến-thiên-và-vẽ-đồ-thị-hàm-số-Giải-tích12-Thanh-Nha-Nguyen-2.pptx",
]
DOCX_SAMPLE = "docs/requirements/archive/GA_test_5512.docx"

OMML_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"


def probe_pptx_images(path: str) -> dict:
    prs = Presentation(path)
    findings = []
    for slide_idx, slide in enumerate(prs.slides, start=1):
        for shape in slide.shapes:
            if shape.shape_type == 13:  # MSO_SHAPE_TYPE.PICTURE
                findings.append({
                    "slide_index": slide_idx,  # traceable: same index parse_pptx() already emits
                    "shape_name": shape.name,
                    "image_ext": shape.image.ext,
                    "image_bytes": len(shape.image.blob),
                    "position_emu": {"left": shape.left, "top": shape.top,
                                      "width": shape.width, "height": shape.height},
                    "position_traceable": all(v is not None for v in
                                               (shape.left, shape.top, shape.width, shape.height)),
                })
            elif shape.shape_type == 6:  # GROUP — may contain charts/vector art, not a flat Picture
                findings.append({"slide_index": slide_idx, "shape_name": shape.name,
                                  "note": "group shape — not walked recursively in this probe"})
    return {"file": path, "total_slides": len(prs.slides.__iter__.__self__._sldIdLst),
            "images_found": findings}


def probe_docx_images(path: str) -> dict:
    doc = Document(path)
    rels = doc.part.rels
    images = []
    for rel_id, rel in rels.items():
        if "image" in rel.reltype:
            images.append({"rel_id": rel_id, "target": rel.target_ref})
    return {
        "file": path,
        "images_found_via_relationships": images,
        "position_traceable": False,
        "page_number_traceable": False,
        "note": "python-docx exposes embedded images only via package relationships "
                "(no owning paragraph, no page). DOCX has no fixed page breaks in the "
                "XML model — page number needs a renderer, not available in this probe "
                "with currently-approved libraries.",
    }


def probe_formulas_pptx(path: str) -> dict:
    prs = Presentation(path)
    omml_nodes_found = 0
    converted = []
    failed = []
    for slide_idx, slide in enumerate(prs.slides, start=1):
        xml = slide._element
        for node in xml.iter(f"{OMML_NS}oMath"):
            omml_nodes_found += 1
            try:
                latex = omml_to_latex(node)
                converted.append({"slide_index": slide_idx, "latex": latex})
            except Exception as error:  # noqa: BLE001 — probe wants to see every failure, not stop at first
                failed.append({"slide_index": slide_idx, "error": str(error)})
    return {"file": path, "omml_nodes_found": omml_nodes_found,
            "converted_ok": len(converted), "converted_failed": len(failed),
            "sample_converted": converted[:5], "failures": failed[:5]}


def probe_parse_pptx_text(path: str) -> dict:
    result = parse_pptx(path)
    return {"file": path, "total_slides": result["total_slides"],
            "title": result["title"], "sample_slide_1": result["slides"][0] if result["slides"] else None}


def probe_parse_docx_text(path: str) -> dict:
    result = parse_docx(path)
    return {"file": path, "total_paragraphs": result["total_paragraphs"],
            "total_tables": result["total_tables"], "title": result["title"]}


if __name__ == "__main__":
    report = {"pptx_images": [], "pptx_formulas": [], "pptx_text": [], "docx_images": None, "docx_text": None}
    for p in PPTX_SAMPLES:
        if Path(p).exists():
            report["pptx_images"].append(probe_pptx_images(p))
            report["pptx_formulas"].append(probe_formulas_pptx(p))
            report["pptx_text"].append(probe_parse_pptx_text(p))
        else:
            report["pptx_images"].append({"file": p, "error": "missing"})
    if Path(DOCX_SAMPLE).exists():
        report["docx_images"] = probe_docx_images(DOCX_SAMPLE)
        report["docx_text"] = probe_parse_docx_text(DOCX_SAMPLE)
    print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
