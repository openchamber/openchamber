import type { BranchSelectorProps } from "./git-branch-selector";

type PreviewProps = Omit<BranchSelectorProps,
  "onCheckout" | "onCreate" | "testID" | "getRecentBranches" | "rememberRecentBranch" | "getGitUnpushedBranchCounts" | "switchBlockedNotice">;

type Preview = {
  id: string;
  width: number;
  x: number;
  y: number;
  direction: "ltr" | "rtl";
  props: PreviewProps;
  recent?: string[];
  counts?: Record<string, number>;
  notice?: boolean;
  createResult?: "pending" | "reject";
};

const longBranch = "feature/restore-the-source-control-toolbar-after-switching-to-a-different-worktree";
const branches = { currentBranch: "main", localBranches: ["main", "feature/review", "release"], remoteBranches: ["origin/main", "origin/release"] };
const empty = { currentBranch: null, localBranches: [], remoteBranches: [] };

function state(
  name: string,
  x: number,
  y: number,
  values: Partial<PreviewProps> = {},
  config: Partial<Pick<Preview, "width" | "direction" | "recent" | "counts" | "notice" | "createResult">> = {},
): Preview {
  return {
    id: `git-branch-selector-${name}`, x, y, width: 288, direction: "ltr",
    props: { ...branches, branchInfo: undefined, ...values, directory: `/fixture/git-branch-selector/${name}` },
    ...config,
  };
}

export const gitBranchSelectorStates: readonly Preview[] = [
  state("base", 16, 16),
  state("disabled", 328, 16, { disabled: true }),
  state("narrow", 640, 16, { currentBranch: longBranch }, { width: 160 }),
  state("rtl", 952, 16, { currentBranch: null }, { direction: "rtl" }),
  state("open", 16, 64, { defaultOpen: true, currentBranchAhead: 2 }, {
    recent: ["feature/review", "release"], counts: { "feature/review": 1, release: 0 }, notice: true,
  }),
  state("empty", 328, 64, { ...empty, defaultOpen: true }),
  state("filtered", 640, 64, { defaultOpen: true, defaultSearch: "rel" }),
  state("no-matches", 952, 64, { ...empty, defaultOpen: true, defaultSearch: "zzz" }),
  state("create-empty", 16, 440, { ...empty, defaultOpen: true, defaultCreateBranchName: "" }),
  state("create-ready", 328, 440, { ...empty, defaultOpen: true, defaultCreateBranchName: "feature/new" }),
  state("creating", 640, 440, { ...empty, defaultOpen: true, defaultCreateBranchName: "feature/new", creating: true }, { createResult: "pending" }),
  state("create-error", 952, 440, { ...empty, defaultOpen: true, defaultCreateBranchName: "feature/new" }, { createResult: "reject" }),
  state("diverged", 16, 16, { defaultOpen: true, branchInfo: { main: { ahead: 2, behind: 3 } } }),
  state("long-menu", 16, 16, { defaultOpen: true, currentBranch: longBranch, localBranches: [longBranch], remoteBranches: [`origin/${longBranch}`] }),
  state("mobile", 16, 16, { isMobile: true, defaultOpen: true, currentBranchAhead: 2 }, {
    width: 358, notice: true, recent: ["feature/review"], counts: { "feature/review": 1 },
  }),
  state("mobile-empty", 16, 16, { ...empty, isMobile: true, defaultOpen: true }, { width: 358 }),
];

export function branchSelectorPreview(selected?: string) {
  if (selected) {
    const preview = gitBranchSelectorStates.find(({ id }) => id === `git-branch-selector-${selected}`);
    if (preview) return [{ ...preview, x: 16, y: 16 }];
  }
  return gitBranchSelectorStates.slice(0, 12);
}
