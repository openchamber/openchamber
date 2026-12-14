import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { HelpDialogHost } from "../../src/app/help";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { GlobalShortcuts } from "../../src/app/shell/global-shortcuts";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { select } from "../../src/state/bind";

function App() {
  shortcutRegistry.register("abort_run", () => false);
  useUIStore.setState({ isCommandPaletteOpen: false, isTimelineDialogOpen: false, isSourceBoardOpen: false, isPromptNavigatorPanelOpen: false, isHelpDialogOpen: false, promptNavigatorEnabled: true, isMobile: false, shortcutOverrides: {} });
  const palette = select(useUIStore, (ui) => ui.isCommandPaletteOpen);
  const timeline = select(useUIStore, (ui) => ui.isTimelineDialogOpen);
  const board = select(useUIStore, (ui) => ui.isSourceBoardOpen);
  const navigator = select(useUIStore, (ui) => ui.isPromptNavigatorPanelOpen);
  const help = select(useUIStore, (ui) => ui.isHelpDialogOpen);
  return (
    <View class="h-full w-full bg-background">
      <ShortcutBridge />
      <GlobalShortcuts />
      <Text testID="state">{`palette:${palette()} timeline:${timeline()} board:${board()}`}</Text>
      <Text testID="navigator">{`navigator:${navigator()}`}</Text>
      <Text testID="help">{`help:${help()}`}</Text>
      <HelpDialogHost />
    </View>
  );
}

mount(App);
