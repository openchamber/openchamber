import { MarkdownContent } from "@/components/chat/MarkdownRendererImpl";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { markdownLinkStates } from "../../../src/ui/markdown-link.states";
import { Tagger } from "./tag";

const states = markdownLinkStates.filter((state) => !state.behaviorOnly);

function tag(root: HTMLElement) {
  for (const state of states) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const target = state.kind === "code" ? frame?.querySelector('code[data-streamdown="inline-code"]') : frame?.querySelector("a[href]");
    target?.setAttribute("data-testid", state.id);
  }
}

export function MarkdownLinkFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {states.map((state) => (
            <div key={state.id} data-testid={`${state.id}-frame`} style={{ width: 420 }}>
              <MarkdownContent content={state.markdown} enableFileReferences={false} />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
