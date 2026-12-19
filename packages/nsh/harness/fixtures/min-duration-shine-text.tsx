import { Text, View } from "nsh";

import { MinDurationShineText } from "../../src/ui/min-duration-shine-text";
import { minDurationShineTextStates } from "../../src/ui/min-duration-shine-text.states";

export function MinDurationShineTextFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-[16px] leading-6 text-foreground">
      {minDurationShineTextStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MinDurationShineText testID={id} {...props} children={<Text>{props.children}</Text>} />
        </View>
      ))}
    </View>
  );
}
