import { BlocksPane } from "./BlocksPane";
import { PdfPane } from "./PdfPane";
import type { Document } from "../types";

type Props = {
  document: Document;
  activeBlockId: string | null;
  onActivate: (blockId: string | null) => void;
  onBlockEdit: (blockId: string, text: string) => void;
};

export function Workspace({ document, activeBlockId, onActivate, onBlockEdit }: Props) {
  return (
    <main className="workspace">
      <section className="pane pane-pdf">
        <div className="pane-title">
          <span>Source PDF</span>
          <span className="pane-meta">
            {document.filename} · {document.pages} {document.pages === 1 ? "page" : "pages"}
          </span>
        </div>
        <PdfPane
          documentId={document.document_id}
          blocks={document.blocks}
          pageSizes={document.page_sizes}
          activeBlockId={activeBlockId}
          onActivate={onActivate}
        />
      </section>
      <section className="pane pane-blocks">
        <div className="pane-title">
          <span>Extracted text ({document.blocks.length} lines)</span>
          <span className="pane-meta">Click a line to highlight it in the PDF</span>
        </div>
        <BlocksPane
          blocks={document.blocks}
          activeBlockId={activeBlockId}
          onActivate={onActivate}
          onBlockEdit={onBlockEdit}
        />
      </section>
    </main>
  );
}
