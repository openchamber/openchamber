import { signal, View } from "nsh";
import type { MachineConnectState } from "@/hooks/useAccountMachineConnect";
import type { AccountMachineLists } from "@/hooks/useAccountMachines";

import { direction, label, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileMachines } from "../../src/ui/mobile-machine-list";
import { accountMachineRows, fixtureHubMachines, fixtureSavedIds, machineAccount, machineModes, machineStatus, waitingFlow } from "../../src/ui/mobile-machine-list.states";
import type { MachineMode } from "../../src/ui/mobile-machine-list.states";
import { probe } from "../probe";

export function MobileMachinesFixture() {
  const mode = signal<MachineMode>("ready");
  const waiting = signal(false);
  const disabled = signal(false);
  const welcome = signal(true);
  const hub = signal(true);
  const connectState = signal<MachineConnectState>(null);
  const lists = (): AccountMachineLists["lists"] => {
    if (machineStatus(mode()).available && ["ready", "empty", "loading", "load-error"].includes(mode())) {
      const accountId = machineAccount.id;
      if (mode() === "loading") return [{ accountId, state: { status: "loading" } }];
      if (mode() === "load-error") return [{ accountId, state: { status: "failed" } }];
      return [{ accountId, state: { status: "ready", machines: mode() === "ready" ? accountMachineRows : [] } }];
    }
    return [];
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="max-w-[520px] flex-row flex-wrap gap-2">
        {machineModes.map((next) => <Button testID={`mode-${next}`} label={next} onPress={() => {
          mode.set(next); waiting.set(false); connectState.set(null); hub.set(next === "ready");
        }} />)}
        <Button testID="mode-disabled" label="Disable machine actions" onPress={() => disabled.set(!disabled())} />
        <Button testID="mode-welcome" label="Toggle welcome" onPress={() => welcome.set(!welcome())} />
        <Button testID="mode-arabic" label={label("ar")} onPress={() => void showLocale("ar")} />
      </View>
      <View style={{ width: 305, direction: direction() }}>
        <MobileMachines testID="phone-machines" connector={async () => "connected"} savedIds={fixtureSavedIds}
          accountStatus={machineStatus(mode(), waiting())} accountLists={lists()} disabled={disabled()} welcome={welcome()}
          accountConnect={{ state: connectState(), connect: (accountId, machine) => {
            probe(`account:${accountId}:${machine.id}`)();
            if (machine.id === "fixture-desktop") connectState.set({ machineId: machine.id, phase: "connecting" });
            else if (machine.id === "fixture-fail") connectState.set({ machineId: machine.id, phase: "failed", problem: "failed" });
            else connectState.set({ machineId: machine.id, phase: "approval" });
          } }}
          hub={hub() ? (target) => probe(`hub:${JSON.stringify(target)}`)() : null} hubMachines={fixtureHubMachines}
          signIn={{
            start: async () => {
              probe(`start:${mode()}`)();
              if (mode() === "sign-in-busy") return new Promise(() => undefined);
              if (mode() === "sign-in-error") return { ok: false, reason: { kind: "unreachable" } };
              waiting.set(true);
              return { ok: true, value: waitingFlow };
            },
            openExternal: (url) => probe(`open:${url}`)(),
            cancel: () => { probe("cancel:sign-in")(); waiting.set(false); },
          }}
        />
      </View>
    </View>
  );
}
