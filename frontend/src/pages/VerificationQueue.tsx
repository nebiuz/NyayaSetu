import { useEffect, useMemo, useState } from "react";
import {
  generateActionPlan,
  getLatestExtraction,
  runExtraction,
  verifyField,
} from "../api";
import { PdfPane } from "../components/PdfPane";
import { FieldCard } from "../components/FieldCard";
import type { Document, ExtractedField, Extraction, Verdict } from "../types";

type Props = {
  document: Document;
  onError: (msg: string) => void;
};

export function VerificationQueue({ document: doc, onError }: Props) {
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"none" | "extracting" | "planning">("none");
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  // Load latest existing extraction on mount.
  useEffect(() => {
    let cancelled = false;
    getLatestExtraction(doc.document_id)
      .then((e) => {
        if (cancelled) return;
        setExtraction(e);
        if (e && e.fields[0]) setActiveFieldId(e.fields[0].field_id);
      })
      .catch((e) => onError(e.message));
    return () => {
      cancelled = true;
    };
  }, [doc.document_id, onError]);

  async function handleRunExtraction() {
    setBusy("extracting");
    onError("");
    setPlanNotice(null);
    try {
      const e = await runExtraction(doc.document_id);
      setExtraction(e);
      setActiveFieldId(e.fields[0]?.field_id ?? null);
    } catch (e) {
      onError(`Extraction failed: ${(e as Error).message}`);
    } finally {
      setBusy("none");
    }
  }

  async function handleVerify(fieldId: string, verdict: Verdict, value?: unknown) {
    if (!extraction) return;
    try {
      const updated = await verifyField(
        doc.document_id,
        extraction.extraction_id,
        fieldId,
        verdict,
        value,
      );
      setExtraction(updated);
    } catch (e) {
      onError((e as Error).message);
    }
  }

  async function handleGeneratePlan() {
    setBusy("planning");
    onError("");
    setPlanNotice(null);
    try {
      const plan = await generateActionPlan(doc.document_id);
      setPlanNotice(
        `Action plan generated: ${plan.items.length} item${
          plan.items.length === 1 ? "" : "s"
        }. Open the Dashboard to review.`,
      );
    } catch (e) {
      onError(`Plan generation failed: ${(e as Error).message}`);
    } finally {
      setBusy("none");
    }
  }

  const activeField = useMemo(
    () => extraction?.fields.find((f) => f.field_id === activeFieldId) ?? null,
    [extraction, activeFieldId],
  );

  // Map source_block_id ↔ block_id used by PdfPane.
  const sourceBlockId = activeField?.source_block_id ?? null;

  const counts = useMemo(() => countByVerdict(extraction?.fields ?? []), [extraction]);
  const approvedDirections = useMemo(
    () =>
      (extraction?.fields ?? []).filter(
        (f) =>
          f.category === "Directions" &&
          (f.verdict === "APPROVED" || f.verdict === "EDITED"),
      ).length,
    [extraction],
  );

  if (!extraction) {
    return (
      <div className="empty-state">
        <h2>Run AI extraction</h2>
        <p>
          Extract case identity, parties, court directions, and timelines from{" "}
          <strong>{doc.filename}</strong>. Each field comes with a confidence
          score and a clickable source-span pointer back to the PDF.
        </p>
        <button
          className="primary-btn"
          disabled={busy !== "none"}
          onClick={handleRunExtraction}
        >
          {busy === "extracting" ? "Extracting…" : "Run extraction"}
        </button>
      </div>
    );
  }

  return (
    <main className="verify-workspace">
      <section className="pane pane-pdf">
        <div className="pane-title">
          <span>Source PDF</span>
          <span className="pane-meta">
            {doc.filename} · {doc.pages} {doc.pages === 1 ? "page" : "pages"}
          </span>
        </div>
        <PdfPane
          documentId={doc.document_id}
          blocks={doc.blocks}
          pageSizes={doc.page_sizes}
          activeBlockId={sourceBlockId}
          onActivate={(blockId) => {
            // Reverse link: clicking the PDF picks the field whose source_block_id matches.
            const field = extraction.fields.find((f) => f.source_block_id === blockId);
            if (field) setActiveFieldId(field.field_id);
          }}
        />
      </section>

      <section className="pane pane-queue">
        <div className="pane-title">
          <span>Verification Queue</span>
          <span className="pane-meta">
            {counts.approved + counts.edited}/{extraction.fields.length} verified
          </span>
        </div>
        <div className="queue-toolbar">
          <span className="method-pill" title={`Backend method: ${extraction.method}`}>
            {extraction.method === "llm" ? "LLM" : "Rule-based"}
          </span>
          <button
            className="ghost-btn"
            onClick={handleRunExtraction}
            disabled={busy !== "none"}
          >
            {busy === "extracting" ? "Re-running…" : "Re-run extraction"}
          </button>
          <button
            className="primary-btn"
            disabled={busy !== "none" || approvedDirections === 0}
            onClick={handleGeneratePlan}
            title={
              approvedDirections === 0
                ? "Approve at least one direction first"
                : "Generate the action plan from approved directions"
            }
          >
            {busy === "planning" ? "Planning…" : "Generate action plan"}
          </button>
        </div>
        {planNotice ? <div className="plan-notice">{planNotice}</div> : null}

        <div className="queue-list">
          {groupByCategory(extraction.fields).map(([category, fields]) => (
            <div key={category} className="queue-group">
              <div className="queue-group-label">{category}</div>
              {fields.map((f) => (
                <FieldCard
                  key={f.field_id}
                  field={f}
                  active={f.field_id === activeFieldId}
                  onActivate={() => setActiveFieldId(f.field_id)}
                  onVerify={(verdict, value) => handleVerify(f.field_id, verdict, value)}
                />
              ))}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

function countByVerdict(fields: ExtractedField[]) {
  const acc = { approved: 0, edited: 0, rejected: 0, pending: 0 };
  for (const f of fields) {
    if (f.verdict === "APPROVED") acc.approved++;
    else if (f.verdict === "EDITED") acc.edited++;
    else if (f.verdict === "REJECTED") acc.rejected++;
    else acc.pending++;
  }
  return acc;
}

function groupByCategory(fields: ExtractedField[]): Array<[string, ExtractedField[]]> {
  const order = ["Case Identity", "Parties", "Directions", "Timelines"];
  const map = new Map<string, ExtractedField[]>();
  for (const f of fields) {
    const list = map.get(f.category) ?? [];
    list.push(f);
    map.set(f.category, list);
  }
  return [...map.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]);
    const ib = order.indexOf(b[0]);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}
