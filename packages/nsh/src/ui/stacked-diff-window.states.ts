import type { FileEntry } from "@/components/views/diffView/types";

export type StackedDiffWindowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  windowed: boolean;
  files: FileEntry[];
  expanded: readonly string[];
  pinned: readonly string[];
  near?: readonly string[];
};

const file = (path: string, insertions = 3, deletions = 1): FileEntry => ({
  path,
  index: "M",
  working_dir: " ",
  insertions,
  deletions,
  isNew: false,
});

const DIFF_VIEW = file("packages/ui/src/components/views/DiffView.tsx", 12, 4);
const UTILS = file("packages/ui/src/lib/utils.ts");
const FILES = [DIFF_VIEW, UTILS, file("README.md", 1, 0)];

const LONG = file("packages/ui/src/components/views/diffView/a-very-long-directory-name/with-nested-folders/StackedDiffWindow.tsx", 40, 2);
const RTL = file("مستندات/راهنما.md", 2, 2);

export const stackedDiffWindowStates: readonly StackedDiffWindowState[] = [
  { id: "stacked-diff-live", width: 320, direction: "ltr", windowed: false, files: FILES, expanded: [], pinned: [] },
  { id: "stacked-diff-windowed", width: 320, direction: "ltr", windowed: true, files: FILES, expanded: [], pinned: [] },
  {
    id: "stacked-diff-near",
    width: 320,
    direction: "ltr",
    windowed: true,
    files: FILES,
    expanded: [],
    pinned: [],
    near: FILES.map(({ path }) => path),
  },
  { id: "stacked-diff-expanded-pinned", width: 320, direction: "ltr", windowed: true, files: FILES, expanded: [DIFF_VIEW.path], pinned: [UTILS.path] },
  { id: "stacked-diff-narrow", width: 160, direction: "ltr", windowed: true, files: [LONG, ...FILES], expanded: [], pinned: [] },
  { id: "stacked-diff-rtl", width: 320, direction: "rtl", windowed: true, files: [RTL, ...FILES], expanded: [], pinned: [] },
  { id: "stacked-diff-empty", width: 320, direction: "ltr", windowed: true, files: [], expanded: [], pinned: [] },
];
