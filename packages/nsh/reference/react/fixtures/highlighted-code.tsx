import { HighlightedCode } from "@/components/code/HighlightedCode";

import { highlightedCodeStates } from "../../../src/ui/highlighted-code.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of highlightedCodeStates) {
    root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", id);
  }
}

export function HighlightedCodeFixture() {
  return (
    <LogoProviders>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {highlightedCodeStates.map(({ id, width, direction, props }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", flexDirection: "column" }}>
            <HighlightedCode
              code={props.code}
              language={props.language}
              wrap={props.wrap}
              preserveLineEndings={props.preserveLineEndings}
              style={props.transparent ? { background: "transparent" } : undefined}
            />
          </div>
        ))}
      </div>
    </LogoProviders>
  );
}
