import { computed, effect, platform, Scroll, signal, Text, View } from "nsh";
import type { InputRef, JSX, KeyEvent, ScrollRef } from "nsh";
import { Input as BaseInput } from "nsh/base";

import type { ExistingRepositorySummary } from "@/components/session/useExistingRepositorySummary";
import type { useOpenCodeProjects } from "@/components/session/project-import/useOpenCodeProjects";
import {
  browseListMemory,
  getBrowseParentPath,
  initialBrowseQuery,
  isRootedBrowseQuery,
  joinBrowsePath,
  projectBrowsePlaces,
  resolveBrowseQuery,
  trimTrailingSeparators,
} from "@/components/session/directoryExplorerStart";
import type { GitActionRecovery } from "@/components/views/git/useGitOperationRecovery";
import { identityTransport, isCompleteIdentity } from "@/lib/api/git-identity";
import { isFilesystemError } from "@/lib/api/files-errors";
import type { FilesystemErrorReason } from "@/lib/api/files-errors";
import type { GitIdentityProfile, SourceControlIdentity } from "@/lib/api/types";
import type { runGitClone } from "@/lib/boundGitNetworkOperation";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";
import {
  GLOBAL_IDENTITY_ID,
  accountReachesRemote,
  activeIdentityFor,
  identityAccountConnected,
  instanceSshHostsFrom,
  isSshRemoteUrl,
  proposeIdentityForHost,
  remoteTraits,
  repositoryRemoteTraits,
  selectableIdentities,
} from "@/lib/source-control/identity";
import type { RemoteTraits } from "@/lib/source-control/identity";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog/dialog";
import { GitOperationStatus } from "./git-operation-status";
import { IdentityDropdown } from "./git-header";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type OpenCodeProject = ReturnType<typeof useOpenCodeProjects>[number];

type PlaceIcon = "home" | "folder-6" | "git-branch" | "history";

type CloneSelection = Parameters<typeof runGitClone>[0]["selection"];

export type CloneRecovery = {
  entry: GitActionRecovery | undefined;
  blocked: boolean;
  start: () => { onOperation: Parameters<typeof runGitClone>[0]["onOperation"]; finish: () => void } | null;
  refresh: () => Promise<void>;
  cancel: () => Promise<void>;
};

export type RunGitClone = (args: {
  remoteUrl: string;
  destinationPath: string;
  gitIdentityId: string | undefined;
  providerAccount: GitIdentityProfile["account"] | undefined;
  selection: CloneSelection;
  signal: AbortSignal;
  onOperation: Parameters<typeof runGitClone>[0]["onOperation"];
}) => Promise<{ status: "cloned" | "cancelled" | "setup-required" }>;

export type FileSystemAccess = {
  canRequestAccess: boolean;
  requestAccess: (path: string) => Promise<{ success: boolean; path?: string; error?: string }>;
  startAccessing: (path: string) => Promise<{ success: boolean; error?: string }>;
};

export type GitIdentities = {
  profiles: GitIdentityProfile[];
  globalIdentity: GitIdentityProfile | null;
  defaultGitIdentityId: string | null;
};

export type DirectoryExplorerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProjectAdded?: (project: { id: string; path: string }) => void;
  homeDirectory?: string;
  resolveFilesystemHome?: () => Promise<string | null>;
  isMobile?: boolean;
  vscodeRuntime?: boolean;
  openCodeProjects?: readonly OpenCodeProject[];
  sourceControlIdentities?: readonly SourceControlIdentity[];
  refreshAccounts?: () => void;
  connectedAccountIds?: (identity: SourceControlIdentity) => string[] | null;
  gitIdentities?: GitIdentities;
  loadGitIdentities?: () => void;
  existingRepository?: (directory: string, enabled: boolean) => ExistingRepositorySummary | null;
  identityApplicability?: (identity: GitIdentityProfile, remote: RemoteTraits, instanceSshHosts: ReturnType<typeof instanceSshHostsFrom>) => IdentityApplicability;
  applyIdentityToRepository?: (args: { directory: string; remoteName: string | null; identity: GitIdentityProfile }) => Promise<{ status: string; reason?: string }>;
  cloneRecovery?: CloneRecovery;
  runGitClone?: RunGitClone;
  fileSystemAccess?: FileSystemAccess;
  mobileAppActions?: { openChanges: () => void } | null;
  directoryPickerLabel?: string;
  submitModifierLabel?: string;
  compareDirectoryNames?: (left: string, right: string) => number;
  formatPathForDisplay?: (path: string, home: string) => string;
  formatDirectoryName?: (path: string, home: string) => string;
  formatProjectLabel?: (label: string) => string;
  testID?: string;
};

type BrowseEntry = { name: string; path: string };

type BrowseRow = {
  value: string;
  name: string;
  path: string;
  added: boolean;
  linkTarget: { label: string; path: string } | null;
};

type ExplorerView = "folder" | "opencode" | "clone";

type Place = { key: string; label: string; icon: PlaceIcon; pressed: boolean; onSelect: () => void; startsGroup?: boolean };

const LOADING_MESSAGE_DELAY_MS = 200;

