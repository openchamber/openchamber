export const COLUMN_WIDTH = 240;
export const FRAME_HEIGHT = 48;
export const FILE_NAME = "README.md";

type ColumnState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { visible: boolean; fill?: boolean; stretch?: boolean; side: "left" | "right" };
  child?: "file" | "long" | "loading" | "rtl";
};

export const editorTreeColumnStates: readonly ColumnState[] = [
  { id: "editor-tree-column-right", width: 400, direction: "ltr", props: { visible: true, side: "right" }, child: "file" },
  { id: "editor-tree-column-left", width: 400, direction: "ltr", props: { visible: true, side: "left" } },
  { id: "editor-tree-column-hidden", width: 400, direction: "ltr", props: { visible: false, side: "right" }, child: "file" },
  { id: "editor-tree-column-fill-start", width: 400, direction: "ltr", props: { visible: true, fill: true, side: "left" } },
  { id: "editor-tree-column-fill-end", width: 400, direction: "ltr", props: { visible: true, fill: true, side: "right" } },
  { id: "editor-tree-column-stretch", width: 400, direction: "ltr", props: { visible: true, fill: true, stretch: true, side: "right" }, child: "long" },
  { id: "editor-tree-column-stretch-split", width: 400, direction: "ltr", props: { visible: true, stretch: true, side: "left" } },
  { id: "editor-tree-column-hidden-fill", width: 400, direction: "ltr", props: { visible: false, fill: true, stretch: true, side: "right" } },
  { id: "editor-tree-column-narrow", width: 160, direction: "ltr", props: { visible: true, fill: true, side: "right" }, child: "loading" },
  { id: "editor-tree-column-rtl", width: 400, direction: "rtl", props: { visible: true, side: "right" }, child: "rtl" },
];

export const RTL_FILE_NAME = "ملف.md";
