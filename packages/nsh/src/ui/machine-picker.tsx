import { computed, Image, Text, View } from "nsh";

import type { NodeMark } from "@/lib/locations/nodes-store";

import { t } from "../lib/i18n";
import { icons } from "./icons";

export type MachinePickerProps = {
  onPick: (machine: NodeMark) => void;
  machines?: readonly NodeMark[];
  testID?: string;
};

const ROW_CLASS =
  "min-h-9 min-w-0 flex-row items-center gap-2 rounded-[7px] px-2 py-1.5 hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:opacity-60";
const NO_MACHINES: readonly NodeMark[] = [];

function MachineRow(props: { machine: NodeMark; onPick: MachinePickerProps["onPick"]; testID?: string }) {
  const disabled = () => props.machine.reach !== "online";
  const status = () => disabled()
    ? t(props.machine.reach === "checking" ? "desktopHostSwitcher.status.checking" : "machineWork.picker.offline")
    : null;

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={status() ? `${props.machine.name} ${status()}`.trim() : props.machine.name}
      accessibilityState={{ disabled: disabled() }}
      disabled={disabled()}
      focusable={!disabled()}
      style={{ pointerEvents: disabled() ? "none" : undefined }}
      onPress={() => {
        if (!disabled()) props.onPick(props.machine);
      }}
      class={ROW_CLASS}
    >
      <Image src={icons.server} accessibilityElementsHidden class="size-4 shrink-0 tint-current text-muted-foreground" />
      <Text
        testID={props.testID ? `${props.testID}-name` : undefined}
        class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] text-foreground"
        style={{ writingDirection: "auto", textAlign: "auto" }}
      >
        {props.machine.name}
      </Text>
      {disabled() ? (
        <Text
          testID={props.testID ? `${props.testID}-status` : undefined}
          class="shrink-0 text-[12px] leading-[17px] text-muted-foreground"
        >
          {status()}
        </Text>
      ) : null}
    </View>
  );
}

export function MachinePicker(props: MachinePickerProps) {
  const machines = () => props.machines ?? NO_MACHINES;
  const hasMachines = computed(() => machines().length > 0);
  return () => hasMachines() ? (
    <View testID={props.testID} class="gap-0.5 antialiased">
      <Each of={machines()} key={(machine) => machine.id}>
        {(machine) => (
          <MachineRow
            machine={machine()}
            onPick={props.onPick}
            testID={props.testID ? `${props.testID}-${machine().id}` : undefined}
          />
        )}
      </Each>
    </View>
  ) : (
    <Text testID={props.testID} class="text-[12.5px] leading-[18px] text-muted-foreground antialiased">
      {t("machineWork.picker.none")}
    </Text>
  );
}
