import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { TOOLTIP_TRIGGER, tooltipStates } from "../../../src/ui/tooltip.states";
import { PortalsInFixture } from "./portals";

export function TooltipFixture() {
  return (
    <TooltipProvider delayDuration={300}>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 64, padding: "56px 64px", width: 760 }}>
        {tooltipStates.map((state) => (
          <Tooltip key={state.id} open={state.open}>
            <TooltipTrigger
              data-testid={`${state.id}-trigger`}
              style={{ ...TOOLTIP_TRIGGER, borderRadius: 7, border: "none", background: "var(--interactive-hover)", color: "var(--foreground)", font: "inherit", fontSize: 13 }}
            >
              {state.label}
            </TooltipTrigger>
            <TooltipContent data-testid={`${state.id}-content`} side={state.side} surface={state.surface} showArrow={state.arrow}>
              {state.content}
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
    </TooltipProvider>
  );
}
