import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage } from "@openchamber/sdk";

import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { setGuestScopePaths } from "@/lib/guests/folders";
import { useGuestsStore } from "@/lib/guests/store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { installPluginPaneHost, usePluginPaneConnection } from "../../src/app/guests";
import { closeGuestPage, openGuestPage } from "../../src/app/guests/guest-page";
import { bridgeTheme } from "../../src/state/app-bridges";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { GuestPageLeaveDialog } from "../../src/ui/guest-page-leave-dialog";

bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({ directory: () => "/work/alpha", sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => undefined });
installPluginPaneHost();
setGuestScopePaths(["/work/alpha"]);

const sheet = {
  id: "sheet", name: "Sheet", pageTitle: "Budget sheet", icon: "apps", version: "1.0.0", pageEntry: "page.html", source: "path" as const, storageId: "store-2",
  capabilities: { requested: [], granted: [] },
};
useGuestsStore.setState({ status: "ready", runtimeKey: getRuntimeKey(), guests: [sheet] });
useUIStore.setState({ openGuestPageId: "sheet" });

const log = signal<string[]>([]);
const note = (line: string) => log.update((lines) => [...lines, line]);

mount(() => {
  bridgeTheme();
  const page = openGuestPage();
  const connection = usePluginPaneConnection({ mode: "plugin:sheet", surface: "page", item: null, onDismiss: () => closeGuestPage("sheet") });
  const sdk = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;
  const say = (message: GuestMessage) => connection.bridge.onMessage?.(JSON.stringify({
    kind: "message", data: message, ports: [],
  }));
  return (
    <View class="flex-1 bg-background">
      <Button testID="hello" label="hello" onPress={() => {
        connection.bridge.attach?.((data) => {
          const { data: message } = JSON.parse(data);
          note(message.type === "ready" ? `ready:${message.payload.features.pageDirtyGuard === true}` : message.type);
        });
        connection.bridge.onLoad?.();
      }} />
      <Button testID="greet" label="greet" onPress={() => say({ ...sdk, type: "hello" })} />
      <Button testID="dirty" label="dirty" onPress={() => say({ ...sdk, type: "page-dirty", payload: { dirty: true, reason: "Row 4 is not saved" } })} />
      <Button testID="clean" label="clean" onPress={() => say({ ...sdk, type: "page-dirty", payload: { dirty: false } })} />
      <Button testID="close" label="close" onPress={() => say({ ...sdk, type: "close", id: "close-1" })} />
      <Button testID="reload" label="reload" onPress={() => connection.bridge.onLeft?.()} />
      <Button testID="remove" label="remove" onPress={() => useGuestsStore.setState({ guests: [] })} />
      <Button testID="go" label="go" onPress={() => guardGuestPageLeave(() => {
        useUIStore.getState().closeMainSurfaces();
        note("left");
      })} />
      <Button testID="open" label="open" onPress={() => useUIStore.getState().setOpenGuestPage("sheet")} />
      <Text>{`open:${page()?.id ?? "none"}`}</Text>
      <GuestPageLeaveDialog testID="leave" />
      <Each of={log().map((line, index) => ({ line, index }))} key={(entry) => entry.index}>{(entry) => <Text>{entry().line}</Text>}</Each>
    </View>
  );
});
