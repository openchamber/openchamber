import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ProviderAccountSwitchToggle } from "../../src/ui/provider-account-switch-toggle";
import {
  providerAccountSwitchToggleLocale,
  providerAccountSwitchToggleStates,
  type ProviderAccountSwitchToggleState,
} from "../../src/ui/provider-account-switch-toggle.states";
import { probe } from "../probe";

function ToggleState({ state }: { state: ProviderAccountSwitchToggleState }) {
  const { id, width, direction, props } = state;
  const enabled = signal(props.enabled);
  const error = signal(props.error);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ProviderAccountSwitchToggle
        {...props}
        testID={id}
        enabled={enabled()}
        error={error()}
        onEnabledChange={(checked) => {
          probe(`${id}:${checked}`)();
          enabled.set(checked);
          error.set(false);
        }}
      />
    </View>
  );
}

export function ProviderAccountSwitchToggleFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(providerAccountSwitchToggleLocale).then((shown) => ready.set(shown));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pb-4 pt-24 text-foreground">
      {ready() ? providerAccountSwitchToggleStates.map((state) => <ToggleState state={state} />) : null}
    </View>
  );
}
