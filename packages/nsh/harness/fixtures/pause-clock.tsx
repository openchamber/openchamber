import { View } from "nsh";

import { PauseClock } from "../../src/ui/pause-clock";
import { Spinner } from "../../src/ui/spinner";

export function PauseClockFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-center gap-4 p-4 bg-background text-foreground">
      <PauseClock paused={false}>
        <Spinner testID="running" barTestIDs />
      </PauseClock>
      <PauseClock paused>
        <Spinner testID="paused" barTestIDs />
        <PauseClock paused={false}>
          <Spinner testID="nested" barTestIDs />
        </PauseClock>
      </PauseClock>
    </View>
  );
}
