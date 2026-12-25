import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { switchRuntimeEndpoint } from "@/lib/runtime-switch";

import { applyCatalogNotices, subscribeOpenCodeUpdateAvailable } from "../../src/app/catalog-events";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { OpenCodeUpdateToast } from "../../src/ui/open-code-update-toast";
import { Toaster } from "../../src/ui/sonner";

const waiting: Array<() => void> = [];

function App() {
  bridgeI18n();
  const held = signal(false);
  const checks = signal(0);
  let version = "99.1.2";
  globalThis.fetch = async () => {
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
      held.set(true);
    });
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const status = async () => {
    checks.update((count) => count + 1);
    return { currentVersion: "2.0.0", availableVersion: version, latestVersionLookupFailed: false, supported: true };
  };
  return (
    <View class="h-[400px] w-[800px]">
      <View testID="event" class="h-6 w-20" onPress={() => applyCatalogNotices([{ kind: "installation.update-available", data: JSON.stringify({ version: "99.1.2" }), parentId: null }])} />
      <View testID="switch" class="h-6 w-20" onPress={() => {
        version = "";
        switchRuntimeEndpoint({ apiBaseUrl: "http://two.invalid", runtimeKey: "two" });
      }} />
      <View testID="answer" class="h-6 w-20" onPress={() => {
        held.set(false);
        waiting.splice(0).forEach((resolve) => resolve());
      }} />
      <Text>{`held:${held()}`}</Text>
      <Text>{`checks:${checks()}`}</Text>
      <OpenCodeUpdateToast fetchOpenCodeUpgradeStatus={status} subscribeOpenCodeUpdateAvailable={subscribeOpenCodeUpdateAvailable} />
      <Toaster />
    </View>
  );
}

mount(App);
