import { View } from "nsh";

import { FusionIcon } from "../../src/ui/fusion-icon";
import { fusionIconStates } from "../../src/ui/fusion-icon.states";

export function FusionIconFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fusionIconStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FusionIcon testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
