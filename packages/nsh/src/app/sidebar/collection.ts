import type { DirectorySessions } from "openchamber-native";
import { computed, effect, signal, untracked, type Accessor, type Signal } from "nsh";

import type { WorktreeMetadata } from "@/types/worktree";
import type { Session } from "@/lib/opencode/model";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import {
  resolveSessionWorktreeMenuProject,
  startSessionWorktreeMenuLoad,
  type RawWorktreesByProjectScope,
  type StartSessionWorktreeMenuLoadArgs,
} from "@/components/session/sidebar/sessionWorktreeMenu";
import { publishSessionWorktreeMenuLoader } from "@/components/session/sidebar/sessionWorktreeMenuLoader";
import { recordWorktreesSeen } from "@/components/session/sidebar/projects/worktreeFirstSeen";
import { isPinnedZoneRowKey, PROJECTS_CAPTION_COLLAPSE_KEY, type SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { saveSidebarSections } from "@/components/session/sidebar/sections/sectionActions";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectoryRoots";
import { getPinnedSessionKey, isSessionPinnedInMetadata } from "@/lib/sessionPins";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { resolveGlobalSessionDirectory } from "@/stores/globalSessionStructure";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { isSessionDirectoryAdmitted } from "@/sync/session-admission-rule";
import { resolveProjectRef } from "@/lib/worktreeSessionCreator";
import {
  listProjectWorktrees,
  partitionWorktreesByRegisteredProject,
  worktreeMapsEqual,
} from "@/lib/worktrees/worktreeManager";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useGitStore } from "@/stores/useGitStore";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { rankByLatestActivity } from "@/components/session/sidebar/list/projectSort";
import { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import { buildSessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import { useArchivedAutoFolders } from "@/components/session/sidebar/folders/useArchivedAutoFolders";
import { useSidebarRemoteWorks } from "@/components/session/sidebar/list/useSidebarRemoteWorks";
import { buildMultiRunIndex } from "@/lib/multirun/runs";
import { normalizePath } from "@/lib/pathNormalization";
import { resolveSidebarGrouping, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { SearchScope } from "@/lib/search/omniQuery";

import type { SessionFoldersView } from "../../ui/session-bulk-actions";
import { useSessionProjectCollection } from "../../ported/components/session/sidebar/list/sessionCollection";
import { bindNativeSidebarLists, nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { useSessionGrouping } from "../../ported/components/session/sidebar/projects/useSessionGrouping";
import { retainSidebarRows } from "../../ported/components/session/sidebar/retainSidebarRows";
import { filesystemHome } from "../../sources/filesystem-home";
import { memo, select } from "../../state/bind";
import { trace, tracing } from "../../testbuild/trace";
import { useHook } from "../../state/hooks/use-hook";
import type { SessionProjectCollectionModel, SessionProjectCollectionProps } from "../../ui/session-project-collection";
import type { SessionProjectScrollerActions, SessionProjectScrollerModel } from "../../ui/session-project-scroller";
import type { SessionSidebarProps } from "../../ui/session-sidebar";
import type { SessionTreeItemProps } from "../../ui/session-tree-item";
import type { DraftOptions } from "./actions";
import { archiveData, buildArchiveData } from "./archive-data";
import { coalesceSidebarEntries, parentsWithChildren, sidebarArchivedSessions, sidebarSessionEntries, unknownSessionDirectories, type SidebarNative } from "./native-source";
import { expandedSessionIds, isWorkExpanded, type sidebarProjectView } from "./project-view";
import { liveTurns, turnActivity } from "../session-switcher/switcher-status";
import { sidebarRowBindings, sessionTreeItemFolders } from "./row-bindings";
import { isSubagentSession, isWorkflowAgentSession } from "./session-lineage";
import { sidebarFolders } from "./folders";
import type { SidebarPages } from "./pages";
import { sidebarSessionActions } from "./session-actions";
import { SidebarWorktreeWorkRow } from "./worktree-work";
import { sidebarSearch } from "./search";
import { sidebarSearchRow } from "./search-rows";
import { sidebarZones } from "./zones";

type Topology = NonNullable<SessionSidebarProps["topology"]>;
export type SidebarProject = Topology["projects"][number];
type ScrollerActions = SessionProjectCollectionProps["scrollerActions"];
type Row<K extends SessionSidebarRow["kind"]> = Extract<SessionSidebarRow, { kind: K }>;

export type SidebarCollectionInput = {
  native: Accessor<SidebarNative | null>;
  projects: Accessor<SidebarProject[]>;
  activeProjectId: Accessor<string | null>;
  homeDirectory: Accessor<string | null>;
  searching: Accessor<boolean>;
  isVisible: Accessor<boolean>;
  /** The trimmed query and the effective scope, React's `view.searchText` and `view.searchScope`. */
  searchText: Accessor<string>;
  searchScope: Accessor<SearchScope>;
  mobileVariant: Accessor<boolean>;
  pages: SidebarPages;
  view: ReturnType<typeof sidebarProjectView>;
  onSessionSelected?: (sessionId: string) => void;
  setActiveProjectIdOnly: (id: string) => void;
  setSessionSwitcherOpen: (open: boolean) => void;
  openNewSessionDraft: (options: DraftOptions) => void;
};

const NO_UNRESOLVED: ReadonlySet<string> = new Set();
const sameRuns = (left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): boolean => (
  left.size === right.size && [...left].every(([id, key]) => right.get(id) === key)
);
const sameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean => (
  left.size === right.size && [...left].every((value) => right.has(value))
);
const ignore = (): undefined => undefined;
const NO_STATUS = new Map();

const isGroupWork = (group: SessionGroup): boolean => (
  !group.isMain && group.isArchivedBucket !== true && (Boolean(group.space) || Boolean(group.machine) || group.worktree !== null)
);
const isListedChildSession = (session: Session, showSubagentSessions: boolean): boolean => (
  !isWorkflowAgentSession(session) && (showSubagentSessions || !isSubagentSession(session))
);
const listedChildren = (node: SessionNode, showSubagentSessions: boolean): readonly SessionNode[] => (
  node.children.some((child) => !isListedChildSession(child.session, showSubagentSessions))
    ? node.children.filter((child) => isListedChildSession(child.session, showSubagentSessions))
    : node.children
);

type NativeRequests = {
  directories: Set<string>;
  projectDirectories: Set<string>;
  pendingGit: Signal<number>;
  rootBatchSettled: Signal<boolean>;
  firstPreview: Signal<"waiting" | "pending" | "done">;
  firstVisibleSession: Signal<boolean>;
  previewFrameReleased: Signal<boolean>;
  parents: Set<string>;
  checked: Set<string>;
};

function followNativeLoads(input: SidebarCollectionInput, goneDirectories: Signal<Set<string>>, baseKnown: Accessor<ReadonlySet<string>>) {
  effect(() => {
    const native = input.native();
    if (!native) return;
    const entries = coalesceSidebarEntries(() => native, () => native.sessions().entries);
    const sessions = computed(() => ({ entries: sidebarSessionEntries(entries()) }));
    if (tracing("sidebar")) effect(() => trace("sidebar", "workspace-sessions", native.sessions().entries.map((entry) => ({ directory: entry.directory, items: entry.items.length }))));
    const active = select(useGlobalSessionsStore, (state) => state.activeSessions);
    return bindNativeSidebarLists({
      seed: (loaded) => {
        if (!native.connection()) return [];
        const pending = new Set(input.projects().map((project) => project.normalizedPath)
          .filter((directory) => !loaded.has(directory)));
        if (!pending.size) return [];
        return active().filter((session) => {
          const directory = normalizePath(session.directory);
          return directory && pending.has(directory);
        });
      },
      sessions,
      git: native.git,
      home: filesystemHome,
      partitionWorktrees: partitionWorktreesByRegisteredProject,
    });
  });
  const requested = new WeakMap<SidebarNative, { connection: string; requests: NativeRequests }>();
  const requestsOf = (native: SidebarNative, connection: string): NativeRequests => {
    const known = requested.get(native);
    if (known?.connection === connection) return known.requests;
    const requests: NativeRequests = {
      directories: new Set(), projectDirectories: new Set(), pendingGit: signal(0),
      rootBatchSettled: signal(false), firstPreview: signal("waiting"), parents: new Set(), checked: new Set(),
      firstVisibleSession: signal(false), previewFrameReleased: signal(false),
    };
    requested.set(native, { connection, requests });
    return requests;
  };
  const connected = (): { native: SidebarNative; requests: NativeRequests } | null => {
    const native = input.native();
    const connection = native?.connection();
    if (native && !connection) requested.delete(native);
    return native && connection ? { native, requests: requestsOf(native, connection) } : null;
  };
  effect(() => {
    const current = connected();
    if (!current) return;
    void current.native.loadOpencodeProjects().catch(ignore);
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { directories, firstPreview } } = current;
    if (firstPreview() !== "waiting" || directories.size > 0) return;
    const project = input.projects().find(({ id }) => id === input.activeProjectId())?.normalizedPath;
    const directory = normalizePath(project ?? native.selectedDirectory());
    if (!directory || !baseKnown().has(directory)) return;
    firstPreview.set("pending");
    void native.loadPreview(directory).catch(ignore).finally(() => firstPreview.set("done"));
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { projectDirectories, pendingGit, firstPreview, previewFrameReleased } } = current;
    // Keep topology publication off the preview's first visible frame.
    if (firstPreview() !== "waiting" && !previewFrameReleased()) return;
    const pending = [...new Set(input.projects().map(({ normalizedPath }) => normalizedPath))]
      .filter((directory) => !projectDirectories.has(directory));
    if (pending.length === 0) return;
    pending.forEach((directory) => projectDirectories.add(directory));
    pendingGit.update((count) => count + pending.length);
    for (const directory of pending) {
      void native.loadGit(directory).catch(ignore).finally(() => pendingGit.update((count) => count - 1));
    }
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests } = current;
    if (requests.firstPreview() !== "done" || requests.previewFrameReleased()) return;
    if (!input.isVisible() || !untracked(native.sessions).entries.some((entry) => entry.items.length > 0)) {
      requests.previewFrameReleased.set(true);
      return;
    }
    // A collapsed group, an empty viewport, or a backgrounded window must
    // not stall the complete root load while waiting for a visible row.
    if (!requests.firstVisibleSession()) {
      const timeout = setTimeout(() => requests.previewFrameReleased.set(true), 1_000);
      return () => clearTimeout(timeout);
    }
    let next: number | undefined;
    const first = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => requests.previewFrameReleased.set(true));
    });
    const timeout = setTimeout(() => requests.previewFrameReleased.set(true), 1_000);
    return () => {
      cancelAnimationFrame(first);
      if (next !== undefined) cancelAnimationFrame(next);
      clearTimeout(timeout);
    };
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { directories, pendingGit, projectDirectories, rootBatchSettled, firstPreview, previewFrameReleased } } = current;
    // Workspace Git publishes its topology before each promise settles. Wait
    // for all registered roots so discovered worktrees enter the same batch.
    if (pendingGit() > 0 || firstPreview() === "pending" || (firstPreview() === "done" && !previewFrameReleased()) ||
        input.projects().some(({ normalizedPath }) => !projectDirectories.has(normalizedPath))) return;
    const scopes = [...baseKnown()].filter((directory) => !directories.has(directory));
    if (scopes.length === 0) return;
    const activeProject = input.projects().find((project) => project.id === input.activeProjectId())?.normalizedPath;
    const first = scopes.findIndex((directory) => directory === activeProject);
    if (first > 0) scopes.unshift(...scopes.splice(first, 1));
    scopes.forEach((directory) => directories.add(directory));
    trace("sidebar", "load-sessions", scopes);
    void native.loadSessions(scopes).then((failed) => {
      failed.forEach((directory) => directories.delete(directory));
      trace("sidebar", "load-sessions-done", { scopes, failed });
    }).catch((error: unknown) => {
      scopes.forEach((directory) => directories.delete(directory));
      trace("sidebar", "load-sessions-failed", { scopes, error: String(error) });
    }).finally(() => rootBatchSettled.set(true));
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { parents, rootBatchSettled } } = current;
    if (input.projects().length > 0 && !rootBatchSettled()) return;
    const ids = expandedSessionIds(input.view.expandedParents()).filter((id) => !parents.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => parents.add(id));
    void native.loadChildren(ids).catch(() => ids.forEach((id) => parents.delete(id)));
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { checked } } = current;
    const candidates = unknownSessionDirectories(native.sessions().entries, baseKnown()).filter((directory) => !checked.has(directory));
    if (candidates.length === 0) return;
    candidates.forEach((directory) => checked.add(directory));
    void native.checkFolders(candidates).then((gone) => {
      const next = new Set([...untracked(goneDirectories)].filter((directory) => !candidates.includes(directory)));
      gone.forEach((directory) => next.add(directory));
      goneDirectories.set(next);
    }).catch(() => candidates.forEach((directory) => checked.delete(directory)));
  });
  return () => {
    const current = untracked(connected);
    if (current && !untracked(current.requests.firstVisibleSession)) current.requests.firstVisibleSession.set(true);
  };
}

