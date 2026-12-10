import * as React from "react";

import { HoverTooltip } from "@/components/ui/row-tooltip";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";

import { ROW_CONTROL, rowTooltipStates } from "../../../src/ui/row-tooltip.states";
import { PortalsInFixture } from "./portals";

const controlStyle: React.CSSProperties = {
  ...ROW_CONTROL,
  borderRadius: 7,
  border: "none",
  background: "var(--interactive-hover)",
  color: "var(--foreground)",
  font: "inherit",
  fontSize: 13,
};

function OpenRowTooltip({ id, glyph, label, side }: { id: string; glyph: string; label: string; side: "top" | "bottom" }) {
  const [anchor, setAnchor] = React.useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button ref={setAnchor} type="button" data-testid={id} style={controlStyle}>{glyph}</button>
      {anchor ? (
        <Tooltip open>
          <TooltipContent data-testid={`${id}-tooltip`} anchor={anchor} side={side} sideOffset={6}>{label}</TooltipContent>
        </Tooltip>
      ) : null}
    </>
  );
}

export function RowTooltipFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "row", gap: 8, padding: "48px 48px" }}>
      <PortalsInFixture />
      {rowTooltipStates.map((state) =>
        state.open && state.label ? (
          <OpenRowTooltip key={state.id} id={state.id} glyph={state.glyph} label={state.label} side={state.side} />
        ) : state.label ? (
          <HoverTooltip key={state.id} label={state.label}>
            <button type="button" data-testid={state.id} style={controlStyle}>{state.glyph}</button>
          </HoverTooltip>
        ) : (
          <button key={state.id} type="button" data-testid={state.id} style={controlStyle}>{state.glyph}</button>
        ),
      )}
    </div>
  );
}
