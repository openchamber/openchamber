import { View } from "nsh";

import { RunSidebarRow } from "../../src/ui/run-sidebar-row";
import { runSidebarRowStates } from "../../src/ui/run-sidebar-row.states";
import { probe } from "../probe";

export function RunSidebarRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-sidebar p-4 text-foreground">
      {runSidebarRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <RunSidebarRow
            testID={state.id}
            run={state.run}
            depth={state.depth}
            laneNodes={[]}
            blockingSessionIds={[]}
            detailed={state.detailed}
            projectId={null}
            projectLabel={state.projectLabel}
            mixed={state.mixed}
            expansionKey={state.run.key}
            expanded={false}
            alwaysShowActions={state.alwaysShowActions}
            toggleParent={probe(`${state.id}:toggle`)}
            work={{
              isActive: false,
              sessionWorkEnabled: false,
              inWork: false,
              busy: false,
              open: probe(`${state.id}:open`),
              openOverview: probe(`${state.id}:overview`),
              toggleWork: () => Promise.resolve(probe(`${state.id}:work`)()),
              rename: (title) => Promise.resolve(probe(`${state.id}:rename:${title}`)()),
              archive: () => Promise.resolve(probe(`${state.id}:archive`)()),
            }}
          />
        </View>
      ))}
    </View>
  );
}
