import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useQuotaStore } from "@/stores/useQuotaStore";

import { UsagePageHost } from "../../src/app/settings-pages/usage-host";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

const sent = signal<readonly string[]>([]);
const claude = {
  id: "claude-code",
  name: "Claude Code",
  connections: [{ type: "credential", id: "work", label: "Work", method: "oauth" }],
  methods: [{ type: "external", id: "claude-login", label: "Claude subscription" }],
};

const answer = (path: string, method: string) => {
  if (path === "/api/quota/providers") return { providers: ["claude", "cursor"] };
  if (path === "/api/quota/extensions") return { providers: [] };
  if (path === "/api/quota/credentials/cursor") return method === "PUT" ? { configured: true, secretMasked: "tok...123" } : { configured: false };
  const provider = path.match(/^\/api\/quota\/(claude|cursor)$/)?.[1];
  if (provider) return { providerId: provider, providerName: provider, ok: false, configured: false, usage: null, fetchedAt: 1 };
  if (path === "/api/plugin") return { location: { directory: "/project" }, data: [{ id: "test" }] };
  if (path === "/api/integration") return { location: { directory: "/project" }, data: [claude] };
  return { data: [] };
};

globalThis.fetch = async (input, init) => {
  const request = new Request(input instanceof Request ? input : new URL(String(input), "http://test.invalid"), init);
  const path = new URL(request.url).pathname;
  if (path.includes("/credentials/") && request.method !== "GET") sent.set([...sent(), `${request.method} ${path} ${await request.text()}`]);
  return new Response(JSON.stringify(answer(path, request.method)), { status: 200, headers: { "Content-Type": "application/json" } });
};

function UsagePageApp() {
  return (
    <View class="h-full w-[700px]">
      <Text testID="sent">{sent().join(" ")}</Text>
      <Text testID="choose-cursor" onPress={() => useQuotaStore.getState().setSelectedProvider("cursor")}>choose cursor</Text>
      <UsagePageHost testID="usage" />
    </View>
  );
}

useQuotaStore.getState().setSelectedProvider("claude");
void useQuotaStore.getState().fetchAllQuotas(null);
mount(() => <UsagePageApp />);