const NO_RECOVERY: CloneRecovery = {
  entry: undefined,
  blocked: true,
  start: () => null,
  refresh: async () => {},
  cancel: async () => {},
};

const normalizeSeparators = (value: string): string => value.replace(/\\/g, "/");
const hasTrailingPathSeparator = (value: string): boolean => value.endsWith("/");
const ensureBrowseDirectoryPath = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || hasTrailingPathSeparator(trimmed)) return trimmed;
  return `${trimmed}/`;
};
const getBrowseDirectoryPath = (value: string): string => {
  if (hasTrailingPathSeparator(value)) return value;
  const lastSeparator = value.lastIndexOf("/");
  if (lastSeparator < 0) return value;
  return value.slice(0, lastSeparator + 1);
};
const getBrowseLeafPathSegment = (value: string): string => value.slice(value.lastIndexOf("/") + 1);
const lastPathSegment = (value: string): string => {
  const trimmed = trimTrailingSeparators(value);
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || trimmed;
};
const appendBrowsePathSegment = (currentPath: string, segment: string): string => `${getBrowseDirectoryPath(currentPath)}${segment}/`;
const normalizeDirectoryPath = (path: string | null | undefined): string | null => {
  if (!path) return null;
  const normalized = trimTrailingSeparators(normalizeSeparators(path.trim()));
  if (!normalized) return null;
  return normalized.toLowerCase();
};
const displayPathToAbsolutePath = (value: string, homeDirectory: string): string => {
  const trimmed = value.trim();
  if (trimmed === "~") return homeDirectory;
  if (trimmed.startsWith("~/")) {
    const rest = trimmed.slice(1);
    return rest.startsWith("//") ? rest.slice(1) : `${homeDirectory}${rest}`;
  }
  return trimmed;
};
const cloneDirectoryName = (remoteUrl: string): string => {
  const withoutQuery = remoteUrl.trim().split(/[?#]/, 1)[0] ?? "";
  const name = withoutQuery.match(/([^/:]+?)(?:\.git)?\/?$/)?.[1]?.trim() ?? "";
  return name === "." || name === ".." ? "" : name;
};

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

const PLACE_ICONS = {
  home: () => <Icon name="home" class="size-4 shrink-0" />,
  "folder-6": () => <Icon name="folder-6" class="size-4 shrink-0" />,
  "git-branch": () => <Icon name="git-branch" class="size-4 shrink-0" />,
  history: () => <Icon name="history" class="size-4 shrink-0" />,
};

export function DirectoryExplorerDialog(props: DirectoryExplorerDialogProps) {
  const runtimeKey = () => getRuntimeKey();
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

  const existingRepository = () =>
    props.existingRepository?.(
      targetPath(),
      props.open && view() === "folder" && !isVSCode() && !isAlreadyAdded() && !shouldCreateTarget() && selectionPaths().length === 0,
    ) ?? null;
  effect(() => {
    if (existingRepository() && !isVSCode()) props.refreshAccounts?.();
  });

  const identityRemote = (): RemoteTraits | null => {
    if (isCloneMode()) return cloneRemoteUrl().trim() ? remoteTraits(cloneRemoteUrl()) : null;
    const primary = existingRepository()?.primaryRemote ?? null;
    if (!primary) return null;
    const fetchTraits = repositoryRemoteTraits(primary);
    return { ...fetchTraits, https: primary.https, ssh: primary.ssh };
  };
  const identityHost = () => identityRemote()?.host ?? null;
  const identityChoiceKey = () => `${isCloneMode() ? "clone" : "add"}:${identityHost() ?? ""}`;
  const identityApplicabilityOf = (identity: GitIdentityProfile): IdentityApplicability => {
    const remote = identityRemote();
    return remote && props.identityApplicability ? props.identityApplicability(identity, remote, instanceSshHosts()) : { applicable: true };
  };
  const proposedIdentity = () => {
    const applicable = availableGitIdentities().filter((identity) => identityApplicabilityOf(identity).applicable);
    if (!isCloneMode()) {
      return activeIdentityFor(applicable, props.gitIdentities?.globalIdentity ?? null, existingRepository()?.author ?? null, (author) => ({
        id: "local-config",
        name: author.userName,
        ...author,
        color: "info",
        icon: "user",
      }));
    }
    return proposeIdentityForHost(applicable, identityHost(), props.gitIdentities?.defaultGitIdentityId ?? null, instanceSshHosts());
  };
  const identityChosen = () => identityChoice()?.key === identityChoiceKey();
  const selectedGitIdentity = () => {
    const chosen = identityChosen() ? availableGitIdentities().find((identity) => identity.id === identityChoice()?.id) : null;
    return chosen ?? proposedIdentity();
  };
  const cloneSelection = (): CloneSelection | null => {
    const identity = selectedGitIdentity();
    if (!identity) return null;
    const url = cloneRemoteUrl();
    const https = url.trim().startsWith("https://");
    const transport = identityTransport(identity);
    if (transport === "account" && identity.account && accountReachesRemote(identity.account.instance, url)) {
      return { transportMode: "managed", credentialAccount: identity.account };
    }
    if (transport === "ssh" && identity.sshCredentialId && isSshRemoteUrl(url)) {
      return { transportMode: "managed", sshCredentialId: identity.sshCredentialId };
    }
    if (transport === "anonymous" && https) return { transportMode: "anonymous" };
    if (transport === "system") return { transportMode: "system", unverifiedConfirmed: true };
    return null;
  };

  const canSubmitClone = () =>
    canAddProject() && !cloneRecovery().blocked && cloneRemoteUrl().trim().length > 0 && Boolean(cloneSelection()) && Boolean(props.runGitClone);
  const highlightedRow = () => rows()[highlightedIndex()] ?? null;
  const submitModifierLabel = () =>
    props.submitModifierLabel ?? (platform.os === "macos" || platform.os === "ios" ? "⌘" : "Ctrl");
  const submitTargetName = () => lastPathSegment(targetPath());
  const submitActionLabel = () => {
    if (selectionPaths().length > 0) return t("directoryExplorerDialog.actions.addSelected", { count: selectionPaths().length });
    if (isCloneMode()) {
      if (isConfirming()) return t("directoryExplorerDialog.actions.cloning");
      return isAlreadyAdded() ? t("directoryExplorerDialog.actions.alreadyAdded") : t("directoryExplorerDialog.actions.cloneAndAdd");
    }
    if (isOpenCodeView()) return t("directoryExplorerDialog.actions.addProject");
    if (isAlreadyAdded()) return t("directoryExplorerDialog.actions.alreadyAdded");
    if (isConfirming()) return t("directoryExplorerDialog.actions.adding");
    return shouldCreateTarget()
      ? t("directoryExplorerDialog.actions.createNamed", { name: submitTargetName() })
      : t("directoryExplorerDialog.actions.addNamed", { name: submitTargetName() });
  };

  effect(() => {
    const index = highlightedIndex();
    const box = rowBoxes.get(index);
    if (!box || !scroller || viewport.height <= 0) return;
    if (box.y < viewport.offset) scroller.scrollTo({ y: box.y, animated: false });
    else if (box.y + box.height > viewport.offset + viewport.height) scroller.scrollTo({ y: box.y + box.height - viewport.height, animated: false });
  });

  const handleClose = () => {
    cloneController?.abort();
    props.onOpenChange(false);
  };

  const openProjectDraft = (projectId: string, projectPath: string) => {
    if (props.onProjectAdded) {
      props.onProjectAdded({ id: projectId, path: projectPath });
      return;
    }
    if (isMobile()) snapshot(useUIStore).setSessionSwitcherOpen(false);
    snapshot(useSessionUIStore).openNewSessionDraft({ selectedProjectId: projectId, directoryOverride: projectPath });
    handleClose();
  };

  const failedToAdd = () =>
    toast.error(t("directoryExplorerDialog.toast.failedToAddProject"), {
      description: t("directoryExplorerDialog.toast.selectValidDirectoryPath"),
    });

  const handleQuickAdd = async (path: string) => {
    if (isConfirming() || addedProjectOf(path)) return;
    const project = await snapshot(useProjectsStore).addProject(path);
    if (!project) {
      failedToAdd();
      return;
    }
    openProjectDraft(project.id, project.path);
  };

  const finalizeSelection = async (target: string) => {
    const capturedRuntime = getRuntimeKey();
    if (isConfirming()) return;
    if (isCloneMode() && (!canSubmitClone() || cloneController)) return;
    const selectionToAdd = isCloneMode() ? [] : selectedPaths().filter((path) => Boolean(normalizeDirectoryPath(path)) && !addedProjectOf(path));
    if (selectionToAdd.length === 0 && (!target || addedProjectOf(target))) return;
    let selectedTarget = target;
    let setupRequired = false;
    const store = snapshot(useProjectsStore);

    isAddingProject.set(true);
    try {
      const normalized = normalizeDirectoryPath(target);
      if (selectionToAdd.length === 0 && !isCloneMode() && normalized && !realPaths().has(normalized)) {
        const realPath = normalizeDirectoryPath((await opencodeClient.getDirectoryRealPaths([target])).get(target));
        if (realPath && addedProjectsByPath().has(realPath)) return;
      }
      const shouldCreateSelection = !isCloneMode() && shouldCreateTarget() && normalizeDirectoryPath(target) === normalizeDirectoryPath(targetPath());
      if (isCloneMode()) {
        const remoteUrl = cloneRemoteUrl().trim();
        if (!remoteUrl) {
          toast.error(t("directoryExplorerDialog.toast.cloneUrlRequired"));
          return;
        }
        const selection = cloneSelection();
        const run = props.runGitClone;
        if (!selection || !run) return;
        const recovery = cloneRecovery().start();
        if (!recovery) return;
        const controller = new AbortController();
        cloneController = controller;
        const identity = selectedGitIdentity();
        const result = await run({
          remoteUrl,
          destinationPath: target,
          gitIdentityId: identity && identity.id !== GLOBAL_IDENTITY_ID ? identity.id : undefined,
          providerAccount: identity?.account ?? undefined,
          selection,
          signal: controller.signal,
          onOperation: recovery.onOperation,
        }).finally(recovery.finish);
        if (result.status === "cancelled") return;
        setupRequired = result.status === "setup-required";
        selectedTarget = target;
      } else if (selectionToAdd.length > 0) {
        const added = await store.addProjects(selectionToAdd);
        if (added.length === 0) {
          failedToAdd();
          return;
        }
        toast.success(t("directoryExplorerDialog.toast.addedProjects", { count: added.length }));
        selectedPaths.set([]);
        handleClose();
        return;
      } else if (shouldCreateSelection) {
        await opencodeClient.createDirectory(target, { asProject: true });
      }
      if (capturedRuntime !== getRuntimeKey()) return;
      const project = await store.addProject(selectedTarget);
      if (!project) {
        failedToAdd();
        return;
      }
      const repository = existingRepository();
      const identity = selectedGitIdentity();
      if (!isCloneMode() && identityChosen() && identity && repository && repository.directory === selectedTarget && props.applyIdentityToRepository) {
        const outcome = await props.applyIdentityToRepository({
          directory: project.path,
          remoteName: repository.primaryRemote?.name ?? null,
          identity,
        });
        if (outcome.status === "failed" && outcome.reason !== "runtime") toast.warning(t("directoryExplorerDialog.existing.bindFailed"));
      }
      openProjectDraft(project.id, project.path);
      if (setupRequired) {
        if (props.mobileAppActions) props.mobileAppActions.openChanges();
        else snapshot(useUIStore).openContextSurface(project.path, "git");
        toast.warning(t("directoryExplorerDialog.clone.setupRequired"));
      }
    } catch (error) {
      if (capturedRuntime !== getRuntimeKey()) return;
      toast.error(t("directoryExplorerDialog.toast.failedToSelectDirectory"), {
        description: error instanceof Error ? error.message : t("directoryExplorerDialog.toast.unknownError"),
      });
    } finally {
      cloneController = null;
      isAddingProject.set(false);
    }
  };

  const browseToDisplayPath = (displayPath: string) => query.set(ensureBrowseDirectoryPath(displayPath));
  const browseToEntry = (entry: BrowseEntry) => query.set(appendBrowsePathSegment(resolvedQuery(), entry.name));
  const parentDisplayPath = () => getBrowseParentPath(browseDirectoryDisplayPath());
  const browseUp = () => {
    const parent = parentDisplayPath();
    if (parent) browseToDisplayPath(parent);
  };

  const selectView = (next: ExplorerView, displayPath?: string) => {
    requestedView.set(next);
    if (next === "clone") selectedPaths.set([]);
    highlightedIndex.set(0);
    if (displayPath) browseToDisplayPath(displayPath);
    if (next !== "opencode") focusPath();
  };

  const handleOpenInFinder = async () => {
    const access = fileSystemAccess();
    if (!access?.canRequestAccess || isOpeningFinder()) return;
    isOpeningFinder.set(true);
    try {
      const result = await access.requestAccess(targetPath());
      if (!result.success || !result.path) {
        if (result.error && result.error !== "Directory selection cancelled") {
          toast.error(t("directoryExplorerDialog.toast.failedToSelectDirectory"), { description: result.error });
        }
        return;
      }
      const accessResult = await access.startAccessing(result.path);
      if (!accessResult.success) {
        toast.error(t("directoryExplorerDialog.toast.failedToOpenDirectory"), {
          description: accessResult.error || t("directoryExplorerDialog.toast.desktopCouldNotGrantAccess"),
        });
        return;
      }
      await finalizeSelection(result.path);
    } catch (error) {
      toast.error(t("directoryExplorerDialog.toast.failedToSelectDirectory"), {
        description: error instanceof Error ? error.message : t("directoryExplorerDialog.toast.unknownError"),
      });
    } finally {
      isOpeningFinder.set(false);
    }
  };

  const moveHighlight = (direction: 1 | -1) => {
    const count = rows().length;
    highlightedIndex.set(direction === 1 ? Math.min(count - 1, highlightedIndex() + 1) : Math.max(0, highlightedIndex() - 1));
  };

  const spaceSelects = () => hasTrailingPathSeparator(resolvedQuery()) && !isCloneMode();
  const handlePathKey = ({ key, modifiers }: KeyEvent) => {
    if (pathComposing() || modifiers.altGraph) return;
    const apple = platform.os === "macos" || platform.os === "ios";
    const primary = apple ? modifiers.platform && !modifiers.control : modifiers.control && !modifiers.platform;
    if (key === "ArrowUp" && primary) browseUp();
    else if (key === "ArrowDown" || (key === "n" && modifiers.control && !modifiers.alt && !modifiers.platform)) moveHighlight(1);
    else if (key === "ArrowUp" || (key === "p" && modifiers.control && !modifiers.alt && !modifiers.platform)) moveHighlight(-1);
    else if (key === "Enter" && primary) void finalizeSelection(submitTarget());
    else if (key === "Enter") {
      const row = highlightedRow();
      if (row && !isLoading()) browseToEntry(row);
    } else if (key === " " && spaceSelects()) {
      const row = highlightedRow();
      if (canSelect() && row && !row.added) togglePathSelection(row.path);
    }
  };
  const pathKeys = ["ctrl+n", "ctrl+p", "up", "down", "mod+up", "enter", "mod+enter"] as const;

  const showHiddenToggle = () => (
    <Tooltip side="top" content={<Text>{t("directoryExplorerDialog.toggle.showHidden")}</Text>}>
      <Button
        testID={part(props.testID, "show-hidden")}
        variant="ghost"
        size="sm"
        pressed={showHidden()}
        onPress={() => showHidden.set(!showHidden())}
        accessibilityLabel={t("directoryExplorerDialog.toggle.showHidden")}
        class={`size-7 shrink-0 px-0 ${showHidden() ? "" : "text-muted-foreground"}`}
      >
        {showHidden() ? <Icon name="eye" class="size-4" /> : <Icon name="eye-off" class="size-4" />}
      </Button>
    </Tooltip>
  );

  const renderIdentityPicker = (triggerClass: string, iconOnly = false) =>
    availableGitIdentities().length ? (
      <IdentityDropdown
        activeProfile={selectedGitIdentity() ?? null}
        identities={availableGitIdentities()}
        onSelect={(identity: GitIdentityProfile) => identityChoice.set({ key: identityChoiceKey(), id: identity.id })}
        isApplying={isConfirming()}
        applicability={identityApplicabilityOf}
        triggerClass={triggerClass}
        iconOnly={iconOnly}
        menuAlign={iconOnly ? "end" : "start"}
      />
    ) : null;

  const existingRepositoryIdentity = () => (view() === "folder" && existingRepository() ? renderIdentityPicker("max-w-48") : null);

  const FIELD_CLASS = "h-8 flex-row items-center gap-0.5 rounded-md bg-surface-elevated px-0.5";
  const FIELD_INPUT_CLASS = "min-w-0 flex-1 font-mono";

  const fieldsSection = () =>
    isOpenCodeView() ? null : (
      <View testID={part(props.testID, "fields")} class={`flex flex-col gap-1.5 pb-2 ${isMobile() ? "pt-0" : "ps-3 pe-11 pt-2"}`}>
        {isCloneMode() ? (
          <>
            <GitOperationStatus
              entry={cloneRecovery().entry}
              onRefresh={() => void cloneRecovery().refresh()}
              onCancel={() => void cloneRecovery().cancel()}
            />
            <View class={FIELD_CLASS} style={{ direction: "ltr" }}>
              <Input
                testID={part(props.testID, "clone-url")}
                size="compact"
                bare
                value={cloneRemoteUrl()}
                disabled={isConfirming()}
                onChange={(value) => cloneRemoteUrl.set(value)}
                placeholder={t("directoryExplorerDialog.clone.remoteUrlPlaceholder")}
                label={t("directoryExplorerDialog.clone.remoteUrlPlaceholder")}
                class={`${FIELD_INPUT_CLASS} px-2`}
              />
              {isMobile() ? null : renderIdentityPicker("shrink-0 gap-0.5 px-1.5", true)}
            </View>
            {isMobile() ? <View>{renderIdentityPicker("max-w-full")}</View> : null}
            {cloneRemoteUrl().trim() && selectedGitIdentity() && !cloneSelection() ? (
              <Text class="text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.clone.identityMismatch")}</Text>
            ) : null}
          </>
        ) : null}
        <View class={`${FIELD_CLASS} ${isMobile() ? "border border-oc-edge" : ""}`} style={{ direction: "ltr" }}>
          <Tooltip side="top" content={<Text>{t("directoryExplorerDialog.browse.parentDirectory")}</Text>}>
            <Button
              testID={part(props.testID, "parent")}
              variant="ghost"
              size="sm"
              disabled={!parentDisplayPath() || isConfirming()}
              onPress={browseUp}
              accessibilityLabel={t("directoryExplorerDialog.browse.parentDirectory")}
              class="size-7 shrink-0 px-0 text-muted-foreground"
            >
              <Icon name="arrow-up" class="size-4" />
            </Button>
          </Tooltip>
          <View class="relative min-w-0 flex-1">
            <BaseInput
              testID={part(props.testID, "path")}
              autoFocus={props.open && !isMobile()}
              ref={(ref) => { pathInput = ref; }}
              value={query()}
              disabled={isConfirming()}
              readonly={isConfirming()}
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="none"
              submitBehavior="submit"
              onChange={({ value }) => {
                const next = normalizeSeparators(value);
                query.set(next.includes("/") ? resolveBrowseQuery(next, browsedFolder()) : next);
              }}
              captureKeys={pathComposing() ? "none" : spaceSelects() ? [...pathKeys, "space"] : pathKeys}
              onKeyDown={handlePathKey}
              onCompositionChange={({ composing }) => pathComposing.set(composing)}
              onFocus={() => pathFocused.set(true)}
              onBlur={() => {
                pathComposing.set(false);
                pathFocused.set(false);
              }}
              placeholder={t("directoryExplorerDialog.pathInput.placeholder")}
              accessibilityLabel={t("directoryExplorerDialog.pathInput.placeholder")}
              class={`${FIELD_INPUT_CLASS} h-7 bg-transparent px-1 ${isMobile() ? "text-[16px]" : "text-[14px]"} placeholder:text-muted-foreground ${showPathPreview() ? "text-transparent" : ""}`}
            />
            {showPathPreview() ? (
              <View accessibilityElementsHidden class="pointer-events-none absolute inset-0 flex-row items-center justify-end overflow-hidden px-1">
                <Text class="min-w-full shrink-0 whitespace-nowrap font-mono text-[16px] text-foreground">{query()}</Text>
              </View>
            ) : null}
          </View>
          {showHiddenToggle()}
        </View>
      </View>
    );

  const renderSelectionBox = (path: string) => {
    const selected = selectedPaths().includes(path);
    return (
      <Tooltip side="top" content={<Text>{t("directoryExplorerDialog.browse.selectForAdd")}</Text>}>
        <View
          role="button"
          accessibilityLabel={t("directoryExplorerDialog.browse.selectForAdd")}
          accessibilityState={{ pressed: selected }}
          onPress={() => togglePathSelection(path)}
          class={`flex shrink-0 text-muted-foreground transition-colors hover:text-foreground ${isMobile() ? "-my-3 -ms-2.5 px-2.5 py-3" : ""}`}
        >
          {selected ? <Icon name="checkbox" class="size-4 text-primary" /> : <Icon name="checkbox-blank" class="size-4" />}
        </View>
      </Tooltip>
    );
  };

  const renderRow = (row: { key: string; path: string; index: number; selectable: boolean; onActivate: () => void; children: JSX.Element }) => {
    const isActive = () => row.index === highlightedIndex();
    return (
      <View
        testID={part(props.testID, `row-${row.index}`)}
        role="button"
        accessibilityLabel={row.key}
        focusable
        onMouseEnter={() => highlightedIndex.set(row.index)}
        onFocus={() => highlightedIndex.set(row.index)}
        onPress={row.onActivate}
        onLayout={({ bounds }) => rowBoxes.set(row.index, { y: bounds.origin.y, height: bounds.size.height })}
        class={`w-full flex-row items-center gap-2 rounded-lg px-2.5 text-start transition-colors ${isMobile() ? "min-h-11" : "h-[30px]"} ${
          isActive() && !isMobile() ? "bg-interactive-selection text-interactive-selection-foreground" : ""
        }`}
      >
        {row.selectable && (isActive() || isMobile() || selectionPaths().length > 0) ? (
          renderSelectionBox(row.path)
        ) : (
          <Icon name="folder-6" class="size-4 shrink-0 text-muted-foreground" />
        )}
        {row.children}
      </View>
    );
  };

  const folderRows = () => (
    <View class="gap-0.5">
      {rows().map((row, index) =>
        renderRow({
          key: row.name,
          path: row.path,
          index,
          selectable: canSelect() && !row.added,
          onActivate: () => {
            if (!isLoading()) browseToEntry(row);
          },
          children: (
            <>
              <Text class={`min-w-0 flex-1 truncate text-start text-foreground ${isMobile() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]"}`}>{row.name}</Text>
              {row.linkTarget ? (
                <Tooltip
                  side="top"
                  content={<Text>{t("directoryExplorerDialog.browse.linkTarget", { path: formatPath(row.linkTarget.path, explorerRootDirectory()) })}</Text>}
                >
                  <View class="min-w-0 max-w-[40%] shrink flex-row items-center gap-1 text-muted-foreground">
                    <Icon name="arrow-right" class="size-3.5 shrink-0" />
                    <Text class="truncate text-[12.5px] leading-[18px] text-muted-foreground">{row.linkTarget.label}</Text>
                  </View>
                </Tooltip>
              ) : null}
              {row.added ? (
                <Text class={`text-muted-foreground ${isMobile() ? "text-[16px] leading-[23px]" : "text-[12.5px] leading-[18px]"}`}>{t("directoryExplorerDialog.browse.addedBadge")}</Text>
              ) : view() === "folder" && (!isMobile() || props.onProjectAdded) ? (
                <Button
                  testID={part(props.testID, `row-${index}-add`)}
                  variant="ghost"
                  size="xs"
                  onPress={() => void handleQuickAdd(row.path)}
                  disabled={isConfirming()}
                  class={`text-muted-foreground hover:text-foreground ${index !== highlightedIndex() && !isMobile() ? "opacity-0 focus-visible:opacity-100" : ""}`}
                  label={t("directoryExplorerDialog.browse.quickAdd")}
                />
              ) : null}
              <Icon name="arrow-right-s" class="size-3.5 shrink-0 text-muted-foreground" />
            </>
          ),
        }),
      )}
    </View>
  );

  const openCodeRows = () => (
    <View class="gap-0.5">
      {openCodeProjects().map((project, index) =>
        renderRow({
          key: project.name,
          path: project.path,
          index,
          selectable: true,
          onActivate: () => togglePathSelection(project.path),
          children: (
            <View class="min-w-0 flex-1 flex-row items-baseline gap-1.5">
              <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{project.name}</Text>
              <Text class="min-w-0 truncate text-[12.5px] leading-[18px] text-muted-foreground" style={{ writingDirection: "ltr" }}>
                {formatPath(project.parent, explorerRootDirectory())}
              </Text>
            </View>
          ),
        }),
      )}
    </View>
  );

  const emptyMessage = (text: string) => (
    <View testID={part(props.testID, "empty")} class="px-4 py-10">
      <Text class="text-center text-[13.5px] leading-[20px] text-muted-foreground">{text}</Text>
    </View>
  );

  const browseBody = () => {
    const reason = browseErrorReason();
    if (isLoadingSlowly()) return emptyMessage(t("directoryExplorerDialog.browse.loading"));
    if (reason && reason !== "not-found") {
      return (
        <View testID={part(props.testID, "error")} class="flex flex-col items-center gap-3 px-4 py-10">
          <Text class="text-center text-[13.5px] leading-[20px] text-status-error">
            {reason === "os-permission" ? t("directoryExplorerDialog.browse.permissionDenied") : t("directoryExplorerDialog.browse.loadFailed")}
          </Text>
          <View class="flex-row items-center gap-2">
            {reason === "os-permission" && canRequestAccess() ? (
              <Button size="xs" onPress={() => void handleOpenInFinder()} disabled={isOpeningFinder()} label={t("directoryExplorerDialog.browse.grantAccess")} />
            ) : null}
            <Button
              testID={part(props.testID, "retry")}
              variant="outline"
              size="xs"
              onPress={() => browseReloadKey.set(browseReloadKey() + 1)}
              label={t("directoryExplorerDialog.browse.retry")}
            />
          </View>
        </View>
      );
    }
    if (rows().length > 0) return folderRows();
    if (isLoading()) return null;
    return emptyMessage(
      shouldCreateTarget() && view() === "folder"
        ? t("directoryExplorerDialog.browse.willCreate", { name: formatPath(targetPath(), explorerRootDirectory()) })
        : t("directoryExplorerDialog.browse.empty"),
    );
  };

  const listCaption = () =>
    isOpenCodeView() ? t("directoryExplorerDialog.opencode.caption") : isCloneMode() ? t("directoryExplorerDialog.clone.into") : null;

  const browseMemory = () =>
    browseListMemory({
      runtimeKey: runtimeKey(),
      openCodeView: isOpenCodeView(),
      browseDirectory: browseDirectoryAbsolutePath(),
      filter: browseFilterQuery(),
      showHidden: showHidden(),
      listedDirectory: listing().directory,
      loading: isLoading(),
      failed: Boolean(browseErrorReason()),
    });

  const resultsSection = () => (
    <>
      {listCaption() ? (
        <Text
          testID={part(props.testID, "caption")}
          class={`px-2.5 pb-1 text-[12.5px] leading-[18px] text-muted-foreground ${isMobile() ? "" : "ms-2"} ${isOpenCodeView() && !isMobile() ? "pt-3 pe-9" : ""}`}
        >
          {listCaption()}
        </Text>
      ) : null}
      <ScrollableOverlay
        frameTestID={part(props.testID, "list")}
        memoryKey={browseMemory().key}
        memoryReady={browseMemory().ready}
        outerClass="min-h-0 flex-1"
        contentClass={`pb-1 ${isMobile() ? "" : "px-2"}`}
        ref={(ref) => {
          scroller = ref;
        }}
        onScroll={(event) => {
          viewport.offset = event.offset.y;
          viewport.height = event.size.height;
        }}
      >
        {isOpenCodeView() ? openCodeRows() : browseBody()}
      </ScrollableOverlay>
    </>
  );

  const footerHints = () => (
    <View testID={part(props.testID, "hints")} class="flex h-5 min-w-0 flex-row flex-wrap items-center gap-x-3 overflow-hidden">
      <View class="flex-row items-center gap-1">
        <Icon name="arrow-up-s" class="h-3.5 w-3.5 text-muted-foreground" />
        <Icon name="arrow-down-s" class="-ms-1 h-3.5 w-3.5 text-muted-foreground" />
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.navigate")}</Text>
      </View>
      <View class="flex-row items-center gap-1">
        <Icon name="corner-down-left" class="h-3.5 w-3.5 text-muted-foreground" />
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.open")}</Text>
      </View>
      {canSelect() ? (
        <View class="flex-row items-center gap-1">
          <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.shortcut.space")}</Text>
          <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.select")}</Text>
        </View>
      ) : null}
      <View class="flex-row items-center gap-1">
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{submitModifierLabel()}</Text>
        <Icon name="corner-down-left" class="h-3.5 w-3.5 text-muted-foreground" />
        <Text class="whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">{t("directoryExplorerDialog.footer.add")}</Text>
      </View>
    </View>
  );

  const submitButton = () => (
    <Button
      testID={part(props.testID, "submit")}
      size="sm"
      disabled={isCloneMode() ? !canSubmitClone() : !canAddProject()}
      onPress={() => void finalizeSelection(submitTarget())}
      accessibilityLabel={submitActionLabel()}
      class={isMobile() ? "min-w-0 flex-1" : "min-w-0 max-w-72"}
    >
      <Text class="truncate">{submitActionLabel()}</Text>
    </Button>
  );

  const finderButton = () =>
    canRequestAccess() && view() === "folder" ? (
      <Button
        testID={part(props.testID, "finder")}
        variant="ghost"
        size="sm"
        onPress={() => void handleOpenInFinder()}
        disabled={isConfirming() || isOpeningFinder()}
        class="shrink-0"
        label={isOpeningFinder() ? t("directoryExplorerDialog.actions.openingFinder") : props.directoryPickerLabel ?? ""}
      />
    ) : null;

  const places = (): Place[] => {
    const root = explorerRootDirectory();
    const list: Place[] = ["~/", ...projectBrowsePlaces(projects(), root)].map((place) => ({
      key: place,
      label: place === "~/" ? t("directoryExplorerDialog.browse.home") : lastPathSegment(place),
      icon: place === "~/" ? "home" : "folder-6",
      pressed:
        view() === "folder" && trimTrailingSeparators(browseDirectoryAbsolutePath()) === trimTrailingSeparators(displayPathToAbsolutePath(place, root)),
      onSelect: () => selectView("folder", place),
    }));
    if (!isVSCode()) {
      list.push({
        key: "clone",
        label: t("directoryExplorerDialog.actions.cloneRepository"),
        icon: "git-branch",
        pressed: isCloneMode(),
        onSelect: () => selectView("clone"),
        startsGroup: true,
      });
    }
    if (openCodeProjects().length > 0) {
      list.push({ key: "opencode", label: t("directoryExplorerDialog.opencode.title"), icon: "history", pressed: isOpenCodeView(), onSelect: () => selectView("opencode") });
    }
    return list;
  };

  const placeIcon = (icon: PlaceIcon) => {
    switch (icon) {
      case "home":
        return PLACE_ICONS.home();
      case "git-branch":
        return PLACE_ICONS["git-branch"]();
      case "history":
        return PLACE_ICONS.history();
      default:
        return PLACE_ICONS["folder-6"]();
    }
  };

  return isMobile() ? (
      <MobileOverlayPanel
        testID={props.testID}
        open={props.open}
        onClose={handleClose}
        title={t("directoryExplorerDialog.actions.addProject")}
        class="h-[85%] max-h-[720px]"
        scrollContent={false}
        contentMaxHeight={720}
        footer={
          <View class="flex flex-col gap-2">
            {existingRepositoryIdentity()}
            <View class="flex-row gap-2">
              {finderButton()}
              {submitButton()}
            </View>
          </View>
        }
      >
        <View class="flex min-h-0 flex-1 flex-col">
          <Scroll horizontal class="-mx-1 shrink-0" contentClass="flex-row gap-1.5 px-1 pb-2">
            {places().map((place) => (
              <Button
                testID={part(props.testID, `place-${place.key}`)}
                variant="chip"
                size="lg"
                pressed={place.pressed}
                onPress={place.onSelect}
                class="shrink-0"
                label={place.label}
              />
            ))}
          </Scroll>
          {fieldsSection()}
          {resultsSection()}
        </View>
      </MobileOverlayPanel>
    ) : (
      <Dialog open={props.open} onOpenChange={(value) => (value ? props.onOpenChange(true) : handleClose())}>
        <DialogContent
          testID={props.testID}
          autoFocus={false}
          accessibilityLabel={t("directoryExplorerDialog.actions.addProject")}
          accessibilityDescription={t("directoryExplorerDialog.description")}
          class="h-[576px] max-h-[80%] w-[720px] max-w-full flex-row gap-0 overflow-hidden p-0"
        >
          <View testID={part(props.testID, "places")} class="w-44 shrink-0 flex-col gap-0.5 bg-surface-muted p-2 max-sm:w-32">
            <DialogTitle class="px-2 pb-2.5 pt-1.5">{t("directoryExplorerDialog.actions.addProject")}</DialogTitle>
            <DialogDescription class="hidden">{t("directoryExplorerDialog.description")}</DialogDescription>
            {places().map((place) => (
              <View
                testID={part(props.testID, `place-${place.key}`)}
                role="button"
                accessibilityLabel={place.label}
                accessibilityState={{ pressed: place.pressed }}
                onPress={place.onSelect}
                class={`h-[30px] shrink-0 flex-row items-center gap-2 rounded-lg px-2 transition-colors ${place.startsGroup ? "mt-3" : ""} ${
                  place.pressed ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {placeIcon(place.icon)}
                <Text class="min-w-0 truncate text-start text-[13.5px] leading-[20px]">{place.label}</Text>
              </View>
            ))}
          </View>
          <View class="flex min-w-0 flex-1 flex-col">
            {fieldsSection()}
            {resultsSection()}
            <View testID={part(props.testID, "footer")} class="shrink-0 flex-row items-center gap-2 py-2.5 pe-3 ps-4">
              <View class="min-w-0 flex-1">{existingRepositoryIdentity() ?? (isOpenCodeView() ? null : footerHints())}</View>
              {finderButton()}
              {submitButton()}
            </View>
          </View>
        </DialogContent>
      </Dialog>
    );
}
