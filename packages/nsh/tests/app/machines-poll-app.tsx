import { mount, signal, Text, View } from "nsh";

import type { Machine } from "@/lib/locations/nodes-api";

import { machine } from "../../src/ui/machines-section.states";
import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";

const policy = { known: true, remoteMachines: true };
const noop = () => undefined;

function App() {
  const polls = signal(0);
  const machines = signal<Machine[]>([]);
  const poll = () => {
    polls.set(polls() + 1);
    machines.set(polls() % 2 ? [{ ...machine }] : []);
  };
  return (
    <View onLayout={poll} class="h-full bg-background text-foreground">
      <Text>{String(polls())}</Text>
      <RemoteInstancesPage
        testID="page"
        remoteMachines
        machines={{ testID: "machines", policy, machineList: { machines: machines(), hubOff: false, failureText: null, applyChange: noop } }}
        thisComputer={{ policy }}
      />
    </View>
  );
}

mount(App);
