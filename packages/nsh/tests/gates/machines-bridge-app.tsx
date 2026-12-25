import "../../src/host/install";

import { Text, View, mount, signal } from "nsh";
import type { MachineFeed, MachineUpdate } from "openchamber-native";

import { useNodesStore } from "@/lib/locations/nodes-store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { bridgeMachines } from "../../src/state/machines-bridge";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";

const BASE = "http://hub.example:3000";
const A = "0123456789ab";
const B = "abcdef012345";

const feed = signal<MachineFeed>({ base: BASE, items: [], settled: 0 });
const refreshes = signal(0);
const chatReads = signal<string[]>([]);
useGlobalSessionsStore.setState({
  refreshSessionHead: async (options) => {
    chatReads.update((reads) => [...reads, options?.machineId ?? "all"]);
    return true;
  },
});
let seq = 0;
let nextTick = 100;

const mark = (id: string, reach: string, name = id) => ({ id, name, reach, state: "complete", projects: [] });

const update = (kind: string, fields: Partial<MachineUpdate>): MachineUpdate => {
  seq += 1;
  return { seq, tick: seq, kind, nodeId: "", status: "", marks: "", ...fields };
};

const push = (...items: MachineUpdate[]) => {
  const previous = feed();
  const settled = Math.max(previous.settled, ...items.filter(({ kind }) => kind === "global" || kind === "failed").map(({ tick }) => tick));
  feed.set({ base: previous.base, items: [...previous.items, ...items].slice(-64), settled });
};

bridgeMachines({
  feed,
  refresh: async () => {
    refreshes.set(refreshes() + 1);
    nextTick += 1;
    return nextTick;
  },
});

const steps = {
  "runtime-hub": () => switchRuntimeEndpoint({ apiBaseUrl: `${BASE}/`, runtimeKey: "hub" }),
  "runtime-other": () => switchRuntimeEndpoint({ apiBaseUrl: "http://other.example:3000", runtimeKey: "other" }),
  "runtime-hub-again": () => switchRuntimeEndpoint({ apiBaseUrl: BASE, runtimeKey: "hub-again" }),
  global: () => push(update("global", { marks: JSON.stringify([mark(A, "online"), mark(B, "online")]) })),
  "global-b-unread": () => push(update("global", { marks: JSON.stringify([mark(A, "online"), { ...mark(B, "online"), state: "unknown" }]) })),
  "late-global-with-newer-note": () => push(
    update("global", { marks: JSON.stringify([mark(A, "online"), mark(B, "online")]) }),
    update("stream", { nodeId: A, status: "disconnected" }),
  ),
  "head-b": () => push(update("head", { nodeId: B, marks: JSON.stringify([mark(B, "needs_update", "renamed")]) })),
  "head-wrong-id": () => push(update("head", { nodeId: A, marks: JSON.stringify([mark(B, "refused")]) })),
  "connected-a": () => push(update("stream", { nodeId: A, status: "connected" })),
  "gap-then-tail": () => {
    seq += 5;
    push(update("stream", { nodeId: B, status: "disconnected" }));
  },
  "full-read-failed": () => push(update("failed", { tick: nextTick })),
  "failed-then-full-read": () => push(
    update("failed", { tick: nextTick }),
    update("global", { tick: nextTick + 1, marks: JSON.stringify([mark(B, "online", "reconnected")]) }),
  ),
  "full-read": () => push(update("global", { tick: nextTick, marks: JSON.stringify([mark(A, "online", "full")]) })),
  "overflow-full-read": () => push(
    update("global", { tick: nextTick, marks: JSON.stringify([mark(B, "online", "evicted")]) }),
    ...Array.from({ length: 64 }, () => update("stream", { nodeId: A, status: "disconnected" })),
  ),
} satisfies Record<string, () => void>;

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

const nodes = signal("");
useNodesStore.subscribe((state) => {
  nodes.set([...state.nodes.values()].map((node) => `${node.id}:${node.name}:${node.reach}:${node.state}`).sort().join(","));
});

mount(() => (
  <View>
    <Text testID="nodes">{nodes()}</Text>
    <Text testID="refreshes">{String(refreshes())}</Text>
    <Text testID="chat-reads">{chatReads().join(",")}</Text>
    {Object.entries(steps).map(([id, run]) => <Button id={id} onPress={run} />)}
  </View>
));
