import { host, View } from "nsh";

import { OpenChamberLogo } from "../../src/ui/openchamber-logo/openchamber-logo";
import { logoStates } from "../../src/ui/openchamber-logo/openchamber-logo.art";

export function OpenChamberLogoFixture() {
  const animated = host.params.animated === "1";
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 p-4 bg-background">
      {logoStates.map((state) => (
        <View testID={state.id} class="flex-row">
          <OpenChamberLogo
            testID={state.id === "logo-default" ? "logo-default-art" : undefined}
            width={state.size}
            height={state.size}
            variant={state.variant}
            isAnimated={animated && state.id === "logo-default"}
          />
        </View>
      ))}
    </View>
  );
}
