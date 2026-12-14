import "../../src/host/install";

import { cleanup, mount, signal, Text, View } from "nsh";

import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useUIStore } from "@/stores/useUIStore";

import { SettingsApp } from "../../src/app/settings";
import { SETTINGS_PAGES } from "../../src/app/settings-pages";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { select } from "../../src/state/bind";
import { SettingsPageLayout } from "../../src/ui/settings-page-layout";
import { SettingsSection } from "../../src/ui/settings-section";
import { ThemeAppearancePicker } from "../../src/ui/theme-appearance-picker";
import { themeAppearancePickerStates, themeContext } from "../../src/ui/theme-appearance-picker.states";

const everyTheme = themeAppearancePickerStates.find((state) => state.id === "theme-appearance-picker-overflow")!;
const themes = themeContext(everyTheme);

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

function App() {
  useUIStore.setState({ isSettingsDialogOpen: false, settingsPage: "about", settingsJumpRequest: null, shortcutOverrides: {} });
  const closed = signal(0);
  const newChats = signal(0);
  cleanup(shortcutRegistry.register("new_chat", () => { newChats.update((count) => count + 1); }));
  const state = select(useUIStore, (ui) => `${ui.isSettingsDialogOpen}:${ui.settingsPage}:${ui.settingsJumpRequest?.page ?? "none"}`);
  const ShortcutsPage = SETTINGS_PAGES.shortcuts;
  return (
    <View class="h-full w-full bg-background">
      <ShortcutBridge />
      <Text testID="state">{`${state()}:${closed()}`}</Text>
      <Text>{`New chat shortcuts: ${newChats()}`}</Text>
      <Button id="open" onPress={() => useUIStore.getState().setSettingsDialogOpen(true)} />
      <Button id="jump" onPress={() => useUIStore.getState().openSettingsAt("git", null)} />
      <SettingsApp
        testID="settings"
        onClose={() => closed.update((count) => count + 1)}
        pages={{
          about: { page: () => <Text>registered about page</Text> },
          appearance: {
            page: () => (
              <SettingsPageLayout testID="appearance-layout" title="Appearance" namedBySidebar>
                <ThemeAppearancePicker testID="picker" themeSystem={themes} />
              </SettingsPageLayout>
            ),
          },
          git: { page: () => <Text>registered git page</Text> },
          shortcuts: { page: () => <ShortcutsPage testID="shortcuts-page" /> },
          general: {
            page: () => (
              <SettingsPageLayout testID="general-layout" title="General" namedBySidebar>
                <SettingsSection testID="general-first" title="First">
                  <Text testID="general-body">registered general page</Text>
                </SettingsSection>
                <SettingsSection testID="general-second" title="Second">
                  <Text>second section</Text>
                </SettingsSection>
              </SettingsPageLayout>
            ),
          },
        }}
      />
    </View>
  );
}

mount(App);
