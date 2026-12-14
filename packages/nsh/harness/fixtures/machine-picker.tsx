import { host, platform, signal, Text, View } from "nsh";

import type { NodeMark } from "@/lib/locations/nodes-store";

import { showLocale } from "../../src/lib/i18n";
import { MachinePicker } from "../../src/ui/machine-picker";
import { machinePickerEmptyLocale, machinePickerEmptyState, machinePickerStates } from "../../src/ui/machine-picker.states";
import type { MachinePickerState } from "../../src/ui/machine-picker.states";
import { probe } from "../probe";

function Frame({ state: { id, width, direction, props } }: { state: MachinePickerState }) {
  const picked = signal<NodeMark | null>(null);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <MachinePicker testID={id} {...props} onPick={(machine) => {
        probe(`${id}:onPick:${machine.id}`)();
        picked.set(machine);
      }} />
      {picked() ? (
        <Text testID={`${id}-picked`} class="truncate text-[12.5px] leading-[18px] text-foreground">
          {picked()?.name}
        </Text>
      ) : null}
    </View>
  );
}

function Frames(props: { states: readonly MachinePickerState[] }) {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {props.states.map((state) => <Frame state={state} />)}
    </View>
  );
}

export function MachinePickerFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return <Frames states={machinePickerStates} />;
}

export function MachinePickerEmptyFixture() {
  const ready = signal(false);
  void showLocale(machinePickerEmptyLocale).then(ready.set);
  return () => ready() ? <Frames states={[machinePickerEmptyState]} /> : null;
}
