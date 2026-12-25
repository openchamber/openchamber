import { useState } from "react";

import ToolOutputDialog from "@/components/chat/message/ToolOutputDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";

import { TOOL_OUTPUT_FRAME, toolOutputDialogState } from "../../../src/ui/tool-output-dialog.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function ToolOutputFrame({ unit }: { unit: string }) {
  const state = toolOutputDialogState(unit);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(true);
  const tag = (root: HTMLElement) => {
    if (!state) return;
    const popup = root.querySelector('[role="dialog"]') ?? frame?.querySelector('.flex-col[style*="width"]') ?? null;
    popup?.setAttribute("data-testid", state.id);
  };
  return (
    <div ref={setFrame} style={{ ...TOOL_OUTPUT_FRAME, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
      {frame && state ? (
        <LogoProviders>
          <TooltipProvider>
            <OverlayContainerContext.Provider value={frame}>
              <Tagger apply={tag} />
              <ToolOutputDialog popup={{ ...state.popup, open }} isMobile={false} onOpenChange={setOpen} />
            </OverlayContainerContext.Provider>
          </TooltipProvider>
        </LogoProviders>
      ) : null}
    </div>
  );
}

export const ToolOutputDialogFixture = () => <ToolOutputFrame unit="tool-output-dialog" />;
export const ToolOutputDialogInputFixture = () => <ToolOutputFrame unit="tool-output-dialog-input" />;
export const ToolOutputDialogEmptyFixture = () => <ToolOutputFrame unit="tool-output-dialog-empty" />;
export const ToolOutputDialogJsonFixture = () => <ToolOutputFrame unit="tool-output-dialog-json" />;
export const ToolOutputDialogLongJsonFixture = () => <ToolOutputFrame unit="tool-output-dialog-long-json" />;
export const ToolOutputDialogLongTextFixture = () => <ToolOutputFrame unit="tool-output-dialog-long-text" />;
export const ToolOutputDialogImageFixture = () => <ToolOutputFrame unit="tool-output-dialog-image" />;
export const ToolOutputDialogMermaidFixture = () => <ToolOutputFrame unit="tool-output-dialog-mermaid" />;
