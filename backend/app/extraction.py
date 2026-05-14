"""Structured extraction over a Document. Produces a list of ExtractedFields,
each with a source_block_id pointer and confidence score.

Two backends:
- `extract_with_llm`: OpenAI-compatible chat with strict JSON schema.
- `extract_rule_based`: regex-driven fallback so the system works without an API key.

The output shape is identical so the frontend doesn't care which path ran.
"""
from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime
from typing import Any

from app import llm
from app.models import (
    Block,
    Document,
    ExtractedField,
    Extraction,
)

logger = logging.getLogger("nyayasetu.extraction")


# ---------------------------------------------------------------------------
# Public entrypoint
# ---------------------------------------------------------------------------


def run_extraction(document: Document) -> Extraction:
    """Run the best-available extractor and return a normalised Extraction."""
    method = "rule"
    fields: list[ExtractedField] = []
    if llm.is_active():
        try:
            fields = extract_with_llm(document)
            method = "llm"
        except llm.LlmError as exc:
            logger.warning("LLM extraction failed, falling back to rules: %s", exc)
            fields = extract_rule_based(document)
    else:
        fields = extract_rule_based(document)

    aggregate = (
        round(sum(f.confidence for f in fields) / len(fields), 3) if fields else 0.0
    )
    return Extraction(
        extraction_id=str(uuid.uuid4()),
        document_id=document.document_id,
        fields=fields,
        aggregate_confidence=aggregate,
        method=method,
        created_at=datetime.utcnow(),
    )


# ---------------------------------------------------------------------------
# LLM path
# ---------------------------------------------------------------------------

LLM_SYSTEM = """You are a legal information extraction engine for Indian court judgments.
You extract structured information from a judgment that is given to you as a numbered list of
text blocks (one block per line, with a [block_id] prefix).

Return ONLY a single valid JSON object matching the schema below. No prose, no markdown.

For every value you extract, also return a `source_block_id` — the [block_id] from the input
that contains the value — and a `confidence` between 0.0 and 1.0. If you cannot find a value,
return it as null with `source_block_id: null` and `confidence: 0.0`. NEVER fabricate values.

Schema:
{
  "case_identity": {
    "case_number":   { "value": string|null, "source_block_id": string|null, "confidence": number },
    "court_name":    { "value": string|null, "source_block_id": string|null, "confidence": number },
    "date_of_order": { "value": string|null, "source_block_id": string|null, "confidence": number },
    "case_type":     { "value": "writ"|"appeal"|"revision"|"suo_moto"|"other"|null, "source_block_id": string|null, "confidence": number }
  },
  "parties": [
    { "role": "petitioner"|"respondent"|"other", "name": string, "source_block_id": string, "confidence": number }
  ],
  "directions": [
    { "id": string, "text": string, "source_block_id": string,
      "directed_at": "petitioner"|"respondent"|"both"|"other",
      "imperative_verb": string,
      "contempt_risk": "HIGH"|"MEDIUM"|"LOW",
      "confidence": number }
  ],
  "timelines": [
    { "direction_id": string, "deadline_text": string,
      "deadline_date": "YYYY-MM-DD"|null,
      "source_block_id": string, "confidence": number }
  ]
}

Direction extraction rules:
- A direction is an EXPLICIT order — uses verbs like "shall", "is directed", "is hereby ordered",
  "must", "is required to", "directed that", "ordered that".
- Do NOT extract observations, arguments, or findings.
- contempt_risk = HIGH if the judgment uses words like "contempt", "strict compliance", "personal liability",
  "coercive steps". Otherwise MEDIUM if it has a deadline, else LOW.
"""


def extract_with_llm(document: Document) -> list[ExtractedField]:
    """Call the LLM and flatten its structured response to ExtractedField rows."""
    user = _build_user_prompt(document)
    response = llm.chat_json(LLM_SYSTEM, user)
    return _flatten_llm_response(response, document)


def _build_user_prompt(document: Document) -> str:
    # Truncate to ~10k characters of text so we don't blow context limits on
    # large judgments while keeping enough for case identity + first directions.
    lines: list[str] = [
        f"Document filename: {document.filename}",
        f"Pages: {document.pages}",
        "",
        "Blocks:",
    ]
    total_chars = 0
    for b in document.blocks:
        line = f"[{b.block_id}] {b.text}"
        if total_chars + len(line) > 12000:
            lines.append(f"... ({len(document.blocks) - len(lines)} more blocks truncated)")
            break
        lines.append(line)
        total_chars += len(line)
    return "\n".join(lines)


