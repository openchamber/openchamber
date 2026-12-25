import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useNodesStore } from "@/lib/locations/nodes-store";

import { mcpSkillsSupport } from "../../src/app/settings/mcp-skills-support";

const open = signal(false);
const asked = signal(0);
let version = "2.5.0";
let silent = false;

globalThis.fetch = async (input) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  if (!path.endsWith("/api/info")) return Response.json({});
  asked.update((count) => count + 1);
  if (silent) return new Promise<Response>(() => {});
  return Response.json({ version, paths: { tmp: "/tmp" } });
};

function Probe() {
  const supported = mcpSkillsSupport(open);
  return <Text testID="state">{`${supported() ? "supported" : "unknown"}, asked ${asked()}`}</Text>;
}

const button = (id: string, onPress: () => void) => <View testID={id} onPress={onPress} style={{ width: 20, height: 20 }} />;

mount(() => (
  <View class="flex-1">
    <Probe />
    {button("toggle", () => open.set(!open()))}
    {button("machines", () => useNodesStore.setState({ nodes: new Map() }))}
    {button("silent", () => { silent = true; })}
    {button("older", () => { version = "2.3.0"; })}
  </View>
));
