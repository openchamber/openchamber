import { host, signal, Text, View } from "nsh";

import { DesktopMachineConnectionDialog } from "../../src/ui/desktop-machine-connection-dialog";
import type { DesktopConnectionMethod } from "../../src/ui/desktop-machine-connection-dialog";
import { DESKTOP_MACHINE_DIALOG_STATE_PARAM, desktopMachineConnectionDialogStates } from "../../src/ui/desktop-machine-connection-dialog.states";
import { probe } from "../probe";

export function DesktopMachineConnectionDialogFixture() {
  const state =
    desktopMachineConnectionDialogStates.find((candidate) => candidate.id === host.params[DESKTOP_MACHINE_DIALOG_STATE_PARAM]) ??
    desktopMachineConnectionDialogStates[0];
  const method = signal<DesktopConnectionMethod | null>(state?.method ?? null);
  if (!state) return null;
  return (
    <View testID="fixture" class="self-stretch w-[1280px] h-[800px] bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <DesktopMachineConnectionDialog
        testID={state.id}
        method={method()}
        importing={state.importing}
        saving={state.saving}
        onSelect={(next) => {
          probe(`select:${next}`)();
          method.set(next);
        }}
        onClose={() => {
          probe("close")();
          method.set(null);
        }}
      >
        {(value) => <Text testID={`${state.id}-form-${value}`}>{`${value} form`}</Text>}
      </DesktopMachineConnectionDialog>
    </View>
  );
}
