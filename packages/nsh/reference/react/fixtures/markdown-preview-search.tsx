import { useCallback, useRef, useState } from "react";

import { MarkdownPreviewSearch } from "@/components/views/MarkdownPreviewSearch";
import { I18nProvider } from "@/lib/i18n";

import { MARKDOWN_PREVIEW_SEARCH_HEIGHT, markdownPreviewSearchStates } from "../../../src/ui/markdown-preview-search.states";
import type { MarkdownPreviewSearchState } from "../../../src/ui/markdown-preview-search.states";
import { Tagger } from "./tag";

const PARTS = ["previous", "next", "close"];

function tagParts(root: HTMLElement) {
  for (const { id } of markdownPreviewSearchStates) {
    const bar = root.querySelector(`[data-testid="${id}"]`);
    if (!bar) continue;
    bar.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    bar.querySelector("[aria-live]")?.setAttribute("data-testid", `${id}-count`);
    bar.querySelectorAll("button").forEach((button, at) => {
      if (PARTS[at]) button.setAttribute("data-testid", `${id}-${PARTS[at]}`);
    });
  }
}

function Preview({ state }: { state: MarkdownPreviewSearchState }) {
  const { id, width, direction, text } = state;
  const container = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.props.open);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width, height: MARKDOWN_PREVIEW_SEARCH_HEIGHT }}>
      <div ref={container}>
        <p data-testid={`${id}-preview`} className="p-4 pt-14 text-[14px] leading-[24px] text-foreground">{text}</p>
      </div>
      <MarkdownPreviewSearch containerRef={container} open={open} focusNonce={state.props.focusNonce} onOpenChange={setOpen} />
    </div>
  );
}

export function MarkdownPreviewSearchFixture() {
  const apply = useCallback((root: HTMLElement) => {
    for (const { id } of markdownPreviewSearchStates) {
      root.querySelector(`[data-testid="${id}-frame"] > div.absolute`)?.setAttribute("data-testid", id);
    }
    tagParts(root);
  }, []);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {markdownPreviewSearchStates.map((state) => <Preview key={state.id} state={state} />)}
        <Tagger apply={apply} />
      </div>
    </I18nProvider>
  );
}
