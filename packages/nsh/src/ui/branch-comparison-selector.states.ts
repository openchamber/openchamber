import type { BranchComparisonSelectorProps } from "./branch-comparison-selector";

type SelectorState = {
  id: string;
  width: number;
  direction?: "rtl";
  offerAutomatic?: boolean;
  props: Omit<BranchComparisonSelectorProps, "onSelect" | "onSelectAutomatic" | "testID">;
};

const longBranch = "feature/واجهة-المراجعة-وتحسين-عرض-الفروقات-في-الملفات";
const branches = ["feature", "main", "parent", "remotes/origin/main", longBranch];
const current = { branches, currentBranch: "feature", base: null };
export const branchComparisonSelectorStates: readonly (readonly SelectorState[])[] = [
  [
    { id: "branch-comparison-selector-base", width: 140, props: current },
    { id: "branch-comparison-selector-disabled", width: 140, props: { ...current, currentBranch: null } },
    { id: "branch-comparison-selector-selected", width: 150, props: { ...current, base: "refs/heads/main" } },
    { id: "branch-comparison-selector-narrow", width: 112, direction: "rtl", props: { ...current, base: `refs/heads/${longBranch}` } },
    { id: "branch-comparison-selector-rtl", width: 150, direction: "rtl", props: current },
  ],
  [
    {
      id: "branch-comparison-selector-open",
      width: 304,
      offerAutomatic: true,
      props: { ...current, defaultOpen: true, base: `refs/heads/${longBranch}`, defaultBranches: { origin: "main" }, primaryRemote: "origin" },
    },
    {
      id: "branch-comparison-selector-automatic",
      width: 304,
      direction: "rtl",
      offerAutomatic: true,
      props: { ...current, defaultOpen: true, automatic: true, base: "refs/remotes/origin/main" },
    },
    {
      id: "branch-comparison-selector-empty",
      width: 304,
      props: { ...current, defaultOpen: true, branches: ["feature"], mobile: true, tabletLayout: { enabled: true } },
    },
  ],
  [
    { id: "branch-comparison-selector-phone", width: 180, props: { ...current, mobile: true, tabletLayout: { enabled: false }, defaultOpen: true, base: "origin/main" } },
  ],
];

export const branchComparisonBehavior = {
  branches: ["feature", "main", "parent", "main", "remotes/origin/main"],
  currentBranch: "feature",
  base: null,
};

export const branchComparisonOrdering = {
  ...branchComparisonBehavior,
  branches: ["feature", "remotes/origin/main", "alpha", "remotes/upstream/main", "alpha"],
  defaultBranches: { origin: "main", upstream: "main", missing: "main" },
  base: "refs/heads/alpha",
};
