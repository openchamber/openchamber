export type RowDragPreviewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  copy: {
    title?: string;
    selected?: boolean;
  } | null;
};

export const rowDragPreviewHeight = 28;
export const rowDragPreviewUntitledKey = "sessions.sidebar.session.untitled";

export const rowDragPreviewStates: readonly RowDragPreviewState[] = [
  { id: "row-drag-preview-base", width: 320, direction: "ltr", copy: {} },
  { id: "row-drag-preview-narrow", width: 128, direction: "ltr", copy: { title: "Draft notes" } },
  { id: "row-drag-preview-rtl", width: 320, direction: "rtl", copy: {} },
  {
    id: "row-drag-preview-selected",
    width: 480,
    direction: "ltr",
    copy: { title: "Vérifier les modifications avant de publier la prochaine version", selected: true },
  },
  { id: "row-drag-preview-empty-copy", width: 320, direction: "ltr", copy: null },
];
