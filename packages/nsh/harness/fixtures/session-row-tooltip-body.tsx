import { View } from "nsh";

import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { SessionRowTooltipBody } from "../../src/ui/session-row-tooltip-body";
import { sessionRowTooltipBodyStates } from "../../src/ui/session-row-tooltip-body.states";

export function SessionRowTooltipBodyFixture() {
  bridgeRuntimeAPIs();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionRowTooltipBodyStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionRowTooltipBody testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
