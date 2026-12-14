import { View } from "nsh";

import ReasoningPart from "../../src/ui/reasoning-part";
import { reasoningPartOf, reasoningPartStates } from "../../src/ui/reasoning-part.states";
import { probe } from "../probe";

export function ReasoningPartFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {reasoningPartStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="flex-col">
            <ReasoningPart
              testID={`${state.id}-block`}
              part={reasoningPartOf(state)}
              messageId={`msg-${state.id}`}
              streamPhase={state.streamPhase}
              text={state.text}
              summaryOf={(text) => text.trim()}
              onRowExpand={(blockId) => probe(`expand:${blockId}`)()}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
