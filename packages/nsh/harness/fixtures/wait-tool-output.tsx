import { View } from "nsh";

import { PrWatchedBody, WaitListedBody, WaitStartedBody } from "../../src/ui/wait-tool-output";
import { waitToolOutputStates } from "../../src/ui/wait-tool-output.states";

export function WaitToolOutputFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {waitToolOutputStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="min-w-0 flex-col gap-1.5">
            {state.body === "watched" ? (
              <PrWatchedBody testID={state.id} data={state.data} />
            ) : state.body === "started" ? (
              <WaitStartedBody testID={state.id} data={state.data} />
            ) : (
              <WaitListedBody testID={state.id} data={state.data} />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
