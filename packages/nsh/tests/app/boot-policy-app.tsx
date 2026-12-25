import "../../src/host/install";

import { mount, signal, Text, untracked, View } from "nsh";

import { runtimeFetch } from "@/lib/runtime-fetch";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { usePrWatchStore } from "@/sync/pr-watch";

import { bootLikeReact } from "../../src/app/boot";

const requests = signal<string[]>([]);

globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  requests.update((list) => [...list, `${init?.method ?? "GET"} ${path}`]);
  // The second server's count of changes starts over, so its revision is lower than the first one's.
  const watch = (number: number) => ({ sessionID: "ses_1", directory: "/work/app", url: `https://github.com/acme/app/pull/${number}`, number, title: "", status: "pending", startedAt: number });
  if (path === "/api/pr-watch") {
    return new Response(JSON.stringify(switched ? { revision: 1, watches: [watch(2)] } : { revision: 9, watches: [watch(1)] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (path === "/api/session-folders") {
    return new Response(JSON.stringify({ version: 1, exists: true, foldersMap: {}, collapsedFolderIds: [], updatedAt: 1 }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  const body = path === "/api/openchamber/enterprise-policy" ? { enterpriseMode: true, source: "policy-file", organization: "Acme", policyError: null, remoteMachines: false } : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
};

let switched = false;

function App() {
  const watched = signal("none");
  usePrWatchStore.subscribe((state) => watched.set((state.bySession.get("ses_1") ?? []).map(({ number }) => number).join() || "none"));
  const policy = signal("unknown");
  useEnterprisePolicyStore.subscribe((state) => policy.set(`${state.status}:${String(state.remoteMachines)}`));
  const folderReads = () => requests().filter((entry) => entry === "GET /api/session-folders").length;
  const returned = signal("none");
  const markChatShown = bootLikeReact("app");
  return (
    <View class="h-[200px] w-[390px]">
      <Text>{`policy:${policy()}`}</Text>
      <Text>{`policy-requests:${requests().filter((entry) => entry.endsWith("/api/openchamber/enterprise-policy")).length}`}</Text>
      <Text>{`watched:${watched()}`}</Text>
      <View testID="switch-server" class="h-6 w-20" onPress={() => {
        switched = true;
        window.dispatchEvent(new CustomEvent("openchamber:runtime-endpoint-changed", { detail: { apiBaseUrl: "http://two.invalid", previousApiBaseUrl: "http://test.invalid", runtimeKey: "two", previousRuntimeKey: "one" } }));
      }} />
      <View testID="show-chat" class="h-6 w-20" onPress={markChatShown} />
      <View testID="return" class="h-6 w-20" onPress={() => {
        const before = untracked(folderReads);
        returned.set("waiting");
        window.dispatchEvent(new Event("online"));
        void runtimeFetch("/api/after-return").then(() => returned.set(`read ${untracked(folderReads) - before}`));
      }} />
      <View testID="switch-runtime" class="h-6 w-20" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "http://two.invalid", runtimeKey: "two" })} />
      <Text>{`folder-reads:${folderReads()}`}</Text>
      <Text>{`returned:${returned()}`}</Text>
      <Text>{`waits-requested:${requests().includes("GET /api/extension-waits")}`}</Text>
      <Text>{`pr-watches-requested:${requests().includes("GET /api/pr-watch")}`}</Text>
      <Text>{`auto-reviews-requested:${requests().includes("GET /api/auto-review")}`}</Text>
    </View>
  );
}

mount(App);
