import { useCallback, useEffect, useState } from "react";
import { getDocument, updateBlock as apiUpdateBlock } from "./api";
import { Sidebar } from "./components/Sidebar";
import { Upload } from "./components/Upload";
import { VerificationQueue } from "./pages/VerificationQueue";
import { Workspace } from "./components/Workspace";
import { Dashboard } from "./pages/Dashboard";
import type { Block, Document } from "./types";

type View = "home" | "workspace" | "verify" | "dashboard";

export function App() {
  const [view, setView] = useState<View>("home");
  const [doc, setDoc] = useState<Document | null>(null);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Restore state from URL hash, e.g. #view=verify&doc=<uuid>
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const docId = params.get("doc");
    const v = params.get("view") as View | null;
    if (v === "dashboard") {
      setView("dashboard");
      return;
    }
    if (docId) {
      getDocument(docId)
        .then((d) => {
          setDoc(d);
          setActiveBlockId(d.blocks[0]?.block_id ?? null);
          setView(v && (v === "verify" || v === "workspace") ? v : "workspace");
        })
        .catch((e) => setError(`Could not load document: ${e.message}`));
    }
  }, []);

  // Sync view + doc to hash so navigation survives reloads.
  useEffect(() => {
    const params = new URLSearchParams();
    if (view !== "home") params.set("view", view);
    if (doc) params.set("doc", doc.document_id);
    const hash = params.toString();
    window.location.hash = hash ? hash : "";
  }, [view, doc?.document_id]);

  const handleUploaded = useCallback((d: Document) => {
    setDoc(d);
    setActiveBlockId(d.blocks[0]?.block_id ?? null);
    setView("workspace");
    setError(null);
  }, []);

  const handleBlockEdit = useCallback(
    async (blockId: string, text: string) => {
      if (!doc) return;
      try {
        const updated = await apiUpdateBlock(doc.document_id, blockId, text);
        setDoc((prev) =>
          prev
            ? {
              ...prev,
              blocks: prev.blocks.map((b) =>
                b.block_id === blockId ? (updated as Block) : b,
              ),
            }
            : prev,
        );
      } catch (e) {
        setError(`Save failed: ${(e as Error).message}`);
      }
    },
    [doc],
  );

  const handleReset = useCallback(() => {
    setDoc(null);
    setActiveBlockId(null);
    setView("home");
    setError(null);
  }, []);

  return (
    <div className="app">
      <Sidebar
        view={view}
        hasDoc={!!doc}
        onNavigate={(target) => {
          setView(target);
        }}
      />
      <div className="main">
        <header className="topbar">
          <span className="logo">NyayaSetu</span>
          <span className="subtitle">{titleFor(view)}</span>
          <div className="topbar-actions">
            {doc && view !== "home" ? (
              <span className="doc-pill" title={doc.filename}>
                {doc.filename}
              </span>
            ) : null}
            {doc ? (
              <button className="reset-btn" onClick={handleReset}>
                ← New PDF
              </button>
            ) : null}
          </div>
        </header>
        {error ? <div className="error-banner">{error}</div> : null}
        <div className="page-body">
          {view === "home" || (!doc && view !== "dashboard") ? (
            <Upload onUploaded={handleUploaded} onError={setError} />
          ) : view === "dashboard" ? (
            <Dashboard onOpenDocument={(d) => {
              setDoc(d);
              setActiveBlockId(d.blocks[0]?.block_id ?? null);
              setView("verify");
            }} />
          ) : view === "verify" && doc ? (
            <VerificationQueue
              document={doc}
              onError={setError}
            />
          ) : doc ? (
            <Workspace
              document={doc}
              activeBlockId={activeBlockId}
              onActivate={setActiveBlockId}
              onBlockEdit={handleBlockEdit}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function titleFor(view: View): string {
  switch (view) {
    case "home":
      return "Upload";
    case "workspace":
      return "Line Editor";
    case "verify":
      return "Legal Analysis · Verification Queue";
    case "dashboard":
      return "Department Dashboard";
  }
}
