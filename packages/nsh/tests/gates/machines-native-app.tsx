import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import { Data, Machines, type MachineFeed } from "openchamber-native";

import { useNodesStore } from "@/lib/locations/nodes-store";
import { bridgeMachines } from "../../src/state/machines-bridge";
import { getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";

const base = String(host.params.base);
const other = String(host.params.other);
const token = String(host.params.token);
const nativeFeed = await Machines.feed();
const disconnected = Machines.refresh();
const stoppedTick = await disconnected;
const held = signal<MachineFeed | null>(null);
const lastTick = signal(0);
const livePromise = signal(false);
const nodes = signal("");

useNodesStore.subscribe((state) => {
  nodes.set([...state.nodes.values()].map((node) => node.name).sort().join(","));
});

bridgeMachines({
  feed: () => held() ?? nativeFeed(),
  refresh: () => {
    const pending = Machines.refresh();
    livePromise.set(typeof pending?.then === "function");
    return pending.then((tick) => {
      lastTick.set(tick);
      return tick;
    });
  },
});

const switchTo = (apiBaseUrl: string, runtimeKey: string) => switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });

const steps = {
  connect: () => {
    switchTo(base, "hub");
    void Data.connect(base, null, token);
  },
  hold: () => held.set(nativeFeed()),
  resume: () => held.set(null),
  away: () => switchTo(other, "other"),
  back: () => switchTo(base, "hub-again"),
};

mount(() => (
  <View class="flex-1 gap-2 p-4">
    <Text testID="disconnected">{`${typeof disconnected?.then === "function"}:${stoppedTick}`}</Text>
    <Text testID="runtime">{getRuntimeKey()}</Text>
    <Text testID="nodes">{nodes()}</Text>
    <Text testID="refresh">{`${livePromise()}:${lastTick()}`}</Text>
    <Text testID="range">{`${nativeFeed().items[0]?.seq ?? 0}:${nativeFeed().items.at(-1)?.seq ?? 0}`}</Text>
    <Text testID="settled">{String(nativeFeed().settled)}</Text>
    <Text testID="held">{String(held()?.items.at(-1)?.seq ?? 0)}</Text>
    {Object.entries(steps).map(([id, onPress]) => (
      <View testID={id} role="button" onPress={onPress} class="h-8 w-32 bg-card">
        <Text>{id}</Text>
      </View>
    ))}
  </View>
));
