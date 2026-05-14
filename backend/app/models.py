from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class Block(BaseModel):
    block_id: str
    page: int = Field(ge=1)
    bbox: tuple[float, float, float, float]
    text: str
    original_text: str
    edited: bool = False


class PageSize(BaseModel):
    width: float
    height: float


class Document(BaseModel):
    document_id: str
    filename: str
    pages: int
    page_sizes: list[PageSize]
    blocks: list[Block]


class BlockUpdate(BaseModel):
    text: str


# ---------------------------------------------------------------------------
# Structured extraction
# ---------------------------------------------------------------------------

VerdictLiteral = Literal["APPROVED", "EDITED", "REJECTED", "PENDING"]
RiskLiteral = Literal["HIGH", "MEDIUM", "LOW"]
StatusLiteral = Literal["URGENT", "IN_PROGRESS", "COMPLIED"]


class ExtractedField(BaseModel):
    """One extracted value with its source-span pointer + confidence."""

    field_id: str
    field_label: str
    category: str
    value: Any
    source_block_id: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    risk: RiskLiteral | None = None
    verdict: VerdictLiteral = "PENDING"
    verified_value: Any | None = None


class Extraction(BaseModel):
    extraction_id: str
    document_id: str
    fields: list[ExtractedField]
    aggregate_confidence: float
    method: str  # "llm" or "rule"
    created_at: datetime


class VerificationRequest(BaseModel):
    field_id: str
    verdict: VerdictLiteral
    verified_value: Any | None = None


# ---------------------------------------------------------------------------
# Action plan
# ---------------------------------------------------------------------------


class ActionItem(BaseModel):
    item_id: str
    case_number: str | None
    field_id: str  # the verified direction field this came from
    action: str
    responsible_department: str
    deadline_date: date | None = None
    status: StatusLiteral
    risk: RiskLiteral
    notes: str | None = None


class ActionPlan(BaseModel):
    plan_id: str
    document_id: str
    items: list[ActionItem]
    created_at: datetime


class DashboardCard(ActionItem):
    document_id: str
    filename: str


class DashboardSummary(BaseModel):
    active_cases: int
    high_risk_cases: int
    overall_risk_score: float
    status_counts: dict[str, int]
    cards: list[DashboardCard]
