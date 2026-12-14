import { host, platform, View } from "nsh";

import { UsageProgressBar } from "../../src/ui/usage-progress-bar";
import { usageProgressBarStates } from "../../src/ui/usage-progress-bar.states";
import { probe } from "../probe";

export function UsageProgressBarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {usageProgressBarStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <UsageProgressBar testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
