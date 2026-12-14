import type { DiffViewToolbarProps } from "./diff-view-toolbar";

type StateProps = Pick<DiffViewToolbarProps,
  "hasFiles" | "isMobileLayout" | "diffWrapLines" | "diffWrapLinesStore" |
  "diffHideWhitespace" | "currentLayoutForAllFiles" | "showWalkthroughButton">;

type ToolbarState = {
  id: `diff-view-toolbar-${string}`;
  width: number;
  direction?: "rtl";
  fit?: "walkthrough-icon" | "icons" | "walkthrough-in-menu";
  child?: "review" | "fit-example";
  inPanelHeader?: boolean;
  reviewDisabled?: boolean;
  props?: Partial<StateProps>;
};

const defaults: StateProps = {
  hasFiles: true,
  isMobileLayout: false,
  diffWrapLines: false,
  diffWrapLinesStore: false,
  diffHideWhitespace: false,
  currentLayoutForAllFiles: "inline",
  showWalkthroughButton: false,
};

export const diffViewToolbarLocale = "fr";
export const diffViewToolbarPath = "packages/ui/src/components/views/diffView/DiffViewToolbar.tsx";
export const diffViewToolbarReviewKey = "chat.work.reviewHint.aiReview";

export const diffViewToolbarStates: readonly ToolbarState[] = [
  { id: "diff-view-toolbar-base", width: 400, child: "review", props: { diffWrapLinesStore: true } },
  { id: "diff-view-toolbar-empty", width: 400, child: "review", reviewDisabled: true, props: { hasFiles: false } },
  { id: "diff-view-toolbar-panel", width: 400, child: "review", inPanelHeader: true },
  { id: "diff-view-toolbar-selected", width: 400, props: { diffWrapLines: true, diffHideWhitespace: true, currentLayoutForAllFiles: "side-by-side" } },
  { id: "diff-view-toolbar-mobile", width: 270, props: { isMobileLayout: true, currentLayoutForAllFiles: null } },
  { id: "diff-view-toolbar-rtl", width: 408, direction: "rtl", child: "fit-example", props: { showWalkthroughButton: true } },
  { id: "diff-view-toolbar-compact-walkthrough", width: 360, child: "fit-example", fit: "walkthrough-icon", props: { showWalkthroughButton: true } },
  { id: "diff-view-toolbar-compact-all", width: 286, child: "fit-example", fit: "icons", props: { showWalkthroughButton: true } },
  { id: "diff-view-toolbar-narrow", width: 250, child: "fit-example", fit: "walkthrough-in-menu", props: { showWalkthroughButton: true } },
  { id: "diff-view-toolbar-narrow-no-walkthrough", width: 218, child: "fit-example", fit: "walkthrough-in-menu" },
];

export function diffToolbarProps(state: ToolbarState) {
  return { ...defaults, ...state.props };
}

export function diffToolbarReviewCompact(state: ToolbarState) {
  return state.fit === "icons" || state.fit === "walkthrough-in-menu";
}

export function diffToolbarRows(stateID?: string) {
  const state = diffViewToolbarStates.find(({ id }) => id === stateID);
  return state ? [[state]] : [
    diffViewToolbarStates.slice(0, 3),
    diffViewToolbarStates.slice(3, 6),
    diffViewToolbarStates.slice(6, 9),
    diffViewToolbarStates.slice(9),
  ];
}
