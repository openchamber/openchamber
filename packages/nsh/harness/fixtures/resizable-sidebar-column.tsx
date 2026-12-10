import { signal, Text, View } from "nsh";

import { ResizableSidebarColumn } from "../../src/ui/resizable-sidebar-column";
import { clampSidebarWidth, SIDEBAR_COLUMN, SIDEBAR_ROW_WIDTH, sidebarColumnStates } from "../../src/ui/resizable-sidebar-column.states";
import { probe } from "../probe";

export function ResizableSidebarColumnFixture() {
  return (
    <View testID="fixture" class="self-start gap-4 p-4 bg-background text-foreground">
      {sidebarColumnStates.map((state) => {
        const width = signal(SIDEBAR_COLUMN.width);
        return (
          <View
            testID={`${state.id}-row`}
            class="flex-row bg-surface-muted"
            style={{ width: SIDEBAR_ROW_WIDTH, height: 120, direction: state.rtl ? "rtl" : "ltr" }}
          >
            <ResizableSidebarColumn
              testID={state.id}
              gripTestID={`${state.id}-grip`}
              width={width()}
              onWidthChange={(next) => {
                probe(`width:${state.id}:${next}`)();
                width.set(next);
              }}
              clamp={clampSidebarWidth}
              defaultWidth={SIDEBAR_COLUMN.defaultWidth}
              minWidth={SIDEBAR_COLUMN.minWidth}
              minContentWidth={SIDEBAR_COLUMN.minContentWidth}
              containerWidth={SIDEBAR_ROW_WIDTH}
              label="Resize sidebar"
              class="bg-sidebar"
            >
              <View class="p-3">
                <Text class="self-start text-[13.5px] leading-[20px] antialiased">Sidebar</Text>
              </View>
            </ResizableSidebarColumn>
            <View class="flex-1 p-3" style={{ minWidth: SIDEBAR_COLUMN.minContentWidth }}>
              <Text class="self-start text-[13.5px] leading-[20px] antialiased">Content</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
