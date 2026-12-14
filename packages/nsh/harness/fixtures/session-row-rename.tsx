import { host, platform, signal, Text, View } from "nsh";

import { SessionRowRename } from "../../src/ui/session-row-rename";
import { sessionRowRenameStates } from "../../src/ui/session-row-rename.states";
import { probe } from "../probe";

export function SessionRowRenameFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const stateID = host.params.state;
  const states = stateID ? sessionRowRenameStates.filter(({ id }) => id === stateID) : sessionRowRenameStates;
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      {states.map((state) => {
        const draft = signal(state.draft);
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            <SessionRowRename
              testID={state.id}
              sessionRowKey={state.id}
              depth={state.depth}
              isTwoLineRow={state.isTwoLineRow}
              isOneLineTimelineRow={state.isOneLineTimelineRow === true}
              isActive={state.isActive === true}
              repeat={state.repeat === true}
              timelineProject={state.project ?? null}
              tooltipProjectLabel={state.project?.label ?? null}
              tooltipBranchLabel={state.branchLabel ?? null}
              branchPlace={state.branchPlace ?? null}
              machineName={state.machineName ?? null}
              primaryRef={state.primaryRef ?? null}
              moreRefCount={state.moreRefCount ?? 0}
              goal={state.goal ? <Text testID={`${state.id}-goal`}>{state.goal}</Text> : null}
              draft={draft()}
              setDraft={(value) => {
                draft.set(value);
                probe(`${state.id}:setDraft:${value}`)();
              }}
              onSave={(title) => probe(`${state.id}:onSave:${title ?? ""}`)()}
              onCancel={probe(`${state.id}:onCancel`)}
            />
          </View>
        );
      })}
    </View>
  );
}
