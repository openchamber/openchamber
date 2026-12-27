import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Data, DesktopHosts } from "openchamber-native";

import { followHostLinks } from "../../src/app/connection/host-actions";
import { followServerConnection } from "../../src/app/connection/server-connection";
import { desktopBridge, startDesktopShell, useDesktopBridge, type DesktopArgs } from "../../src/desktop";
import { emitToPackagesUi, installDesktopShell } from "../../src/host/window";
import { status } from "../../src/sources/desktop-data";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { toasterOf } from "../../src/ui/toast";

const FIRST = "http://first.test";
const saved = signal("");
const connected = Promise.withResolvers<void>();
DesktopHosts.setDefault("local");
DesktopHosts.saveHost(JSON.stringify({ id: "b", label: "B", url: "http://b.test", clientToken: "token-b" }));
if (host.params.work === "true") {
  DesktopHosts.saveHost(JSON.stringify({
    id: "work", label: "Work", url: "http://work.test", apiUrl: "http://work.test", clientToken: "token-work",
    relay: { relayUrl: "wss://relay.test", serverId: "work-id", hostEncPubJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" } },
  }));
}

startDesktopShell({
  deepLinkScheme: "openchamber-testbuild",
  sessionLinkFallbackMs: null,
  dispatch: (_window, event, detail) => emitToPackagesUi(event, detail),
});
installDesktopShell({
  invoke: async (command: string, args: DesktopArgs = {}) => await desktopBridge()?.invoke(command, args) ?? null,
}, { electron: { runtime: "electron", arch: "arm64", trayEnabled: false, nativeFrame: false, transparentWindow: false }, platform: "darwin" });

const connect = () => {
  Data.connect(FIRST, null, "token-first");
  switchRuntimeEndpoint({ apiBaseUrl: FIRST, runtimeKey: "local" });
  connected.resolve();
};
if (host.params.late !== "true") connect();

function App() {
  useDesktopBridge();
  followServerConnection();
  followHostLinks(connected.promise);
  return (
    <View class="flex-1">
      <View testID="connect" role="button" onPress={connect} class="h-6 w-32"><Text>connect</Text></View>
      <View testID="read" role="button" onPress={() => saved.set(DesktopHosts.get())} class="h-6 w-32"><Text>read</Text></View>
      <Text testID="saved">{() => `saved=${saved()}`}</Text>
      <Text testID="server">{() => `server=${status().server}`}</Text>
      <Text testID="toasts">{() => `toasts=${JSON.stringify(toasterOf().contents())}`}</Text>
    </View>
  );
}

mount(() => <Window id="main" title="OpenChamber">{() => <App />}</Window>);
