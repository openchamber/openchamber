import "../../src/host/install";

import { effect, mount, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { HelpDialogHost } from "../../src/app/help";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { Input } from "../../src/ui/input/input";
import { bindEscapeWithHint } from "../../src/ui/tooltip-escape";
import { dialogOpen } from "../../src/ui/dialog/open-dialogs";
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
  const panel = signal(true);
  effect(() => {
    if (panel() && !dialogOpen()) return bindEscapeWithHint(() => panel.set(false), { when: "always", overFocused: true });
  });
  return (
    <View class="h-full w-full bg-background">
      <ShortcutBridge />
      <GlobalShortcuts />
      <Input testID="field" onChange={() => { shortcutRegistry.register("new_chat", () => undefined)(); }} />
      <View testID="register" class="h-6 w-20" onPress={() => { shortcutRegistry.register("new_chat", () => undefined); }} />
      <Text testID="state">{`palette:${palette()} timeline:${timeline()} board:${board()}`}</Text>
      <Text testID="navigator">{`navigator:${navigator()}`}</Text>
      <Text testID="help">{`help:${help()}`}</Text>
      <Text testID="panel">{`panel:${panel()}`}</Text>
      <HelpDialogHost />
    </View>
  );
}

mount(App);
