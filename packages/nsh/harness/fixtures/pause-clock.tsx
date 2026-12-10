import { host, View } from "nsh";

import { PauseClock } from "../../src/ui/pause-clock";
import { Spinner } from "../../src/ui/spinner";

export function PauseClockFixture() {
  const animate = host.params.animate === true;
  return (
    <View testID="fixture" class="self-start flex-row items-center gap-4 p-4 bg-background text-foreground">
      <PauseClock paused={!animate}>
        <Spinner testID="running" barTestIDs={animate} />
      </PauseClock>
      <PauseClock paused>
        <Spinner testID="paused" barTestIDs={animate} />
        <PauseClock paused={false}>
          <Spinner testID="nested" barTestIDs={animate} />
        </PauseClock>
      </PauseClock>
    </View>
  );
}
