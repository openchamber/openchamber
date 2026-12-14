import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";

export type UseWorkingHeaderControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  workingCount: number;
  stagedCount: number;
  turnCount: number | null;
  showBranchOption: boolean;
  changeRequestTerm: ChangeRequestTerm;
  unreviewedOnly: boolean | undefined;
  showAllRepositories?: boolean;
  diffWrapLines: boolean;
  diffHideWhitespace: boolean;
  layoutForAllFiles: "inline" | "side-by-side";
  showExpandCollapseAll: boolean;
  anyExpanded: boolean;
};

const BASE: Omit<UseWorkingHeaderControlsState, "id"> = {
  width: 520,
  direction: "ltr",
  workingCount: 4,
  stagedCount: 1,
  turnCount: 2,
  showBranchOption: true,
  changeRequestTerm: "pullRequest",
  unreviewedOnly: false,
  diffWrapLines: true,
  diffHideWhitespace: false,
  layoutForAllFiles: "inline",
  showExpandCollapseAll: true,
  anyExpanded: true,
};

export const useWorkingHeaderControlsStates: readonly UseWorkingHeaderControlsState[] = [
  { ...BASE, id: "use-working-header-controls-base" },
  { ...BASE, id: "use-working-header-controls-no-turn", turnCount: null, showBranchOption: false, changeRequestTerm: "mergeRequest" },
  { ...BASE, id: "use-working-header-controls-many", workingCount: 1284, stagedCount: 0, turnCount: 37, unreviewedOnly: true, showAllRepositories: true, diffWrapLines: false, diffHideWhitespace: true, layoutForAllFiles: "side-by-side", anyExpanded: false },
  { ...BASE, id: "use-working-header-controls-plain", unreviewedOnly: undefined, showExpandCollapseAll: false },
  { ...BASE, id: "use-working-header-controls-narrow", width: 240 },
  { ...BASE, id: "use-working-header-controls-rtl", direction: "rtl" },
];
