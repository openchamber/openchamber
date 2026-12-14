import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SettingsMachineUnavailable } from "../../src/ui/settings-machine-unavailable";
import { availableCheckout, checkoutDirectory, settingsMachineUnavailableState } from "../../src/ui/settings-machine-unavailable.states";
import { probe } from "../probe";

export function SettingsMachineUnavailableFixture() {
  const state = settingsMachineUnavailableState(String(host.params.state ?? ""));
  const directory = checkoutDirectory(state.props.machine);
  const chosen = signal<string | null>(null);
  if (state.locale) void showLocale(state.locale);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: state.height, direction: state.direction }}>
      <SettingsMachineUnavailable
        {...state.props}
        testID={state.id}
        onRetry={probe(`${state.id}:retry`)}
        onSelectTarget={(area, machine, directory) => {
          chosen.set(directory);
          probe(`${area}:${machine}:${directory}`)();
        }}
        projectSelector={state.checkout ? {
          target: { machine: state.props.machine, directory: chosen(), directories: [directory] },
          projectChoices: [{ ...availableCheckout, id: directory, path: directory }],
        } : undefined}
      />
    </View>
  );
}
