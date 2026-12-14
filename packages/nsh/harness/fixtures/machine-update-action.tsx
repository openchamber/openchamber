import { host, signal, View } from "nsh";

import { direction, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MachineUpdateAction, MachineUpdateCall, MachineUpdateConfirmDialog, MachineUpdateStatus } from "../../src/ui/machine-update-action";
import type { MachineUpdatePending, MachineUpdateRequest } from "../../src/ui/machine-update-action";
import {
  confirmID, localeID, machineUpdateConfirmStates, machineUpdateControlStates, machineUpdateStatusStates,
} from "../../src/ui/machine-update-action.states";
import type { MachineUpdateFixtureState } from "../../src/ui/machine-update-action.states";
import { probe } from "../probe";

function StatusFrame({ state }: { state: MachineUpdateFixtureState }) {
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: direction() === "rtl" ? "rtl" : state.direction }}>
      <MachineUpdateStatus testID={state.id} machine={state.machine} progressOnly={state.progressOnly} updateState={state.updateState} />
    </View>
  );
}

function ControlFrame(props: { state: MachineUpdateFixtureState; ask: (pending: MachineUpdatePending) => void }) {
  const state = props.state;
  const queued = signal(false);
  const updateState = () => queued() ? { ...state.updateState, run: { phase: "queued" as const } } : state.updateState;
  const requestUpdate: MachineUpdateRequest = (machine) => {
    probe(`request:${state.id}`)();
    const start = () => {
      probe(`start:${state.id}`)();
      queued.set(true);
    };
    const busy = machine.slots?.busy ?? 0;
    if (busy > 0) props.ask({ name: machine.name, busy, start });
    else start();
  };

  return (
    <View
      testID={`${state.id}-frame`}
      class="items-start"
      style={{ width: state.width, direction: direction() === "rtl" ? "rtl" : state.direction }}
      focusable={false}
      onPress={probe(`parent:${state.id}`)}
    >
      {state.part === "call" ? (
        <View class="w-full flex-row flex-wrap items-center justify-center">
          <MachineUpdateCall testID={state.id} machineId={state.machineId ?? ""} machines={[state.machine]} updateState={updateState()} requestUpdate={requestUpdate} />
        </View>
      ) : state.part !== "status" ? (
        <>
          <MachineUpdateAction testID={state.id} machine={state.machine} variant={state.part} updateState={updateState()} requestUpdate={requestUpdate} />
          {queued() ? <MachineUpdateStatus testID={`${state.id}-status`} machine={state.machine} progressOnly updateState={updateState()} /> : null}
        </>
      ) : null}
    </View>
  );
}

export function MachineUpdateStatusFixture() {
  const initial = machineUpdateConfirmStates.find(({ id }) => id === host.params.state);
  const pending = signal<MachineUpdatePending | null>(
    initial?.busy ? { name: "Studio", busy: initial.busy, start: probe("start:initial") } : null,
  );
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-6 bg-background p-4 text-foreground antialiased" style={{ direction: direction() }}>
      <View class="w-[320px] items-start gap-2" accessibilityElementsHidden={pending() !== null}>
        {machineUpdateStatusStates.map((state) => <StatusFrame state={state} />)}
      </View>
      <View class="w-[320px] items-start gap-2" accessibilityElementsHidden={pending() !== null}>
        {machineUpdateControlStates.map((state) => <ControlFrame state={state} ask={pending.set} />)}
        <Button
          testID={direction() === "rtl" ? `${localeID}-applied` : localeID}
          size="sm"
          variant="outline"
          label={t(direction() === "rtl" ? "common.language.english" : "common.language.arabic")}
          onPress={() => void showLocale(direction() === "rtl" ? "en" : "ar")}
        />
      </View>
      <MachineUpdateConfirmDialog
        testID={confirmID}
        pending={pending()}
        onClose={() => {
          probe("close")();
          pending.set(null);
        }}
      />
    </View>
  );
}
