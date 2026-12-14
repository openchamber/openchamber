import { useLayoutEffect, useRef, useState } from "react";

import { DiffStickyScrollbar } from "@/components/views/DiffStickyScrollbar";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  diffBodyHeight,
  diffScrollLabelKey,
  diffScrollOffset,
  diffSplitColumns,
  diffSplitLabelKey,
  diffStickyScrollbarStates,
  diffViewportHeight,
  diffWrapLabelKey,
} from "../../../src/ui/diff-sticky-scrollbar.states";
import type { DiffStickyScrollbarState } from "../../../src/ui/diff-sticky-scrollbar.states";

function DiffFrame({ state }: { state: DiffStickyScrollbarState }) {
  const { id, width, direction, tall, interactive } = state;
  const [columns, setColumns] = useState(state.columns);
  const [offset, setOffset] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const { t } = useI18n();
  const bodyHeight = tall ? 100 : diffBodyHeight;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const host = document.createElement("diffs-container");
    host.style.cssText = "display: block; height: 100%;";
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const pre = document.createElement("pre");
    pre.style.cssText = "position: relative; margin: 0; height: 100%;";
    root.append(pre);
    container.append(host);
    preRef.current = pre;
    return () => {
      preRef.current = null;
      host.remove();
    };
  }, []);

  useLayoutEffect(() => {
    const pre = preRef.current;
    if (!pre) return;
    pre.replaceChildren(...(columns ?? []).map(({ id: columnID, left, clientWidth, scrollWidth }) => {
      const column = document.createElement("code");
      column.setAttribute("data-code", "");
      column.setAttribute(`data-${columnID}`, "");
      column.style.cssText = `position: absolute; top: 0; left: ${left}px; width: ${clientWidth}px; height: ${bodyHeight}px; overflow: hidden;`;
      const content = document.createElement("div");
      content.setAttribute("data-content", "");
      content.style.cssText = `width: ${scrollWidth}px; height: 100%; background: var(--muted);`;
      column.append(content);
      if (interactive && columnID === "unified") {
        column.addEventListener("scroll", () => setOffset(Math.round(column.scrollLeft)), { passive: true });
      }
      return column;
    }));
    return () => pre.replaceChildren();
  }, [bodyHeight, columns, interactive]);

  useLayoutEffect(() => {
    const bar = sectionRef.current?.querySelector<HTMLDivElement>(":scope > [aria-hidden=true]");
    if (!bar) return;
    const tag = () => {
      if (bar.hidden) delete bar.dataset.testid;
      else bar.dataset.testid = id;
      for (const [index, track] of Array.from(bar.children).entries()) {
        if (!(track instanceof HTMLElement)) continue;
        const column = columns?.[index];
        if (bar.hidden || track.hidden || !column) delete track.dataset.testid;
        else track.dataset.testid = `${id}-${column.id}`;
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });
    tag();
    return () => observer.disconnect();
  }, [columns, id]);

  return (
    <div data-testid={`${id}-frame`} style={{ width }} dir={direction}>
      <div tabIndex={-1} className="scrollbar-hidden" style={{ height: diffViewportHeight, overflowY: "auto" }}>
        <div ref={sectionRef} dir="ltr" style={{ position: "relative" }}>
          <div style={{ position: "relative", height: bodyHeight }}>
            {state.columns && <div ref={containerRef} style={{ height: "100%" }} />}
            {interactive && columns?.[0]?.id === "unified" && offset > 0 && (
              <div
                data-testid={`${id}-offset`}
                className="absolute top-0 start-0 h-1 bg-foreground pointer-events-none"
                style={{ width: Math.min(width, offset) }}
              />
            )}
          </div>
          <DiffStickyScrollbar containerRef={containerRef} />
        </div>
      </div>
      {interactive && (
        <div className="flex gap-2">
          <button type="button" data-testid={`${id}-scroll`} className="size-6 bg-muted" aria-label={t(diffScrollLabelKey)} onClick={() => {
            const column = preRef.current?.querySelector<HTMLElement>("[data-unified]");
            if (column) column.scrollLeft = diffScrollOffset;
          }} />
          <button type="button" data-testid={`${id}-split`} className="size-6 bg-muted" aria-label={t(diffSplitLabelKey)} onClick={() => {
            setOffset(0);
            setColumns(diffSplitColumns);
          }} />
          <button type="button" data-testid={`${id}-wrap`} className="size-6 bg-muted" aria-label={t(diffWrapLabelKey)} onClick={() => {
            setOffset(0);
            setColumns([]);
          }} />
        </div>
      )}
    </div>
  );
}

export function DiffStickyScrollbarFixture() {
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 p-4">
        {diffStickyScrollbarStates.map((state) => <DiffFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
