import type { FileTreeDialogData, FileTreeDialogType } from "@/components/layout/sidebarFilesTree/useFileTreeDialogs";

export type FileTreeCrudDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    activeDialog: FileTreeDialogType | null;
    dialogData: FileTreeDialogData | null;
    inputValue: string;
    isSubmitting: boolean;
  };
};

const DEFAULT_FRAME = { width: 1280, height: 800, direction: "ltr", locale: "en" } as const;
const SOURCE = { path: "src" };
const FILE = { path: "src/readme.md", name: "readme.md", type: "file" } as const;
const LONG_NAME = "release-notes-for-the-next-openchamber-desktop-and-mobile-update.md";

export const fileTreeCrudDialogStates: readonly [FileTreeCrudDialogState, ...FileTreeCrudDialogState[]] = [
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-base", props: { activeDialog: "createFile", dialogData: null, inputValue: "", isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-closed", props: { activeDialog: null, dialogData: null, inputValue: "", isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-create-file", props: { activeDialog: "createFile", dialogData: SOURCE, inputValue: "readme.md", isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-create-folder", props: { activeDialog: "createFolder", dialogData: SOURCE, inputValue: "docs", isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-whitespace", props: { activeDialog: "createFolder", dialogData: null, inputValue: "   ", isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-rename", props: { activeDialog: "rename", dialogData: FILE, inputValue: FILE.name, isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-delete", props: { activeDialog: "delete", dialogData: FILE, inputValue: "", isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-submitting", props: { activeDialog: "createFile", dialogData: SOURCE, inputValue: FILE.name, isSubmitting: true } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-delete-submitting", props: { activeDialog: "delete", dialogData: FILE, inputValue: "", isSubmitting: true } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-narrow", width: 390, props: { activeDialog: "rename", dialogData: { path: `src/${LONG_NAME}`, name: LONG_NAME }, inputValue: LONG_NAME, isSubmitting: false } },
  { ...DEFAULT_FRAME, id: "file-tree-crud-dialog-rtl", direction: "rtl", locale: "ar", props: { activeDialog: "delete", dialogData: FILE, inputValue: "", isSubmitting: false } },
];

export const fileTreeCrudDialogFixtureNames = fileTreeCrudDialogStates.map(({ id }) => id);

export function fileTreeCrudDialogState(id: string | null | undefined) {
  return fileTreeCrudDialogStates.find((state) => state.id === id) ?? fileTreeCrudDialogStates[0];
}
