import { useLayoutEffect, useRef } from "react";

import { OverlayScrollbar } from "@/components/ui/OverlayScrollbar";
import { useUIStore } from "@/stores/useUIStore";

import { COLUMN_WIDTH, overlayScrollStates, ROW_HEIGHT, type OverlayScrollState } from "../../../src/ui/overlay-scrollbar/overlay-scrollbar.states";

useUIStore.getState().setAlwaysShowScrollbars(true);

function Scroller({ state }: { state: OverlayScrollState }) {
  const scroller = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const vertical = state.axis === "vertical";
  useLayoutEffect(() => {
    const thumb = frame.current?.querySelector(`[data-overlay-scrollbar-thumb="${state.axis}"]`);
    if (thumb instanceof HTMLElement) thumb.dataset.testid = `${state.id}-thumb`;
  });
  return (
    <div ref={frame} data-testid={state.id} style={{ position: "relative", width: state.width, height: state.height }} className="bg-surface-elevated">
      <div
        ref={scroller}
        className="overlay-scrollbar-target"
        style={{ width: "100%", height: "100%", overflowY: vertical ? "auto" : "hidden", overflowX: vertical ? "hidden" : "auto" }}
      >
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row" }}>
          {Array.from({ length: state.rows }, (_, index) => (
            <div key={index} style={vertical ? { height: ROW_HEIGHT, flexShrink: 0 } : { width: COLUMN_WIDTH, height: state.height, flexShrink: 0 }} className="px-2 typography-meta text-muted-foreground">
              {`Row ${index + 1}`}
            </div>
          ))}
        </div>
      </div>
      <OverlayScrollbar containerRef={scroller} disableHorizontal={vertical} verticalTrackStart={state.trackStart} />
    </div>
  );
}

export function OverlayScrollbarFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 16, padding: 16, width: 940 }}>
      {overlayScrollStates.map((state) => (
        <Scroller key={state.id} state={state} />
      ))}
    </div>
  );
}
