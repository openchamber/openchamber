import type { NodeMark } from "@/lib/locations/nodes-store";

import type { MachinePickerProps } from "./machine-picker";

const mark = (id: string, name: string, reach: NodeMark["reach"]): NodeMark => ({
  id, name, reach, state: "complete", serverId: null, conflicts: 0, route: null, slots: null, projects: [],
});

const machines = [
  mark("000000000001", "Build host", "online"),
  mark("000000000002", "CI runner", "checking"),
  mark("000000000003", "Lab", "needs_update"),
  mark("000000000004", "Standby", "refused"),
  mark("000000000005", "Workshop with a long machine name for shared builds", "online"),
  mark("000000000006", "معمل التطوير", "unreachable"),
];

export type MachinePickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<MachinePickerProps, "machines">;
};

export const machinePickerStates: readonly MachinePickerState[] = [
  { id: "machine-picker-base", width: 320, direction: "ltr", props: { machines } },
  { id: "machine-picker-narrow", width: 160, direction: "ltr", props: { machines } },
  { id: "machine-picker-rtl", width: 320, direction: "rtl", props: { machines } },
];

export const machinePickerEmptyState: MachinePickerState = {
  id: "machine-picker-empty", width: 320, direction: "ltr", props: {},
};

export const machinePickerEmptyLocale = "uk";
