import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { SettingsApp } from "../../src/app/settings";

export function App() {
  useUIStore.setState({ isSettingsDialogOpen: false, settingsPage: "about", isolatedSpacesEnabled: false });
  const turn = (enabled: boolean) => useUIStore.setState({ isolatedSpacesEnabled: enabled });
  return (
    <View class="h-full w-full bg-background">
      <View testID="open" role="button" onPress={() => useUIStore.getState().setSettingsDialogOpen(true)}><Text>open</Text></View>
      <View testID="on" role="button" onPress={() => turn(true)}><Text>on</Text></View>
      <SettingsApp testID="settings" pages={{
        about: { page: () => <Text>about page</Text> },
        "isolated-spaces": { page: () => <View testID="off" role="button" onPress={() => turn(false)}><Text>spaces page</Text></View> },
      }} />
    </View>
  );
}

mount(App);
