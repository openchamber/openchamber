import type { FileNode } from "@/components/views/files/view/fileViewTypes";

export type FileTreePanelState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  enabled: boolean;
  root: string | null;
  loaded: boolean;
  emptyTree?: boolean;
  error?: string;
  query: string;
  debouncedQuery?: string;
  searching?: boolean;
  results?: FileNode[];
  selected?: FileNode;
  canUpload?: boolean;
  uploading?: boolean;
  showGitignored?: boolean;
};

export const fileTreePanelRoot = "/workspace";
export const fileTreePanelCurrentDirectory = "/workspace/client";
export const fileTreePanelResults: FileNode[] = [
  { name: "main.ts", path: "/workspace/src/main.ts", type: "file", extension: "ts", relativePath: "src/main.ts" },
  { name: "说明.md", path: "/workspace/notes/说明.md", type: "file", extension: "md" },
];

function state(name: string, overrides: Partial<FileTreePanelState> = {}): FileTreePanelState {
  return {
    id: `render-file-tree-panel-${name}`, width: 340, height: 123, direction: "ltr", enabled: true,
    root: fileTreePanelRoot, loaded: true, query: "", ...overrides,
  };
}

export const fileTreePanelStates = [
  state("tree", { canUpload: true }),
  state("tree-empty", { emptyTree: true }),
  state("disabled", { enabled: false }),
  state("loading", { loaded: false }),
  state("error", { error: "Cannot read /workspace" }),
  state("upload-busy", { canUpload: true, uploading: true }),
  state("upload-no-root", { canUpload: true, root: null, loaded: false }),
  state("searching", { query: "main", searching: true, results: fileTreePanelResults }),
  state("no-results", { query: "missing", error: "Cannot read /workspace" }),
  state("results", { query: "src", results: fileTreePanelResults, selected: fileTreePanelResults[0] }),
  state("results-stale", { results: fileTreePanelResults, error: "Cannot read /workspace" }),
  state("debouncing", { query: "src", debouncedQuery: "" }),
  state("whitespace", { query: "  " }),
  state("narrow", { width: 220, query: "长文件名", results: [{
    name: "README.md", path: "/workspace/docs/非常に長いパスとファイル名の表示を確認するREADME.md", type: "file", extension: "md",
  }] }),
  state("rtl", { direction: "rtl", query: "ملاحظات", results: [{
    name: "ملاحظات.md", path: "/workspace/notes/ملاحظات.md", type: "file", extension: "md", relativePath: "المشروع/ملاحظات.md",
  }] }),
  state("gitignored-pressed", { showGitignored: true }),
];

export function fileTreePanelCases(selected?: string) {
  return fileTreePanelStates.filter(({ id, showGitignored }) => selected ? selected === id : !showGitignored);
}

export function fileTreePanelColumns(states: readonly FileTreePanelState[]) {
  const split = Math.ceil(states.length / 3);
  return [states.slice(0, split), states.slice(split, split * 2), states.slice(split * 2)];
}

export function fileTreePanelSearch(state: FileTreePanelState, query: string) {
  if (query === state.query) return {
    debouncedSearchQuery: state.debouncedQuery ?? query,
    searching: state.searching ?? false,
    searchResults: state.results ?? [],
  };
  const term = query.trim().toLowerCase();
  return {
    debouncedSearchQuery: query,
    searching: false,
    searchResults: term ? fileTreePanelResults.filter(({ path }) => path.toLowerCase().includes(term)) : [],
  };
}
