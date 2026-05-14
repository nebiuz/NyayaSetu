from pathlib import Path
from app.pdf import extract_blocks
from app import extraction as extraction_svc

try:
    doc = extract_blocks(Path("../c2.pdf"), "test_id", "c2.pdf")
    ext = extraction_svc.run_extraction(doc)
    print(f"Extraction successful: {ext.method}")
except Exception as e:
    import traceback
    traceback.print_exc()
