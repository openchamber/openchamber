import { Text, View } from "nsh";

import { withReferenceLinkChips } from "../../src/ui/reference-link-chips";
import { referenceChips, referenceLinkChipsStates } from "../../src/ui/reference-link-chips.states";

export function ReferenceLinkChipsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {referenceLinkChipsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Text testID={state.id} class="text-[14px] leading-[22px]">
            {withReferenceLinkChips(state.text, state.withChips ? referenceChips : new Map(), state.id)}
          </Text>
        </View>
      ))}
    </View>
  );
}
