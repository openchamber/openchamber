import { ScrollableOverlay } from "@/components/ui/ScrollableOverlay";

import { ROW_HEIGHT, SCROLL_BOX, scrollStates } from "../../../src/ui/scrollable-overlay.states";

export function ScrollableOverlayFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "row", gap: 16, padding: 16 }}>
      {scrollStates.map((state) => (
        <div key={state.id} style={SCROLL_BOX} className={state.bands ? "bg-card" : undefined}>
          <ScrollableOverlay
            data-testid={state.id}
            ref={(el: HTMLElement | null) => {
              if (!el) return;
              el.scrollTop = state.scrollTop;
              el.parentElement?.setAttribute("data-testid", `${state.id}-frame`);
            }}
            outerClassName="h-full"
            useScrollShadow={state.shadow}
            scrollShadowSurface={state.bands ? "var(--card)" : undefined}
          >
            {Array.from({ length: state.rows }, (_, row) => (
              <div
                key={row}
                data-testid={`${state.id}-row-${row}`}
                className="typography-ui-label flex items-center px-2"
                style={{ height: ROW_HEIGHT }}
              >
                {`Row ${row + 1}`}
              </div>
            ))}
          </ScrollableOverlay>
        </div>
      ))}
    </div>
  );
}
