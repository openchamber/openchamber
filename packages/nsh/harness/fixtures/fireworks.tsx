import { View } from "nsh";

import { Button } from "../../src/ui/button";
import { FireworksCanvas, FireworksProvider, fireworksShowFor, useFireworksCelebration } from "../../src/ui/fireworks/fireworks";
import { FIREWORKS_FROZEN_MS, FIREWORKS_TEST_ID, fireworksStates } from "../../src/ui/fireworks/fireworks.states";

const fixture = (state: (typeof fireworksStates)[number]) =>
  function FireworksFixture() {
    return (
      <View testID="fixture" class="self-start relative w-[1280px] h-[800px] bg-background">
        <FireworksCanvas elapsed={FIREWORKS_FROZEN_MS} show={fireworksShowFor({ kind: state.kind }, state.celebration)} testID={FIREWORKS_TEST_ID} />
      </View>
    );
  };

export const fireworksFixtures = fireworksStates.map((state) => [state.unit, fixture(state)] as const);

function Triggers() {
  const fireworks = useFireworksCelebration();
  return (
    <View class="flex-row gap-2 p-4">
      <Button label="Celebrate" onPress={() => fireworks.triggerFireworks({ kind: "merge" })} />
      <Button label="Dismiss" onPress={() => fireworks.dismissFireworks()} />
    </View>
  );
}

export function FireworksTriggerFixture() {
  return (
    <View testID="fixture" class="self-start w-[1280px] h-[800px] bg-background">
      <FireworksProvider testID={FIREWORKS_TEST_ID}>
        <Triggers />
      </FireworksProvider>
    </View>
  );
}
