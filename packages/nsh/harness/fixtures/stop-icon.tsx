import { View } from "nsh";

import { StopIcon } from "../../src/ui/stop-icon";
import { stopIconStates } from "../../src/ui/stop-icon.states";

export function StopIconFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {stopIconStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <StopIcon testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
