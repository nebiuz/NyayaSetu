"""Action plan generator. Takes the verified ExtractedFields and produces
ActionItems organised by department + status, ready for the dashboard.

LLM-assisted department routing when available; otherwise rule-based.
"""
from __future__ import annotations

import logging
import re
import uuid
from datetime import date, datetime, timedelta
from typing import Any

from app import llm
from app.models import (
    ActionItem,
    ActionPlan,
    ExtractedField,
    Extraction,
    RiskLiteral,
    StatusLiteral,
)

logger = logging.getLogger("nyayasetu.action_plan")

DEPARTMENT_KEYWORDS: list[tuple[str, list[str]]] = [
    ("Home Department", ["police", "investigation", "fir", "custody", "arrest", "bail"]),
    ("Revenue Department", ["land", "revenue", "khasra", "patwari", "tehsil"]),
    ("Education Department", ["school", "college", "university", "education", "syllabus", "upsc"]),
    ("Health Department", ["hospital", "health", "medical", "doctor", "patient"]),
    ("Urban Development", ["municipal", "corporation", "civic", "encroach"]),
    ("Transport Department", ["transport", "vehicle", "license", "permit"]),
    ("Law Department", ["counter", "affidavit", "reply", "compliance", "renotify"]),
    ("Finance Department", ["payment", "compensation", "salary", "pension", "refund"]),
]


def generate(extraction: Extraction) -> ActionPlan:
    items: list[ActionItem] = []
    case_number = _value_for(extraction, "ci.case_number")

    # Verified directions only — that's the human-in-the-loop guarantee.
    verified_directions = [
        f
        for f in extraction.fields
        if f.category == "Directions"
        and f.verdict in ("APPROVED", "EDITED")
    ]
    timeline_index = {
        f.value.get("direction_id"): f
        for f in extraction.fields
        if f.category == "Timelines"
        and isinstance(f.value, dict)
        and f.verdict in ("APPROVED", "EDITED", "PENDING")
    }

    if not verified_directions:
        return ActionPlan(
            plan_id=str(uuid.uuid4()),
            document_id=extraction.document_id,
            items=[],
            created_at=datetime.utcnow(),
        )

    if llm.is_active():
        try:
            llm_items = _llm_action_items(verified_directions, timeline_index, case_number)
            items.extend(llm_items)
        except llm.LlmError as exc:
            logger.warning("LLM action-plan failed, falling back to rules: %s", exc)
            items.extend(_rule_action_items(verified_directions, timeline_index, case_number))
    else:
        items.extend(_rule_action_items(verified_directions, timeline_index, case_number))

    return ActionPlan(
        plan_id=str(uuid.uuid4()),
        document_id=extraction.document_id,
        items=items,
        created_at=datetime.utcnow(),
    )


# ---------------------------------------------------------------------------
# Rule-based path
# ---------------------------------------------------------------------------


def _rule_action_items(
    directions: list[ExtractedField],
    timeline_index: dict[str, ExtractedField],
    case_number: str | None,
) -> list[ActionItem]:
    out: list[ActionItem] = []
    for d in directions:
        text = (d.verified_value or d.value) or ""
        text = str(text)
        action = _summarise_action(text)
        dept = _route_to_department(text)
        timeline = timeline_index.get(d.field_id)
        deadline = _deadline_from_timeline(timeline)
        risk: RiskLiteral = d.risk or "MEDIUM"
        status = _bucket_status(deadline, risk)
        out.append(
            ActionItem(
                item_id=str(uuid.uuid4()),
                case_number=case_number,
                field_id=d.field_id,
                action=action,
                responsible_department=dept,
                deadline_date=deadline,
                status=status,
                risk=risk,
                notes=None,
            )
        )
    return out


def _summarise_action(text: str) -> str:
    """Very short verb-led summary, never longer than 110 chars."""
    text = re.sub(r"\s+", " ", text).strip().rstrip(".")
    if len(text) <= 110:
        return text
    return text[:107].rstrip() + "..."


