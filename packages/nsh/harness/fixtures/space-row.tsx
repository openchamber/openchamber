import { View } from "nsh";

import { SpaceRow } from "../../src/ui/space-row";
import { spaceRowStates } from "../../src/ui/space-row.states";
import { probe } from "../probe";

export function SpaceRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {spaceRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SpaceRow
            testID={state.id}
            entry={state.entry}
            actions={state.actions}
            showFolder={state.showFolder}
            openActionsSheet={(spaceId) => probe(`${state.id}:sheet:${spaceId}`)()}
            openSpaceApply={(spaceId) => probe(`${state.id}:apply:${spaceId}`)()}
            pickSpaceAction={(spaceId, action) => probe(`${state.id}:${action}:${spaceId}`)()}
          />
        </View>
      ))}
    </View>
  );
}
