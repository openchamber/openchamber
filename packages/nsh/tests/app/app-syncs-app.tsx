import "../../src/host/install";

import { effect, mount, signal, Text, View } from "nsh";

import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { useQuotaStore } from "@/stores/useQuotaStore";

import { startAppSyncs, type AppSyncsKind } from "../../src/app/app-syncs";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Toaster } from "../../src/ui/sonner";

globalThis.fetch = async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });

function Owned() {
  effect(() => startAppSyncs("app", () => 0));
  return <Text>owned</Text>;
}

function App() {
  bridgeI18n();
  const shown = signal(false);
  const reads = signal(0);
  useQuotaStore.setState({ loadExtensionProviders: async () => { reads.update((count) => count + 1); } });
  const start = (kind: AppSyncsKind) => () => startAppSyncs(kind, () => 0);
  return (
    <View class="h-[400px] w-[800px]">
      <View testID="toggle" class="h-6 w-20" onPress={() => shown.set(!shown())} />
      <If when={shown()}><Owned /></If>
      <View testID="app" class="h-6 w-20" onPress={start("app")} />
      <View testID="panel" class="h-6 w-20" onPress={start("panel")} />
      <View testID="providers" class="h-6 w-20" onPress={() => dispatchToolViewEvent({ type: "openchamber:quota-providers-changed", properties: {} })} />
      <View testID="limit" class="h-6 w-20" onPress={() => dispatchToolViewEvent({ type: "openchamber:limit-failover", properties: { kind: "account", sessionId: "ses_1", providerId: "Acme", fromAccount: "Work", toAccount: "Home" } })} />
      <Text>{`provider-reads:${reads()}`}</Text>
      <Toaster />
    </View>
  );
}

mount(App);
