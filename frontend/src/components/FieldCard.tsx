import { useEffect, useRef, useState } from "react";
import type { ExtractedField, Verdict } from "../types";

type Props = {
  field: ExtractedField;
  active: boolean;
  onActivate: () => void;
  onVerify: (verdict: Verdict, value?: unknown) => void;
};

export function FieldCard({ field, active, onActivate, onVerify }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(displayValue(field));
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraft(displayValue(field));
  }, [field]);

  useEffect(() => {
    if (active && ref.current) {
      ref.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [active]);

  const conf = Math.round(field.confidence * 100);
  const confTier = conf >= 90 ? "high" : conf >= 70 ? "med" : "low";
  const verdictBadge =
    field.verdict === "APPROVED"
      ? "approved"
      : field.verdict === "EDITED"
        ? "edited"
        : field.verdict === "REJECTED"
          ? "rejected"
          : null;

  return (
    <div
      ref={ref}
      className={`field-card ${active ? "field-card--active" : ""} field-card--${field.verdict.toLowerCase()}`}
      onClick={() => onActivate()}
    >
      <div className="field-card-row">
        <span className="field-label-key">Field:</span>
        <span className="field-label-value">{field.field_label}</span>
        {verdictBadge ? (
          <span className={`verdict-badge verdict-badge--${verdictBadge}`}>
            {field.verdict}
          </span>
        ) : null}
      </div>
      <div className="field-card-row field-card-text">
        <span className="field-label-key">Text:</span>
        {editing ? (
          <textarea
            className="field-edit-input"
            value={String(draft)}
            onChange={(e) => setDraft(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            rows={3}
          />
        ) : (
          <span className="field-value-text">{displayValue(field) || "—"}</span>
        )}
      </div>
      <div className="field-card-meta">
        <span className={`confidence-pill confidence-pill--${confTier}`}>
          Confidence: <strong>{conf}%</strong>
        </span>
        {field.risk ? (
          <span className={`risk-pill risk-pill--${field.risk.toLowerCase()}`}>
            {field.risk === "HIGH" ? "Contempt Risk " : ""}
            {field.risk}
          </span>
        ) : null}
        {field.source_block_id ? (
          <span className="source-pill" title="Source span block id">
            ↳ {field.source_block_id}
          </span>
        ) : null}
      </div>
      <div className="field-card-actions" onClick={(e) => e.stopPropagation()}>
        {editing ? (
          <>
            <button
              className="btn-approve"
              onClick={() => {
                onVerify("EDITED", parseDraft(field, draft));
                setEditing(false);
              }}
            >
              Save edit
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setDraft(displayValue(field));
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="btn-approve" onClick={() => onVerify("APPROVED")}>
              ✓ Approve
            </button>
            <button className="btn-edit" onClick={() => setEditing(true)}>
              ✎ Edit
            </button>
            <button className="btn-reject" onClick={() => onVerify("REJECTED")}>
              ✕ Reject
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function displayValue(field: ExtractedField): string {
  const value = field.verdict === "EDITED" && field.verified_value != null
    ? field.verified_value
    : field.value;
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (field.category === "Timelines" && typeof value === "object") {
    const v = value as { deadline_text?: string; deadline_date?: string };
    return v.deadline_text || v.deadline_date || JSON.stringify(value);
  }
  return JSON.stringify(value);
}

function parseDraft(field: ExtractedField, draft: string): unknown {
  // Timelines store an object; on edit, keep it but update deadline_text.
  if (field.category === "Timelines" && typeof field.value === "object" && field.value) {
    return { ...(field.value as object), deadline_text: draft };
  }
  return draft;
}