def _flatten_llm_response(payload: dict[str, Any], document: Document) -> list[ExtractedField]:
    """Convert the nested LLM JSON into a flat list of ExtractedField rows."""
    valid_block_ids = {b.block_id for b in document.blocks}
    out: list[ExtractedField] = []

    def add(
        *,
        field_id: str,
        field_label: str,
        category: str,
        value: Any,
        source_block_id: str | None,
        confidence: float,
        risk: str | None = None,
    ) -> None:
        # Defensive: drop fabricated source spans the LLM may have hallucinated.
        if source_block_id and source_block_id not in valid_block_ids:
            source_block_id = None
            confidence = min(confidence, 0.5)
        out.append(
            ExtractedField(
                field_id=field_id,
                field_label=field_label,
                category=category,
                value=value,
                source_block_id=source_block_id,
                confidence=max(0.0, min(1.0, float(confidence or 0.0))),
                risk=risk if risk in ("HIGH", "MEDIUM", "LOW") else None,
            )
        )

    ci = payload.get("case_identity", {}) or {}
    for key, label in [
        ("case_number", "Case Number"),
        ("court_name", "Court"),
        ("date_of_order", "Date of Order"),
        ("case_type", "Case Type"),
    ]:
        node = ci.get(key) or {}
        add(
            field_id=f"ci.{key}",
            field_label=label,
            category="Case Identity",
            value=node.get("value"),
            source_block_id=node.get("source_block_id"),
            confidence=node.get("confidence", 0.0),
        )

    for i, p in enumerate(payload.get("parties", []) or []):
        add(
            field_id=f"party.{i}",
            field_label=f"{(p.get('role') or 'party').title()}",
            category="Parties",
            value=p.get("name"),
            source_block_id=p.get("source_block_id"),
            confidence=p.get("confidence", 0.0),
        )

    directions = payload.get("directions", []) or []
    for d in directions:
        add(
            field_id=f"direction.{d.get('id') or str(uuid.uuid4())[:8]}",
            field_label="Court Direction",
            category="Directions",
            value=d.get("text"),
            source_block_id=d.get("source_block_id"),
            confidence=d.get("confidence", 0.0),
            risk=d.get("contempt_risk"),
        )

    for t in payload.get("timelines", []) or []:
        ddir = t.get("direction_id")
        suffix = ddir or str(uuid.uuid4())[:8]
        add(
            field_id=f"timeline.{suffix}",
            field_label="Deadline",
            category="Timelines",
            value={
                "deadline_text": t.get("deadline_text"),
                "deadline_date": t.get("deadline_date"),
                "direction_id": ddir,
            },
            source_block_id=t.get("source_block_id"),
            confidence=t.get("confidence", 0.0),
        )

    return out


# ---------------------------------------------------------------------------
# Rule-based fallback (no API key needed)
# ---------------------------------------------------------------------------

CASE_NUMBER_PATTERNS = [
    re.compile(r"\b(W\.?P\.?\s*\([CMS]\)\s*\d+\s*/\s*\d{4})", re.IGNORECASE),
    re.compile(r"\b(CRM[-\s]?M[-\s]?\d+[-\s]?\d{4})", re.IGNORECASE),
    re.compile(r"\b(R\.?S\.?A\.?[-\s]?\d+[-\s]?\d{4}(?:\s*\(O&M\))?)", re.IGNORECASE),
    re.compile(r"\b(C\.?M\.?\s*No\.?\s*\d+\s*of\s*\d{4})", re.IGNORECASE),
]
DATE_PATTERNS = [
    re.compile(r"\bDate of (?:order|decision)\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})", re.IGNORECASE),
    re.compile(r"\b(\d{1,2}[./-]\d{1,2}[./-]\d{4})\b"),
]
COURT_PATTERNS = [
    re.compile(r"(IN\s+THE\s+HIGH\s+COURT[^\n]*)", re.IGNORECASE),
    re.compile(r"(SUPREME\s+COURT\s+OF\s+INDIA[^\n]*)", re.IGNORECASE),
]
DIRECTION_TRIGGERS = [
    "shall", "is directed", "is hereby directed", "is ordered",
    "is hereby ordered", "must", "is required to", "directed that", "ordered that",
    "renotify", "directed to file", "to be filed",
]
PARTY_HINT_PATTERNS = [
    re.compile(r"(?:^|\n)\s*([A-Z][A-Za-z\s,&.()'\-]{2,80})\s+\.+\s*Petitioner", re.IGNORECASE),
    re.compile(r"(?:^|\n)\s*([A-Z][A-Za-z\s,&.()'\-]{2,80})\s+\.+\s*Respondent", re.IGNORECASE),
]
CONTEMPT_TRIGGERS = ["contempt", "strict compliance", "personal liability", "coercive steps"]


