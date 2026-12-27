import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useOpenInAppsStore } from "@/stores/useOpenInAppsStore";

import { installDesktopShell } from "../../src/host/window";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { HeaderProjectControls } from "../../src/ui/header-project-controls";

const BOX = "http://127.0.0.1:4100";
const calls = signal<string[]>([]);

installDesktopShell({
  invoke: async (command: string, args: Record<string, string> = {}) => {
    if (command === "desktop_open_in_app") calls.set([...calls(), `local ${args.appId} ${args.projectPath}`]);
    if (command === "desktop_open_in_app_over_ssh") {
      calls.set([...calls(), `over ssh ${args.appId} ${args.projectPath} ${args.runtimeKey}`]);
      return { opened: true };
    }
    return null;
  },
}, { electron: { runtime: "electron", arch: "arm64", trayEnabled: false, nativeFrame: false, transparentWindow: false }, platform: "darwin" });
switchRuntimeEndpoint({ apiBaseUrl: "http://127.0.0.1:4000", runtimeKey: "local" });
useOpenInAppsStore.setState({
  selectedAppId: "finder",
  availableApps: [
    { id: "finder", label: "Finder", appName: "Finder", icon: "finder" },
    { id: "zed", label: "Zed", appName: "Zed", icon: "folder" },
    { id: "terminal", label: "Terminal", appName: "Terminal", icon: "terminal-box" },
  ],
  initialize: () => undefined,
});

mount(() => (
  <View class="p-4">
    <View testID="header-row" class="h-12 flex-row items-center">
      <HeaderProjectControls testID="header" buttonClassName="size-6" projectActionsContext={{ projectRef: { id: "p", path: "/srv/app" }, directory: "/srv/app" }} />
    </View>
    <View testID="elsewhere" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "http://other.test", runtimeKey: "url:http://other.test" })}><Text>Elsewhere</Text></View>
    <View testID="ssh" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: BOX, runtimeKey: "host:box", sshForwarded: true })}><Text>Over SSH</Text></View>
    <Text testID="calls">{calls().join("\n")}</Text>
  </View>
));
