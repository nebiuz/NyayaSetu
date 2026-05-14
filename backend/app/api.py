import uuid
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app import action_plan, extraction as extraction_svc, llm
from app.models import (
    ActionPlan,
    Block,
    BlockUpdate,
    DashboardCard,
    DashboardSummary,
    Document,
    Extraction,
    VerificationRequest,
)
from app.pdf import PdfExtractionError, extract_blocks
from app.storage import (
    get_document as storage_get_document,
    get_latest_action_plan,
    get_latest_extraction,
    get_pdf_path,
    list_dashboard_items,
    list_documents_summary,
    save_action_plan,
    save_document,
    save_extraction,
    update_block as storage_update_block,
    update_extraction_field,
)

router = APIRouter(prefix="/api")


@router.get("/health")
def health() -> dict[str, str | bool]:
    return {"status": "ok", "llm_active": llm.is_active()}


@router.get("/documents")
def list_documents() -> list[dict]:
    return list_documents_summary()


@router.post("/documents", response_model=Document)
async def upload_document(file: UploadFile = File(...)) -> Document:
    if file.content_type not in {"application/pdf", "application/octet-stream"}:
        raise HTTPException(status_code=415, detail="Only PDF uploads are supported")

    pdf_bytes = await file.read()
    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="Uploaded file is not a valid PDF")

    document_id = str(uuid.uuid4())
    filename = file.filename or "document.pdf"

    tmp_path = Path("/tmp") / f"{document_id}.pdf"
    tmp_path.write_bytes(pdf_bytes)
    from starlette.concurrency import run_in_threadpool

    try:
        try:
            document = await run_in_threadpool(extract_blocks, tmp_path, document_id, filename)
        except PdfExtractionError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        save_document(document, pdf_bytes)
        
        extraction = await run_in_threadpool(extraction_svc.run_extraction, document)
        save_extraction(extraction)
    finally:
        tmp_path.unlink(missing_ok=True)

    return document


@router.get("/documents/{document_id}", response_model=Document)
def get_document(document_id: str) -> Document:
    doc = storage_get_document(document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc


@router.get("/documents/{document_id}/pdf")
def get_document_pdf(document_id: str) -> FileResponse:
    pdf_path = get_pdf_path(document_id)
    if not pdf_path:
        raise HTTPException(status_code=404, detail="PDF not found")
    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.patch("/documents/{document_id}/blocks/{block_id}", response_model=Block)
def patch_block(document_id: str, block_id: str, update: BlockUpdate) -> Block:
    block = storage_update_block(document_id, block_id, update.text)
    if not block:
        raise HTTPException(status_code=404, detail="Block not found")
    return block


# ---------------------------------------------------------------------------
# Structured extraction + verification + action plan
# ---------------------------------------------------------------------------


@router.post("/documents/{document_id}/extractions", response_model=Extraction)
def run_document_extraction(document_id: str) -> Extraction:
    doc = storage_get_document(document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    extraction = extraction_svc.run_extraction(doc)
    save_extraction(extraction)
    return extraction


@router.get("/documents/{document_id}/extractions/latest", response_model=Extraction)
def get_extraction_latest(document_id: str) -> Extraction:
    extraction = get_latest_extraction(document_id)
    if not extraction:
        raise HTTPException(status_code=404, detail="No extraction yet")
    return extraction


@router.post(
    "/documents/{document_id}/extractions/{extraction_id}/verify",
    response_model=Extraction,
)
def verify_field(
    document_id: str, extraction_id: str, body: VerificationRequest
) -> Extraction:
    updated = update_extraction_field(
        document_id,
        extraction_id,
        body.field_id,
        body.verdict,
        body.verified_value,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Extraction or field not found")
    return updated


@router.post("/documents/{document_id}/action-plan", response_model=ActionPlan)
def generate_plan(document_id: str) -> ActionPlan:
    extraction = get_latest_extraction(document_id)
    if not extraction:
        raise HTTPException(
            status_code=409, detail="Run extraction + verification first"
        )
    plan = action_plan.generate(extraction)
    if not plan.items:
        raise HTTPException(
            status_code=409,
            detail=(
                "No verified directions to plan. Approve at least one direction "
                "in the Verification Queue first."
            ),
        )
    save_action_plan(plan)
    return plan


@router.get("/documents/{document_id}/action-plan/latest", response_model=ActionPlan)
def get_plan_latest(document_id: str) -> ActionPlan:
    plan = get_latest_action_plan(document_id)
    if not plan:
        raise HTTPException(status_code=404, detail="No action plan yet")
    return plan


@router.get("/dashboard", response_model=DashboardSummary)
def dashboard_summary() -> DashboardSummary:
    cards = list_dashboard_items()
    high_risk = sum(1 for c in cards if c.risk == "HIGH")
    status_counts: dict[str, int] = {}
    for c in cards:
        status_counts[c.status] = status_counts.get(c.status, 0) + 1
    # Active = anything not COMPLIED.
    active = sum(1 for c in cards if c.status != "COMPLIED")
    risk_score = round(
        (high_risk * 1.0 + sum(1 for c in cards if c.risk == "MEDIUM") * 0.5)
        / max(len(cards), 1),
        2,
    )
    return DashboardSummary(
        active_cases=active,
        high_risk_cases=high_risk,
        overall_risk_score=risk_score,
        status_counts=status_counts,
        cards=cards,
    )
