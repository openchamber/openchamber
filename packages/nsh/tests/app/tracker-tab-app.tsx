import "../../src/host/install";

import { Storage, View, host, mount, signal } from "nsh";

import { linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { refreshTrackers } from "@/stores/useTrackerAuthStore";

import { TrackerTab } from "../../src/app/context-panel/tracker-tab";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { TRACKER_TAB_READS, TRACKER_TAB_URL } from "./tracker-tab-keys";

// A stand-in server behind packages/web's own tracker API, so every read is the runtime API code React calls.
const nativeFetch = globalThis.fetch;
let reads = 0;
const json = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid");
  if (!pathname.startsWith("/api/tracker/")) return nativeFetch(input, init);
  if (pathname === "/api/tracker/providers") return json(JSON.stringify({ providers: [linearLikeTrackerDescriptor()] }));
  if (pathname.endsWith("/auth/status")) return json(JSON.stringify(host.params.signedOut ? { connected: false } : { connected: true, account: { id: "a", name: "Ada", current: true }, accounts: [] }));
  if (!pathname.endsWith("/items/get")) return json(JSON.stringify({ connected: true, states: [] }));
  reads += 1;
  void Storage.setItem(TRACKER_TAB_READS, String(reads));
  if (host.params.fails && reads === 1) return json(JSON.stringify({ error: "Linear is down" }), 500);
  return json(JSON.stringify({ connected: true, item: {
    provider: "linear", id: "APP-42", identifier: "APP-42", url: TRACKER_TAB_URL, title: `Align the header, read ${reads}`,
    state: { id: "s", name: "In Progress", category: "in-progress" }, description: "Match every layout.", comments: [],
  } }));
};

bridgeI18n();
const apis = bridgeRuntimeAPIs();
bridgeSync({ directory: () => "/repo", sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => {} });
const ready = signal(false);
void refreshTrackers(apis.trackers).then(() => { ready.set(true); });

mount(() => (
  <View class="h-full w-full">
    {ready() ? <TrackerTab testID="tab" tabId="t" url={TRACKER_TAB_URL} directory="/repo" panelDirectory="/repo" foreign={false} visible /> : null}
  </View>
));
