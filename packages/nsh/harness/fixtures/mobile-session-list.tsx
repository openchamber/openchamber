import { signal, Text, View } from "nsh";

import { probe } from "../probe";
import { MobileSessionList } from "../../src/ui/mobile-session-list";
import { makeListProps, mobileSessionListStates, rowModel, type ListState } from "../../src/ui/mobile-session-list.states";

function Case({ state }: { state: ListState }) {
  const rows = signal([...state.rows]);
  const emit = (event: string) => probe(`${state.id}:${event}`)();
  const { model, view, actions } = makeListProps(state.rows, emit);
  const toggle = (key: string) => {
    rows.set(rows().map((row) => row.key === key && (row.kind === "caption" || row.kind === "activity-header" || row.kind === "project-header")
      ? { ...row, collapsed: !row.collapsed } : row));
  };
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
      <MobileSessionList
        testID={state.id}
        model={{ ...model, rowModel: rowModel(rows()), emptyState: <Text>No sidebar sessions</Text>, searchEmptyState: <Text>No search results</Text> }}
        view={view}
        actions={{ ...actions, toggleProject: (id) => { actions.toggleProject(id); toggle("project"); } }}
        closeSidebar={() => emit("close")}
        projectLabels={new Map([["chamber", "Chamber"]])}
        workGroupKeys={new Set(["feature"])}
        toggleActivityZone={(row) => { emit(`zone:${row.activityKey}`); toggle(row.key); }}
        toggleProjectsCaption={(row) => { emit(`caption:${row.caption}`); toggle(row.key); }}
        applyShowControl={(row, control) => {
          if (control === "more") actions.group.showMoreGroupSessions(row.containerKey, row.currentCount, row.increment);
          else actions.group.resetGroupSessionLimit(row.containerKey);
        }}
        retryGroupStatus={(row) => emit(`retry:${row.status.directory}`)}
        grantGroupAccess={async (row) => emit(`grant:${row.status.directory}`)}
      />
    </View>
  );
}

export function MobileSessionListFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileSessionListStates.map((state) => <Case state={state} />)}
    </View>
  );
}
