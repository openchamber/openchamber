import { Text, View } from "nsh";

import { SettingsMachineMark, SettingsMachinePicker, SettingsNavGroup, SettingsTargetSelectionProvider } from "../../src/ui/settings-target-picker";
import type { SettingsTargetSelect } from "../../src/ui/settings-target-picker";
import {
  settingsTargetPickerSettingsMachineMarkStates,
  settingsTargetPickerSettingsMachinePickerStates,
  settingsTargetPickerSettingsNavGroupStates,
} from "../../src/ui/settings-target-picker.states";
import { probe } from "../probe";

const select: SettingsTargetSelect = (area, machine, directory) => {
  probe(`select:${area}:${machine ?? "local"}:${directory ?? "none"}`)();
};

export function SettingsTargetSelectionProviderFixture() {
  return (
    <SettingsTargetSelectionProvider select={select}>
      <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
        {settingsTargetPickerSettingsMachinePickerStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <View testID={id} class="flex-row items-center">
              <SettingsMachinePicker {...props} testID={`${id}-picker`} />
            </View>
          </View>
        ))}
        {settingsTargetPickerSettingsMachineMarkStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <View testID={id} class="flex-row items-center">
              <SettingsMachineMark {...props} testID={`${id}-mark`} />
            </View>
          </View>
        ))}
        {settingsTargetPickerSettingsNavGroupStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <SettingsNavGroup {...props} testID={id} children={<Text>{props.children}</Text>} />
          </View>
        ))}
      </View>
    </SettingsTargetSelectionProvider>
  );
}
