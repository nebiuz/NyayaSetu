from pathlib import Path
from app.pdf import extract_blocks
try:
    doc = extract_blocks(Path("c2.pdf"), "test_id", "c2.pdf")
    print(f"Extracted {len(doc.blocks)} blocks")
except Exception as e:
    import traceback
    traceback.print_exc()
