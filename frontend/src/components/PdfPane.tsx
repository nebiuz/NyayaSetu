import { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.mjs?worker";
import { pdfUrl } from "../api";
import type { Block, PageSize } from "../types";

pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();

type Props = {
  documentId: string;
  blocks: Block[];
  pageSizes: PageSize[];
  activeBlockId: string | null;
  onActivate: (blockId: string) => void;
};

const PAGE_GAP = 16;
const TARGET_PAGE_WIDTH = 900;

export function PdfPane({ documentId, blocks, pageSizes, activeBlockId, onActivate }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [renderedPages, setRenderedPages] = useState<RenderedPage[]>([]);
  const [containerWidth, setContainerWidth] = useState(TARGET_PAGE_WIDTH);
  const [visiblePage, setVisiblePage] = useState(1);

  const blocksByPage = useMemo(() => groupByPage(blocks), [blocks]);
  const totalPages = pageSizes.length;

  // Track container width so the canvas can scale to it.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(Math.max(320, el.clientWidth - 32));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF + render pages whenever the documentId or width changes.
  useEffect(() => {
    let cancelled = false;
    const url = pdfUrl(documentId);

    (async () => {
      const loading = pdfjsLib.getDocument({ url });
      const pdf = await loading.promise;
      const next: RenderedPage[] = [];

      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = containerWidth / baseViewport.width;
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;

        next.push({ pageNum: i, canvas, viewport });
      }

      if (!cancelled) setRenderedPages(next);
    })().catch((err) => {
      console.error("PDF render failed", err);
    });

    return () => {
      cancelled = true;
    };
  }, [documentId, containerWidth]);

  // Mount each page's canvas under its page wrapper.
  useEffect(() => {
    for (const rp of renderedPages) {
      const wrap = pageRefs.current[rp.pageNum - 1];
      if (!wrap) continue;
      const existing = wrap.querySelector("canvas");
      if (existing) wrap.removeChild(existing);
      wrap.insertBefore(rp.canvas, wrap.firstChild);
    }
  }, [renderedPages]);

  // Scroll active block into view when it changes.
  useEffect(() => {
    if (!activeBlockId) return;
    const block = blocks.find((b) => b.block_id === activeBlockId);
    if (!block) return;
    const rp = renderedPages.find((p) => p.pageNum === block.page);
    if (!rp) return;
    const wrap = pageRefs.current[block.page - 1];
    if (!wrap) return;
    const rect = bboxToRect(
      block.bbox,
      rp.viewport,
      pageSizes[block.page - 1].height,
    );
    const scroll = containerRef.current;
    if (!scroll) return;
    const wrapRect = wrap.getBoundingClientRect();
    const scrollRect = scroll.getBoundingClientRect();
    const wrapTopWithinScroll = wrapRect.top - scrollRect.top + scroll.scrollTop;
    const targetTop = wrapTopWithinScroll + rect.top - 120;
    scroll.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    setVisiblePage(block.page);
  }, [activeBlockId, renderedPages, blocks]);

  // Track which page is most prominently visible while the user scrolls.
  useEffect(() => {
    const scroll = containerRef.current;
    if (!scroll) return;
    const onScroll = () => {
      const scrollMid = scroll.scrollTop + scroll.clientHeight / 2;
      let bestPage = 1;
      let bestDist = Infinity;
      for (let i = 0; i < pageRefs.current.length; i++) {
        const wrap = pageRefs.current[i];
        if (!wrap) continue;
        const wrapRect = wrap.getBoundingClientRect();
        const scrollRect = scroll.getBoundingClientRect();
        const wrapTop = wrapRect.top - scrollRect.top + scroll.scrollTop;
        const wrapMid = wrapTop + wrap.offsetHeight / 2;
        const dist = Math.abs(wrapMid - scrollMid);
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = i + 1;
        }
      }
      setVisiblePage(bestPage);
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => scroll.removeEventListener("scroll", onScroll);
  }, [renderedPages]);

  function jumpToPage(page: number) {
    const target = Math.max(1, Math.min(totalPages, page));
    const wrap = pageRefs.current[target - 1];
    const scroll = containerRef.current;
    if (!wrap || !scroll) return;
    const wrapRect = wrap.getBoundingClientRect();
    const scrollRect = scroll.getBoundingClientRect();
    const wrapTopWithinScroll = wrapRect.top - scrollRect.top + scroll.scrollTop;
    scroll.scrollTo({ top: Math.max(0, wrapTopWithinScroll - 16), behavior: "smooth" });
    setVisiblePage(target);
  }

  return (
    <div className="pdf-pane-inner">
      <div className="pdf-toolbar">
        <button
          type="button"
          onClick={() => jumpToPage(visiblePage - 1)}
          disabled={visiblePage <= 1}
          aria-label="Previous page"
        >
          ‹ Prev
        </button>
        <span className="pdf-page-indicator">
          Page <strong>{visiblePage}</strong> of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => jumpToPage(visiblePage + 1)}
          disabled={visiblePage >= totalPages}
          aria-label="Next page"
        >
          Next ›
        </button>
      </div>
      <div className="pdf-scroll" ref={containerRef}>
        <div className="pdf-stack" style={{ gap: PAGE_GAP }}>
        {pageSizes.map((_size, idx) => {
          const pageNum = idx + 1;
          const rp = renderedPages.find((p) => p.pageNum === pageNum);
          const pageBlocks = blocksByPage.get(pageNum) ?? [];
          return (
            <div
              key={pageNum}
              ref={(el) => {
                pageRefs.current[pageNum - 1] = el;
              }}
              className="pdf-page"
              style={
                rp
                  ? { width: rp.viewport.width, height: rp.viewport.height }
                  : { width: containerWidth, height: containerWidth * 1.4 }
              }
            >
              {rp ? (
                <svg
                  className="pdf-overlay"
                  width={rp.viewport.width}
                  height={rp.viewport.height}
                  viewBox={`0 0 ${rp.viewport.width} ${rp.viewport.height}`}
                >
                  {pageBlocks.map((block) => {
                    const r = bboxToRect(
                      block.bbox,
                      rp.viewport,
                      pageSizes[pageNum - 1].height,
                    );
                    const active = block.block_id === activeBlockId;
                    return (
                      <rect
                        key={block.block_id}
                        x={r.left - 1}
                        y={r.top - 1}
                        width={r.width + 2}
                        height={r.height + 2}
                        rx={2}
                        className={`hl ${active ? "hl--active" : ""} ${
                          block.edited ? "hl--edited" : ""
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onActivate(block.block_id);
                        }}
                      >
                        <title>{block.text}</title>
                      </rect>
                    );
                  })}
                </svg>
              ) : (
                <div className="pdf-page-loading">Rendering page {pageNum}…</div>
              )}
              <div className="pdf-page-num">Page {pageNum}</div>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

type RenderedPage = {
  pageNum: number;
  canvas: HTMLCanvasElement;
  viewport: pdfjsLib.PageViewport;
};

function groupByPage(blocks: Block[]): Map<number, Block[]> {
  const out = new Map<number, Block[]>();
  for (const b of blocks) {
    const list = out.get(b.page) ?? [];
    list.push(b);
    out.set(b.page, list);
  }
  return out;
}

function bboxToRect(
  bbox: [number, number, number, number],
  viewport: pdfjsLib.PageViewport,
  pageHeight: number,
) {
  // PyMuPDF returns bboxes in PDF-points with top-left origin (y-down).
  // PDF.js's convertToViewportPoint expects PDF user-space (bottom-left, y-up),
  // so flip Y first. This makes the highlight align with what PDF.js drew on
  // the canvas, regardless of page rotation or cropbox offset.
  const [x0, y0, x1, y1] = bbox;
  const [px0, py_top] = viewport.convertToViewportPoint(x0, pageHeight - y0);
  const [px1, py_bot] = viewport.convertToViewportPoint(x1, pageHeight - y1);
  return {
    left: Math.min(px0, px1),
    top: Math.min(py_top, py_bot),
    width: Math.abs(px1 - px0),
    height: Math.abs(py_top - py_bot),
  };
}
