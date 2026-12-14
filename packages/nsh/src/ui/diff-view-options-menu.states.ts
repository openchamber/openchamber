export type DiffViewOptionsMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  unreviewedOnly?: boolean;
  showAllRepositories?: boolean;
  diffWrapLines: boolean;
  diffHideWhitespace: boolean;
  currentLayoutForAllFiles: "inline" | "side-by-side" | null;
  showExpandCollapseAll?: boolean;
  omitExpandCallback?: boolean;
  anyExpanded?: boolean;
  showWalkthrough?: boolean;
  foldedReview?: { reviewSubmitting: boolean; unfolded?: boolean };
};

export const DIFF_REVIEW_STEP = "data-review-folded";

export const diffViewOptionsMenuStates: readonly DiffViewOptionsMenuState[] = [
  { id: "options-basic", width: 320, direction: "ltr", diffWrapLines: false, diffHideWhitespace: false, currentLayoutForAllFiles: "inline" },
  {
    id: "options-all",
    width: 320,
    direction: "ltr",
    unreviewedOnly: true,
    showAllRepositories: false,
    diffWrapLines: true,
    diffHideWhitespace: true,
    currentLayoutForAllFiles: "side-by-side",
    showExpandCollapseAll: true,
    anyExpanded: true,
    showWalkthrough: true,
  },
  {
    id: "options-folded",
    width: 320,
    direction: "ltr",
    diffWrapLines: false,
    diffHideWhitespace: true,
    currentLayoutForAllFiles: null,
    showExpandCollapseAll: true,
    anyExpanded: false,
    foldedReview: { reviewSubmitting: false },
  },
  {
    id: "options-submitting",
    width: 320,
    direction: "ltr",
    diffWrapLines: false,
    diffHideWhitespace: false,
    currentLayoutForAllFiles: "inline",
    foldedReview: { reviewSubmitting: true },
  },
  { id: "options-rtl", width: 320, direction: "rtl", unreviewedOnly: false, diffWrapLines: true, diffHideWhitespace: false, currentLayoutForAllFiles: "inline" },
  {
    id: "options-review-unfolded", width: 240, direction: "ltr", diffWrapLines: false, diffHideWhitespace: false,
    currentLayoutForAllFiles: null, showExpandCollapseAll: true, omitExpandCallback: true,
    foldedReview: { reviewSubmitting: false, unfolded: true },
  },
  {
    id: "options-walkthrough-override", width: 240, direction: "ltr", diffWrapLines: false, diffHideWhitespace: false,
    currentLayoutForAllFiles: null, showWalkthrough: true, foldedReview: { reviewSubmitting: false },
  },
];

export const diffViewOptionsItems = (state: DiffViewOptionsMenuState): string[] => {
  const items: string[] = [];
  const folded = state.foldedReview && !state.foldedReview.unfolded;
  if (folded) items.push("review");
  if (folded || state.showWalkthrough) items.push("walkthrough");
  if (state.unreviewedOnly !== undefined) items.push("unreviewed");
  if (state.showAllRepositories !== undefined) items.push("all-repositories");
  items.push("wrap", "whitespace");
  if (state.currentLayoutForAllFiles) items.push("side-by-side");
  if (state.showExpandCollapseAll && !state.omitExpandCallback) items.push("expand");
  return items;
};
