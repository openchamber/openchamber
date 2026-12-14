import type { DraftBranchOption, DraftRemoteBranches } from "./draft-branch-picker";

export type DraftBranchPickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  open: boolean;
  selectedValue: string;
  selectedDirectory: string | null;
  selectedBranchLabel: string | null;
  selectedBranchIsKnown: boolean;
  selectedIsSpace: boolean;
  selectedIsWorktree: boolean;
  hasUncommittedChanges: boolean;
  labelFolded: boolean;
  remote: Omit<DraftRemoteBranches, "onCreateWorktree"> | null;
  spaces: boolean;
  longList?: boolean;
};

export const DRAFT_BRANCH_ROOT = "/work/app";
export const DRAFT_BRANCH_SHORTCUT = "⌘B";

export const draftBranchRoot: DraftBranchOption = { value: DRAFT_BRANCH_ROOT, label: "main" };
export const draftBranchWorktrees: DraftBranchOption[] = [
  { value: "/work/app-worktrees/sidebar-badges", label: "feature/sidebar-badges" },
  { value: "/work/app-worktrees/login", label: "fix/login-redirect" },
  { value: "/work/app-worktrees/new", label: "feature/new-thing", pending: true },
];
export const draftBranchSpaces: DraftBranchOption[] = [{ value: "/spaces/review", label: "Review space" }];
export const longDraftBranchWorktrees: DraftBranchOption[] = Array.from({ length: 450 }, (_, index) => ({
  value: `/work/app-worktrees/branch-${index}`,
  label: `branch-${String(index).padStart(3, "0")}`,
}));

const remoteRoot = "/nodes/sample/app";
const remote: NonNullable<DraftBranchPickerState["remote"]> = {
  root: remoteRoot,
  target: { value: remoteRoot, label: "island", startsInWorktree: true },
  machineLabel: "island",
  worktrees: [{ value: "/nodes/sample/app-fix", root: remoteRoot, label: "fix-login-remote" }],
};

const base: DraftBranchPickerState = {
  id: "branch-picker",
  width: 360,
  direction: "ltr",
  open: false,
  selectedValue: DRAFT_BRANCH_ROOT,
  selectedDirectory: DRAFT_BRANCH_ROOT,
  selectedBranchLabel: "main",
  selectedBranchIsKnown: true,
  selectedIsSpace: false,
  selectedIsWorktree: false,
  hasUncommittedChanges: false,
  labelFolded: false,
  remote: null,
  spaces: true,
};

export const draftBranchPickerStates: readonly DraftBranchPickerState[] = [
  base,
  { ...base, id: "branch-picker-worktree", selectedValue: "/work/app-worktrees/login", selectedDirectory: "/work/app-worktrees/login", selectedBranchLabel: "fix/login-redirect", selectedIsWorktree: true, labelFolded: true },
  { ...base, id: "branch-picker-space", selectedValue: "/spaces/review", selectedDirectory: "/spaces/review", selectedBranchLabel: "Review space", selectedIsSpace: true },
  { ...base, id: "branch-picker-dirty", hasUncommittedChanges: true },
  { ...base, id: "branch-picker-no-label", selectedBranchLabel: null },
  { ...base, id: "branch-picker-long", width: 200, selectedBranchLabel: "feature/a-very-long-branch-name-that-truncates-in-the-trigger" },
  { ...base, id: "branch-picker-rtl", direction: "rtl", selectedBranchLabel: "فرع-تجريبي-لواجهة-بالعربية" },
  { ...base, id: "branch-picker-unknown", selectedDirectory: "/work/unknown", selectedValue: "/work/unknown", selectedBranchLabel: "unknown-branch", selectedBranchIsKnown: false },
  { ...base, id: "branch-picker-remote", selectedDirectory: remoteRoot, selectedValue: remoteRoot, selectedBranchLabel: "island", remote, spaces: false },
  { ...base, id: "branch-picker-remote-unavailable", selectedDirectory: remoteRoot, selectedValue: remoteRoot, selectedBranchLabel: "island", remote: { ...remote, unavailable: true }, spaces: false },
  { ...base, id: "branch-picker-list", longList: true, spaces: false },
  { ...base, id: "branch-picker-deep", longList: true, spaces: false, selectedValue: longDraftBranchWorktrees[300].value, selectedDirectory: longDraftBranchWorktrees[300].value, selectedBranchLabel: longDraftBranchWorktrees[300].label, selectedIsWorktree: true },
  { ...base, id: "branch-picker-open", open: true },
];
