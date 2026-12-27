import { askFork, FORK, REVIEW } from "./side-two-chats-native";

import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { SideMessages } from "../../src/app/btw/LiveBtwBody";
import { claimSideSession } from "../../src/app/btw/side-session";
import { ChatSurface } from "../../src/app/context-panel/chat-surface";
import { installShortcutBridge } from "../../src/host/shortcut-bridge";
import { initializeLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

void initializeLocale();
installShortcutBridge();
installComposerContextProviders();
installComposerSync("/work/app");
useConfigStore.setState({ isConnected: true });

const panel = signal(true);
const btw = signal(false);
const held = signal(false);

function Fork() {
  const holds = claimSideSession(false, FORK);
  return (
    <If when={holds()}>
      <SideMessages testID="btw" sessionId={FORK} directory="/work/app" boundaryMessageID={null} working={false} onTurnHeld={(next) => held.set(next)} />
    </If>
  );
}

mount(() => (
  <View class="flex-1 flex-row bg-background">
    <View testID="main" class="flex-1 justify-end">
      <Button testID="toggle-btw" label="btw" onPress={() => btw.set(!btw())} />
      <Button testID="toggle-panel" label="panel" onPress={() => panel.set(!panel())} />
      <Button testID="ask" label="ask" onPress={askFork} />
      <Text>{`fork held ${held()}`}</Text>
      <If when={btw()}><Fork /></If>
    </View>
    <View class="flex-1">
      <If when={panel()}>
        <ChatSurface testID="side" sessionId={REVIEW} directory="/work/app" panelDirectory={() => "/work/app"} />
      </If>
    </View>
  </View>
));
