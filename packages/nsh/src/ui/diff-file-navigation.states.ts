import type { FileEntry } from "@/components/views/diffView/types";

import type { DiffNavigationRow } from "./diff-file-navigation";

const file = (path: string, working_dir: string, insertions = 0, deletions = 0): FileEntry => ({
  path, index: " ", working_dir, insertions, deletions, isNew: working_dir === "?",
});

export const diffFiles = [
  file("src/a.ts", "M", 1),
  file("src/b.ts", "M", 2, 1),
  file("src/deep/assets/a-very-long-file-that-must-truncate-in-the-sidebar.ts", "?", 0),
  file("src/deep/assets/קובץ בדיקה.ts", "D", 0, 5),
  file("README.md", "M", 0, 0),
];

export const diffFileA = "src/a.ts";
export const diffFileB = "src/b.ts";

function fixtureFileRow(entry: FileEntry, depth: number): DiffNavigationRow {
  return { kind: "file", file: entry, key: `file:${entry.path}`, name: entry.path.split("/").pop() ?? entry.path, depth };
}

export const diffTreeRows: readonly DiffNavigationRow[] = [
  { kind: "directory", key: "dir:src", path: "src", label: "src", depth: 0, fileCount: 4, expanded: true },
  { kind: "directory", key: "dir:src/deep/assets", path: "src/deep/assets", label: "deep/assets", depth: 1, fileCount: 2, expanded: true },
  ...diffFiles.slice(2, 4).map((entry) => fixtureFileRow(entry, 2)),
  ...diffFiles.slice(0, 2).map((entry) => fixtureFileRow(entry, 1)),
  ...diffFiles.slice(4).map((entry) => fixtureFileRow(entry, 0)),
];

export type NavigationFixtureState = {
  id: string;
  width: number;
  kind: "tree" | "list";
  empty?: boolean;
  selected?: string;
  rtl?: boolean;
};

export const diffFileNavigationStates: readonly NavigationFixtureState[] = [
  { id: "diff-nav-list", width: 350, kind: "list", selected: diffFileA },
  { id: "diff-nav-list-empty", width: 275, kind: "list", empty: true },
  { id: "diff-nav-list-rtl", width: 225, kind: "list", rtl: true, selected: diffFileB },
  { id: "diff-nav-tree", width: 350, kind: "tree" },
  { id: "diff-nav-tree-empty", width: 275, kind: "tree", empty: true },
  { id: "diff-nav-tree-rtl", width: 225, kind: "tree", rtl: true, selected: diffFileB },
];
