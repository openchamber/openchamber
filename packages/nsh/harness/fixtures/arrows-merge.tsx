import { View } from "nsh";

import { ArrowsMerge } from "../../src/ui/arrows-merge";
import { arrowsMergeStates } from "../../src/ui/arrows-merge.states";

export function ArrowsMergeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {arrowsMergeStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ArrowsMerge testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
