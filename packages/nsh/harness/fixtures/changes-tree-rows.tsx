import { host, platform, signal, View } from "nsh";

import { ChangesTreeDirectoryRow, ChangesTreeFileRow } from "../../src/ui/changes-tree-rows";
import type { ChangesTreeRowActions } from "../../src/ui/changes-tree-rows";
import { changesTreeRowsStates } from "../../src/ui/changes-tree-rows.states";
import type { ChangesTreeRowsState } from "../../src/ui/changes-tree-rows.states";
import { probe } from "../probe";

function actionsOf(state: ChangesTreeRowsState, reviewed: () => boolean, toggleReview: () => void): ChangesTreeRowActions {
  const staged = state.kind === "file" && state.staged;
  const revert = state.kind === "file" ? state.revert : "idle";
  return {
    stageLabel: staged ? "Unstage" : "Stage",
    stageTooltip: staged ? "Unstage changes" : "Stage changes",
    stageIcon: staged ? "subtract" : "add",
    onStage: probe(`stage:${state.id}`),
    revert: revert === "none" ? null : { label: "Revert", tooltip: "Revert changes", onRevert: probe(`revert:${state.id}`), reverting: revert === "reverting" },
    review: state.kind === "file" && state.review !== undefined ? { reviewed: reviewed(), onToggle: toggleReview } : undefined,
  };
}

function State(props: { state: ChangesTreeRowsState }) {
  const state = props.state;
  const reviewed = signal(state.kind === "file" && state.review === true);
  const expanded = signal(state.kind === "directory" && state.expanded);
  const contentWidth = state.kind === "file" ? state.contentWidth : undefined;
  const toggleReview = () => {
    probe(`review:${state.id}`)();
    reviewed.set(!reviewed());
  };
  return (
    <View testID={`${state.id}-frame`} class={contentWidth ? "overflow-hidden" : undefined} style={{ width: state.width, direction: state.direction }}>
      {state.kind === "file" ? (
        <View style={contentWidth ? { width: contentWidth } : undefined}>
          <ChangesTreeFileRow
            testID={state.id}
            laneEndInset={contentWidth ? contentWidth - state.width : undefined}
            layoutDirection={state.direction}
            file={state.file}
            depth={state.depth}
            isSelected={state.isSelected}
            onView={probe(`view:${state.id}`)}
            actions={actionsOf(state, reviewed, toggleReview)}
          />
        </View>
      ) : (
        <ChangesTreeDirectoryRow
          testID={state.id}
          layoutDirection={state.direction}
          path={state.path}
          label={state.label}
          depth={state.depth}
          fileCount={state.fileCount}
          expanded={expanded()}
          onToggle={() => {
            probe(`toggle:${state.id}`)();
            expanded.set(!expanded());
          }}
          actions={actionsOf(state, reviewed, toggleReview)}
        />
      )}
    </View>
  );
}

export function ChangesTreeFileRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {changesTreeRowsStates.map((state) => (
        <State state={state} />
      ))}
    </View>
  );
}
