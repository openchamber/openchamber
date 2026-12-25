import "../../src/host/install";

import { host, mount, Text, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { acmeDescriptor, githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { acmeTrackerDescriptor, linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { quotaScopeOf, useQuotaStore } from "@/stores/useQuotaStore";

import { startAppSyncs } from "../../src/app/app-syncs";
import { followIntegrationProviders, refreshIntegrationRegistries } from "../../src/app/settings-pages/integration-registries";
import { select } from "../../src/state/bind";
import { bridgeI18n } from "../../src/state/i18n-bridge";

let extended = false;
const usage = { id: "ext-acme-usage", name: "Acme Usage", icon: "cup", guestId: "acme-usage", providers: [] };
globalThis.fetch = async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = url.includes("/api/quota/extensions") ? { extensions: extended ? [usage] : [] } : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
};

const announce = (type: string) => () => dispatchToolViewEvent({ type: `openchamber:${type}`, properties: {} });

// The provider syncs of the desktop root ("app") and the phone root ("phone"), over a server that can gain an extension.
function App() {
  bridgeI18n();
  // SAFETY: the provider syncs read only these members.
  registerRuntimeAPIs({
    sourceControl: {
      providers: async () => extended ? [githubLikeDescriptor(), acmeDescriptor()] : [githubLikeDescriptor()],
      authInstances: async () => [],
    },
    trackers: {
      providers: async () => extended ? [linearLikeTrackerDescriptor(), acmeTrackerDescriptor()] : [linearLikeTrackerDescriptor()],
      authStatus: async () => ({ connected: false }),
    },
  } as never);
  refreshIntegrationRegistries(() => 0);
  followIntegrationProviders();
  startAppSyncs(host.params.root === "phone" ? "phone" : "app", () => 0);
  const hosts = select(useSourceControlProviderRegistry, (state) => state.ordered);
  const trackers = select(useTrackerRegistry, (state) => state.ordered);
  const usages = select(useQuotaStore, (state) => quotaScopeOf(state).extensionProviders);
  const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id).join(",") || "none";
  return (
    <View class="h-[400px] w-[390px]">
      <View testID="extend" class="h-6 w-20" onPress={() => { extended = true; }} />
      <View testID="hosts-changed" class="h-6 w-20" onPress={announce("source-control-providers-changed")} />
      <View testID="trackers-changed" class="h-6 w-20" onPress={announce("tracker-providers-changed")} />
      <View testID="usage-changed" class="h-6 w-20" onPress={announce("quota-providers-changed")} />
      <Text>{`hosts:${ids(hosts())}`}</Text>
      <Text>{`trackers:${ids(trackers())}`}</Text>
      <Text>{`usage:${ids(usages())}`}</Text>
    </View>
  );
}

mount(App);
