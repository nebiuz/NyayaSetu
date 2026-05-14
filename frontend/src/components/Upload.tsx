import { useState } from "react";
import { uploadPdf } from "../api";
import type { Document } from "../types";

type Props = {
  onUploaded: (doc: Document) => void;
  onError: (msg: string) => void;
};

export function Upload({ onUploaded, onError }: Props) {
  const [busy, setBusy] = useState(false);

  async function handleFile(file: File) {
    if (!file) return;
    setBusy(true);
    onError("");
    try {
      const doc = await uploadPdf(file);
      onUploaded(doc);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="upload-card">
      <h1>Upload a PDF</h1>
      <p>
        Choose a digital court judgment or order PDF. The text will be extracted line-by-line with
        the exact PDF coordinates of each line so you can edit and verify against the source.
      </p>
      <label className={`drop-zone ${busy ? "drop-zone--busy" : ""}`}>
        <input
          type="file"
          accept="application/pdf"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
        <span>{busy ? "Extracting…" : "Click or drop a PDF here"}</span>
      </label>
      <p className="hint">
        Scanned PDFs are not supported in this build — the backend will reject them with a 422
        error.
      </p>
    </div>
  );
}
