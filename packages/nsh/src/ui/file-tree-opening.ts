import { cleanup, effect, signal, untracked } from "nsh";

import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import type { FileContentSearchMatch, FilesAPI } from "@/lib/api/types";
import { countLinesWithLimit, MAX_OPEN_FILE_BYTES, MAX_OPEN_FILE_LINES } from "@/lib/fileOpenLimits";
import { isFilePathWithinDirectory } from "@/lib/path-utils";
import { isBinaryFile, isDelimitedTableFile, isImageFile, isPdfFile, looksLikeBinaryText } from "@/lib/toolHelpers";

import { captureRuntimeInstance, getRuntimeKey } from "../state/runtime-switch";

type Scope = { directory: string; panelDirectory: string };
type ReadFiles = Pick<FilesAPI, "readFile" | "statFile">;
type Failure =
  | { reason: "too-large" | "too-large-size"; sizeBytes: number }
  | { reason: "missing" | "binary" }
  | { reason: "unreadable"; message: string | null };

type FileTarget = {
  path: string;
  preview: boolean;
  position?: { line: number; column: number };
};

type OpeningOptions = {
  scope: () => Scope;
  files: () => ReadFiles | undefined;
  mobile: () => boolean;
  select: (scope: Scope, target: FileTarget) => void;
  reportFailure: (path: string, failure: Failure) => void;
};

const sameScope = (left: Scope, right: Scope): boolean =>
  left.directory === right.directory && left.panelDirectory === right.panelDirectory;

function readFailure(error: unknown): Failure {
  const message = (error instanceof Error ? error.message : String(error ?? "")).trim();
  if (/not found|enoent|no such file|does not exist/i.test(message)) return { reason: "missing" };
  return { reason: "unreadable", message: message && message !== "Failed to read file" ? message : null };
}

async function validate(files: ReadFiles | undefined, path: string, directory: string, current: () => boolean): Promise<Failure | null> {
  if (isBinaryFile(path) || isPdfFile(path) || isImageFile(path) || isDelimitedTableFile(path)) return null;
  if (!files?.readFile) return { reason: "unreadable", message: null };
  const options = { directory, allowOutsideWorkspace: !isFilePathWithinDirectory(path, directory) };
  const stat = await files.statFile?.(path, options).catch(() => null);
  if (!current()) return null;
  if (stat && stat.size > MAX_OPEN_FILE_BYTES) return { reason: "too-large-size", sizeBytes: stat.size };

  try {
    const result = await files.readFile(path, { ...options, optional: true });
    if (!current()) return null;
    const content = result.content ?? "";
    if (looksLikeBinaryText(content)) return { reason: "binary" };
    if (countLinesWithLimit(content, MAX_OPEN_FILE_LINES) > MAX_OPEN_FILE_LINES) {
      return { reason: "too-large", sizeBytes: new Blob([content]).size };
    }
    return null;
  } catch (error) {
    return readFailure(error);
  }
}

// The sidebar supplies the content directory and the panel that owns the tabs separately.
export function createFileTreeOpening(options: OpeningOptions) {
  const openedMatch = signal<{ path: string; key: string } | null>(null);
  let revision = 0;
  let previousScope = { ...untracked(options.scope) };
  let runtime = untracked(getRuntimeKey);
  effect(() => {
    const scope = options.scope();
    const key = getRuntimeKey();
    if (sameScope(scope, previousScope) && key === runtime) return;
    previousScope = { ...scope };
    runtime = key;
    revision += 1;
    openedMatch.set(null);
  });
  cleanup(() => { revision += 1; });

  const open = async (scope: Scope, target: FileTarget) => {
    const started = revision;
    const sameRuntime = captureRuntimeInstance();
    const current = () => revision === started && sameRuntime() && sameScope(scope, options.scope());
    if (!scope.directory || !current()) return;
    const failure = await validate(options.files(), target.path, scope.directory, current);
    if (!current()) return;
    if (failure) {
      options.reportFailure(target.path, failure);
      return;
    }
    options.select(scope, target);
    if (target.position && current()) {
      const { path, position: { line, column } } = target;
      openedMatch.set({ path, key: `${path}:${line}:${column}` });
    }
  };

  return {
    get openedMatch() { return openedMatch(); },
    async openFile(scope: Scope, node: FileNode, pick?: { pin?: boolean }) {
      if (node.type === "file") await open(scope, { path: node.path, preview: !pick?.pin && !untracked(options.mobile) });
    },
    async openMatch(scope: Scope, match: FileContentSearchMatch, pick?: { pin?: boolean }) {
      const { path, line, column } = match;
      await open(scope, { path, position: { line, column }, preview: !pick?.pin && !untracked(options.mobile) });
    },
  };
}
