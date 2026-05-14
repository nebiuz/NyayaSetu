import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from app.config import get_settings
from app.models import Block, Document, PageSize


def init_storage() -> None:
    settings = get_settings()
    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    settings.pdfs_dir.mkdir(parents=True, exist_ok=True)
    with _connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id              TEXT PRIMARY KEY,
                filename        TEXT NOT NULL,
                pages           INTEGER NOT NULL,
                page_sizes_json TEXT NOT NULL,
                pdf_path        TEXT NOT NULL,
                created_at      TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS blocks (
                block_id      TEXT NOT NULL,
                document_id   TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                page          INTEGER NOT NULL,
                x0            REAL NOT NULL,
                y0            REAL NOT NULL,
                x1            REAL NOT NULL,
                y1            REAL NOT NULL,
                text          TEXT NOT NULL,
                original_text TEXT NOT NULL,
                edited        INTEGER NOT NULL DEFAULT 0,
                ord           INTEGER NOT NULL,
                PRIMARY KEY (document_id, block_id)
            );
            CREATE INDEX IF NOT EXISTS idx_blocks_doc_page
                ON blocks(document_id, page, ord);
            CREATE TABLE IF NOT EXISTS extractions (
                extraction_id        TEXT PRIMARY KEY,
                document_id          TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                method               TEXT NOT NULL,
                aggregate_confidence REAL NOT NULL,
                fields_json          TEXT NOT NULL,
                created_at           TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_extractions_doc
                ON extractions(document_id, created_at DESC);
            CREATE TABLE IF NOT EXISTS action_plans (
                plan_id      TEXT PRIMARY KEY,
                document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                items_json   TEXT NOT NULL,
                created_at   TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_plans_doc
                ON action_plans(document_id, created_at DESC);
            """
        )


@contextmanager
def _connect():
    conn = sqlite3.connect(get_settings().db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def save_document(doc: Document, pdf_bytes: bytes) -> Path:
    settings = get_settings()
    pdf_path = settings.pdfs_dir / f"{doc.document_id}.pdf"
    pdf_path.write_bytes(pdf_bytes)

    with _connect() as conn:
        conn.execute(
            "INSERT INTO documents(id, filename, pages, page_sizes_json, pdf_path, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                doc.document_id,
                doc.filename,
                doc.pages,
                json.dumps([s.model_dump() for s in doc.page_sizes]),
                str(pdf_path),
                datetime.utcnow().isoformat(timespec="seconds"),
            ),
        )
        conn.executemany(
            "INSERT INTO blocks(block_id, document_id, page, x0, y0, x1, y1, "
            "text, original_text, edited, ord) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (
                    b.block_id,
                    doc.document_id,
                    b.page,
                    b.bbox[0],
                    b.bbox[1],
                    b.bbox[2],
                    b.bbox[3],
                    b.text,
                    b.original_text,
                    int(b.edited),
                    i,
                )
                for i, b in enumerate(doc.blocks)
            ],
        )
    return pdf_path


def get_document(document_id: str) -> Document | None:
    with _connect() as conn:
        doc_row = conn.execute(
            "SELECT id, filename, pages, page_sizes_json FROM documents WHERE id = ?",
            (document_id,),
        ).fetchone()
        if not doc_row:
            return None
        block_rows = conn.execute(
            "SELECT block_id, page, x0, y0, x1, y1, text, original_text, edited "
            "FROM blocks WHERE document_id = ? ORDER BY ord ASC",
            (document_id,),
        ).fetchall()

    return Document(
        document_id=doc_row["id"],
        filename=doc_row["filename"],
        pages=doc_row["pages"],
        page_sizes=[PageSize(**ps) for ps in json.loads(doc_row["page_sizes_json"])],
        blocks=[
            Block(
                block_id=r["block_id"],
                page=r["page"],
                bbox=(r["x0"], r["y0"], r["x1"], r["y1"]),
                text=r["text"],
                original_text=r["original_text"],
                edited=bool(r["edited"]),
            )
            for r in block_rows
        ],
    )


def update_block(document_id: str, block_id: str, new_text: str) -> Block | None:
    with _connect() as conn:
        row = conn.execute(
            "SELECT page, x0, y0, x1, y1, original_text FROM blocks "
            "WHERE document_id = ? AND block_id = ?",
            (document_id, block_id),
        ).fetchone()
        if not row:
            return None
        edited = new_text != row["original_text"]
        conn.execute(
            "UPDATE blocks SET text = ?, edited = ? "
            "WHERE document_id = ? AND block_id = ?",
            (new_text, int(edited), document_id, block_id),
        )
    return Block(
        block_id=block_id,
        page=row["page"],
        bbox=(row["x0"], row["y0"], row["x1"], row["y1"]),
        text=new_text,
        original_text=row["original_text"],
        edited=edited,
    )


def get_pdf_path(document_id: str) -> Path | None:
    with _connect() as conn:
        row = conn.execute(
            "SELECT pdf_path FROM documents WHERE id = ?", (document_id,)
        ).fetchone()
    if not row:
        return None
    path = Path(row["pdf_path"])
    return path if path.exists() else None


# ---------------------------------------------------------------------------
# Extractions
# ---------------------------------------------------------------------------


def save_extraction(extraction) -> None:
    with _connect() as conn:
        conn.execute(
            "INSERT INTO extractions(extraction_id, document_id, method, "
            "aggregate_confidence, fields_json, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                extraction.extraction_id,
                extraction.document_id,
                extraction.method,
                extraction.aggregate_confidence,
                json.dumps([f.model_dump(mode="json") for f in extraction.fields]),
                extraction.created_at.isoformat(),
            ),
        )


def get_latest_extraction(document_id: str):
    from app.models import ExtractedField, Extraction

    with _connect() as conn:
        row = conn.execute(
            "SELECT extraction_id, document_id, method, aggregate_confidence, "
            "fields_json, created_at FROM extractions "
            "WHERE document_id = ? ORDER BY created_at DESC LIMIT 1",
            (document_id,),
        ).fetchone()
    if not row:
        return None
    return Extraction(
        extraction_id=row["extraction_id"],
        document_id=row["document_id"],
        method=row["method"],
        aggregate_confidence=row["aggregate_confidence"],
        fields=[ExtractedField(**f) for f in json.loads(row["fields_json"])],
        created_at=datetime.fromisoformat(row["created_at"]),
    )


def update_extraction_field(
    document_id: str,
    extraction_id: str,
    field_id: str,
    verdict: str,
    verified_value,
):
    """Update one field's verdict in-place. Returns the updated Extraction."""
    extraction = get_latest_extraction(document_id)
    if not extraction or extraction.extraction_id != extraction_id:
        return None
    target = None
    for f in extraction.fields:
        if f.field_id == field_id:
            target = f
            break
    if not target:
        return None

    target.verdict = verdict
    if verdict == "EDITED":
        target.verified_value = verified_value
    elif verdict == "APPROVED":
        target.verified_value = target.value
    elif verdict == "REJECTED":
        target.verified_value = None

    with _connect() as conn:
        conn.execute(
            "UPDATE extractions SET fields_json = ? WHERE extraction_id = ?",
            (
                json.dumps([f.model_dump(mode="json") for f in extraction.fields]),
                extraction_id,
            ),
        )
    return extraction


# ---------------------------------------------------------------------------
# Action plans
# ---------------------------------------------------------------------------


def save_action_plan(plan) -> None:
    with _connect() as conn:
        conn.execute(
            "INSERT INTO action_plans(plan_id, document_id, items_json, created_at) "
            "VALUES (?, ?, ?, ?)",
            (
                plan.plan_id,
                plan.document_id,
                json.dumps([i.model_dump(mode="json") for i in plan.items]),
                plan.created_at.isoformat(),
            ),
        )


def get_latest_action_plan(document_id: str):
    from app.models import ActionItem, ActionPlan

    with _connect() as conn:
        row = conn.execute(
            "SELECT plan_id, document_id, items_json, created_at FROM action_plans "
            "WHERE document_id = ? ORDER BY created_at DESC LIMIT 1",
            (document_id,),
        ).fetchone()
    if not row:
        return None
    return ActionPlan(
        plan_id=row["plan_id"],
        document_id=row["document_id"],
        items=[ActionItem(**i) for i in json.loads(row["items_json"])],
        created_at=datetime.fromisoformat(row["created_at"]),
    )


def list_dashboard_items():
    """Return latest action-plan items per document, joined with filename."""
    from app.models import ActionItem, DashboardCard

    with _connect() as conn:
        # Latest plan per document.
        rows = conn.execute(
            """
            SELECT p.document_id, p.items_json, d.filename, MAX(p.created_at) AS latest
            FROM action_plans p
            JOIN documents d ON d.id = p.document_id
            GROUP BY p.document_id
            ORDER BY latest DESC
            """
        ).fetchall()

    cards: list[DashboardCard] = []
    for row in rows:
        items_raw = json.loads(row["items_json"])
        for raw in items_raw:
            item = ActionItem(**raw)
            cards.append(
                DashboardCard(
                    **item.model_dump(),
                    document_id=row["document_id"],
                    filename=row["filename"],
                )
            )
    return cards


def list_documents_summary() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT id, filename, pages, created_at FROM documents ORDER BY created_at DESC"
        ).fetchall()
    return [dict(r) for r in rows]
