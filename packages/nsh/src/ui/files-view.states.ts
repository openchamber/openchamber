import type { FileNode } from "@/components/views/files/view/fileViewTypes";

export const FILES_UNIT = "files-view";
export const ROOT = "/workspace/native-files-fixture";
export const FILE: FileNode = { path: `${ROOT}/README.txt`, name: "README.txt", type: "file", extension: "txt" };
export const ARCHIVE: FileNode = { path: `${ROOT}/notes.zip`, name: "notes.zip", type: "file", extension: "zip" };
export const TEXT = "The file view keeps its editor and toolbar together.\nSecond line to edit.";
export const READ_ERROR = "The fixture file could not be read.";

export type FilesState = {
  id: string;
  mobile?: boolean;
  reopen?: boolean;
  selected?: boolean;
  visible?: boolean;
  loading?: boolean;
  error?: boolean;
  treeError?: boolean;
  width?: number;
  locale?: "ar" | "uk";
};

export const filesViewStates: readonly FilesState[] = [
  { id: FILES_UNIT },
  { id: `${FILES_UNIT}-selected`, selected: true },
  { id: `${FILES_UNIT}-loading`, selected: true, loading: true },
  { id: `${FILES_UNIT}-error`, selected: true, error: true },
  { id: `${FILES_UNIT}-hidden`, selected: true, visible: false },
  { id: `${FILES_UNIT}-mobile-tree`, mobile: true, width: 390 },
  { id: `${FILES_UNIT}-mobile-file`, mobile: true, reopen: true, width: 390 },
  { id: `${FILES_UNIT}-mobile-tree-error`, mobile: true, treeError: true, width: 390 },
  { id: `${FILES_UNIT}-narrow`, selected: true, width: 280 },
  { id: `${FILES_UNIT}-rtl`, selected: true, locale: "ar" },
  { id: `${FILES_UNIT}-uk`, locale: "uk" },
];

export function filesState(id: string | null | undefined): FilesState {
  return filesViewStates.find((state) => state.id === id) ?? filesViewStates[0];
}
