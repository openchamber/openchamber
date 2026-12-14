import { CopyToolOutputButton } from "@/components/chat/message/parts/toolRow/CopyToolOutputButton";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n";

import { COPY_TOOL_OUTPUT_FAILURE, copyToolOutputButtonStates } from "../../../src/ui/copy-tool-output-button.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: { writeText: (text: string) => (text === COPY_TOOL_OUTPUT_FAILURE ? Promise.reject(new Error("denied")) : Promise.resolve()) },
});
document.execCommand = () => false;

function tag(root: HTMLElement) {
  for (const { id } of copyToolOutputButtonStates) {
    const button = root.querySelector(`[data-testid="${id}-frame"] button`);
    button?.setAttribute("data-testid", id);
    button?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
  }
}

export function CopyToolOutputButtonFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {copyToolOutputButtonStates.map(({ id, direction, output }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width: 160, display: "flex", flexDirection: "row", alignItems: "flex-start" }}>
            <CopyToolOutputButton output={output} />
          </div>
        ))}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
