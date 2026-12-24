import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useNodesStore } from "@/lib/locations/nodes-store";
import { selectSettingsTarget } from "@/lib/settings/machine-target";

import { UsageSidebarHost } from "../../src/app/settings-pages/usage-host";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { SettingsTargetSelectionProvider } from "../../src/ui/settings-target-picker";
import { settingsTargetPickerNodes } from "../../src/ui/settings-target-picker.states";

bridgeI18n();

const asked = signal<readonly string[]>([]);

const answer = (path: string) => {
  if (path === "/api/quota/providers") return { providers: ["claude"] };
  if (path === "/api/quota/extensions") return { providers: [] };
  return {};
};

globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  const directory = new Headers(init?.headers).get("x-opencode-directory");
  if (path === "/api/quota/providers") asked.set([...asked(), directory ? decodeURIComponent(directory) : "local"]);
  return new Response(JSON.stringify(answer(path)), { status: 200, headers: { "Content-Type": "application/json" } });
};

useNodesStore.setState({ nodes: new Map(settingsTargetPickerNodes.map((node) => [node.id, node])), loaded: true });

function UsageMachineApp() {
  return (
    <SettingsTargetSelectionProvider select={selectSettingsTarget}>
      <View class="h-full w-[280px]">
        <Text testID="asked">{asked().join(" ")}</Text>
        <UsageSidebarHost />
      </View>
    </SettingsTargetSelectionProvider>
  );
}

mount(() => <UsageMachineApp />);
