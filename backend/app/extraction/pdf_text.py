"""Text layer extraction from PDFs (no OCR). Scanned images without a text layer return ''."""

import io
import logging

from pypdf import PdfReader

MAX_PAGES = 20
log = logging.getLogger("opus.extraction")


def pdf_text(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            return ""
        return "\n".join((p.extract_text() or "") for p in reader.pages[:MAX_PAGES])
    except Exception:  # malformed PDFs must never crash intake
        log.warning("PDF text extraction failed", exc_info=True)
        return ""
