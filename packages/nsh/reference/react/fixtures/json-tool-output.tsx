import { useLayoutEffect, useRef } from "react";

import { JsonToolOutput } from "@/components/chat/message/parts/toolRow/JsonToolOutput";
import { tryParseJsonOutput } from "@/components/chat/message/toolRenderers";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { jsonToolOutputStates } from "../../../src/ui/json-tool-output.states";

const MODES = ["summary", "formatted", "raw"] as const;

function tag(root: HTMLElement) {
  for (const { id } of jsonToolOutputStates) {
    const unit = root.querySelector(`[data-testid="${id}"]`);
    const buttons = unit?.firstElementChild?.firstElementChild?.querySelectorAll("button");
    buttons?.forEach((button, index) => {
      const mode = MODES[index];
      if (mode) button.setAttribute("data-testid", `${id}-${mode}`);
    });
  }
}

export function JsonToolOutputFixture() {
  useUIStore.setState({ toolJsonViewMode: "summary" });
  const root = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new MutationObserver(() => tag(node));
    tag(node);
    observer.observe(node, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div ref={root} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {jsonToolOutputStates.map(({ id, width, direction, renderedOutput }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <div data-testid={id}>
                <JsonToolOutput jsonResult={tryParseJsonOutput(renderedOutput)} renderedOutput={renderedOutput} />
              </div>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
