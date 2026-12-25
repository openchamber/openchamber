import { computed, effect, signal, type InputRef, type ScrollRef } from "nsh";

import {
  initialBrowseQuery,
  isRootedBrowseQuery,
  joinBrowsePath,
  resolveBrowseQuery,
  trimTrailingSeparators,
} from "@/components/session/directoryExplorerStart";
import { isFilesystemError, type FilesystemErrorReason } from "@/lib/api/files-errors";
import { isCompleteIdentity } from "@/lib/api/git-identity";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { identityAccountConnected, instanceSshHostsFrom, selectableIdentities } from "@/lib/source-control/identity";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { select, snapshot } from "../state/bind";
import type { DirectoryExplorerDialogProps } from "./directory-explorer-dialog.types";
import { LOADING_MESSAGE_DELAY_MS, NO_RECOVERY, type BrowseEntry, type BrowseRow, type ExplorerView } from "./directory-explorer-model";
import {
  cloneDirectoryName,
  displayPathToAbsolutePath,
  getBrowseDirectoryPath,
  getBrowseLeafPathSegment,
  hasTrailingPathSeparator,
  lastPathSegment,
  normalizeDirectoryPath,
  normalizeSeparators,
} from "./directory-explorer-paths";

export function createExplorerListing(props: DirectoryExplorerDialogProps) {
  const runtimeKey = () => props.runtimeKey ?? getRuntimeKey();
  const isMobile = () => props.isMobile === true;
  const isVSCode = () => props.vscodeRuntime === true;
  const projects = select(useProjectsStore, (state) => state.projects);
  const instanceSshHosts = computed(() => instanceSshHostsFrom([...(props.sourceControlIdentities ?? [])]));
  const formatPath = (path: string, home: string) => props.formatPathForDisplay?.(path, home) ?? path;
  const formatDirectory = (path: string, home: string) => props.formatDirectoryName?.(path, home) ?? lastPathSegment(path);
  const projectLabel = (label: string) => props.formatProjectLabel?.(label) ?? label;
  const fileSystemAccess = () => props.fileSystemAccess;
  const canRequestAccess = () => fileSystemAccess()?.canRequestAccess === true;
  const cloneRecovery = () => props.cloneRecovery ?? NO_RECOVERY;

  const selectedPaths = signal<string[]>([]);
  const dialogHomeDirectory = signal("");
  const query = signal("~/");
  const browsedFolder = signal("~/");
  const listing = signal<{ directory: string; entries: BrowseEntry[] }>({ directory: "", entries: [] });
  const isLoading = signal(false);
  const isLoadingSlowly = signal(false);
  const isBrowseDirectoryMissing = signal(false);
  const browseErrorReason = signal<FilesystemErrorReason | null>(null);
  const browseReloadKey = signal(0);
  const highlightedIndex = signal(0);
  const isAddingProject = signal(false);
  const isConfirming = () => isAddingProject();
  const isOpeningFinder = signal(false);
  const requestedView = signal<ExplorerView>("folder");
  const cloneRemoteUrl = signal("");
  const identityChoice = signal<{ key: string; id: string } | null>(null);
  const showHidden = signal(false);
  const realPaths = signal<ReadonlyMap<string, string>>(new Map());
  let cloneController: AbortController | null = null;
  let scroller: ScrollRef | undefined;
  let pathInput: InputRef | undefined;
  const pathComposing = signal(false);
  const focusPath = () => {
    if (isMobile() || !props.open) return;
    queueMicrotask(() => {
      if (!props.open || isMobile()) return;
      pathInput?.focus();
      pathInput?.setSelection(query().length);
    });
  };
  const pathFocused = signal(false);
  const showPathPreview = () => isMobile() && !pathFocused() && Boolean(query());
  const rowBoxes = new Map<number, { y: number; height: number }>();
  const viewport = { offset: 0, height: 0 };

  const openCodeProjects = () => (props.open && !isVSCode() && !props.onProjectAdded ? props.openCodeProjects ?? [] : []);
  const view = (): ExplorerView => (requestedView() === "opencode" && openCodeProjects().length === 0 ? "folder" : requestedView());
  const isCloneMode = () => view() === "clone";
  const isOpenCodeView = () => view() === "opencode";
  const canSelect = () => !props.onProjectAdded && !isCloneMode();
  const explorerRootDirectory = () => dialogHomeDirectory() || props.homeDirectory || "";

  const addedProjectsByPath = computed(() => {
    const byPath = new Map<string, ReturnType<typeof projects>[number]>();
    for (const project of projects()) {
      const normalized = normalizeDirectoryPath(project.path);
      if (normalized) byPath.set(normalized, project);
    }
    return byPath;
  });
  const addedProjectOf = (path: string) => {
    const normalized = normalizeDirectoryPath(path);
    if (!normalized) return null;
    const own = addedProjectsByPath().get(normalized);
    if (own) return own;
    const real = normalizeDirectoryPath(realPaths().get(normalized));
    return (real && addedProjectsByPath().get(real)) || null;
  };

  effect(() => {
    if (!props.open) return;
    void runtimeKey();
    const home = props.homeDirectory;
    query.set("~/");
    browsedFolder.set("~/");
    listing.set({ directory: "", entries: [] });
    highlightedIndex.set(0);
    isAddingProject.set(false);
    isOpeningFinder.set(false);
    requestedView.set("folder");
    cloneRemoteUrl.set("");
    identityChoice.set(null);
    selectedPaths.set([]);
    showHidden.set(false);
    realPaths.set(new Map());
    let cancelled = false;
    const resolveHome = props.resolveFilesystemHome ?? (() => opencodeClient.getFilesystemHome().catch(() => null));
    void resolveHome().then((resolved) => {
      if (cancelled) return;
      const nextHome = resolved || home || "";
      dialogHomeDirectory.set(nextHome);
      const start = initialBrowseQuery(snapshot(useProjectsStore).projects, nextHome);
      if (query() === "~/") query.set(start);
      focusPath();
    });
    return () => {
      cancelled = true;
      cloneController?.abort();
    };
  });

  effect(() => {
    if (props.open && isCloneMode()) props.refreshAccounts?.();
  });
  effect(() => {
    if (props.open) props.loadGitIdentities?.();
  });

  const availableGitIdentities = computed(() => {
    const identities = props.gitIdentities;
    return selectableIdentities(
      identities?.profiles ?? [],
      identities?.globalIdentity ?? null,
      (identity) => isCompleteIdentity(identity) && identityAccountConnected(identity, props.connectedAccountIds ?? (() => null)),
    );
  });

  effect(() => {
    const current = query();
    if (isRootedBrowseQuery(current) && current.includes("/")) browsedFolder.set(getBrowseDirectoryPath(current));
  });
  const resolvedQuery = computed(() => resolveBrowseQuery(query(), browsedFolder()));
  const browseDirectoryDisplayPath = () => getBrowseDirectoryPath(resolvedQuery());
  const browseFilterQuery = () => (hasTrailingPathSeparator(resolvedQuery()) ? "" : getBrowseLeafPathSegment(resolvedQuery()));
  const browseDirectoryAbsolutePath = computed(() =>
    explorerRootDirectory() ? displayPathToAbsolutePath(browseDirectoryDisplayPath(), explorerRootDirectory()) : "",
  );

  effect(() => {
    const directory = browseDirectoryAbsolutePath();
    void browseReloadKey();
    if (!props.open || !directory) {
      listing.set({ directory: "", entries: [] });
      browseErrorReason.set(null);
      return;
    }
    let cancelled = false;
    isLoading.set(true);
    const slowLoading = setTimeout(() => isLoadingSlowly.set(true), LOADING_MESSAGE_DELAY_MS);
    isBrowseDirectoryMissing.set(false);
    browseErrorReason.set(null);
    opencodeClient
      .listLocalDirectory(directory)
      .then(async (result) => {
        if (cancelled) return;
        const nextEntries = result
          .filter((entry) => entry.isDirectory)
          .map((entry) => ({ name: entry.name, path: normalizeSeparators(entry.path) }))
          .sort((left, right) => props.compareDirectoryNames?.(left.name, right.name) ?? left.name.localeCompare(right.name));
        const resolved = await opencodeClient.getDirectoryRealPaths([directory, ...nextEntries.map((entry) => entry.path)]);
        if (cancelled) return;
        isBrowseDirectoryMissing.set(false);
        browseErrorReason.set(null);
        const next = new Map(realPaths());
        for (const [path, realPath] of resolved) {
          const normalized = normalizeDirectoryPath(path);
          if (normalized) next.set(normalized, realPath);
        }
        realPaths.set(next);
        listing.set({ directory, entries: nextEntries });
      })
      .catch((error: Error) => {
        if (cancelled) return;
        listing.set({ directory, entries: [] });
        const reason = isFilesystemError(error) ? error.reason : "unknown";
        browseErrorReason.set(reason);
        isBrowseDirectoryMissing.set(reason === "not-found");
      })
      .finally(() => {
        clearTimeout(slowLoading);
        if (cancelled) return;
        isLoading.set(false);
        isLoadingSlowly.set(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(slowLoading);
    };
  });

  const filteredEntries = computed(() => {
    const filter = browseFilterQuery();
    const lowerFilter = filter.toLowerCase();
    const includeHidden = showHidden() || filter.startsWith(".");
    return listing().entries.filter(
      (entry) => entry.name.toLowerCase().startsWith(lowerFilter) && (includeHidden || !entry.name.startsWith(".")),
    );
  });

  const rows = computed<BrowseRow[]>(() => {
    const folderRealPath = realPaths().get(normalizeDirectoryPath(browseDirectoryAbsolutePath()) ?? "");
    return filteredEntries().map((entry) => {
      const project = addedProjectOf(entry.path);
      const unlinkedPath = folderRealPath ? joinBrowsePath(folderRealPath, entry.name) : entry.path;
      const isLink = project !== null && normalizeDirectoryPath(project.path) !== normalizeDirectoryPath(unlinkedPath);
      return {
        value: `browse:${entry.path}`,
        name: entry.name,
        path: entry.path,
        added: project !== null,
        linkTarget:
          isLink && project
            ? {
                label: projectLabel(project.label?.trim() || formatDirectory(project.path, explorerRootDirectory()) || project.path),
                path: project.path,
              }
            : null,
      };
    });
  });

  effect(() => {
    void query();
    void rows().length;
    highlightedIndex.set(0);
  });

  const targetPath = () =>
    explorerRootDirectory() ? trimTrailingSeparators(displayPathToAbsolutePath(resolvedQuery(), explorerRootDirectory())) : "";
  const selectionPaths = () => selectedPaths().filter((path) => Boolean(normalizeDirectoryPath(path)) && !addedProjectOf(path));
  const togglePathSelection = (path: string) => {
    const current = selectedPaths();
    selectedPaths.set(current.includes(path) ? current.filter((entry) => entry !== path) : [...current, path]);
  };

  const exactEntry = () => {
    const filter = browseFilterQuery();
    if (!filter) return null;
    return filteredEntries().find((entry) => entry.name === filter) ?? null;
  };
  const cloneDestination = () => {
    if (!isCloneMode() || !targetPath() || isLoading()) return "";
    const pointsAtExistingFolder = hasTrailingPathSeparator(resolvedQuery())
      ? !isBrowseDirectoryMissing() && browseErrorReason() === null
      : exactEntry() !== null;
    if (!pointsAtExistingFolder) return targetPath();
    const name = cloneDirectoryName(cloneRemoteUrl());
    if (!name) return "";
    return joinBrowsePath(targetPath(), name);
  };
  const submitTarget = () => (isCloneMode() ? cloneDestination() : targetPath());
  const isAlreadyAdded = () => addedProjectOf(submitTarget()) !== null;
  const shouldCreateTarget = () =>
    Boolean(
      targetPath() &&
        !isAlreadyAdded() &&
        (browseErrorReason() === null || browseErrorReason() === "not-found") &&
        ((hasTrailingPathSeparator(resolvedQuery()) && isBrowseDirectoryMissing()) ||
          (!hasTrailingPathSeparator(resolvedQuery()) && browseFilterQuery().trim().length > 0 && exactEntry() === null)),
    );
  const canAddProject = () =>
    !isConfirming() &&
    !isOpeningFinder() &&
    (isOpenCodeView() ||
      (browseErrorReason() !== "os-permission" && browseErrorReason() !== "invalid-response" && browseErrorReason() !== "unknown")) &&
    (selectionPaths().length > 0 || (!isOpenCodeView() && !isAlreadyAdded() && Boolean(submitTarget())));

  return {
    view, isVSCode, isAlreadyAdded, shouldCreateTarget, selectionPaths, targetPath, isCloneMode, cloneRemoteUrl, instanceSshHosts,
    availableGitIdentities, identityChoice, canAddProject, cloneRecovery, rows, highlightedIndex, isConfirming, isOpenCodeView,
    rowBoxes, viewport, isMobile, addedProjectOf, selectedPaths, isAddingProject, realPaths, addedProjectsByPath, query, resolvedQuery,
    browseDirectoryDisplayPath, requestedView, focusPath, fileSystemAccess, isOpeningFinder, isLoading, canSelect, togglePathSelection,
    pathFocused, pathComposing, submitTarget, showHidden, browsedFolder, showPathPreview, formatPath, explorerRootDirectory,
    openCodeProjects, browseErrorReason, isLoadingSlowly, canRequestAccess, browseReloadKey, runtimeKey, browseDirectoryAbsolutePath,
    browseFilterQuery, listing, projects,
    get scroller() { return scroller; },
    set scroller(value: typeof scroller) { scroller = value; },
    get cloneController() { return cloneController; },
    set cloneController(value: typeof cloneController) { cloneController = value; },
    get pathInput() { return pathInput; },
    set pathInput(value: typeof pathInput) { pathInput = value; },
  };
}

export type ExplorerListing = ReturnType<typeof createExplorerListing>;
