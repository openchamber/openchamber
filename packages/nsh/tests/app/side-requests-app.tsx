import { shell, show } from "./side-requests-native";

import { mount, signal, Text, View } from "nsh";

import type { PermissionRequest } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";

import { probe } from "../../harness/probe";
import { SideMessages } from "../../src/app/btw/LiveBtwBody";
import { installShortcutBridge } from "../../src/host/shortcut-bridge";
import { initializeLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PermissionDock } from "../../src/ui/permission-dock";

void initializeLocale();
installShortcutBridge();
useConfigStore.setState({ isConnected: true });

const held = signal(false);
const open = signal(true);
const mainAsk: PermissionRequest = { id: "per_main", sessionID: "ses_main", action: "read", resources: ["main.secret"] };

mount(() => (
  <View class="flex-1 justify-end bg-background">
    {Object.entries(show).map(([name, run]) => <Button testID={name} label={name} onPress={run} />)}
    <Button testID="toggle" label="toggle" onPress={() => open.set(!open())} />
    <Text testID="held">{`held ${held()}`}</Text>
    <View class="relative">
      <PermissionDock testID="dock" sessionId="ses_main" hidden={open()} permissions={[mainAsk]}
        shortcutHints={() => ({ permission_deny: "x" })} respond={async (_permission, reply) => probe(`main:${reply}`)()} />
    </View>
    <If when={open()}>
      <SideMessages testID="btw" sessionId={shell.id} directory="/work/app" boundaryMessageID={null} working
        onTurnHeld={(next) => held.set(next)} />
    </If>
  </View>
));
