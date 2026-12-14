type MessageKey = "directoryExplorerDialog.browse.loadFailed";

export type FileTreeErrorRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  depth: number;
  directory: string;
  message: string;
  viewportWidth?: number;
};

export const fileTreeErrorRowLocale = "ar";
export const fileTreeErrorRowMessageKey: MessageKey = "directoryExplorerDialog.browse.loadFailed";

const longMessage = "Permission denied while reading the generated assets directory. Check its permissions and try again.";

export const fileTreeErrorRowStates: readonly FileTreeErrorRowState[] = [
  { id: "file-tree-error-row-base", width: 320, direction: "ltr", depth: 2, directory: "/workspace/src", message: "Permission denied" },
  { id: "file-tree-error-row-root", width: 320, direction: "ltr", depth: 0, directory: "/workspace", message: "Folder not found" },
  { id: "file-tree-error-row-empty", width: 320, direction: "ltr", depth: 1, directory: "/workspace/empty", message: "" },
  { id: "file-tree-error-row-long", width: 320, direction: "ltr", depth: 3, directory: "/workspace/src/components/assets/generated", message: longMessage },
  { id: "file-tree-error-row-narrow", width: 160, direction: "ltr", depth: 2, directory: "/workspace/assets", message: longMessage },
  { id: "file-tree-error-row-rtl", width: 320, direction: "rtl", depth: 2, directory: "/workspace/rtl", message: fileTreeErrorRowMessageKey },
  { id: "file-tree-error-row-wide-parent", width: 320, viewportWidth: 320, direction: "ltr", depth: 1, directory: "/workspace/wide-tree", message: "Folder not found" },
];
