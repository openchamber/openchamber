import { token, View } from "nsh";

import { LevitatingLogo, LevitatingLogoCanvas } from "../../src/ui/levitating-logo/levitating-logo";
import { levitationProgress } from "../../src/ui/levitating-logo/levitation";
import { levitatingLogoFixture as f } from "../../src/ui/levitating-logo/levitating-logo.states";
import { probe } from "../probe";

export function LevitatingLogoMotionFixture() {
  const opened = performance.now();
  const done = () => {
    probe("done")();
    probe(`done-after:${Math.round(performance.now() - opened)}`)();
  };
  return (
    <View testID="fixture" class="self-start p-20 bg-background">
      <View class="relative" style={{ width: f.size, height: f.size }}>
        <LevitatingLogo testID={f.id} size={f.size} color={token("surface-foreground")} onDone={done} />
      </View>
    </View>
  );
}

export function LevitatingLogoFixture() {
  return (
    <View testID="fixture" class="self-start p-20 bg-background">
      <View class="relative" style={{ width: f.size, height: f.size }}>
        <LevitatingLogoCanvas testID={f.id} size={f.size} color={token("surface-foreground")} progress={levitationProgress(f.frozenAtMs)} />
      </View>
    </View>
  );
}
