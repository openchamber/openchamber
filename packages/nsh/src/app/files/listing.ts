import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import { DirectoryRequests } from "@/components/views/files/directoryRequests";
import { areDirectoryNodesEqual } from "@/components/views/files/fileTreeStatus";
import type { FilesAPI } from "@/lib/api/files-api";
import { isAbsoluteFilePath, isFilePathWithinDirectory, normalizeFilePath } from "@/lib/path-utils";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";

type DirectoryEntry = { name: string; path: string; isDirectory: boolean };

export type FileTreeListing = {
  readonly childrenByDir: Record<string, FileNode[]>;
  readonly loadErrorsByDir: Record<string, string>;
  refreshRoot: () => Promise<void>;
  refreshDirectory: (directory: string) => Promise<void>;
  applyChanges: (directories: readonly string[] | null) => void;
};

export type FileTreeListingOptions = {
  root: Accessor<string>;
  visible: Accessor<boolean>;
  files: Accessor<Pick<FilesAPI, "listDirectory"> | undefined>;
  showHidden: Accessor<boolean>;
  showGitignored: Accessor<boolean>;
  expandedPaths: Accessor<readonly string[]>;
};

const IGNORED_ENTRY_NAMES = new Set(["node_modules"]);
const BATCH = 3;
const AUTO_RELIST_MAX_ENTRIES = 1000;
const RESUME_RELIST_AFTER_MS = 30_000;

const parentOf = (path: string): string => {
  const slash = path.lastIndexOf("/");
  if (slash <= 0) return slash === 0 ? "/" : path;
  if (/^[A-Za-z]:\/$/.test(path.slice(0, slash + 1)) && slash === 2) return path.slice(0, 3);
  return path.slice(0, slash);
};

const byKindThenName = (left: FileNode, right: FileNode): number => {
  if (left.type !== right.type) return left.type === "directory" ? -1 : 1;
  return left.name.localeCompare(right.name);
};

function foldersOnScreen(root: string, expandedPaths: readonly string[]): string[] {
  const expanded = new Set(expandedPaths.map((path) => normalizeFilePath(path)).filter((path) => path !== root && isFilePathWithinDirectory(path, root)));
  return [...expanded].filter((path) => {
    let current = parentOf(path);
    while (current !== root && expanded.has(current)) current = parentOf(current);
    return current === root;
  });
}

