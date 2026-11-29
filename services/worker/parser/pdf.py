import io
import re

import pdfplumber

MIN_TEXT = 80
MAX_PAGES = 15


class UnreadablePdf(Exception):
    """Permanent: retrying will not help."""


def extract_text(data: bytes) -> tuple[str, bool]:
    """Return (text, used_ocr)."""
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            pages = pdf.pages[:MAX_PAGES]
            text = "\n".join(p.extract_text() or "" for p in pages).replace("\x00", "")
            text = re.sub(r"\(cid:\d+\)", "•", text)  # glyphs with no Unicode mapping, usually bullets
            if len(text.strip()) >= MIN_TEXT:
                return text, False
            return _ocr(pages), True
    except UnreadablePdf:
        raise
    except Exception as e:
        raise UnreadablePdf(f"Could not open PDF: {type(e).__name__}") from e


def _ocr(pages) -> str:
    import pytesseract

    try:
        text = "\n".join(pytesseract.image_to_string(p.to_image(resolution=200).original) for p in pages)
    except pytesseract.TesseractNotFoundError as e:
        raise UnreadablePdf("PDF has no text layer and tesseract is not installed on the worker") from e
    if len(text.strip()) < MIN_TEXT:
        raise UnreadablePdf("No readable text found, even with OCR")
    return text
