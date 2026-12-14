export type NewWorktreeBranchPickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: string;
  placeholderKey: "session.newWorktree.selectSourceBranchPlaceholder" | "session.newWorktree.baseBranchNotApplicable";
  localBranches: string[];
  remoteBranches: string[];
  remoteDefaults?: readonly string[];
  isLoading: boolean;
  isMobile: boolean;
  disabled?: boolean;
};

const local = ["main", "feature/one", "feature/two"];
const remote = ["origin/main", "origin/release/2026.12", "origin/fix/sidebar-sync"];
const longBranch = "feature/перенесення-бічної-панелі-на-нативну-оболонку-з-перевіркою-кожного-стану";
const base = {
  width: 320,
  direction: "ltr",
  value: "",
  placeholderKey: "session.newWorktree.selectSourceBranchPlaceholder",
  localBranches: local,
  remoteBranches: remote,
  isLoading: false,
  isMobile: false,
} as const;

export const manyRemoteBranches = Array.from({ length: 450 }, (_, index) => `origin/branch-${String(index).padStart(3, "0")}`);

export const newWorktreeBranchPickerStates: readonly NewWorktreeBranchPickerState[] = [
  { ...base, id: "branch-empty" },
  { ...base, id: "branch-selected", value: "feature/one" },
  { ...base, id: "branch-defaults", remoteDefaults: ["origin/main"] },
  { ...base, id: "branch-disabled", placeholderKey: "session.newWorktree.baseBranchNotApplicable", disabled: true },
  { ...base, id: "branch-loading", isLoading: true },
  { ...base, id: "branch-none", localBranches: [], remoteBranches: [] },
  { ...base, id: "branch-many", remoteBranches: manyRemoteBranches },
  { ...base, id: "branch-long", width: 200, value: longBranch, localBranches: [...local, longBranch] },
  { ...base, id: "branch-rtl", direction: "rtl" },
  { ...base, id: "branch-mobile", width: 360, isMobile: true, value: "feature/one", remoteDefaults: ["origin/main"] },
  { ...base, id: "branch-mobile-disabled", isMobile: true, placeholderKey: "session.newWorktree.baseBranchNotApplicable", disabled: true },
  { ...base, id: "branch-mobile-loading", isMobile: true, isLoading: true },
  { ...base, id: "branch-mobile-none", isMobile: true, localBranches: [], remoteBranches: [] },
  { ...base, id: "branch-mobile-many", isMobile: true, remoteBranches: manyRemoteBranches },
];