export function createFileTreeListing(options: FileTreeListingOptions): FileTreeListing {
  const childrenByDir = signal<Record<string, FileNode[]>>({});
  const loadErrorsByDir = signal<Record<string, string>>({});
  const requests = new DirectoryRequests();
  let loaded = new Set<string>();
  const entryCounts = new Map<string, number>();
  let refreshAbort: AbortController | null = null;
  cleanup(() => {
    requests.clear();
    refreshAbort?.abort();
  });

  const mapEntries = (directory: string, entries: readonly DirectoryEntry[]): FileNode[] => {
    const showHidden = untracked(options.showHidden);
    const showGitignored = untracked(options.showGitignored);
    return entries
      .filter((entry) => entry.name.length > 0)
      .filter((entry) => showHidden || !entry.name.startsWith("."))
      .filter((entry) => showGitignored || !IGNORED_ENTRY_NAMES.has(entry.name))
      .map<FileNode>((entry) => {
        const own = normalizeFilePath(entry.path || "");
        const path = own
          ? isAbsoluteFilePath(own) ? own : normalizeFilePath(`${directory}/${own}`)
          : normalizeFilePath(`${directory}/${entry.name}`);
        const type = entry.isDirectory ? "directory" : "file";
        const extension = type === "file" && entry.name.includes(".") ? entry.name.split(".").pop()?.toLowerCase() : undefined;
        return { name: entry.name, path, type, extension };
      })
      .sort(byKindThenName);
  };

  const loadDirectory = async (path: string, isCancelled?: () => boolean, force = false): Promise<void> => {
    if (!untracked(options.visible) || isCancelled?.()) return;
    const directory = normalizeFilePath(path);
    if (!directory || (!force && loaded.has(directory))) return;
    const files = untracked(options.files);
    if (!files) return;
    const root = untracked(options.root);
    const sameRuntime = captureRuntimeInstance();
    const respectGitignore = !untracked(options.showGitignored);
    return requests.run(directory, async (ownsRequest) => {
      const stale = () => !ownsRequest() || !sameRuntime() || untracked(options.root) !== root;
      try {
        const { entries } = await files.listDirectory(directory, { respectGitignore });
        if (stale()) return;
        const mapped = mapEntries(directory, entries);
        entryCounts.set(directory, entries.length);
        loaded = new Set(loaded).add(directory);
        loadErrorsByDir.update((previous) => {
          if (!(directory in previous)) return previous;
          const next = { ...previous };
          delete next[directory];
          return next;
        });
        childrenByDir.update((previous) => (previous[directory] && areDirectoryNodesEqual(previous[directory], mapped)
          ? previous
          : { ...previous, [directory]: mapped }));
      } catch (error) {
        if (stale()) return;
        const message = error instanceof Error ? error.message : String(error ?? "");
        loadErrorsByDir.update((previous) => ({ ...previous, [directory]: message }));
      }
    }, force);
  };

  const loadInBatches = async (directories: readonly string[], isCancelled: () => boolean) => {
    for (let index = 0; index < directories.length && !isCancelled(); index += BATCH) {
      await Promise.all(directories.slice(index, index + BATCH).map((directory) => loadDirectory(directory, isCancelled)));
    }
  };

  const refreshRoot = async (): Promise<void> => {
    const root = untracked(options.root);
    if (!root) return;
    refreshAbort?.abort();
    const controller = new AbortController();
    refreshAbort = controller;
    requests.clear();
    const expanded = foldersOnScreen(root, untracked(options.expandedPaths));
    const refreshed = [root, ...expanded];
    loaded = new Set();
    loadErrorsByDir.update((previous) => {
      if (!refreshed.some((directory) => directory in previous)) return previous;
      const next = { ...previous };
      for (const directory of refreshed) delete next[directory];
      return next;
    });
    const isCancelled = () => controller.signal.aborted;
    try {
      await loadDirectory(root, isCancelled);
      await loadInBatches(expanded, isCancelled);
    } finally {
      if (refreshAbort === controller) refreshAbort = null;
    }
  };

  const refreshDirectory = async (path: string): Promise<void> => {
    if (!path) return refreshRoot();
    const directory = normalizeFilePath(path);
    loaded = new Set(loaded);
    loaded.delete(directory);
    await loadDirectory(directory, undefined, true);
  };

  const applyChanges = (directories: readonly string[] | null): void => {
    const root = untracked(options.root);
    if (!root) return;
    const expanded = new Set(untracked(options.expandedPaths).map((path) => normalizeFilePath(path)));
    const known = untracked(childrenByDir);
    const isOnScreen = (directory: string): boolean => {
      for (let current = directory; current !== root; current = parentOf(current)) {
        if (!isFilePathWithinDirectory(current, root) || !expanded.has(current)) return false;
      }
      return true;
    };
    const nearestLoaded = (directory: string): string | null => {
      for (let current = directory; isFilePathWithinDirectory(current, root); current = parentOf(current)) {
        if (loaded.has(current) || current in known) return current;
        if (current === root) break;
      }
      return null;
    };
    const toLoad = new Set<string>();
    const toForget = new Set<string>();
    for (const changed of directories ?? [...loaded]) {
      const nearest = nearestLoaded(normalizeFilePath(changed));
      if (!nearest) continue;
      (isOnScreen(nearest) ? toLoad : toForget).add(nearest);
    }
    if (toForget.size > 0) loaded = new Set([...loaded].filter((directory) => !toForget.has(directory)));
    const queue = [...toLoad].filter((directory) => (entryCounts.get(directory) ?? 0) <= AUTO_RELIST_MAX_ENTRIES);
    void (async () => {
      for (let index = 0; index < queue.length; index += BATCH) {
        await Promise.all(queue.slice(index, index + BATCH).map((directory) => loadDirectory(directory, undefined, true)));
      }
    })();
  };

  effect(() => {
    const root = options.root();
    void getRuntimeKey();
    void options.showHidden();
    void options.showGitignored();
    untracked(() => {
      refreshAbort?.abort();
      loaded = new Set();
      requests.clear();
      loadErrorsByDir.set({});
      childrenByDir.update((previous) => (Object.keys(previous).length === 0 ? previous : {}));
      if (root) void loadDirectory(root);
    });
  });

  effect(() => {
    const root = options.root();
    const expanded = options.expandedPaths();
    if (!options.visible() || !root) return;
    let cancelled = false;
    untracked(() => {
      const missing = [root, ...foldersOnScreen(root, expanded)].filter((directory) => !loaded.has(directory) && !requests.has(directory));
      if (missing.length > 0) void loadInBatches(missing, () => cancelled);
    });
    cleanup(() => { cancelled = true; });
  });

  let hiddenSince: number | null = null;
  effect(() => {
    if (!options.visible()) {
      hiddenSince ??= Date.now();
      return;
    }
    const since = hiddenSince;
    hiddenSince = null;
    if (since !== null && Date.now() - since >= RESUME_RELIST_AFTER_MS) untracked(() => applyChanges(null));
  });

  return {
    get childrenByDir() { return childrenByDir(); },
    get loadErrorsByDir() { return loadErrorsByDir(); },
    refreshRoot,
    refreshDirectory,
    applyChanges,
  };
}
