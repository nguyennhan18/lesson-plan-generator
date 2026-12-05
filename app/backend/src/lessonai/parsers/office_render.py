"""Local rendering of Office files for source provenance (T10.1 #77): LibreOffice -> PDF, read with pypdfium2.

The page numbers of a DOCX exist only in this render, so every DOCX location carries the renderer and the hash of
the rendered PDF. A missing or failing tool raises a structured error for the dependent part only (zero-fallback):
the caller keeps text and marks the located parts as needing review, it never guesses a page.
"""
import hashlib
import shutil
import subprocess
import tempfile
from pathlib import Path

RENDER_TIMEOUT_SEC = 90
# A DOCX picture is located by comparing its pixels with the rendered page. LibreOffice's default export recompresses
# pictures (JPEG, reduced resolution), so none would match (0 of 14 on the real corpus, #77). Lossless keeps the pixels.
DOCX_PDF_FILTER = 'pdf:writer_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}'


class RenderUnavailable(RuntimeError):
    code = "source_renderer_unavailable"


def _soffice():
    path = shutil.which("soffice")
    if not path:
        raise RenderUnavailable("Không tìm thấy LibreOffice (soffice) trên máy để dựng bản hiển thị trang.")
    return path


def renderer_version():
    try:
        out = subprocess.run([_soffice(), "--version"], capture_output=True, text=True, timeout=30, check=True)
    except (OSError, subprocess.SubprocessError) as error:
        raise RenderUnavailable("Không đọc được phiên bản LibreOffice.") from error
    return out.stdout.strip().split("\n")[0]


def render_pdf(content, suffix):
    """Office bytes -> (pdf bytes, sha256). Own profile directory and temp folder per call; nothing outside it is touched."""
    soffice = _soffice()
    with tempfile.TemporaryDirectory(prefix="lessonai-render-") as work:
        folder = Path(work)
        source = folder / f"source{suffix}"
        source.write_bytes(content)
        try:
            subprocess.run([soffice, f"-env:UserInstallation={(folder / 'profile').as_uri()}", "--headless", "--convert-to", DOCX_PDF_FILTER if suffix == ".docx" else "pdf",
                            "--outdir", str(folder), str(source)], check=True, capture_output=True, timeout=RENDER_TIMEOUT_SEC)
            pdf = (folder / "source.pdf").read_bytes()
        except (OSError, subprocess.SubprocessError) as error:
            raise RenderUnavailable("LibreOffice không dựng được bản hiển thị của tài liệu này.") from error
    return pdf, hashlib.sha256(pdf).hexdigest()
