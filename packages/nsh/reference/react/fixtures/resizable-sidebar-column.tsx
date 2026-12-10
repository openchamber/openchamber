import * as React from "react";

import { ResizableSidebarColumn } from "@/components/ui/ResizableSidebarColumn";

import { clampSidebarWidth, SIDEBAR_COLUMN, SIDEBAR_ROW_WIDTH, sidebarColumnStates } from "../../../src/ui/resizable-sidebar-column.states";

export function ResizableSidebarColumnFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16 }}>
      {sidebarColumnStates.map((state) => (
        <div
          key={state.id}
          dir={state.rtl ? "rtl" : undefined}
          data-testid={`${state.id}-row`}
          ref={(el) => {
            const column = el?.firstElementChild;
            column?.setAttribute("data-testid", state.id);
            column?.lastElementChild?.setAttribute("data-testid", `${state.id}-grip`);
          }}
          style={{ display: "flex", width: SIDEBAR_ROW_WIDTH, height: 120, background: "var(--surface-muted)" }}
        >
          <ResizableSidebarColumn
            width={SIDEBAR_COLUMN.width}
            onWidthChange={() => {}}
            clamp={clampSidebarWidth}
            defaultWidth={SIDEBAR_COLUMN.defaultWidth}
            minWidth={SIDEBAR_COLUMN.minWidth}
            minContentWidth={SIDEBAR_COLUMN.minContentWidth}
            label="Resize sidebar"
            className="bg-sidebar"
          >
            <div className="typography-ui-label p-3">Sidebar</div>
          </ResizableSidebarColumn>
          <div className="typography-ui-label p-3" style={{ flex: 1 }}>Content</div>
        </div>
      ))}
    </div>
  );
}
