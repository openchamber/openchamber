import { host, platform, View } from "nsh";

import { HolidayOrnamentIcon } from "../../src/ui/holiday-ornaments";
import { holidayOrnamentsStates } from "../../src/ui/holiday-ornaments.states";
import { probe } from "../probe";

export function HolidayOrnamentIconFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {holidayOrnamentsStates.map(({ id, width, direction, iconWidth, iconHeight, ornaments }) => (
        <View testID={id} class="flex-row flex-wrap gap-2" style={{ width, direction }}>
          {ornaments.map(({ id: ornamentId, ornament, variant }) => (
            <View class="shrink-0" style={{ width: iconWidth, height: iconHeight }}>
              <HolidayOrnamentIcon testID={ornamentId} ornament={ornament} variant={variant} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
