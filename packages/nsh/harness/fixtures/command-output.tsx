import { host, platform, View } from "nsh";

import { CommandOutput } from "../../src/ui/command-output";
import { commandOutputStates } from "../../src/ui/command-output.states";
import { probe } from "../probe";

export function CommandOutputFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const probeParent = host.params.probeParent === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-14 pb-4 pt-12 text-foreground antialiased">
      {commandOutputStates.map(({ id, width, direction, props }) => (
        <View
          testID={`${id}-frame`}
          style={{ width, direction }}
          focusable={false}
          onPress={probeParent ? probe(`${id}:parent`) : undefined}
          onPressDown={probeParent ? probe(`${id}:parent-down`) : undefined}
        >
          <CommandOutput testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
