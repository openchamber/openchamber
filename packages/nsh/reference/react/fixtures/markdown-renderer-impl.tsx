import { MarkdownContent, MarkdownRenderer, SimpleMarkdownRenderer } from "@/components/chat/MarkdownRendererImpl";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { markdownRendererImplStates } from "../../../src/ui/markdown-renderer-impl.states";
import type { MarkdownRendererImplState } from "../../../src/ui/markdown-renderer-impl.states";
import { Tagger } from "./tag";

function Markdown({ state }: { state: MarkdownRendererImplState }) {
  if (state.render === "renderer") {
    return <MarkdownRenderer content={state.content} messageId={`msg_${state.id}`} isAnimated={false} variant={state.variant} isStreaming={state.isStreaming} />;
  }
  if (state.render === "simple") {
    return <SimpleMarkdownRenderer content={state.content} allowRawHtml={state.allowRawHtml} frontmatter={state.frontmatter} />;
  }
  return <MarkdownContent content={state.content} variant={state.variant} mode={state.isStreaming ? "streaming" : "static"} isStreaming={state.isStreaming} allowRawHtml={state.allowRawHtml} />;
}

function tag(root: HTMLElement) {
  for (const { id } of markdownRendererImplStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const content = frame?.querySelector("[data-markdown-content]");
    if (!content) continue;
    content.setAttribute("data-testid", id);
    content.querySelector("[data-oc-streamdown]")?.setAttribute("data-testid", `${id}-document`);
    content.querySelectorAll(".katex").forEach((formula, index) => formula.setAttribute("data-testid", `${id}-formula-${index}`));
  }
}

export function MarkdownRendererImplFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {markdownRendererImplStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Markdown state={state} />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
