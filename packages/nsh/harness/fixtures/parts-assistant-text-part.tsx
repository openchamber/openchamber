import { View } from "nsh";

import AssistantTextPart from "../../src/ui/parts-assistant-text-part";
import { assistantTextPartStates } from "../../src/ui/parts-assistant-text-part.states";

export function AssistantTextPartFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {assistantTextPartStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <AssistantTextPart testID={state.id} part={state.part} messageId="msg-1" streamPhase={state.streamPhase} range={state.range} displayText={state.displayText} />
        </View>
      ))}
    </View>
  );
}
