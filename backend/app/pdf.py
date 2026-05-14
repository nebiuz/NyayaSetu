from pathlib import Path

import fitz

from app.models import Block, Document, PageSize


class PdfExtractionError(RuntimeError):
    pass


def extract_blocks(pdf_path: Path, document_id: str, filename: str) -> Document:
    """Extract per-line text blocks from a digital PDF using PyMuPDF.

    bboxes are returned in 72-dpi PDF user-space, exactly matching what
    PDF.js's `viewport.convertToViewportPoint` consumes on the frontend.
    """
    try:
        doc = fitz.open(pdf_path)
    except Exception as exc:
        raise PdfExtractionError(f"Could not open PDF: {exc}") from exc

    blocks: list[Block] = []
    page_sizes: list[PageSize] = []
    line_counter = 0

    try:
        for page_index in range(doc.page_count):
            page = doc[page_index]
            page_num = page_index + 1
            page_sizes.append(PageSize(width=page.rect.width, height=page.rect.height))

            raw = page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)
            for block in raw.get("blocks", []):
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    line_text_parts: list[str] = []
                    line_bbox: tuple[float, float, float, float] | None = None
                    for span in line.get("spans", []):
                        span_text = span.get("text", "")
                        if not span_text:
                            continue
                        bbox = tuple(float(v) for v in span["bbox"])
                        line_bbox = (
                            bbox
                            if line_bbox is None
                            else (
                                min(line_bbox[0], bbox[0]),
                                min(line_bbox[1], bbox[1]),
                                max(line_bbox[2], bbox[2]),
                                max(line_bbox[3], bbox[3]),
                            )
                        )
                        line_text_parts.append(span_text)
                    text = "".join(line_text_parts).strip()
                    if not text or line_bbox is None:
                        continue
                    blocks.append(
                        Block(
                            block_id=f"p{page_num}-l{line_counter}",
                            page=page_num,
                            bbox=line_bbox,
                            text=text,
                            original_text=text,
                            edited=False,
                        )
                    )
                    line_counter += 1

        if not blocks:
            raise PdfExtractionError(
                "No selectable text found. This PDF appears to be scanned; "
                "OCR is not enabled in this build."
            )

        return Document(
            document_id=document_id,
            filename=filename,
            pages=doc.page_count,
            page_sizes=page_sizes,
            blocks=blocks,
        )
    finally:
        doc.close()
