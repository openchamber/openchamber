import { Scroll, signal, Text, View } from "nsh";
import type { ScrollRef } from "nsh";

import { SessionSidebarRows } from "../../src/ui/session-sidebar-rows";
import {
  SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX,
  SESSION_SIDEBAR_ROWS_INDENT_PX,
  sessionSidebarRowsStates,
} from "../../src/ui/session-sidebar-rows.states";
import type { SessionSidebarFixtureRow, SessionSidebarRowsState } from "../../src/ui/session-sidebar-rows.states";
import { probe } from "../probe";

function modelOf(rows: readonly SessionSidebarFixtureRow[]) {
  return { rows, rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])) };
}

function State(props: { state: SessionSidebarRowsState }) {
  const { id, width, height, direction, rows, projectDivider } = props.state;
  const scroll = signal<ScrollRef | null>(null);
  const spacing = new Map(rows.map((row) => [row.key, row.spacingAfter]));
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <Scroll testID={id} ref={(node: ScrollRef) => scroll.set(node)} style={{ height }} class="bg-background">
        <SessionSidebarRows
          testID={id}
          model={modelOf(rows)}
          scrollElement={scroll()}
          pinnedRowIndexes={new Set()}
          projectDivider={projectDivider}
          guideSlotStartPx={SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX}
          sectionSpacingAfter={(row) => spacing.get(row.key)}
          onFirstVisibleIndexChange={(index) => probe(`first-visible:${id}:${index}`)()}
          renderRow={(row) => () => {
            const data = row();
            const header = data.kind !== "session";
            return (
              <View
                testID={`${id}-label-${data.key}`}
                class={`flex-row items-center px-2 ${header ? "h-8 font-medium" : "h-7"} text-[13px] leading-[18px] text-foreground`}
                style={{ paddingStart: SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX + data.depth * SESSION_SIDEBAR_ROWS_INDENT_PX }}
              >
                <Text class="truncate">{data.label}</Text>
              </View>
            );
          }}
        />
      </Scroll>
    </View>
  );
}

export function SessionSidebarRowsFixture() {
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionSidebarRowsStates.map((state) => (
        <State state={state} />
      ))}
    </View>
  );
}