def _route_to_department(text: str) -> str:
    low = text.lower()
    for dept, keywords in DEPARTMENT_KEYWORDS:
        if any(k in low for k in keywords):
            return dept
    return "Law Department"


def _deadline_from_timeline(timeline: ExtractedField | None) -> date | None:
    if not timeline or not isinstance(timeline.value, dict):
        return None
    iso = timeline.value.get("deadline_date")
    if not iso:
        return None
    try:
        return date.fromisoformat(iso)
    except (TypeError, ValueError):
        return None


def _bucket_status(deadline: date | None, risk: RiskLiteral) -> StatusLiteral:
    if deadline is None:
        return "IN_PROGRESS"
    today = date.today()
    if deadline < today - timedelta(days=1):
        return "COMPLIED"  # past deadline; assume already actioned (stub)
    if deadline <= today + timedelta(days=7):
        return "URGENT"
    return "IN_PROGRESS"


# ---------------------------------------------------------------------------
# LLM-assisted path
# ---------------------------------------------------------------------------

LLM_SYSTEM_PLAN = """You are a compliance officer drafting Action Items from court directions
that have already been verified by a human reviewer.

Return ONLY a single JSON object:
{
  "items": [
    {
      "field_id": string,
      "action": string,                       // verb-led, plain English, <= 110 chars
      "responsible_department": string,       // pick a Karnataka/Haryana/Delhi state department
      "deadline_date": "YYYY-MM-DD"|null,
      "risk": "HIGH"|"MEDIUM"|"LOW",
      "notes": string|null                    // 1 sentence at most, or null
    }
  ]
}

Rules:
- One item per direction. Use the same field_id we give you.
- If no deadline is provided, set deadline_date=null.
- Action must be plain English (no legalese), starting with a verb (e.g. "File counter affidavit").
"""


def _llm_action_items(
    directions: list[ExtractedField],
    timeline_index: dict[str, ExtractedField],
    case_number: str | None,
) -> list[ActionItem]:
    user_lines = ["Verified directions:"]
    for d in directions:
        text = str(d.verified_value or d.value or "")
        timeline = timeline_index.get(d.field_id)
        deadline_text = ""
        if timeline and isinstance(timeline.value, dict):
            deadline_text = (
                f" deadline_text='{timeline.value.get('deadline_text')}'"
                f" deadline_date='{timeline.value.get('deadline_date')}'"
            )
        risk = d.risk or "MEDIUM"
        user_lines.append(f"- field_id={d.field_id} risk={risk}{deadline_text} text=\"{text}\"")

    user_lines.append("")
    user_lines.append(f"Case number (if known): {case_number or 'n/a'}")
    response = llm.chat_json(LLM_SYSTEM_PLAN, "\n".join(user_lines))
    items_raw = response.get("items") or []

    out: list[ActionItem] = []
    field_index = {d.field_id: d for d in directions}
    for raw in items_raw:
        field_id = raw.get("field_id")
        if field_id not in field_index:
            continue
        deadline = _parse_iso_date(raw.get("deadline_date"))
        risk: RiskLiteral = raw.get("risk") if raw.get("risk") in ("HIGH", "MEDIUM", "LOW") else "MEDIUM"
        out.append(
            ActionItem(
                item_id=str(uuid.uuid4()),
                case_number=case_number,
                field_id=field_id,
                action=str(raw.get("action") or "Comply with the direction"),
                responsible_department=str(raw.get("responsible_department") or "Law Department"),
                deadline_date=deadline,
                status=_bucket_status(deadline, risk),
                risk=risk,
                notes=raw.get("notes") if isinstance(raw.get("notes"), str) else None,
            )
        )
    return out


def _value_for(extraction: Extraction, field_id: str) -> Any | None:
    for f in extraction.fields:
        if f.field_id == field_id:
            return f.verified_value if f.verdict in ("APPROVED", "EDITED") and f.verified_value is not None else f.value
    return None


def _parse_iso_date(raw: Any) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw))
    except (TypeError, ValueError):
        return None
