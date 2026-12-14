import type { NodeMark } from "@/lib/locations/nodes-store";
import type { SettingsTargetArea } from "@/lib/settings/machine-target";
import type { SettingsPageMeta } from "@/lib/settings/metadata";

const mark = (id: string, name: string, reach: NodeMark["reach"]): NodeMark => ({
  id,
  name,
  serverId: null,
  state: "complete",
  conflicts: 0,
  reach,
  route: "direct",
  slots: null,
  projects: [],
});

export const settingsTargetPickerNodes: readonly NodeMark[] = [
  mark("a1b2c3d4e5f6", "Build server in the basement rack next to the router", "online"),
  mark("0f1e2d3c4b5a", "Studio Mac", "unreachable"),
];

export const settingsTargetPickerPendingMachine = "ffffffffffff";

export const settingsTargetPickerChoices = {
  opencode: null,
  library: "a1b2c3d4e5f6",
  usage: settingsTargetPickerPendingMachine,
} as const satisfies Record<SettingsTargetArea, string | null>;

const target = (area: SettingsTargetArea) => ({
  machine: settingsTargetPickerChoices[area],
  pending: area === "usage",
  hasMachines: true,
  nodes: settingsTargetPickerNodes,
});

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export type SettingsMachinePickerState = Frame & {
  props: ReturnType<typeof target> & { area: SettingsTargetArea };
};

const picker = (id: string, area: SettingsTargetArea, width = 320, direction: "ltr" | "rtl" = "ltr"): SettingsMachinePickerState => ({
  id,
  width,
  direction,
  props: { area, ...target(area) },
});

export const settingsTargetPickerSettingsMachinePickerStates: readonly SettingsMachinePickerState[] = [
  picker("settings-target-picker-picker-local", "opencode"),
  picker("settings-target-picker-picker-remote", "library"),
  picker("settings-target-picker-picker-pending", "usage"),
  picker("settings-target-picker-picker-narrow", "library", 120),
  picker("settings-target-picker-picker-rtl", "opencode", 320, "rtl"),
];

export type SettingsMachineMarkState = Frame & {
  props: { machine: string; node: NodeMark | null };
};

const machineMark = (id: string, machine: string, width = 320, direction: "ltr" | "rtl" = "ltr"): SettingsMachineMarkState => ({
  id,
  width,
  direction,
  props: { machine, node: settingsTargetPickerNodes.find((node) => node.id === machine) ?? null },
});

export const settingsTargetPickerSettingsMachineMarkStates: readonly SettingsMachineMarkState[] = [
  machineMark("settings-target-picker-mark-base", "0f1e2d3c4b5a"),
  machineMark("settings-target-picker-mark-long", "a1b2c3d4e5f6"),
  machineMark("settings-target-picker-mark-narrow", "a1b2c3d4e5f6", 120),
  machineMark("settings-target-picker-mark-rtl", "0f1e2d3c4b5a", 320, "rtl"),
  machineMark("settings-target-picker-mark-unknown", "123456789abc"),
];

const GROUP_AREAS = {
  opencode: "opencode",
  content: "library",
} as const satisfies Partial<Record<SettingsPageMeta["group"], SettingsTargetArea>>;

export type SettingsNavGroupState = Frame & {
  props: ReturnType<typeof target> & {
    group: SettingsPageMeta["group"];
    area: SettingsTargetArea | null;
    first: boolean;
    mobile: boolean;
    children: string;
  };
};

const navGroup = (
  id: string,
  group: "general" | "opencode" | "content",
  options: { first?: boolean; mobile?: boolean; width?: number; direction?: "ltr" | "rtl" } = {},
): SettingsNavGroupState => {
  const area = group === "general" ? null : GROUP_AREAS[group];
  return {
    id,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    props: {
      ...target(area ?? "opencode"),
      group,
      area,
      first: options.first ?? false,
      mobile: options.mobile ?? false,
      children: "Example content",
    },
  };
};

export const settingsTargetPickerSettingsNavGroupStates: readonly SettingsNavGroupState[] = [
  navGroup("settings-target-picker-group-general", "general", { first: true }),
  navGroup("settings-target-picker-group-opencode", "opencode"),
  navGroup("settings-target-picker-group-content", "content"),
  navGroup("settings-target-picker-group-mobile", "opencode", { mobile: true }),
  navGroup("settings-target-picker-group-narrow", "content", { width: 160 }),
  navGroup("settings-target-picker-group-rtl", "opencode", { direction: "rtl" }),
];
