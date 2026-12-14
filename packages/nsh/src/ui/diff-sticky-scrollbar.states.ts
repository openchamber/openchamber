export type DiffColumnState = {
  id: string;
  left: number;
  clientWidth: number;
  scrollWidth: number;
};

export type DiffStickyScrollbarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  columns?: readonly DiffColumnState[];
  tall?: boolean;
  interactive?: boolean;
};

export const diffBodyHeight = 28;
export const diffViewportHeight = 48;
export const diffScrollOffset = 120;
export const diffScrollLabelKey = "diffView.actions.openFileAtFirstChangedLine";
export const diffSplitLabelKey = "diffView.layout.sideBySide";
export const diffWrapLabelKey = "diffView.actions.wrapLines";

export const diffSplitColumns: readonly DiffColumnState[] = [
  { id: "deletions", left: 0, clientWidth: 140, scrollWidth: 560 },
  { id: "additions", left: 148, clientWidth: 172, scrollWidth: 688 },
];

const unified = (clientWidth: number, scrollWidth: number): readonly DiffColumnState[] =>
  [{ id: "unified", left: 0, clientWidth, scrollWidth }];

export const diffStickyScrollbarStates: readonly DiffStickyScrollbarState[] = [
  { id: "diff-sticky-scrollbar-missing", width: 320, direction: "ltr" },
  { id: "diff-sticky-scrollbar-empty", width: 320, direction: "ltr", columns: [] },
  { id: "diff-sticky-scrollbar-fit", width: 320, direction: "ltr", columns: unified(320, 320) },
  { id: "diff-sticky-scrollbar-one-pixel", width: 320, direction: "ltr", columns: unified(320, 321) },
  { id: "diff-sticky-scrollbar-unified", width: 320, direction: "ltr", columns: unified(320, 960), interactive: true },
  { id: "diff-sticky-scrollbar-split", width: 320, direction: "ltr", columns: diffSplitColumns },
  {
    id: "diff-sticky-scrollbar-one-side",
    width: 320,
    direction: "ltr",
    columns: [{ ...diffSplitColumns[0], scrollWidth: 140 }, diffSplitColumns[1]],
  },
  { id: "diff-sticky-scrollbar-stuck", width: 320, direction: "ltr", columns: unified(320, 960), tall: true },
  { id: "diff-sticky-scrollbar-narrow", width: 144, direction: "ltr", columns: unified(144, 576) },
  { id: "diff-sticky-scrollbar-rtl", width: 320, direction: "rtl", columns: diffSplitColumns },
];
