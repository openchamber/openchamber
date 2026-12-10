import { View } from "nsh";

import { ProviderLogo } from "../../src/ui/provider-logo";
import { providerLogoStates } from "../../src/ui/provider-logo.states";

export function ProviderLogoFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-center gap-4 p-4 bg-background text-foreground">
      {providerLogoStates.map((state) => (
        <ProviderLogo
          testID={state.id}
          providerId={state.providerId}
          tint={state.tint}
          alt={state.alt}
          customIcon={state.customIcon}
          class={state.class}
        />
      ))}
    </View>
  );
}
