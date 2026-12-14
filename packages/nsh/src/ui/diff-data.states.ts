import type { formatDiffTotals } from "./diff-data";

type DiffDataState = {
  id: string;
  width: number;
  direction?: "rtl";
  caption?: "diffView.section.files";
  args: Parameters<typeof formatDiffTotals>;
  text: string | null;
};

export const diffDataStates: readonly DiffDataState[] = [
  { id: "diff-data-both", width: 320, args: [12, 3], text: "+12 −3" },
  { id: "diff-data-added-only", width: 320, args: [42], text: "+42" },
  { id: "diff-data-removed-only", width: 320, args: [0, 9], text: "−9" },
  { id: "diff-data-absent", width: 320, args: [], text: null },
  { id: "diff-data-zero", width: 320, args: [0, 0], text: null },
  { id: "diff-data-hidden-by-count", width: 320, args: [-1, -2], text: null },
  { id: "diff-data-custom-class", width: 320, args: [27, 16, { shrink: false, className: "ps-2 pt-1" }], text: "+27 −16" },
  { id: "diff-data-narrow", width: 160, args: [123456789, 987654321, { shrink: true }], text: "+123456789 −987654321" },
  { id: "diff-data-rtl", width: 320, direction: "rtl", caption: "diffView.section.files", args: [240000, 21000], text: "+240000 −21000" },
];
