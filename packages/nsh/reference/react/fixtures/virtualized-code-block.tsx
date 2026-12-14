import { useEffect, useState } from "react";

import { loadHighlights } from "@/components/chat/markdown/highlightsEngine";
import { VirtualizedCodeBlock } from "@/components/chat/message/parts/VirtualizedCodeBlock";

import { virtualizedCodeBlockStates } from "../../../src/ui/virtualized-code-block.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function tagCodeBlocks(root: HTMLElement) {
  for (const { id, props } of virtualizedCodeBlockStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const block = frame?.firstElementChild;
    const viewport = block?.querySelector(".overlay-scrollbar-target");
    if (!viewport) continue;
    block?.setAttribute("data-testid", id);
    viewport.setAttribute("data-testid", `${id}-viewport`);
    const virtualRows = viewport.querySelectorAll("[data-index]");
    if (viewport.firstElementChild?.getAttribute("style")?.includes("position: relative")) {
      for (const slot of virtualRows) {
        tagRow(id, slot.getAttribute("data-index"), slot.firstElementChild, props.showLineNumbers !== false);
      }
    } else {
      Array.from(viewport.children).forEach((row, index) => tagRow(id, index, row, props.showLineNumbers !== false));
    }
  }
}

function tagRow(id: string, index: string | number | null, row: Element | null, showLineNumbers: boolean) {
  const rowID = `${id}-row-${index}`;
  row?.setAttribute("data-testid", rowID);
  if (showLineNumbers) row?.firstElementChild?.setAttribute("data-testid", `${rowID}-number`);
}

export function VirtualizedCodeBlockFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void loadHighlights().then(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, []);

  if (!ready) return null;
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {virtualizedCodeBlockStates.map(({ id, width, direction, props: { lines, language, maxHeight, showLineNumbers, lineStyles } }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <VirtualizedCodeBlock
              lines={lines}
              language={language}
              maxHeight={maxHeight}
              showLineNumbers={showLineNumbers}
              lineStyles={lineStyles}
            />
          </div>
        ))}
      </div>
      <Tagger apply={tagCodeBlocks} />
    </LogoProviders>
  );
}
