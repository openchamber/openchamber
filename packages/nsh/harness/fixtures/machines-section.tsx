import { host, signal, View } from "nsh";

import { MachineAccessField, MachinesSection, ThisComputerSection } from "../../src/ui/machines-section";
import { account, desktopWindows, listedDevice, machine, machineFailure, machinesSectionState, pendingMachine } from "../../src/ui/machines-section.states";
import { t } from "../../src/lib/i18n";
import { probe } from "../probe";

export function MachineAccessFieldFixture() {
  const state = machinesSectionState(String(host.params.state ?? ""));
  const policy = { known: state.policy !== "unknown", remoteMachines: state.policy === "on" };
  const accountsAvailable = state.account !== "unavailable";
  const accounts = state.account === "signed-in" ? [account] : [];
  const adding = signal(state.adding);
  const auto = signal(true);
  const access = signal(true);
  const slots = signal(4);
  const ready = state.local === "ready" || state.local === "saving";
  const saving = state.local === "saving";
  const loadFailed = state.local === "failed";
  const machines = state.list === "loading" || state.list === "error" || state.list === "hub-off" ? null : state.list === "rows" ? [machine] : [];
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.direction }}>
      <View testID={state.id} class="gap-4" style={{ width: state.width }}>
        <ThisComputerSection
          testID={`${state.id}-local`}
          policy={policy}
          agentSlots={{ slots: ready ? slots() : undefined, saving, loadFailed, save: async (next) => { slots.set(next); probe(`slots:${next}`)(); } }}
          autoLocal={{ included: ready ? auto() : undefined, saving, loadFailed, save: async (next) => { auto.set(next); probe(`auto:${next}`)(); } }}
        />
        <MachineAccessField
          testID={`${state.id}-access`}
          policy={policy}
          accountsAvailable={accountsAvailable}
          access={{ allowed: ready ? access() : undefined, saving, save: async (next) => { access.set(next); probe(`access:${next}`)(); } }}
          onChange={probe("access-changed")}
        />
        <MachinesSection
          testID={`${state.id}-others`}
          policy={policy}
          windows={state.desktop ? desktopWindows : undefined}
          machineList={{ machines, hubOff: state.list === "hub-off", failureText: state.list === "error" ? { text: t("settings.machines.error.ssh_failed"), diagnostic: machineFailure } : null, applyChange: (id) => probe(`changed:${id}`)() }}
          accountsAvailable={accountsAvailable}
          accounts={accounts}
          accountLists={{ lists: accounts.map(({ id }) => ({ accountId: id, state: { status: "ready", machines: state.accountRows ? [listedDevice] : [] } })), reload: probe("reload") }}
          accountSource={state.accountRows ? { machines: [pendingMachine], connecting: null, connect: (serverId) => probe(`connect:${serverId}`)() } : undefined}
          canAdd={state.canAdd}
          webAdding={adding()}
          onAdd={() => { probe("add")(); adding.set(true); }}
          onConnectPhone={state.phone ? probe("phone") : undefined}
          onWebAddingDone={() => adding.set(false)}
        />
      </View>
    </View>
  );
}
