export type ReviewScopeDrillPaneState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  isWide: boolean;
  drilled: boolean;
  header: boolean;
  emptyOrError: boolean;
};

export const reviewScopeDrillPaneStates: readonly ReviewScopeDrillPaneState[] = [
  { id: "review-scope-drill-pane-wide-list", width: 720, height: 200, direction: "ltr", isWide: true, drilled: false, header: false, emptyOrError: false },
  { id: "review-scope-drill-pane-wide-drilled", width: 720, height: 200, direction: "ltr", isWide: true, drilled: true, header: true, emptyOrError: false },
  { id: "review-scope-drill-pane-wide-error", width: 720, height: 200, direction: "ltr", isWide: true, drilled: true, header: true, emptyOrError: true },
  { id: "review-scope-drill-pane-narrow-list", width: 320, height: 200, direction: "ltr", isWide: false, drilled: false, header: false, emptyOrError: false },
  { id: "review-scope-drill-pane-narrow-drilled", width: 320, height: 200, direction: "ltr", isWide: false, drilled: true, header: true, emptyOrError: false },
  { id: "review-scope-drill-pane-narrow-error", width: 320, height: 200, direction: "ltr", isWide: false, drilled: true, header: true, emptyOrError: true },
  { id: "review-scope-drill-pane-wide-header-not-drilled", width: 720, height: 200, direction: "ltr", isWide: true, drilled: false, header: true, emptyOrError: false },
  { id: "review-scope-drill-pane-wide-error-not-drilled", width: 720, height: 200, direction: "ltr", isWide: true, drilled: false, header: true, emptyOrError: true },
  { id: "review-scope-drill-pane-wide-drilled-no-header", width: 720, height: 200, direction: "ltr", isWide: true, drilled: true, header: false, emptyOrError: false },
  { id: "review-scope-drill-pane-narrow-drilled-no-header", width: 320, height: 200, direction: "ltr", isWide: false, drilled: true, header: false, emptyOrError: false },
  { id: "review-scope-drill-pane-rtl", width: 720, height: 200, direction: "rtl", isWide: true, drilled: true, header: true, emptyOrError: false },
];

export const REVIEW_SCOPE_TEXT = {
  list: "Scopes list",
  header: "Uncommitted changes",
  error: "Couldn't load the diff",
  prompt: "Choose a scope",
  tree: "File tree",
  file: "Selected file",
  accordion: "Files accordion",
};
