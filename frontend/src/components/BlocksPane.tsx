import { useEffect, useMemo, useRef, useState } from "react";
import type { Block } from "../types";

type Props = {
  blocks: Block[];
  activeBlockId: string | null;
  onActivate: (blockId: string) => void;
  onBlockEdit: (blockId: string, text: string) => void;
};

export function BlocksPane({ blocks, activeBlockId, onActivate, onBlockEdit }: Props) {
  const groupedByPage = useMemo(() => {
    const groups = new Map<number, Block[]>();
    for (const b of blocks) {
      const list = groups.get(b.page) ?? [];
      list.push(b);
      groups.set(b.page, list);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0]);
  }, [blocks]);

  return (
    <div className="blocks-list">
      {groupedByPage.map(([page, pageBlocks]) => (
        <div key={page} className="blocks-page">
          <div className="blocks-page-label">Page {page}</div>
          {pageBlocks.map((block) => (
            <BlockRow
              key={block.block_id}
              block={block}
              active={block.block_id === activeBlockId}
              onActivate={onActivate}
              onBlockEdit={onBlockEdit}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

type BlockRowProps = {
  block: Block;
  active: boolean;
  onActivate: (blockId: string) => void;
  onBlockEdit: (blockId: string, text: string) => void;
};

function BlockRow({ block, active, onActivate, onBlockEdit }: BlockRowProps) {
  const [draft, setDraft] = useState(block.text);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Sync local state when external value changes (e.g. after PATCH).
  useEffect(() => {
    setDraft(block.text);
  }, [block.text]);

  // Scroll into view when this becomes the active block.
  useEffect(() => {
    if (active && rowRef.current) {
      rowRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [active]);

  // Auto-grow the textarea. Re-run on `active` too — the active CSS adds
  // padding/border, which shrinks the content area unless we recompute.
  // scrollHeight excludes border, but with box-sizing:border-box the inline
  // height includes it, so add the border back to avoid a 2px clip.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const cs = getComputedStyle(el);
    const border =
      (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    el.style.height = `${el.scrollHeight + border}px`;
  }, [draft, active]);

  function commit() {
    // Read the live DOM value to avoid stale closures when blur and input
    // events fire in the same task before React re-renders.
    const current = inputRef.current?.value ?? draft;
    if (current !== block.text) onBlockEdit(block.block_id, current);
  }

  return (
    <div
      ref={rowRef}
      className={[
        "block-row",
        active ? "block-row--active" : "",
        block.edited ? "block-row--edited" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={() => onActivate(block.block_id)}
    >
      <div className="block-meta">
        <span className="block-id">{block.block_id}</span>
        {block.edited ? <span className="block-badge">edited</span> : null}
      </div>
      <textarea
        ref={inputRef}
        value={draft}
        rows={1}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => onActivate(block.block_id)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            commit();
          }
        }}
        spellCheck={false}
      />
      {block.edited ? (
        <div className="block-original" title="Original text from PDF">
          original: {block.original_text}
        </div>
      ) : null}
    </div>
  );
}
