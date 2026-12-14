import type { FileEntry } from "@/components/views/diffView/types";

type RowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  file: FileEntry;
  initiallyNear: boolean;
  staged: boolean;
  expanded?: boolean;
  busy?: boolean;
};

const file = (path: string, staged = false): FileEntry => ({
  path, index: staged ? "M" : " ", working_dir: staged ? " " : "M", insertions: 4, deletions: 2, isNew: false,
});

export const NEARBY_ROW = "working-far";

export const rowStates: readonly RowState[] = [
  { id: "working-far", width: 360, direction: "ltr", file: file("src/cold.ts"), initiallyNear: false, staged: false },
  { id: "working-near", width: 420, direction: "ltr", file: file("src/working.ts"), initiallyNear: true, staged: false },
  { id: "working-staged", width: 420, direction: "ltr", file: file("src/staged.ts", true), initiallyNear: true, staged: true },
  { id: "working-busy", width: 420, direction: "ltr", file: file("src/busy.ts"), initiallyNear: true, staged: false, busy: true },
  { id: "working-expanded", width: 420, direction: "ltr", file: file("src/expanded.ts"), initiallyNear: false, staged: false, expanded: true },
  { id: "working-rtl", width: 185, direction: "rtl", file: file("مجلد/ملفات-الإعدادات-التي-تحتاج-إلى-مراجعة.ts"), initiallyNear: false, staged: false },
];
