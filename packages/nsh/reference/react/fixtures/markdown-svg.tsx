import { useState } from "react";

import { MarkdownSvg } from "@/components/chat/markdown/MarkdownSvg";
import { MarkdownSvgFailureContext } from "@/components/chat/markdown/MarkdownPresentationContext";

import { markdownSvgStates } from "../../../src/ui/markdown-svg.states";
import type { MarkdownSvgState } from "../../../src/ui/markdown-svg.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of markdownSvgStates) {
    const block = root.querySelector(`[data-testid="${id}-frame"] > [data-streamdown="svg-block"]`);
    block?.setAttribute("data-testid", id);
    block?.querySelector("img")?.setAttribute("data-testid", `${id}-img`);
  }
}

function Frame({ state }: { state: MarkdownSvgState }) {
  const { id, width, direction, props, outcome } = state;
  const [failed, setFailed] = useState(false);

  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      {failed ? (
        <div data-testid={`${id}-failed`} className="h-4" />
      ) : (
        <MarkdownSvgFailureContext.Provider value={outcome === "failed" ? () => setFailed(true) : null}>
          <MarkdownSvg {...props} />
        </MarkdownSvgFailureContext.Provider>
      )}
    </div>
  );
}

export function MarkdownSvgFixture() {
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <Tagger apply={tag} />
      {markdownSvgStates.map((state) => <Frame key={state.id} state={state} />)}
    </div>
  );
}
