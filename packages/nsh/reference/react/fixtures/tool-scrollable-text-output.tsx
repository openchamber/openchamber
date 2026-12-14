import { OpenCode } from "@opencode/client";

import { ToolScrollableTextOutput } from "@/components/chat/message/parts/toolRow/ToolScrollableTextOutput";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { toolScrollableTextOutputStates } from "../../../src/ui/tool-scrollable-text-output.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag, Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://tool-output.test", fetch: async () => new Response(null, { status: 503 }) });

const labels = { summary: "Show navigable JSON", formatted: "Show formatted JSON", raw: "Show raw JSON" };

function tagControls(root: HTMLElement) {
  for (const { id } of toolScrollableTextOutputStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    for (const [mode, label] of Object.entries(labels)) {
      frame?.querySelector(`button[aria-label="${label}"]`)?.setAttribute("data-testid", `${id}-${mode}`);
    }
  }
}

export function ToolScrollableTextOutputFixture() {
  useUIStore.setState({ toolJsonViewMode: "summary" });
  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory="/repo">
        <TooltipProvider>
          <Tagger apply={tagControls} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {toolScrollableTextOutputStates.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <Tag id={id}>
                  <ToolScrollableTextOutput {...props} onShowPopup={() => undefined} />
                </Tag>
              </div>
            ))}
          </div>
        </TooltipProvider>
      </SyncProvider>
    </LogoProviders>
  );
}