type GroupProps = SessionProjectCollectionModel["groupProps"];
type ListedChildrenFor = (node: SessionNode) => readonly SessionNode[];

type TreeItemExtras = { listedChildrenFor: ListedChildrenFor } & ReturnType<typeof sidebarSessionActions>
  & Required<Pick<SessionTreeItemProps, "rowBindings" | "createFolder" | "expandParentFolder">>;

const withTreeItemExtras = (props: GroupProps, extras: TreeItemExtras): GroupProps => {
  const extended: GroupProps & TreeItemExtras = { ...props, ...extras };
  return extended;
};

const arrayMove = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

type ScrollerExtras = Pick<SessionProjectScrollerModel, "pages" | "savedSectionIds" | "isWorktreeWork" | "isPinnedZoneRow" | "worktreeWorkRow" | "searchRow">;
const withScrollerExtras = (model: SessionProjectCollectionModel, extras: ScrollerExtras): SessionProjectCollectionModel => {
  const extended: SessionProjectCollectionModel & ScrollerExtras = { ...model, ...extras };
  return extended;
};
const toggledKey = (current: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

export function sidebarCollection(input: SidebarCollectionInput) {
  const goneDirectories = signal<Set<string>>(new Set());
  const order = select(useSessionDisplayStore, (state) => state.projectSortOrder);
  const sidebarGrouping = select(useSessionDisplayStore, resolveSidebarGrouping);
  const showSubagentSessions = select(useSessionDisplayStore, (state) => state.showSubagentSessions);
  const sessionBatchSize = select(useSessionDisplayStore, (state) => state.sessionBatchSize);
  const worktreeMetadata = select(useSessionUIStore, (state) => state.worktreeMetadata);
  // Read as an NSH accessor: through the hook bridge (useSyncExternalStore) the lists never updated
  // after the first read, so the loaded sessions never reached the rows.
  const lists = nativeSidebarLists;
  const worktreesByProject = memo((): Map<string, WorktreeMetadata[]> => partitionWorktreesByRegisteredProject(
    input.projects().map((project) => ({ path: project.normalizedPath })),
    lists().worktreesByProject,
  ));
  const branches = memo(() => new Map(lists().branches));
  const baseKnown = memo((): ReadonlySet<string> => {
    const directories = new Set(input.projects().map(({ normalizedPath }) => normalizedPath));
    for (const project of input.projects()) {
      for (const worktree of worktreesByProject().get(project.normalizedPath) ?? []) directories.add(worktree.path);
    }
    return directories;
  }, sameSet);
  const knownDirectories = memo(() => new Set([...baseKnown(), ...goneDirectories()]), sameSet);
  const onVisibleSessionRow = followNativeLoads(input, goneDirectories, baseKnown);

  const storedPins = select(useSessionPinnedStore, (state) => state.ids);
  const pinnedSessionIds = memo((): Set<string> => {
    const runtimeKey = getRuntimeKey();
    const ids = new Set(storedPins());
    for (const session of lists().sessions) {
      if (!session.directory || !isSessionPinnedInMetadata(session)) continue;
      const key = getPinnedSessionKey(runtimeKey, session.directory, session.id);
      if (key) ids.add(key);
    }
    return ids;
  }, sameSet);
  const collection = useHook(() => useSessionProjectCollection({
    knownDirectories: knownDirectories(), isVSCode: false, isVisible: true, searchActive: input.searching(), projectSortOrder: order(),
    pinnedSessionIds: pinnedSessionIds(),
  }));
  const emptyArchive: readonly DirectorySessions[] = [];
  const archivedEntries = coalesceSidebarEntries(input.native, () => input.native()?.archived().entries ?? emptyArchive);
  const archived = memo(() => sidebarArchivedSessions(archivedEntries()));
  const authoritativeProjects = memo(() => {
    const projects = input.native()?.opencodeProjects();
    return projects?.loaded ? projects.items : [];
  });
  const remote = useHook(() => useSidebarRemoteWorks(input.projects(), false));
  const ownership = memo(() => createSessionOwnershipIndex(
    collection().sessions, input.projects(), worktreesByProject(), false, archived(), authoritativeProjects(), remote().spaceList,
    collection().nestedSessionOwners, remote().machineWorks.ownership, remote().machineEvidence, goneDirectories(),
  ));
  const archivePageOpen = select(useUIStore, (state) => state.isArchivePageOpen);
  const archivedLoaded = memo(() => {
    const loaded = new Set(archivedEntries().map((entry) => normalizePath(entry.directory)));
    return collection().hasAuthoritativeGlobalSessions && [...lists().loadedDirectories].every((directory) => loaded.has(normalizePath(directory)));
  });
  effect(() => {
    if (!archivePageOpen()) return;
    const owners = ownership().bySessionId;
    const projects = input.projects();
    const worktrees = worktreesByProject();
    archiveData.set(buildArchiveData({
      archived: archived(),
      active: collection().sessions,
      projects: input.projects(),
      ownerOf: (sessionId) => owners.get(sessionId),
      admitted: (session) => isSessionDirectoryAdmitted(resolveGlobalSessionDirectory(session), projects, worktrees),
      homeDirectory: input.homeDirectory(),
      loaded: archivedLoaded(),
    }));
  });
  const runIndex = memo(() => buildMultiRunIndex(
    collection().rootSessions,
    (session) => normalizePath(worktreeMetadata().get(session.id)?.projectDirectory ?? session.directory ?? null),
  ));
  const runKeyBySessionId = memo((): ReadonlyMap<string, string> => runIndex().runKeyBySessionId, sameRuns);
  const grouping = useHook(() => useSessionGrouping({
    homeDirectory: input.homeDirectory(),
    worktreeMetadata: worktreeMetadata(),
    pinnedSessionIds: pinnedSessionIds(),
    sessionOrderRanks: collection().sessionOrderRanks,
    gitBranches: branches(),
    isVSCode: false,
    sessionById: collection().sessionById,
    childrenMap: collection().childrenMap,
    nestedSessionIds: collection().nestedSessionIds,
    sessionOwners: ownership().bySessionId,
    goneArchivedIds: collection().goneArchivedIds,
    runKeyBySessionId: runKeyBySessionId(),
    spacesByProject: remote().spacesByProject,
    machineWorksByProject: remote().machineWorks.worksByProject,
    machineWorktrees: remote().machineWorks.worktrees,
    machineNames: remote().machineNames,
  }));
  // The git status API (useGitStore, as React's SessionSidebar) says whether the project directory
  // itself is a repo; the native git watcher also inherits the enclosing repo's branch for plain
  // subdirectories, which wrongly showed the New-worktree control for non-repo projects.
  effect(() => {
    const git = getRegisteredRuntimeAPIs()?.git;
    if (!git) return;
    for (const project of input.projects()) void useGitStore.getState().ensureStatus(project.normalizedPath, git);
  });
  const projectRepoStatus = memo(() => new Map(input.projects().flatMap((project) => {
    const isRepo = select(useGitStore, (state) => state.directories.get(project.normalizedPath)?.isGitRepo ?? null);
    return isRepo() === true ? [[project.id, true] as const] : [];
  })));
  const projectRootBranches = memo(() => new Map(input.projects().flatMap((project) => (
    branches().has(project.normalizedPath) ? [[project.id, branches().get(project.normalizedPath) ?? null] as const] : []
  ))));
  const search = sidebarSearch({
    active: () => input.isVisible() && input.searching(),
    text: input.searchText,
    scope: input.searchScope,
    collection,
    archived,
    projects: input.projects,
    worktreesByProject,
    branches,
    projectRootBranches,
    homeDirectory: input.homeDirectory,
    remote,
    owners: () => ownership().bySessionId,
    ownershipOf: (sessions) => createSessionOwnershipIndex(
      sessions, input.projects(), worktreesByProject(), false, [], authoritativeProjects(), remote().spaceList,
      collection().nestedSessionOwners, remote().machineWorks.ownership, remote().machineEvidence, goneDirectories(),
    ),
  });
  const projectSections = memo(() => input.projects().map((project) => {
    const sessions = [...new Map<string, Session>([
      ...ownership().sessionsByProject.get(project.id) ?? [],
      ...ownership().archivedSessionsByProject.get(project.id) ?? [],
    ].map((session) => [session.id, session])).values()];
    const groups = grouping().buildGroupedSessions(
      sessions, project.normalizedPath, worktreesByProject().get(project.normalizedPath) ?? [],
      projectRootBranches().get(project.id) ?? null, Boolean(projectRepoStatus().get(project.id)),
    );
    return { project, groups };
  }));
  const sectionsForRender = memo(() => [...rankByLatestActivity(
    projectSections().map((section) => section.groups.some((group) => group.isArchivedBucket)
      ? { ...section, groups: section.groups.filter((group) => !group.isArchivedBucket) }
      : section),
    order(), (section) => section.project.id, ownership().sessionsByProject,
  )]);
  const zonesReady = signal<ReturnType<typeof sidebarZones> | null>(null);
  const folders = sidebarFolders({
    sections: () => sectionsForRender(),
    chatGroup: () => zonesReady()?.chatGroup() ?? null,
    complete: () => collection().hasAuthoritativeGlobalSessions,
    loadedDirectories: () => lists().loadedDirectories,
  });
  const zones = sidebarZones({
    collection,
    pinnedSessionIds,
    projectSections,
    sessionOwners: () => ownership().bySessionId,
    projects: input.projects,
    worktreesByProject,
    branches,
    projectRootBranches,
    homeDirectory: input.homeDirectory,
    showSubagentSessions,
    mobileVariant: input.mobileVariant,
    pages: input.pages,
    foldersMap: () => folders.foldersMap(),
    runKeyBySessionId,
    remote,
    timeGrouping: () => sidebarGrouping() === "time",
  });
  zonesReady.set(zones);
  const sessionsLoading = select(useSessionUIStore, (state) => state.isLoading);
  useHook(() => useArchivedAutoFolders({
    enabled: true,
    normalizedProjects: input.projects(),
    ownership: ownership(),
    isSessionsLoading: sessionsLoading(),
    hasAuthoritativeGlobalSessions: collection().hasAuthoritativeGlobalSessions,
    isWorktreeTopologyLoading: false,
    unresolvedWorktreeProjectPaths: NO_UNRESOLVED,
    foldersMap: folders.foldersMap(),
    createFolder: useSessionFoldersStore.getState().createFolder,
    addSessionToFolder: useSessionFoldersStore.getState().addSessionToFolder,
  }));
  const worktreeWorkKeys = memo((): ReadonlySet<string> => new Set(projectSections().flatMap((section) => section.groups.flatMap((group) => (
    isGroupWork(group) ? [`${section.project.id}:${group.id}`] : []
  )))), sameSet);
  const collapsedGroups = memo(() => {
    const { collapsedGroups: saved, workExpansion } = input.view.state();
    if (worktreeWorkKeys().size === 0) return saved;
    const next = new Set(saved);
    for (const key of worktreeWorkKeys()) {
      if (isWorkExpanded(workExpansion, key)) next.delete(key);
      else next.add(key);
    }
    return next;
  });
  const toggleGroupOrWork = (key: string) => {
    if (untracked(worktreeWorkKeys).has(key)) input.view.actions.toggleWork(key);
    else input.view.actions.toggleGroup(key);
  };
  const withChildren = memo(() => parentsWithChildren(input.native()?.sessions().entries ?? []), sameSet);
  const listedChildrenFor = (node: SessionNode): readonly SessionNode[] => {
    const listed = listedChildren(node, showSubagentSessions());
    if (node.children.length > 0 || !withChildren().has(node.session.id)) return listed;
    return [{ session: node.session, children: [], worktree: null }];
  };
  const sessionOrderIndex = memo(() => new Map(collection().orderedSessions.map((session, index) => [session.id, index])));
  const sessionActions = sidebarSessionActions();
  // Running turns from the native rows' busy flag, as the session switcher reads them: NSH's sync
  // bridge never feeds the global session status store React's rows read.
  const nativeTurns = memo(() => liveTurns(input.native(), lists().sessions));
  const nativeActivity = memo(() => {
    const activityOf = turnActivity(nativeTurns());
    return (sessionId: string) => activityOf(sessionId) ?? null;
  });
  const rowBindings = sidebarRowBindings(nativeActivity);

  const visibleSessionCountByGroup = signal(new Map<string, number>());
  const visibleActivityCountByKey = signal(new Map<string, number>());
  const editingId = signal<string | null>(null);
  const editingRowKey = signal<string | null>(null);
  const editTitle = signal("");
  const openSidebarMenuKey = signal<string | null>(null);
  const folderRename = signal<{ scopeKey: string; folderId: string; draft: string } | null>(null);

  const rowModel = memo(() => retainSidebarRows(buildSessionSidebarRowModel({
    mode: input.searching() ? "search" : "normal",
    sections: sectionsForRender(),
    authoritativeSections: projectSections(),
    chatGroup: zones.chatGroup(),
    pinnedItems: zones.pinnedItems(),
    pinnedWorktrees: zones.pinnedWorktrees(),
    workEntries: zones.workEntries(),
    movedSessionIds: zones.moved().sessionIds,
    movedGroupKeys: zones.moved().groupKeys,
    detailedZoneRows: zones.detailedZoneRows(),
    showSubagentSessions: showSubagentSessions(),
    ...search.rowArgs(),
    foldersMap: folders.foldersMap(),
    remoteSessions: folders.remoteSessions(),
    homeDirectory: input.homeDirectory(),
    collapsedProjects: input.view.state().collapsedProjects,
    collapsedGroups: collapsedGroups(),
    collapsedFolders: folders.collapsedFolderIds(),
    collapsedActivities: input.view.state().collapsedActivities,
    expandedParents: input.view.expandedParents(),
    visibleCountByContainer: new Map([...visibleSessionCountByGroup(), ...visibleActivityCountByKey()]),
    pinnedSessionIds: pinnedSessionIds(),
    sessionOrderIndex: sessionOrderIndex(),
    groupStatusByKey: NO_STATUS,
    folderAuthorityByOwner: folders.authorityByOwner(),
    sessionOwnerById: ownership().bySessionId,
    activeProjectId: input.activeProjectId(),
    singleProjectMode: false,
    singleProjectId: null,
    showOnlyMainWorkspace: false,
    hideDirectoryControls: false,
    projectsCaption: true,
    sessionBatchSize: sessionBatchSize() ?? undefined,
    runIndex: runIndex(),
    machineNodes: remote().machineNodes,
    liveSpaceIds: remote().liveSpaceIds,
    timelineTodayStart: zones.timelineTodayStart(),
    timeEntries: zones.timeEntries(),
    draftsByGroupKey: zones.draftsByGroupKey(),
    worktreeArchiveAnchors: zones.worktreeArchiveAnchors(),
    blocks: zones.blocks(),
  }), { showSubagentSessions: showSubagentSessions() }));

  effect(() => {
    const rows = rowModel().rows;
    const groups = untracked(() => input.view.state().collapsedGroups);
    const folderIds = untracked(folders.collapsedFolderIds);
    for (const row of rows) {
      if (row.kind === "group-header" && row.empty && groups.has(row.groupKey)) untracked(() => input.view.actions.toggleGroup(row.groupKey));
      else if (row.kind === "folder-header" && row.memberCount === 0 && row.empty && folderIds.has(row.folder.id)) useSessionFoldersStore.getState().toggleFolderCollapse(row.folder.id);
    }
  });

  const rawWorktreesByProjectRef: { current: RawWorktreesByProjectScope } = {
    current: { runtimeKey: null, revision: 0, worktreesByProject: new Map() },
  };
  const handleSessionWorktreeMenuLoad = (args: StartSessionWorktreeMenuLoadArgs) => {
    const projects = untracked(input.projects);
    const resolvedProject = resolveSessionWorktreeMenuProject(args, {
      projects,
      resolveProject: resolveProjectRef,
    });
    return startSessionWorktreeMenuLoad(args, {
      projects,
      getCurrentProjects: () => useProjectsStore.getState().projects,
      rawWorktreesByProjectRef,
      getPublishedWorktreesByProject: () => {
        const published = useSessionUIStore.getState().availableWorktreesByProject;
        return published.size > 0 ? published : untracked(worktreesByProject);
      },
      resolveProject: resolveProjectRef,
      listProjectWorktrees,
      partitionWorktreesByRegisteredProject,
      worktreeMapsEqual,
      recordWorktreesSeen,
      publishTopology: (next) => {
        useSessionUIStore.setState(next);
      },
      getRuntimeKey,
      now: () => Date.now(),
      projectRootBranch: resolvedProject ? (untracked(projectRootBranches).get(resolvedProject.id) ?? null) : null,
    });
  };
  effect(() => publishSessionWorktreeMenuLoader(handleSessionWorktreeMenuLoad));

  const model = memo((): SessionProjectCollectionModel => withScrollerExtras({
    rowModel: rowModel(),
    search: search.presentation(),
    sectionsForRender: sectionsForRender(),
    projectSections: projectSections(),
    singleProjectMode: false,
    projectRepoStatus: projectRepoStatus(),
    state: {
      editingId: editingId(),
      get openSidebarMenuKey() { return openSidebarMenuKey(); },
      setOpenSidebarMenuKey: openSidebarMenuKey.set,
      visibleSessionCountByGroup: visibleSessionCountByGroup(),
      collapsedActivityKeys: input.view.state().collapsedActivities,
      setCollapsedActivityKeys: input.view.actions.setCollapsedActivities,
      visibleActivityCountByKey: visibleActivityCountByKey(),
      setVisibleActivityCountByKey: (update) => visibleActivityCountByKey.set(update instanceof Map ? update : update(untracked(visibleActivityCountByKey))),
    },
    groupProps: withTreeItemExtras({
      collapsedGroups: collapsedGroups(),
      hideDirectoryControls: false,
      mobileVariant: input.mobileVariant(),
      alwaysShowActions: input.mobileVariant(),
      activeProjectId: input.activeProjectId(),
      pinnedSessionIds: pinnedSessionIds(),
      sessionOrderIndex: sessionOrderIndex(),
      expandedParents: input.view.expandedParents(),
      editingRowKey: editingRowKey(),
      editTitle: editTitle(),
      setEditingId: editingId.set,
      setEditingRowKey: editingRowKey.set,
      setEditTitle: editTitle.set,
      toggleParent: input.view.toggleParent,
      allowReselect: false,
      onSessionSelected: input.onSessionSelected,
      startFolderRename: (scopeKey: string, folder: { id: string; name: string }) => folderRename.set({ scopeKey, folderId: folder.id, draft: folder.name }),
      startSessionWorktreeMenuLoad: handleSessionWorktreeMenuLoad,
      folderRename: folderRename(),
      setFolderRenameDraft: (draft: string) => folderRename.update((current) => current ? { ...current, draft } : null),
      clearFolderRename: () => folderRename.set(null),
    }, { listedChildrenFor, ...sessionActions, rowBindings, ...sessionTreeItemFolders }),
  }, {
    pages: zones.pageById(),
    savedSectionIds: zones.savedSectionIds(),
    isWorktreeWork: isGroupWork,
    isPinnedZoneRow: isPinnedZoneRowKey,
    worktreeWorkRow: SidebarWorktreeWorkRow,
    searchRow: sidebarSearchRow,
  }));

  const group: ScrollerActions["group"] = {
    showMoreGroupSessions: (groupId: string, currentVisibleCount: number, increment = 7) => {
      visibleSessionCountByGroup.update((current) => new Map(current).set(groupId, currentVisibleCount + increment));
    },
    resetGroupSessionLimit: (groupId: string) => visibleSessionCountByGroup.update((current) => {
      if (!current.has(groupId)) return current;
      const next = new Map(current);
      next.delete(groupId);
      return next;
    }),
    setActiveProjectIdOnly: input.setActiveProjectIdOnly,
    setSessionSwitcherOpen: input.setSessionSwitcherOpen,
    openNewSessionDraft: input.openNewSessionDraft,
    onToggleCollapsedGroup: toggleGroupOrWork,
  };
  const forgetActivityCount = (containerKey: string) => visibleActivityCountByKey.update((current) => {
    if (!current.has(containerKey)) return current;
    const next = new Map(current);
    next.delete(containerKey);
    return next;
  });
  const visibility: Pick<SessionProjectScrollerActions, "toggleActivity" | "toggleCaption" | "changeVisibleCount"> = {
    toggleActivity: (row: Row<"activity-header">) => {
      if (!row.collapsed) {
        const containerKey = `activity:${row.activityKey}`;
        group.resetGroupSessionLimit(containerKey);
        forgetActivityCount(containerKey);
      }
      input.view.actions.setCollapsedActivities((current) => toggledKey(current, row.activityKey));
    },
    toggleCaption: (row: Row<"caption">) => {
      const key = row.caption === "projects" ? PROJECTS_CAPTION_COLLAPSE_KEY : row.caption;
      input.view.actions.setCollapsedActivities((current) => toggledKey(current, key));
    },
    changeVisibleCount: (row: Row<"show-control">, control: "more" | "fewer") => {
      if (row.containerKey.startsWith("activity:")) {
        visibleActivityCountByKey.update((current) => {
          const next = new Map(current);
          if (control === "more") next.set(row.containerKey, row.currentCount + row.increment);
          else next.delete(row.containerKey);
          return next;
        });
      } else if (control === "more") group.showMoreGroupSessions(row.containerKey, row.currentCount, row.increment);
      else group.resetGroupSessionLimit(row.containerKey);
    },
  };
  const scrollerActions: ScrollerActions = {
    onVisibleSessionRow,
    setSingleProjectId: (projectId: string) => useSessionDisplayStore.getState().setSingleProjectId(projectId),
    group,
    ...visibility,
    toggleFolder: folders.actions.toggleFolder,
    createFolder: folders.actions.createFolder,
    renameFolder: folders.actions.renameFolder,
    deleteFolder: folders.actions.deleteFolder,
    removeFolderFromSections: folders.actions.removeFolderFromSections,
    dropSessionIntoFolder: folders.actions.dropSessionIntoFolder,
    get confirmFolderDeletion() { return folders.actions.confirmFolderDeletion; },
    defaultChatProjectId: CHAT_DRAFT_PROJECT_ID,
    // React's SessionProjectScroller drag end: a moved section, or a project moved inside a
    // custom section, keeps its new place in the saved sidebar sections.
    moveSection: (id: string, target: string) => {
      const sections = useSessionDisplayStore.getState().sections;
      const from = sections.findIndex((entry) => entry.id === id);
      const to = sections.findIndex((entry) => entry.id === target);
      if (from >= 0 && to >= 0) saveSidebarSections(arrayMove(sections, from, to));
    },
    moveSectionProject: (section: string, from: string, to: string) => {
      saveSidebarSections(useSessionDisplayStore.getState().sections.map((entry) => {
        if (entry.kind !== "custom" || entry.id !== section) return entry;
        const ids = entry.filter.projectIds;
        const fromIndex = ids.indexOf(from);
        const toIndex = ids.indexOf(to);
        return fromIndex >= 0 && toIndex >= 0 ? { ...entry, filter: { ...entry.filter, projectIds: arrayMove(ids, fromIndex, toIndex) } } : entry;
      }));
    },
  };

  const topology = memo((): Topology => ({
    projects: input.projects(),
    availableWorktreesByProject: worktreesByProject(),
    knownDirectories: knownDirectories(),
    isVSCode: false,
    worktreeMetadata: worktreeMetadata(),
    gitBranches: branches(),
    projectRepoStatus: projectRepoStatus(),
    projectRootBranches: projectRootBranches(),
    lastRepoStatus: false,
  }));

  // Look runs with trace=sidebar: every stage of the row pipeline, from the native lists to the rows.
  // Loose reads on purpose: a trace must never be what breaks the type check.
  if (tracing("sidebar")) {
    const loose = (value: unknown) => value as Record<string, unknown> & { length?: number };
    effect(() => trace("sidebar", "projects", input.projects().map((project) => ({ id: project.id, path: project.path, normalized: project.normalizedPath }))));
    effect(() => {
      const value = loose(lists());
      const sessions = (value.sessions ?? []) as Array<{ directory?: string | null }>;
      trace("sidebar", "native-lists", {
        sessions: sessions.length,
        byDirectory: sessions.reduce<Record<string, number>>((counts, session) => {
          const key = session.directory ?? "(none)";
          counts[key] = (counts[key] ?? 0) + 1;
          return counts;
        }, {}),
        loadedDirectories: value.loadedDirectories,
        keys: Object.keys(value),
      });
    });
    effect(() => trace("sidebar", "known-directories", knownDirectories()));
    effect(() => {
      const value = loose(collection());
      trace("sidebar", "collection", {
        sessions: (value.sessions as unknown[] | undefined)?.length,
        roots: (value.rootSessions as unknown[] | undefined)?.length,
        authoritative: value.hasAuthoritativeGlobalSessions,
      });
    });
    effect(() => trace("sidebar", "project-sections", projectSections().map((section) => ({
      project: section.project.id,
      groups: section.groups.map((group) => ({ id: group.id, sessions: (loose(group).sessions as unknown[] | undefined)?.length })),
    }))));
    effect(() => trace("sidebar", "sections-for-render", sectionsForRender().map((section) => ({ project: section.project.id, groups: section.groups.length }))));
    effect(() => {
      const rows = rowModel().rows as ReadonlyArray<{ kind: string; key: string }>;
      const kinds = rows.reduce<Record<string, number>>((counts, row) => {
        counts[row.kind] = (counts[row.kind] ?? 0) + 1;
        return counts;
      }, {});
      trace("sidebar", "row-model", { rows: rows.length, kinds, first: rows.slice(0, 25).map((row) => `${row.kind}:${row.key}`) });
    });
  }

  const sessionFolders: SessionFoldersView = {
    get foldersMap() { return folders.foldersMap(); },
    createFolder: (scopeKey, name) => useSessionFoldersStore.getState().createFolder(scopeKey, name),
    addSessionsToFolder: (scopeKey, folderId, sessionIds) => useSessionFoldersStore.getState().addSessionsToFolder(scopeKey, folderId, sessionIds),
    removeSessionsFromFolders: (scopeKey, sessionIds) => useSessionFoldersStore.getState().removeSessionsFromFolders(scopeKey, sessionIds),
  };

  return { topology, model, scrollerActions, sessionFolders, projectSortOrder: order, searchStatus: search.status, searchTotalCount: search.totalCount, draftMatchCount: zones.draftMatchCount };
}
