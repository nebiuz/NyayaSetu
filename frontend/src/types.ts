export type Bbox = [number, number, number, number];

export type Block = {
  block_id: string;
  page: number;
  bbox: Bbox;
  text: string;
  original_text: string;
  edited: boolean;
};

export type PageSize = {
  width: number;
  height: number;
};

export type Document = {
  document_id: string;
  filename: string;
  pages: number;
  page_sizes: PageSize[];
  blocks: Block[];
};

export type Verdict = "APPROVED" | "EDITED" | "REJECTED" | "PENDING";
export type Risk = "HIGH" | "MEDIUM" | "LOW";
export type Status = "URGENT" | "IN_PROGRESS" | "COMPLIED";

export type ExtractedField = {
  field_id: string;
  field_label: string;
  category: string;
  value: unknown;
  source_block_id: string | null;
  confidence: number;
  risk: Risk | null;
  verdict: Verdict;
  verified_value: unknown | null;
};

export type Extraction = {
  extraction_id: string;
  document_id: string;
  fields: ExtractedField[];
  aggregate_confidence: number;
  method: "llm" | "rule";
  created_at: string;
};

export type ActionItem = {
  item_id: string;
  case_number: string | null;
  field_id: string;
  action: string;
  responsible_department: string;
  deadline_date: string | null;
  status: Status;
  risk: Risk;
  notes: string | null;
};

export type ActionPlan = {
  plan_id: string;
  document_id: string;
  items: ActionItem[];
  created_at: string;
};

export type DashboardCard = ActionItem & {
  document_id: string;
  filename: string;
};

export type DashboardSummary = {
  active_cases: number;
  high_risk_cases: number;
  overall_risk_score: number;
  status_counts: Partial<Record<Status, number>>;
  cards: DashboardCard[];
};

export type DocumentSummary = {
  id: string;
  filename: string;
  pages: number;
  created_at: string;
};
