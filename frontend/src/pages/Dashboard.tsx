import { useEffect, useMemo, useState } from "react";
import { getDashboard, getDocument } from "../api";
import type { DashboardCard, DashboardSummary, Document, Status } from "../types";

type Props = {
  onOpenDocument: (doc: Document) => void;
};

export function Dashboard({ onOpenDocument }: Props) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getDashboard()
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  const columns = useMemo(() => bucketize(data?.cards ?? []), [data]);

  if (error) return <div className="error-banner">{error}</div>;
  if (!data) return <div className="empty-state"><p>Loading dashboard…</p></div>;

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <h2>Contempt Risk Radar</h2>
      </div>

      <div className="metrics-row">
        <MetricCard
          label="Active Cases"
          value={data.active_cases.toString()}
          tone="default"
        />
        <MetricCard
          label="High Risk Cases"
          value={data.high_risk_cases.toString()}
          tone="danger"
        />
        <MetricCard
          label="Cases by Status"
          value=""
          tone="default"
        >
          <StatusBars counts={data.status_counts} />
        </MetricCard>
        <MetricCard
          label="Overall Risk Score"
          value={`${Math.round(data.overall_risk_score * 100)}%`}
          tone="default"
        >
          <RiskGauge value={data.overall_risk_score} />
        </MetricCard>
      </div>

      <div className="kanban">
        <KanbanColumn
          title="Urgent Compliance (< 7 Days)"
          tone="urgent"
          cards={columns.URGENT}
          onOpen={openDoc}
        />
        <KanbanColumn
          title="In Progress"
          tone="progress"
          cards={columns.IN_PROGRESS}
          onOpen={openDoc}
        />
        <KanbanColumn
          title="Complied"
          tone="complied"
          cards={columns.COMPLIED}
          onOpen={openDoc}
        />
      </div>
    </div>
  );

  async function openDoc(card: DashboardCard) {
    try {
      const doc = await getDocument(card.document_id);
      onOpenDocument(doc);
    } catch (e) {
      setError((e as Error).message);
    }
  }
}

function bucketize(cards: DashboardCard[]): Record<Status, DashboardCard[]> {
  const out: Record<Status, DashboardCard[]> = { URGENT: [], IN_PROGRESS: [], COMPLIED: [] };
  for (const c of cards) out[c.status].push(c);
  return out;
}

function MetricCard({
  label,
  value,
  tone,
  children,
}: {
  label: string;
  value: string;
  tone: "default" | "danger";
  children?: React.ReactNode;
}) {
  return (
    <div className={`metric-card metric-card--${tone}`}>
      <div className="metric-label">
        <span>{label}</span>
        <span className="metric-info">i</span>
      </div>
      {value ? <div className="metric-value">{value}</div> : null}
      {children}
    </div>
  );
}

function StatusBars({ counts }: { counts: Partial<Record<Status, number>> }) {
  const max = Math.max(1, ...Object.values(counts).map((v) => v ?? 0));
  const order: Status[] = ["URGENT", "IN_PROGRESS", "COMPLIED"];
  return (
    <div className="status-bars">
      {order.map((s) => {
        const v = counts[s] ?? 0;
        const pct = (v / max) * 100;
        return (
          <div key={s} className="status-bar-col" title={`${s}: ${v}`}>
            <div
              className={`status-bar status-bar--${s.toLowerCase()}`}
              style={{ height: `${Math.max(8, pct)}%` }}
            />
            <span className="status-bar-label">{shortLabel(s)}</span>
          </div>
        );
      })}
    </div>
  );
}

function shortLabel(s: Status): string {
  return s === "URGENT" ? "Urg" : s === "IN_PROGRESS" ? "Prog" : "Comp";
}

function RiskGauge({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value));
  const angle = -90 + pct * 180; // -90° to +90°
  return (
    <div className="risk-gauge">
      <svg viewBox="0 0 100 60" width="100" height="60">
        <path
          d="M5 55 A 45 45 0 0 1 95 55"
          stroke="#e5e5ea"
          strokeWidth="8"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M5 55 A 45 45 0 0 1 95 55"
          stroke="url(#g)"
          strokeWidth="8"
          fill="none"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray={`${pct} 1`}
        />
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#34c759" />
            <stop offset="50%" stopColor="#ff9500" />
            <stop offset="100%" stopColor="#ff3b30" />
          </linearGradient>
        </defs>
        <line
          x1="50"
          y1="55"
          x2={50 + 38 * Math.cos((angle * Math.PI) / 180)}
          y2={55 + 38 * Math.sin((angle * Math.PI) / 180)}
          stroke="#1d1d1f"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function KanbanColumn({
  title,
  tone,
  cards,
  onOpen,
}: {
  title: string;
  tone: "urgent" | "progress" | "complied";
  cards: DashboardCard[];
  onOpen: (c: DashboardCard) => void;
}) {
  return (
    <div className={`kanban-col kanban-col--${tone}`}>
      <div className="kanban-col-header">
        <span className="kanban-col-title">{title}</span>
        <span className="kanban-col-count">{cards.length}</span>
      </div>
      <div className="kanban-col-list">
        {cards.length === 0 ? (
          <div className="kanban-empty">No items</div>
        ) : (
          cards.map((c) => (
            <article
              key={c.item_id}
              className={`kanban-card kanban-card--${tone}`}
              onClick={() => onOpen(c)}
            >
              <div className="kanban-card-row">
                <span className="kanban-key">Case:</span>
                <span className="kanban-val">{c.case_number ?? c.filename}</span>
              </div>
              <div className="kanban-card-row">
                <span className="kanban-key">Action:</span>
                <span className="kanban-val">{c.action}</span>
              </div>
              <div className="kanban-card-row">
                <span className="kanban-key">
                  {tone === "complied" ? "Status:" : "Risk:"}
                </span>
                {tone === "complied" ? (
                  <span className="status-badge status-badge--complied">✓ COMPLIED</span>
                ) : (
                  <span className={`risk-pill risk-pill--${c.risk.toLowerCase()}`}>
                    {c.risk === "HIGH" ? "⚠ HIGH" : c.risk}
                  </span>
                )}
              </div>
              <div className="kanban-card-footer">
                <span className="kanban-dept">{c.responsible_department}</span>
                {c.deadline_date ? (
                  <span className="kanban-date">📅 {formatDate(c.deadline_date)}</span>
                ) : null}
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return iso;
  }
}
