type DirtySwitchFixtureOutcome = "success" | "pending" | "empty" | "error";

type DirtyBranchSwitchDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    open: boolean;
    targetBranch: string;
    changedFileCount: number;
  };
  outcome: DirtySwitchFixtureOutcome;
};

const base: DirtyBranchSwitchDialogState = {
  id: "dirty-branch-switch-dialog-base",
  width: 1280,
  height: 800,
  direction: "ltr",
  locale: "en",
  props: { open: true, targetBranch: "feature/git-history", changedFileCount: 3 },
  outcome: "success",
};

const longBranch = "feature/preserve-local-changes-while-switching-to-the-next-release";

export const dirtyBranchSwitchDialogStates: readonly DirtyBranchSwitchDialogState[] = [
  base,
  { ...base, id: "dirty-branch-switch-dialog-closed", props: { ...base.props, open: false } },
  { ...base, id: "dirty-branch-switch-dialog-single", props: { ...base.props, changedFileCount: 1 } },
  { ...base, id: "dirty-branch-switch-dialog-zero", props: { ...base.props, changedFileCount: 0 } },
  { ...base, id: "dirty-branch-switch-dialog-narrow", width: 390, props: { ...base.props, targetBranch: longBranch } },
  {
    ...base,
    id: "dirty-branch-switch-dialog-rtl",
    direction: "rtl",
    locale: "ar",
    props: { ...base.props, targetBranch: longBranch },
  },
  { ...base, id: "dirty-branch-switch-dialog-deferred", outcome: "pending" },
  { ...base, id: "dirty-branch-switch-dialog-empty-generation", outcome: "empty" },
  { ...base, id: "dirty-branch-switch-dialog-rejected-action", outcome: "error" },
];

export function dirtyBranchSwitchDialogState(id: string | null | undefined) {
  return dirtyBranchSwitchDialogStates.find((state) => state.id === id) ?? base;
}

export const generatedCommitMessage = "Preserve local changes before switching branches";

export async function dirtyBranchSwitchFixtureResult(outcome: DirtySwitchFixtureOutcome): Promise<string> {
  if (outcome === "pending") return new Promise(() => {});
  if (outcome === "error") throw false;
  return outcome === "empty" ? "  " : generatedCommitMessage;
}
