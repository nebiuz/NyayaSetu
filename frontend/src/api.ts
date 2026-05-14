import type {
  ActionPlan,
  Block,
  DashboardSummary,
  Document,
  DocumentSummary,
  Extraction,
  Verdict,
} from "./types";

const BASE = "/api";

async function expectOk(response: Response): Promise<Response> {
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = body?.detail ?? "";
    } catch {
      detail = await response.text();
    }
    throw new Error(detail || `${response.status} ${response.statusText}`);
  }
  return response;
}

export async function uploadPdf(file: File): Promise<Document> {
  const form = new FormData();
  form.append("file", file);
  const r = await fetch(`${BASE}/documents`, { method: "POST", body: form });
  await expectOk(r);
  return r.json();
}

export async function getDocument(documentId: string): Promise<Document> {
  const r = await fetch(`${BASE}/documents/${documentId}`);
  await expectOk(r);
  return r.json();
}

export async function updateBlock(
  documentId: string,
  blockId: string,
  text: string,
): Promise<Block> {
  const r = await fetch(`${BASE}/documents/${documentId}/blocks/${blockId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  await expectOk(r);
  return r.json();
}

export function pdfUrl(documentId: string): string {
  return `${BASE}/documents/${documentId}/pdf`;
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  const r = await fetch(`${BASE}/documents`);
  await expectOk(r);
  return r.json();
}

export async function runExtraction(documentId: string): Promise<Extraction> {
  const r = await fetch(`${BASE}/documents/${documentId}/extractions`, { method: "POST" });
  await expectOk(r);
  return r.json();
}

export async function getLatestExtraction(documentId: string): Promise<Extraction | null> {
  const r = await fetch(`${BASE}/documents/${documentId}/extractions/latest`);
  if (r.status === 404) return null;
  await expectOk(r);
  return r.json();
}

export async function verifyField(
  documentId: string,
  extractionId: string,
  fieldId: string,
  verdict: Verdict,
  verifiedValue?: unknown,
): Promise<Extraction> {
  const r = await fetch(
    `${BASE}/documents/${documentId}/extractions/${extractionId}/verify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        field_id: fieldId,
        verdict,
        verified_value: verifiedValue ?? null,
      }),
    },
  );
  await expectOk(r);
  return r.json();
}

export async function generateActionPlan(documentId: string): Promise<ActionPlan> {
  const r = await fetch(`${BASE}/documents/${documentId}/action-plan`, { method: "POST" });
  await expectOk(r);
  return r.json();
}

export async function getDashboard(): Promise<DashboardSummary> {
  const r = await fetch(`${BASE}/dashboard`);
  await expectOk(r);
  return r.json();
}
