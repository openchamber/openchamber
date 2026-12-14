export type ChangesTreeRowsFile = { path: string; index: string; working_dir: string };

export type ChangesTreeRowsState =
  | {
      id: string;
      kind: "file";
      width: number;
      direction: "ltr" | "rtl";
      file: ChangesTreeRowsFile;
      depth: number;
      isSelected: boolean;
      staged: boolean;
      revert: "none" | "idle" | "reverting";
      review?: boolean;
      contentWidth?: number;
    }
  | {
      id: string;
      kind: "directory";
      width: number;
      direction: "ltr" | "rtl";
      path: string;
      label: string;
      depth: number;
      fileCount: number;
      expanded: boolean;
    };

export const changesTreeRowsStates: readonly ChangesTreeRowsState[] = [
  { id: "changes-tree-rows-modified", kind: "file", width: 320, direction: "ltr", file: { path: "src/lib/model.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: false, staged: false, revert: "idle" },
  { id: "changes-tree-rows-selected", kind: "file", width: 320, direction: "ltr", file: { path: "src/lib/model.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: true, staged: false, revert: "idle" },
  { id: "changes-tree-rows-untracked", kind: "file", width: 320, direction: "ltr", file: { path: "notes/todo.md", index: "?", working_dir: "?" }, depth: 0, isSelected: false, staged: false, revert: "none" },
  { id: "changes-tree-rows-staged", kind: "file", width: 320, direction: "ltr", file: { path: "src/app.tsx", index: "A", working_dir: " " }, depth: 1, isSelected: false, staged: true, revert: "none" },
  { id: "changes-tree-rows-reverting", kind: "file", width: 320, direction: "ltr", file: { path: "src/old.ts", index: " ", working_dir: "D" }, depth: 2, isSelected: false, staged: false, revert: "reverting" },
  { id: "changes-tree-rows-reviewed", kind: "file", width: 320, direction: "ltr", file: { path: "src/lib/types.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: false, staged: false, revert: "idle", review: true },
  { id: "changes-tree-rows-review-open", kind: "file", width: 320, direction: "ltr", file: { path: "src/lib/view.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: false, staged: false, revert: "idle", review: false },
  { id: "changes-tree-rows-conflict", kind: "file", width: 320, direction: "ltr", file: { path: "src/merge.ts", index: "U", working_dir: "U" }, depth: 0, isSelected: false, staged: false, revert: "idle" },
  { id: "changes-tree-rows-long", kind: "file", width: 320, direction: "ltr", file: { path: "packages/ui/src/components/views/git/a-file-name-that-runs-much-longer-than-the-pane.tsx", index: " ", working_dir: "M" }, depth: 3, isSelected: false, staged: false, revert: "idle" },
  { id: "changes-tree-rows-directory", kind: "directory", width: 320, direction: "ltr", path: "src/lib", label: "lib", depth: 1, fileCount: 4, expanded: false },
  { id: "changes-tree-rows-directory-open", kind: "directory", width: 320, direction: "ltr", path: "src", label: "src", depth: 0, fileCount: 7, expanded: true },
  { id: "changes-tree-rows-narrow", kind: "file", width: 160, direction: "ltr", file: { path: "src/lib/model.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: false, staged: false, revert: "idle" },
  { id: "changes-tree-rows-scrolled", kind: "file", width: 200, contentWidth: 360, direction: "ltr", file: { path: "src/lib/model.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: false, staged: false, revert: "reverting" },
  { id: "changes-tree-rows-scrolled-rtl", kind: "file", width: 200, contentWidth: 360, direction: "rtl", file: { path: "src/lib/model.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: true, staged: false, revert: "reverting" },
  { id: "changes-tree-rows-rtl", kind: "file", width: 320, direction: "rtl", file: { path: "src/lib/model.ts", index: " ", working_dir: "M" }, depth: 1, isSelected: true, staged: false, revert: "idle" },
];
