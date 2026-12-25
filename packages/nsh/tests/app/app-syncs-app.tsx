import "../../src/host/install";

import { effect, mount, signal, Text, View } from "nsh";

import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { dispatchSettingsSynced } from "@/lib/settingsSynced";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { startAppSyncs, type AppSyncsKind } from "../../src/app/app-syncs";
import { emitToPackagesUi } from "../../src/host/window";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSettings } from "../../src/state/settings-bridge";
import { Toaster } from "../../src/ui/sonner";

const page = new EventTarget();
Object.defineProperties(globalThis, { frameElement: { value: {}, configurable: true }, parent: { value: page, configurable: true } });

const reports = signal(0);
globalThis.fetch = async (input) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes("/push/visibility")) reports.update((count) => count + 1);
  return new Response("{}", { status: url.includes("/config/settings") ? 503 : 200, headers: { "Content-Type": "application/json" } });
};

function Owned() {
  effect(() => startAppSyncs("app", () => 0));
  return <Text>owned</Text>;
}

function App() {
  bridgeI18n();
  bridgeSettings();
  bridgeRuntimeAPIs();
  const shown = signal(false);
  const reads = signal(0);
  useQuotaStore.setState({ loadExtensionProviders: async () => { reads.update((count) => count + 1); } });
  const listReads = signal(0);
  const cleanupIsOn = () => {
    useGlobalSessionsStore.setState({ loadSessions: async () => {
      listReads.update((count) => count + 1);
      return { activeSessions: [], archivedSessions: [] };
    } });
    useUIStore.setState({ autoDeleteEnabled: true });
    useConfigStore.setState({ isInitialized: true });
  };
  const start = (kind: AppSyncsKind) => () => startAppSyncs(kind, () => 0);
  return (
    <View class="h-[400px] w-[800px]">
      <View testID="toggle" class="h-6 w-20" onPress={() => shown.set(!shown())} />
      <If when={shown()}><Owned /></If>
      <View testID="app" class="h-6 w-20" onPress={start("app")} />
      <View testID="panel" class="h-6 w-20" onPress={start("panel")} />
      <View testID="providers" class="h-6 w-20" onPress={() => dispatchToolViewEvent({ type: "openchamber:quota-providers-changed", properties: {} })} />
      <View testID="limit" class="h-6 w-20" onPress={() => dispatchToolViewEvent({ type: "openchamber:limit-failover", properties: { kind: "account", sessionId: "ses_1", providerId: "Acme", fromAccount: "Work", toAccount: "Home" } })} />
      <View testID="cleanup" class="h-6 w-20" onPress={cleanupIsOn} />
      <View testID="settings" class="h-6 w-20" onPress={() => dispatchSettingsSynced({}, true)} />
      <View testID="page-press" class="h-6 w-20" onPress={() => page.dispatchEvent(new Event("pointerdown"))} />
      <View testID="page-key" class="h-6 w-20" onPress={() => page.dispatchEvent(new Event("keydown"))} />
      <View testID="quit" class="h-6 w-20" onPress={() => emitToPackagesUi("openchamber:quitting", true)} />
      <View testID="blur" class="h-6 w-20" onPress={() => emitToPackagesUi("blur")} />
      <Text>{`reports:${reports()}`}</Text>
      <Text>{`list-reads:${listReads()}`}</Text>
      <Text>{`provider-reads:${reads()}`}</Text>
      <Toaster />
    </View>
  );
}

mount(App);
