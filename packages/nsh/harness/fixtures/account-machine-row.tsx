import { View } from "nsh";

import { AccountMachineRow } from "../../src/ui/account-machine-row";
import { accountMachineRowStates } from "../../src/ui/account-machine-row.states";
import { probe } from "../probe";

export function AccountMachineRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {accountMachineRowStates.map(({ id, width, direction, machine, busy, connectable, window, windowDisabled, account }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <AccountMachineRow
            testID={id}
            machine={machine}
            busy={busy}
            onConnect={connectable ? probe(`${id}:connect`) : undefined}
            accountWindow={window ? { state: { machineId: "node-1", phase: window }, open: probe(`${id}:window`), disabled: windowDisabled === true } : null}
            account={account}
          />
        </View>
      ))}
    </View>
  );
}
