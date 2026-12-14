import type { FileTreeMoveDialogProps } from "./file-tree-move-dialog";

export type FileTreeMoveDialogState = {
  id: string;
  viewport: { width: number; height: number };
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  confirmFileTreeMove: boolean;
  props: Pick<FileTreeMoveDialogProps, "root" | "pendingMove">;
};

const root = "/workspace/project";
const base: FileTreeMoveDialogState = {
  id: "file-tree-move-dialog",
  viewport: { width: 1280, height: 800 },
  direction: "ltr",
  locale: "en",
  confirmFileTreeMove: true,
  props: {
    root,
    pendingMove: { source: { path: `${root}/src/report.md`, type: "file" }, targetDirectory: `${root}/docs/archive` },
  },
};

export const fileTreeMoveDialogStates: readonly FileTreeMoveDialogState[] = [
  base,
  {
    ...base,
    id: "file-tree-move-dialog-checked",
    confirmFileTreeMove: false,
    props: {
      root,
      pendingMove: { source: { path: `${root}/docs/archive`, type: "directory" }, targetDirectory: root },
    },
  },
  {
    ...base,
    id: "file-tree-move-dialog-closed",
    props: { root, pendingMove: null },
  },
  {
    ...base,
    id: "file-tree-move-dialog-narrow",
    viewport: { width: 320, height: 480 },
  },
  {
    ...base,
    id: "file-tree-move-dialog-overflow",
    viewport: { width: 320, height: 280 },
    props: {
      root,
      pendingMove: {
        source: { path: `${root}/src/quarterly implementation report.md`, type: "file" },
        targetDirectory: `${root}/${Array.from({ length: 20 }, () => "previous internal release notes").join("/")}`,
      },
    },
  },
  {
    ...base,
    id: "file-tree-move-dialog-rtl",
    direction: "rtl",
    locale: "ar",
    props: {
      root,
      pendingMove: {
        source: { path: `${root}/src/quarterly implementation report.md`, type: "file" },
        targetDirectory: `${root}/documentation/previous release notes`,
      },
    },
  },
];

export function fileTreeMoveDialogState(id: string | undefined) {
  return fileTreeMoveDialogStates.find((state) => state.id === id) ?? base;
}
