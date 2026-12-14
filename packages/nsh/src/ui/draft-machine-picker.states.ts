import type { DraftMachineOption, MachineTargetOption, MachineWorktreeOption } from "@/components/chat/composer/state/machineTargetOptions";

type Frame = { id: string; width: number; direction: "ltr" | "rtl" };
type MachineState = Frame & {
  auto?: boolean;
  props: {
    options: readonly DraftMachineOption[];
    selectedValue: string;
    open: boolean;
  };
};

const local = { id: "local", label: "This computer", isLocal: true } satisfies DraftMachineOption;
const online = { id: "studio", label: "Studio" };
const offline = { id: "tower", label: "Tower", unavailable: true } satisfies DraftMachineOption;
const long = { id: "long", label: "Build workstation in the shared infrastructure laboratory" };
const arabic = { id: "arabic", label: "محطة عمل البناء في مختبر البنية التحتية المشتركة" };
const options = [local, online, offline];

export const draftMachinePickerStates: readonly (MachineState & { labelClassName?: string })[] = [
  { id: "draft-machine-picker-base", width: 240, direction: "ltr", auto: true, props: { options, selectedValue: "local", open: false } },
  { id: "draft-machine-picker-unavailable", width: 240, direction: "ltr", auto: true, props: { options, selectedValue: "tower", open: false } },
  { id: "draft-machine-picker-narrow", width: 146, direction: "ltr", props: { options: [local, long], selectedValue: "long", open: false }, labelClassName: "max-w-[7rem] truncate" },
  { id: "draft-machine-picker-folded", width: 96, direction: "ltr", props: { options, selectedValue: "studio", open: false }, labelClassName: "sr-only max-w-[16rem]" },
  { id: "draft-machine-picker-rtl", width: 320, direction: "rtl", auto: true, props: { options: [local, arabic], selectedValue: "arabic", open: false } },
  { id: "draft-machine-picker-empty", width: 240, direction: "ltr", props: { options: [], selectedValue: "local", open: true } },
  { id: "draft-machine-picker-no-auto", width: 240, direction: "ltr", auto: true, props: { options: [local, offline], selectedValue: "tower", open: false } },
  { id: "draft-machine-picker-open", width: 240, direction: "ltr", auto: true, props: { options, selectedValue: "studio", open: true } },
];

export const draftMachinePickerMobileDraftMachineSheetStates: readonly MachineState[] = [
  { id: "draft-machine-picker-sheet", width: 160, direction: "ltr", auto: true, props: { options, selectedValue: "local", open: false } },
  { id: "draft-machine-picker-sheet-no-auto", width: 160, direction: "ltr", auto: true, props: { options: [local, offline], selectedValue: "tower", open: false } },
  { id: "draft-machine-picker-sheet-empty", width: 160, direction: "ltr", props: { options: [], selectedValue: "local", open: true } },
];

const remoteRoot = "/studio/chamber";
const remoteTarget: MachineTargetOption = { value: remoteRoot, label: "Chamber checkout", startsInWorktree: true };
const worktrees: readonly MachineWorktreeOption[] = [
  { value: "/studio/feature", label: "feature/draft-picker", root: remoteRoot },
  { value: "/studio/fix", label: "fix/draft-state", root: remoteRoot },
  { value: "/studio/docs", label: "docs", root: remoteRoot },
];

export type BranchState = Frame & {
  create?: boolean;
  selectedValue?: string;
  props: {
    remoteRoot: string | null;
    remoteTarget: MachineTargetOption | null;
    machineLabel: string;
    unavailable?: boolean;
    worktrees: readonly MachineWorktreeOption[];
    query: string;
  };
};

const branch = { remoteRoot, remoteTarget, machineLabel: online.label, worktrees, query: "" };

export const draftMachinePickerMobileDraftRemoteBranchSectionsStates: readonly BranchState[] = [
  { id: "draft-machine-picker-branches", width: 280, direction: "ltr", create: true, selectedValue: remoteRoot, props: branch },
  { id: "draft-machine-picker-branches-query", width: 280, direction: "ltr", create: true, props: { ...branch, query: "draft" } },
  { id: "draft-machine-picker-branches-unavailable", width: 180, direction: "ltr", create: true, props: { ...branch, remoteTarget: null, unavailable: true, query: "studio" } },
  { id: "draft-machine-picker-branches-no-create", width: 208, direction: "rtl", props: { ...branch, remoteTarget: { value: remoteRoot, label: arabic.label }, worktrees: [] } },
  { id: "draft-machine-picker-branches-empty", width: 160, direction: "ltr", create: true, props: { ...branch, remoteRoot: null, remoteTarget: null, worktrees: [], query: "missing" } },
];

export const machinePickerLabelClass = "max-w-[16rem] truncate";