def extract_rule_based(document: Document) -> list[ExtractedField]:
    out: list[ExtractedField] = []
    by_id = {b.block_id: b for b in document.blocks}

    case_number, case_block = _first_match(document.blocks, CASE_NUMBER_PATTERNS)
    out.append(
        _field("ci.case_number", "Case Number", "Case Identity",
               case_number, case_block, 0.85 if case_number else 0.0)
    )

    court_name, court_block = _first_match(document.blocks, COURT_PATTERNS)
    out.append(
        _field("ci.court_name", "Court", "Case Identity",
               court_name, court_block, 0.9 if court_name else 0.0)
    )

    date_value, date_block = _first_match(document.blocks, DATE_PATTERNS, group=1)
    out.append(
        _field("ci.date_of_order", "Date of Order", "Case Identity",
               date_value, date_block, 0.7 if date_value else 0.0)
    )

    out.append(
        _field("ci.case_type", "Case Type", "Case Identity",
               _guess_case_type(case_number), None, 0.6 if case_number else 0.0)
    )

    # Parties — scan the full text once
    full = "\n".join(b.text for b in document.blocks)
    for i, (label, pattern) in enumerate(
        [("Petitioner", PARTY_HINT_PATTERNS[0]), ("Respondent", PARTY_HINT_PATTERNS[1])]
    ):
        m = pattern.search(full)
        if not m:
            continue
        name = m.group(1).strip().strip(".")
        block_id = _block_containing(document.blocks, name)
        out.append(
            ExtractedField(
                field_id=f"party.{i}",
                field_label=label,
                category="Parties",
                value=name,
                source_block_id=block_id,
                confidence=0.7 if block_id else 0.4,
            )
        )

    # Directions — find sentences/lines whose text contains a trigger verb.
    direction_count = 0
    for b in document.blocks:
        lower = b.text.lower()
        if any(t in lower for t in DIRECTION_TRIGGERS) and len(b.text) > 25:
            risk: str
            if any(c in lower for c in CONTEMPT_TRIGGERS):
                risk = "HIGH"
            elif re.search(r"\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b", b.text):
                risk = "MEDIUM"
            else:
                risk = "LOW"
            out.append(
                ExtractedField(
                    field_id=f"direction.r{direction_count}",
                    field_label="Court Direction",
                    category="Directions",
                    value=b.text,
                    source_block_id=b.block_id,
                    confidence=0.7,
                    risk=risk,
                )
            )
            direction_count += 1
            if direction_count >= 6:
                break

    # Timelines — for each direction with a date in it, surface that date
    for f in [x for x in out if x.category == "Directions"]:
        text = str(f.value or "")
        m = re.search(r"\b(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b", text)
        if not m:
            continue
        deadline_text = m.group(1)
        out.append(
            ExtractedField(
                field_id=f"timeline.{f.field_id.split('.', 1)[1]}",
                field_label="Deadline",
                category="Timelines",
                value={
                    "deadline_text": deadline_text,
                    "deadline_date": _normalise_date(deadline_text),
                    "direction_id": f.field_id,
                },
                source_block_id=f.source_block_id,
                confidence=0.65,
            )
        )

    return out


def _field(
    field_id: str,
    label: str,
    category: str,
    value: Any,
    source_block_id: str | None,
    confidence: float,
    risk: str | None = None,
) -> ExtractedField:
    return ExtractedField(
        field_id=field_id,
        field_label=label,
        category=category,
        value=value,
        source_block_id=source_block_id,
        confidence=confidence,
        risk=risk,  # type: ignore[arg-type]
    )


def _first_match(
    blocks: list[Block], patterns: list[re.Pattern[str]], group: int = 1
) -> tuple[str | None, str | None]:
    for b in blocks:
        for p in patterns:
            m = p.search(b.text)
            if m:
                return m.group(group).strip(), b.block_id
    return None, None


def _block_containing(blocks: list[Block], needle: str) -> str | None:
    needle_low = needle.lower()
    for b in blocks:
        if needle_low in b.text.lower():
            return b.block_id
    return None


def _guess_case_type(case_number: str | None) -> str | None:
    if not case_number:
        return None
    n = case_number.upper().replace(" ", "")
    if n.startswith("W.P") or n.startswith("WP"):
        return "writ"
    if "RSA" in n or "SLP" in n:
        return "appeal"
    if "CRM" in n:
        return "appeal"
    return "other"


def _normalise_date(raw: str) -> str | None:
    """Best-effort DD-MM-YYYY/DD.MM.YYYY → ISO."""
    parts = re.split(r"[./\-]", raw)
    if len(parts) != 3:
        return None
    d, m, y = parts
    if len(y) == 2:
        y = "20" + y if int(y) < 50 else "19" + y
    try:
        return f"{int(y):04d}-{int(m):02d}-{int(d):02d}"
    except ValueError:
        return None
