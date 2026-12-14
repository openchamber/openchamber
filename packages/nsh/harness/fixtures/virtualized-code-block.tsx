import { host, platform, View } from "nsh";

import { VirtualizedCodeBlock } from "../../src/ui/virtualized-code-block";
import { virtualizedCodeBlockStates } from "../../src/ui/virtualized-code-block.states";
import { probe } from "../probe";

export function VirtualizedCodeBlockFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {virtualizedCodeBlockStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <VirtualizedCodeBlock testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
