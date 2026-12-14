import { View } from "nsh";

import { DiffViewIcon } from "../../src/ui/diff-icon";
import { diffIconStates } from "../../src/ui/diff-icon.states";

export function DiffViewIconFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {diffIconStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <DiffViewIcon testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
