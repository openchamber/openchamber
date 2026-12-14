import { View } from "nsh";

import { PrChecksValue } from "../../src/ui/pr-checks-value";
import { prChecksValueStates } from "../../src/ui/pr-checks-value.states";

export function PrChecksValueFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {prChecksValueStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center gap-1.5 text-[12.5px] leading-[18px]">
            <PrChecksValue testID={id} {...props} />
          </View>
        </View>
      ))}
    </View>
  );
}
