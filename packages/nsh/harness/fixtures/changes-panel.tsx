import { host, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { ChangesPanel } from "../../src/ui/changes-panel";
import type { ChangesGroupConfig } from "../../src/ui/changes-panel";
import { CHANGES_PANEL_DIFF_STATS, changesPanelStates } from "../../src/ui/changes-panel.states";
import type { ChangesPanelState } from "../../src/ui/changes-panel.states";
import { probe } from "../probe";

const groupsOf = (state: ChangesPanelState): ChangesGroupConfig[] => state.groups.map((group) => ({
  ...group,
  repository: "/workspace/openchamber",
  getActionLabel: (path) => `${group.actionSymbol === "+" ? "Stage" : "Unstage"} ${path}`,
  onActionFile: (path) => probe(`${state.id}:action:${group.id}:${path}`)(),
  onActionAll: (paths) => probe(`${state.id}:actionAll:${group.id}:${paths.length}`)(),
  onViewDiff: (path) => probe(`${state.id}:view:${group.id}:${path}`)(),
  onRevertFile: (path) => probe(`${state.id}:revert:${group.id}:${path}`)(),
}));

const NO_PATHS: ReadonlySet<string> = new Set();

export function ChangesPanelFixture() {
  useUIStore.setState({ gitChangesViewMode: host.params.view === "tree" ? "tree" : "flat" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {changesPanelStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <ChangesPanel
            testID={state.id}
            groups={groupsOf(state)}
            diffStats={CHANGES_PANEL_DIFF_STATS}
            revertingPaths={NO_PATHS}
            revertIn={state.revertIn}
            selectedKey={state.selectedKey}
            onRevertAll={state.revertAll || state.revertIn ? (paths) => probe(`${state.id}:revertAll:${paths.length}`)() : undefined}
            isMobile={host.params.phone === "true"}
            onVisiblePathsChange={(paths) => probe(`${state.id}:visible:${paths.length}`)()}
          />
        </View>
      ))}
    </View>
  );
}
