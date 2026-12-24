import { computed, mount, signal, Text, View } from "nsh";

import type { MachineProvisionJob } from "@/lib/locations/machine-work-api";

import { machine } from "../../src/ui/machines-section.states";
import type { MachinesSectionProps } from "../../src/ui/machines-section";
import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";

const policy = { known: true, remoteMachines: true };
const noop = () => undefined;
const waiting: MachineProvisionJob = {
  nodeId: machine.id, state: "running", awaitingConsent: false, signIn: null, account: { accountId: "acc", email: "dev@example.com" },
  storageNotSetUp: false, enrolment: { code: "K7Q2", link: "openchamber://join/x", expiresAt: 1, match: "AB1685" }, invited: false,
  awaitingMatch: true, keysReady: false, syncing: null, synced: null, logins: [], syncOff: false, error: null, startedAt: 1,
};

export function App() {
  const job = signal<MachineProvisionJob | null>(null);
  const calls = signal<readonly string[]>([]);
  const record = (call: string) => calls.set([...calls(), call]);
  const accountDialog: MachinesSectionProps["accountDialog"] = {
    accountJob: (machineId, autoStart) => computed(() => ({
      job: job(),
      starting: false,
      start: () => { record(`start:${machineId}:${autoStart}`); job.set({ ...waiting }); },
      confirmMatch: () => record("match"),
    })),
    cancelMachineAccountJob: (machineId) => record(`cancel:${machineId}`),
    jobErrorText: (error) => error.message,
  };
  const poll = () => { if (job()) job.set({ ...waiting, startedAt: job()!.startedAt + 1 }); };
  return (
    <View onLayout={poll} class="h-full bg-background text-foreground">
      <Text>{String(job()?.startedAt ?? 0)}</Text>
      <Text>{calls().join(" ")}</Text>
      <RemoteInstancesPage
        testID="page"
        remoteMachines
        machines={{
          testID: "machines", policy, accountsAvailable: true, accountDialog,
          accounts: [{ id: "acc", email: "dev@example.com", firstName: "Dev", lastName: "Person", hasAvatar: false, managedBy: null, siteUrl: "https://example.com", signedInAt: 1, checkedAt: 1, owner: true }],
          accountLists: { lists: [{ accountId: "acc", state: { status: "ready", machines: [] } }], reload: () => record("reload") },
          machineList: { machines: [{ ...machine, linked: true, reach: "online" }], hubOff: false, failureText: null, applyChange: noop },
        }}
        thisComputer={{ policy }}
      />
    </View>
  );
}

mount(App);
