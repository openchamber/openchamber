import type { StashDialogProps } from "./stash-dialog";

type StashDialogState = {
  id: string;
  props: Pick<StashDialogProps, "open" | "operation" | "targetBranch" | "availableWidth" | "defaultRestoreAfter" | "processing">;
  locale?: "ar";
  result?: "pending" | "fail-once";
};

const merge = { open: true, operation: "merge", targetBranch: "main" } as const;
const rebase = { open: true, operation: "rebase", targetBranch: "release/next" } as const;

export const stashDialogStates: readonly StashDialogState[] = [
  { id: "stash-dialog", props: merge },
  { id: "stash-dialog-closed", props: { ...merge, open: false } },
  { id: "stash-dialog-unchecked", props: { ...merge, defaultRestoreAfter: false } },
  { id: "stash-dialog-rebase", props: rebase },
  { id: "stash-dialog-processing", props: { ...merge, processing: true, defaultRestoreAfter: false }, result: "pending" },
  { id: "stash-dialog-pending-ready", props: merge, result: "pending" },
  { id: "stash-dialog-retry", props: rebase, result: "fail-once" },
  { id: "stash-dialog-narrow", props: { ...rebase, availableWidth: 344 } },
  {
    id: "stash-dialog-rtl",
    locale: "ar",
    props: { ...rebase, targetBranch: "feature/synchronize-configuration-across-linked-worktrees-and-repositories" },
  },
];
