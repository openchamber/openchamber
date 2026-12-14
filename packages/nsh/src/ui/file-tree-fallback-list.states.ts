import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import type { FileContentSearchState } from "@/components/views/files/useFileContentSearch";

export type FileTreeFallbackListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    root: string;
    selectedPath: string | null;
    contentSearchActive: boolean;
    contentSearch: FileContentSearchState;
    searching: boolean;
    isSearchActive: boolean;
    searchResults: FileNode[];
    rootLoadError: string | null;
    hasTree: boolean;
  };
};

const ROOT = "/home/dev/openchamber";
const node = (relativePath: string): FileNode => {
  const name = relativePath.split("/").at(-1) ?? relativePath;
  return { name, path: `${ROOT}/${relativePath}`, type: "file", extension: name.split(".").at(-1), relativePath };
};

const RESULTS = [
  node("packages/ui/src/components/layout/sidebarFilesTree/FileTreeFallbackList.tsx"),
  node("packages/nsh/src/ui/file-tree-fallback-list.tsx"),
  node("README.md"),
];

const IDLE: FileContentSearchState = { status: "idle" };

const base: FileTreeFallbackListState["props"] = {
  root: ROOT,
  selectedPath: null,
  contentSearchActive: false,
  contentSearch: IDLE,
  searching: false,
  isSearchActive: false,
  searchResults: [],
  rootLoadError: null,
  hasTree: false,
};

export const fileTreeFallbackListStates: readonly FileTreeFallbackListState[] = [
  { id: "file-tree-fallback-list-loading", width: 280, direction: "ltr", props: base },
  { id: "file-tree-fallback-list-tree", width: 280, direction: "ltr", props: { ...base, hasTree: true } },
  { id: "file-tree-fallback-list-searching", width: 280, direction: "ltr", props: { ...base, isSearchActive: true, searching: true } },
  { id: "file-tree-fallback-list-empty", width: 280, direction: "ltr", props: { ...base, isSearchActive: true } },
  { id: "file-tree-fallback-list-results", width: 280, direction: "ltr", props: { ...base, isSearchActive: true, searchResults: RESULTS, selectedPath: RESULTS[1].path } },
  { id: "file-tree-fallback-list-error", width: 280, direction: "ltr", props: { ...base, rootLoadError: "Couldn't list /home/dev/openchamber: permission denied." } },
  { id: "file-tree-fallback-list-content-searching", width: 280, direction: "ltr", props: { ...base, contentSearchActive: true, contentSearch: { status: "searching" } } },
  { id: "file-tree-fallback-list-content-failed", width: 280, direction: "ltr", props: { ...base, contentSearchActive: true, contentSearch: { status: "failed", message: "ripgrep exited with code 2" } } },
  { id: "file-tree-fallback-list-narrow", width: 140, direction: "ltr", props: { ...base, isSearchActive: true, searchResults: RESULTS } },
  { id: "file-tree-fallback-list-rtl", width: 280, direction: "rtl", props: { ...base, isSearchActive: true, searchResults: RESULTS } },
];
