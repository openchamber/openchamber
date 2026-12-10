import { host, View } from "nsh";

import { PauseClock } from "../../src/ui/pause-clock";
import { Spinner } from "../../src/ui/spinner";
import { spinnerStates } from "../../src/ui/spinner.states";

export function SpinnerFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-center gap-4 p-4 bg-background text-foreground">
      <PauseClock paused={host.params.running !== true}>
        {spinnerStates.map((state) => (
          <Spinner testID={state.id} class={state.class} accessibilityLabel="Loading" barTestIDs={host.params.bars === true} />
        ))}
      </PauseClock>
    </View>
  );
}
