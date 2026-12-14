import type { BranchIntegrationRemoteBranch } from "@/components/views/git/branchIntegration";

import type { BranchIntegrationSectionProps, OperationLogEntry } from "./branch-integration-section";

type Props = Omit<BranchIntegrationSectionProps, "onMerge" | "onRebase" | "onOperationComplete" | "testID">;
type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Props;
  locale?: "ar";
};

export const branchIntegrationRemote: BranchIntegrationRemoteBranch = {
  kind: "remote",
  branch: "release/next",
  destinationRef: "refs/remotes/team/upstream/release/next",
  label: "team/upstream/release/next",
  remote: "team/upstream",
  sourceRef: "refs/heads/release/next",
};

const longBranch = "feature/internationalization-and-branch-integration-for-the-next-maintenance-release";
const branches = {
  currentBranch: "main",
  localBranches: ["main", "release", "docs"],
  remoteBranches: [branchIntegrationRemote],
};

const done: OperationLogEntry = { message: "Fetched team/upstream/release/next", status: "done", timestamp: 1 };
const running: OperationLogEntry = { message: "Applying commits to main", status: "running", timestamp: 2 };
const pending: OperationLogEntry = { message: "Update the working tree", status: "pending", timestamp: 3 };
const error: OperationLogEntry = { message: "Merge conflict in src/components/branchPicker.tsx", status: "error", timestamp: 4 };

function state(
  name: string,
  props: Partial<Props> = {},
  width = 400,
  direction: State["direction"] = "ltr",
): State {
  return { id: `branch-integration-section-${name}`, width, direction, props: { ...branches, ...props } };
}

export const branchIntegrationSectionColumns = [
  [
    state("base"),
    state("disabled", { disabled: true }),
    state("busy-trigger", { isOperating: true }),
    state("bare", { mode: "bare" }),
    state("working", { mode: "bare", isOperating: true, operationLogs: [done, running, pending] }),
    state("done", { mode: "bare", isOperating: true, operationLogs: [done] }),
  ],
  [
    state("inline", { mode: "inline", defaultTargetBranch: "release" }),
    state("remote-default", {
      mode: "bare",
      localBranches: [...branches.localBranches, branchIntegrationRemote.label],
      defaultTargetBranch: branchIntegrationRemote.label,
      disabled: true,
    }),
    state("error", { mode: "bare", isOperating: true, operationLogs: [done, error] }),
    state("no-logs", { mode: "bare", isOperating: true }),
  ],
  [
    state("narrow", {
      mode: "inline",
      currentBranch: null,
      localBranches: [longBranch],
      defaultTargetBranch: longBranch,
    }, 232),
    state("rtl", { mode: "bare", localBranches: ["main", "إصدار"], defaultTargetBranch: "إصدار" }, 320, "rtl"),
  ],
] as const;

export const branchIntegrationSectionStates = branchIntegrationSectionColumns.flat();

export const branchIntegrationSectionOverlays: State[] = [
  state("dialog", { defaultDialogOpen: true, defaultTargetBranch: "release" }),
  state("dialog-empty-target", { defaultDialogOpen: true }),
  state("dialog-merging", { defaultDialogOpen: true, isOperating: true, operationLogs: [running, pending] }),
  state("dialog-rebasing", { defaultDialogOpen: true, defaultOperation: "rebase", isOperating: true, operationLogs: [done, running] }),
  state("dialog-done", { defaultDialogOpen: true, isOperating: true, operationLogs: [done] }),
  state("dialog-error", { defaultDialogOpen: true, isOperating: true, operationLogs: [done, error] }),
  state("picker", { mode: "bare", defaultBranchDropdownOpen: true }),
  state("picker-remote", { mode: "bare", defaultBranchDropdownOpen: true, defaultBranchSearch: "upstream" }),
  state("picker-local", { mode: "bare", defaultBranchDropdownOpen: true, defaultBranchSearch: "docs" }),
  state("picker-empty", { mode: "bare", defaultBranchDropdownOpen: true, localBranches: ["main"], remoteBranches: [] }),
  state("tooltip", { tooltipOpen: true }),
  {
    ...state("translated", { mode: "inline", defaultOperation: "rebase", localBranches: [longBranch], defaultTargetBranch: longBranch }, 340, "rtl"),
    locale: "ar",
  },
  state("overflow-log", {
    mode: "bare",
    isOperating: true,
    operationLogs: [
      ...Array.from({ length: 14 }, (_, index): OperationLogEntry => ({
        message: `Applied commit ${index + 1} to main`,
        status: "done",
        timestamp: index,
      })),
      running,
    ],
  }),
];
