import fitz
import sys

def test():
    doc = fitz.open("c2.pdf")
    page = doc[0]
    # Try getting text page with OCR
    tp = page.get_textpage_ocr(flags=0, language="eng", dpi=72, full=True)
    text = tp.extractDICT()
    print("OCR returned something with blocks:", len(text.get("blocks", [])))

test()
