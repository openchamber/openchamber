import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import { bootLikeReact } from "../../src/app/boot";

const requests = signal<string[]>([]);

globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  requests.update((list) => [...list, `${init?.method ?? "GET"} ${path}`]);
  const body = path === "/api/openchamber/enterprise-policy" ? { enterpriseMode: true, source: "policy-file", organization: "Acme", policyError: null, remoteMachines: false } : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
};

function App() {
  const policy = signal("unknown");
  useEnterprisePolicyStore.subscribe((state) => policy.set(`${state.status}:${String(state.remoteMachines)}`));
  bootLikeReact();
  return (
    <View class="h-[200px] w-[390px]">
      <Text>{`policy:${policy()}`}</Text>
      <Text>{`policy-requests:${requests().filter((entry) => entry.endsWith("/api/openchamber/enterprise-policy")).length}`}</Text>
    </View>
  );
}

mount(App);
