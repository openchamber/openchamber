import "../../src/host/install";

import { host, mount, View } from "nsh";
import { DesktopHosts, DesktopSsh } from "openchamber-native";

import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useServerAvailabilityStore } from "@/lib/serverAvailability";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { installDesktopShell } from "../../src/host/window";
import { SettingsApp } from "../../src/app/settings";
import { SETTINGS_PAGE_REGISTRY } from "../../src/app/settings-pages/pages";
import { ConnectedApp } from "../../src/app/connection/connected-app";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";

DesktopHosts.setDefault("local");
const answers = new Map<string, () => object | null>([
  ["desktop_hosts_get", () => JSON.parse(DesktopHosts.get())],
  ["desktop_ssh_instances_get", () => JSON.parse(DesktopSsh.instances())],
  ["desktop_ssh_status", () => []],
  ["desktop_ssh_import_hosts", () => []],
]);
installDesktopShell({
  invoke: async (command: string) => answers.get(command)?.() ?? null,
  listen: async () => () => undefined,
}, { electron: { runtime: "electron", arch: "arm64", trayEnabled: false, nativeFrame: false, transparentWindow: false }, platform: "darwin" });
DesktopSsh.setInstances(JSON.stringify({ instances: [{ id: "forge", nickname: "Forge", sshCommand: "ssh me@forge.test", connectionTimeoutSec: 60, remoteOpenchamber: { mode: "managed", keepRunning: true, installMethod: "bun" }, localForward: { bindHost: "127.0.0.1" }, auth: {}, portForwards: [] }] }));
switchRuntimeEndpoint({ apiBaseUrl: "http://forge.test", runtimeKey: "forge" });
useConfigStore.setState({ isConnected: true, hasEverConnected: true, connectionPhase: "connected" });
useUIStore.setState({ isSettingsDialogOpen: true, settingsPage: "remote-instances" });
host.on("edit", () => useUIStore.setState({ isSettingsDialogOpen: true, settingsPage: "remote-instances", settingsRemoteInstancesSelectedId: "forge" }));

host.on("unavailable", () => useServerAvailabilityStore.setState({ unavailable: "server" }));

bridgeI18n();
bridgeRuntimeAPIs();
mount(() => <View class="flex-1"><ConnectedApp><SettingsApp testID="settings" pages={SETTINGS_PAGE_REGISTRY} /></ConnectedApp></View>);
