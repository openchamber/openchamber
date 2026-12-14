import { View } from "nsh";

import { SpacePreparing } from "../../src/ui/space-preparing";
import { spacePreparingStates } from "../../src/ui/space-preparing.states";

export function SpacePreparingFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {spacePreparingStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SpacePreparing testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
