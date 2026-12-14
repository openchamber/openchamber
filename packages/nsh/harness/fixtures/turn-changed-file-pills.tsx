import { View } from "nsh";

import { TurnChangedFilePills } from "../../src/ui/turn-changed-file-pills";
import { turnChangedFilePillsStates } from "../../src/ui/turn-changed-file-pills.states";
import { probe } from "../probe";

export function TurnChangedFilePillsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {turnChangedFilePillsStates.map((state) => (
        <View
          testID={`${state.id}-frame`}
          class="flex-row flex-wrap items-center gap-1"
          style={{ width: state.width, direction: state.direction }}
        >
          <TurnChangedFilePills
            testID={state.id}
            files={state.files}
            turnId={state.turnId}
            isLatestTurn={state.isLatestTurn}
            onOpenTurnDiff={probe(`${state.id}-open`)}
          />
        </View>
      ))}
    </View>
  );
}
