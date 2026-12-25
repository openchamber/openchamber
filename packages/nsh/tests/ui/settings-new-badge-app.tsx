import { mount, signal, Text, View } from "nsh";

import { SettingsAvailabilityProvider, SettingsFieldRow, SettingsNewBadge } from "../../src/ui/settings-section";
import { SETTINGS_WEB_CONTEXT } from "../../src/ui/settings-section.states";

function SettingsNewBadgeApp() {
  const setting = signal("general.known");
  return (
    <SettingsAvailabilityProvider value={SETTINGS_WEB_CONTEXT} isSettingsAnchorAvailable={() => true} isNewSetting={(id) => id === "general.new"}>
      <View>
        <View testID="change" role="button" onPress={() => setting.set("general.new")} class="h-8 w-20" />
        <SettingsNewBadge testID="direct" items={[setting()]} />
        <SettingsFieldRow testID="row" label="Row" settingsItem={setting()}><Text>control</Text></SettingsFieldRow>
        <SettingsFieldRow testID="known" label="Known" settingsItem="general.known"><Text>control</Text></SettingsFieldRow>
        <SettingsFieldRow testID="new" label="New" settingsItem="general.new"><Text>control</Text></SettingsFieldRow>
      </View>
    </SettingsAvailabilityProvider>
  );
}

mount(() => <SettingsNewBadgeApp />);
