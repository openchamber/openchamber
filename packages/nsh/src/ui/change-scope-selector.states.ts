import type { ChangeScopeSelectorProps } from "./change-scope-selector";

type SelectorProps = Omit<ChangeScopeSelectorProps, "defaultOpen" | "hideTriggerCount" | "onScopeChange" | "testID">;

const defaults: SelectorProps = {
  scope: "working",
  workingCount: 4,
  stagedCount: 1,
  turnCount: 5,
  branchCount: 6,
  commitCount: 7,
  prCount: 3,
  showCommitOption: true,
  showBranchOption: true,
  changeRequestTerm: "pullRequest",
};

function state(
  name: string,
  props: Partial<SelectorProps>,
  frame: {
    width?: number;
    direction?: "ltr" | "rtl";
    open?: boolean;
    translated?: boolean;
    compact?: boolean;
    readOnly?: boolean;
  } = {},
) {
  return {
    id: `change-scope-selector-${name}`,
    width: frame.width ?? 320,
    direction: frame.direction ?? "ltr",
    open: frame.open ?? false,
    translated: frame.translated ?? false,
    compact: frame.compact ?? false,
    readOnly: frame.readOnly ?? false,
    props: { ...defaults, ...props },
  };
}

export const changeScopeSelectorStates = [
  state("base", {}),
  state("historical", { scope: "turn", historicalTurn: { count: 2 } }),
  state("historical-pending", { scope: "turn", historicalTurn: { count: null } }),
  state("working-empty", { workingCount: 0 }),
  state("staged", { scope: "staged", stagedCount: 0 }),
  state("last-turn", { scope: "turn", turnCount: 0 }),
  state("last-turn-pending", { scope: "turn", turnCount: null }),
  state("branch", { scope: "branch" }),
  state("branch-pending", { scope: "branch", branchCount: null }),
  state("commit", { scope: "commit" }),
  state("commit-pending", { scope: "commit", commitCount: null }),
  state("pr", { scope: "pr" }),
  state("pr-pending", { scope: "pr", prCount: null, showBranchOption: false }),
  state("merge-request", { scope: "pr", changeRequestTerm: "mergeRequest" }),
  state("change", { scope: "pr", changeRequestTerm: "change" }),
  state("minimal", { showBranchOption: false, showCommitOption: false, hideStagedOption: true }),
  state("branch-only", { scope: "branch", showCommitOption: false }),
  state("hidden-selection", { scope: "staged", hideStagedOption: true }),
  state("no-handler", {}, { readOnly: true }),
  state("compact", { scope: "staged" }, { compact: true }),
  state("narrow", { scope: "pr", changeRequestTerm: "mergeRequest", prCount: 123456789 }, { width: 110 }),
  state("rtl", { scope: "pr", changeRequestTerm: "mergeRequest", prCount: 123456789 }, { direction: "rtl", width: 160, translated: true }),
  state("open", {}, { open: true }),
  state("open-pending", {
    scope: "turn",
    historicalTurn: { count: null },
    turnCount: null,
    branchCount: null,
    commitCount: null,
    prCount: null,
  }, { open: true }),
];

export function changeScopeFixtureStates(id: string | undefined) {
  const selected = changeScopeSelectorStates.find((entry) => entry.id === id);
  return selected ? [selected] : changeScopeSelectorStates.filter((entry) => !entry.open);
}
