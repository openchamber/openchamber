import type { ComparisonDiffResult, DiffData, DiffLoadFailure, FileEntry } from "@/components/views/diffView/types";

export const multiFilePatch = "@@ -1,1 +1,1 @@\n-before\n+after\n";
export const multiFileReady: DiffData = { original: "before\n", modified: "after\n", patch: multiFilePatch, contextMode: "patch" };
const largePatch: ComparisonDiffResult = { status: "large", changedLines: 600, patch: multiFilePatch };
export const multiFileFull: ComparisonDiffResult = { ...largePatch, contextMode: "full" };
type Options = {
  width?: number;
  rtl?: boolean;
  expanded?: boolean;
  mounted?: boolean;
  selected?: boolean;
  path?: string;
  from?: string;
  comparison?: ComparisonDiffResult;
  initial?: DiffData;
  failure?: DiffLoadFailure;
  fullContext?: boolean;
  actions?: "desktop" | "touch" | "opening" | "reviewed" | "single";
  staged?: boolean;
  hunk?: boolean;
  conflicted?: boolean;
  load?: "pending" | "rename";
  sideBySide?: boolean;
  reveal?: boolean;
};
const state = (name: string, options: Options = {}) => {
  const id = `multi-file-diff-entry-${name}`;
  const path = options.path ?? `src/${name}.ts`;
  const file: FileEntry = {
    path, previousPath: options.from, index: options.conflicted ? "U" : options.staged ? "M" : "", working_dir: options.conflicted ? "U" : options.from ? "R" : "M",
    insertions: options.comparison?.status === "large" ? options.comparison.changedLines : options.from ? 0 : 3,
    deletions: options.from ? 0 : 1,
    isNew: false,
  };
  return { id, width: options.width ?? 620, direction: options.rtl ? "rtl" as const : "ltr" as const, file, options };
};
export const multiFileDiffEntryStates = [
  state("collapsed", { expanded: false }),
  state("selected", { expanded: false, selected: true }),
  state("narrow", { expanded: false, width: 300, path: "src/a/long/translated/path/підготовка-до-розгортання.ts" }),
  state("rtl", { expanded: false, width: 360, rtl: true, path: "src/ملفات/التغييرات.ts" }),
  state("placeholder", { mounted: false }),
  state("loading", { load: "pending" }),
  state("comparison-loading", { comparison: { status: "loading" } }),
  state("comparison-error", { comparison: { status: "error", message: "Host unavailable" } }),
  state("local-error", { failure: { kind: "error", message: "Git read failed" } }),
  state("path-missing", { failure: { kind: "unavailable", reason: "path_not_found" } }),
  state("untracked", { failure: { kind: "unavailable", reason: "untracked_directory" } }),
  state("nested", { failure: { kind: "unavailable", reason: "nested_repository" }, path: "src/subproject" }),
  state("large", { comparison: largePatch }),
  state("large-long-lines", { comparison: { ...largePatch, changedLines: 1 } }),
  state("large-full", { comparison: largePatch, fullContext: true }),
  state("large-revealed", { comparison: largePatch, reveal: true }),
  state("ready", { comparison: { status: "ready", data: multiFileReady } }),
  state("side-by-side", { comparison: { status: "ready", data: multiFileReady }, sideBySide: true }),
  state("local", {}),
  state("versioned", { initial: { ...multiFileReady, contextMode: "full" } }),
  state("binary", { initial: { original: "", modified: "", isBinary: true } }),
  state("renamed", { from: "src/previous.ts", load: "rename" }),
  state("desktop-actions", { expanded: false, actions: "desktop" }),
  state("touch-actions", { expanded: false, actions: "touch" }),
  state("editor-opening", { expanded: false, actions: "opening" }),
  state("reviewed", { expanded: false, actions: "reviewed" }),
  state("single", { expanded: false, actions: "single" }),
  state("hunk-working", { hunk: true }),
  state("hunk-staged", { hunk: true, staged: true }),
];

export const multiFileConflictState = state("hunk-conflicted", { hunk: true, conflicted: true });

export const renamePatch = "diff --git a/src/previous.ts b/src/renamed.ts\nsimilarity index 100%\nrename from src/previous.ts\nrename to src/renamed.ts\n";
