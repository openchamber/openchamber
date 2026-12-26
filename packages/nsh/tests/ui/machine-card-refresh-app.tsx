import { cleanup, host, mount, signal, View } from "nsh";

import type { Machine } from "@/lib/locations/nodes-api";

import { account, machine, pendingMachine } from "../../src/ui/machines-section.states";
import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";

const listed = (reach: Machine["reach"], checkedAt: string): Machine[] => [{
  ...machine, name: "Studio", reach, checkedAt, slots: { total: 2, busy: 0, free: 2 },
}];

function App() {
  const machines = signal(listed("online", "2026-12-01T00:00:00Z"));
  const pending = signal([{ ...pendingMachine }]);
  cleanup(host.on("refresh", (reach) => {
    machines.set(listed(reach === "unreachable" ? "unreachable" : "online", "2026-12-01T00:00:05Z"));
    pending.set([{ ...pendingMachine }]);
  }));
  return (
    <View class="flex-1 p-4">
      <RemoteInstancesPage
        testID="page"
        remoteMachines
        machines={{
          testID: "machines",
          policy: { known: true, remoteMachines: true },
          accountsAvailable: true,
          accounts: [account],
          machineList: { machines: machines(), hubOff: false, failureText: null, applyChange: () => undefined },
          accountSource: { machines: pending(), connecting: null, connect: () => undefined },
          accountWindowFor: (serverId) => serverId === pendingMachine.serverId ? { state: null, disabled: false, open: () => undefined } : null,
          rowProps: (row) => ({ testID: "card", projects: row?.projects ?? [], notice: row?.reach === "unreachable" ? "offline" : null }),
        }}
      />
    </View>
  );
}

mount(App);
