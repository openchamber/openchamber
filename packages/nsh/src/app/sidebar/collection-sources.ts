import { effect, signal, untracked } from "nsh";
import type { DirectorySessions } from "openchamber-native";

import { useArchivedAutoFolders } from "@/components/session/sidebar/folders/useArchivedAutoFolders";
import { goneFolderArchivedIds } from "@/components/session/sidebar/list/goneFolderArchive";
import { holdOrder, rankByLatestActivity } from "@/components/session/sidebar/list/projectSort";
import { useSidebarRemoteWorks } from "@/components/session/sidebar/list/useSidebarRemoteWorks";
import { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import type { SessionNode } from "@/components/session/sidebar/types";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useRevealMachineCheckoutInTree } from "@/hooks/useMachineCheckoutNavigation";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { buildMultiRunIndex } from "@/lib/multirun/runs";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey, isSessionPinnedInMetadata } from "@/lib/sessionPins";
import { isSpaceArchiveDirectory } from "@/lib/spaces/space-archives";
import { partitionWorktreesByRegisteredProject, worktreeMapsEqual } from "@/lib/worktrees/worktreeManager";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { resolveSidebarGrouping, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useSessionProjectCollection, withoutHiddenMachines } from "../../ported/components/session/sidebar/list/sessionCollection";
import { isNativeChatDirectory, nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { useSessionGrouping } from "../../ported/components/session/sidebar/projects/useSessionGrouping";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameData } from "../../state/same-data";
import { shallow } from "../../state/zustand-shallow";
import { noteHistoryPress } from "../chat/history-window";
import { liveTurns, turnActivity } from "../session-switcher/switcher-status";
import type { SidebarCollectionInput } from "./collection";
import { ARCHIVED_FOLDER_SCOPE, isGroupWork, listedChildren, NO_IDS, sameRuns, sameSet } from "./collection-model";
import { folderStarts } from "./folder-starts";
import { sidebarFolders } from "./folders";
import { sidebarGroupStatus } from "./group-status";
import { followNativeLoads } from "./native-loads";
import { coalesceSidebarEntries, isUnder, listedInSidebar, parentsWithChildren, sidebarArchivedSessions } from "./native-source";
import { nestedSessionOwners } from "./nested-owners";
import { isWorkExpanded } from "./project-view";
import { readOnPress } from "./read-ahead";
import { sidebarSearch } from "./search";
import { sidebarSessionActions } from "./session-actions";
import { followShownReferences } from "./shown-references";
import { sidebarWorktrees } from "./worktree-lists";
import { readNeighbours, readsNeighbours } from "./neighbour-reads";
import { sidebarZones } from "./zones";

export function sidebarSources(input: SidebarCollectionInput) {
  const goneDirectories = select(useFolderPresenceStore, (state) => state.missing);
  const activeSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const order = select(useSessionDisplayStore, (state) => state.projectSortOrder);
  const sidebarGrouping = select(useSessionDisplayStore, resolveSidebarGrouping);
  const showSubagentSessions = select(useSessionDisplayStore, (state) => state.showSubagentSessions);
  const showOtherMachines = select(useSessionDisplayStore, (state) => state.showOtherMachines);
  const ownProjects = memo(() => input.projects().filter((project) => nodeIdOfLocation(project.normalizedPath) === null), shallow);
  const reachableProjects = memo(() => input.projects().filter((project) => project.online !== false), shallow);
  const sessionBatchSize = select(useSessionDisplayStore, (state) => state.sessionBatchSize);
  const worktreeMetadata = select(useSessionUIStore, (state) => state.worktreeMetadata);
  // Read as an NSH accessor: through the hook bridge (useSyncExternalStore) the lists never updated
  // after the first read, so the loaded sessions never reached the rows.
  const lists = nativeSidebarLists;
  const publishedWorktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const worktreeDiscovery = select(useSessionUIStore, (state) => state.worktreeDiscoveryByProject);
  const worktreesByProject = memo(() => sidebarWorktrees(
    input.projects(),
    partitionWorktreesByRegisteredProject(input.projects().map(({ normalizedPath }) => ({ path: normalizedPath })), lists().worktreesByProject),
    publishedWorktrees(),
    worktreeDiscovery(),
  ), worktreeMapsEqual);
  const branches = memo(() => new Map(lists().branches), sameData);
  const baseKnown = memo((): ReadonlySet<string> => {
    const directories = new Set(ownProjects().map(({ normalizedPath }) => normalizedPath));
    for (const project of ownProjects()) {
      for (const worktree of worktreesByProject().get(project.normalizedPath) ?? []) directories.add(worktree.path);
    }
    return directories;
  }, sameSet);
  const authoritativeProjects = memo(() => {
    const projects = input.native()?.opencodeProjects();
    return projects?.loaded ? projects.items : [];
  }, sameData);
  const nestedOwners = nestedSessionOwners({
    connection: () => input.native()?.connection() || null,
    sessions: activeSessions,
    projects: ownProjects,
    opencodeProjects: authoritativeProjects,
    known: baseKnown,
  });
  const knownDirectories = memo(() => new Set([...baseKnown(), ...goneDirectories()]), sameSet);
  const loads = followNativeLoads({ ...input, projects: ownProjects }, baseKnown);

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
  const savedFolders = select(useSessionFoldersStore, (state) => state.foldersMap);
  const busySessions = select(useGlobalSessionStatusStore, (state) => state.activeSessionIds);
  const reportedCheckouts = select(useNodesStore, (state) => state.reportedCheckouts);
  const machineRoots = memo((): ReadonlySet<string> => new Set([...reportedCheckouts().values()].flat().flatMap((path) => normalizePath(path) ?? [])), sameSet);
  const goneOutside = memo((): ReadonlySet<string> => new Set([...goneDirectories()].filter((directory) => (
    !isNativeChatDirectory(directory) && !isSpaceArchiveDirectory(directory)
    && !isUnder(directory, nodeIdOfLocation(directory) === null ? baseKnown() : machineRoots())
  ))), sameSet);
  const goneArchivedIds = memo((): ReadonlySet<string> => {
    const gone = goneOutside();
    if (gone.size === 0) return NO_IDS;
    const filed = new Set(Object.entries(savedFolders()).flatMap(([scope, saved]) => (
      scope.startsWith(ARCHIVED_FOLDER_SCOPE) ? [] : saved.flatMap((folder) => folder.sessionIds)
    )));
    return goneFolderArchivedIds(lists().sessions, gone, { pinnedIds: pinnedSessionIds(), filed, busyIds: busySessions() });
  }, sameSet);
  const collection = memo(useHook(() => useSessionProjectCollection({
    knownDirectories: knownDirectories(), isVSCode: false, showOtherMachines: showOtherMachines(), isVisible: true, searchActive: input.searching(), projectSortOrder: order(),
    pinnedSessionIds: pinnedSessionIds(), nestedSessionOwners: nestedOwners(), goneArchivedIds: goneArchivedIds(),
  })), shallow);
  const emptyArchive: readonly DirectorySessions[] = [];
  const archivedEntries = coalesceSidebarEntries(input.native, () => input.native()?.archived().entries ?? emptyArchive);
  const storedArchive = select(useGlobalSessionsStore, (state) => state.archivedSessions);
  const archived = memo(() => {
    const read = sidebarArchivedSessions(archivedEntries());
    const ids = new Set([...read, ...lists().sessions].map((session) => session.id));
    const loaded = new Set(archivedEntries().map((entry) => normalizePath(entry.directory)));
    const elsewhere = storedArchive().filter((session) => !ids.has(session.id) && !loaded.has(normalizePath(session.directory)) && listedInSidebar(session));
    return [...withoutHiddenMachines(elsewhere.length === 0 ? read : [...read, ...elsewhere], showOtherMachines())];
  }, sameData);
  const remote = memo(useHook(() => useSidebarRemoteWorks(input.projects(), false)), shallow);
  const ownership = memo(() => createSessionOwnershipIndex(
    collection().sessions, input.projects(), worktreesByProject(), false, archived(), authoritativeProjects(), remote().spaceList,
    collection().nestedSessionOwners, remote().machineWorks.ownership, remote().machineEvidence, goneDirectories(),
  ), sameData);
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
    for (const project of reachableProjects()) void useGitStore.getState().ensureStatus(project.normalizedPath, git);
  });
  const projectRepoStatus = memo(() => new Map(reachableProjects().flatMap((project) => {
    const isRepo = select(useGitStore, (state) => state.directories.get(project.normalizedPath)?.isGitRepo ?? null);
    return isRepo() === true ? [[project.id, true] as const] : [];
  })), sameData);
  const projectRootBranches = memo(() => new Map(input.projects().flatMap((project) => (
    branches().has(project.normalizedPath) ? [[project.id, branches().get(project.normalizedPath) ?? null] as const] : []
  ))), sameData);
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
    showOtherMachines,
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
  }), sameData);
  const heldProjectOrder = signal<readonly string[] | null>(null);
  const sectionsForRender = memo(() => {
    const ranked = rankByLatestActivity(
      projectSections().map((section) => section.groups.some((group) => group.isArchivedBucket)
        ? { ...section, groups: section.groups.filter((group) => !group.isArchivedBucket) }
        : section),
      order(), (section) => section.project.id, ownership().sessionsByProject,
    );
    const held = order() === "recent" ? heldProjectOrder() : null;
    return [...(held ? holdOrder(ranked, held, (section) => section.project.id) : ranked)];
  }, sameData);
  const zonesReady = signal<ReturnType<typeof sidebarZones> | null>(null);
  const folders = sidebarFolders({
    sections: () => sectionsForRender(),
    chatGroup: () => zonesReady()?.chatGroup() ?? null,
    hiddenFolderScopes: () => remote().machineWorks.hiddenFolderScopes,
    showOtherMachines,
    complete: () => collection().hasAuthoritativeGlobalSessions,
    loadedDirectories: () => lists().loadedDirectories,
  });
  const zones = sidebarZones({
    collection,
    archivedSessions: archived,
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
    isVisible: input.isVisible,
    showOtherMachines,
    timeGrouping: () => sidebarGrouping() === "time",
  });
  zonesReady.set(zones);
  useHook(() => useRevealMachineCheckoutInTree(projectSections(), zones.projectGroups(), input.view.state(), input.view.actions));
  followShownReferences({ ...zones, projectSections, branches, view: input.view.state });
  const starts = folderStarts();
  const groupStatusByKey = sidebarGroupStatus({
    sections: projectSections,
    chatGroup: () => zones.chatGroup(),
    loaded: () => lists().loadedDirectories,
    failed: loads.failed,
    startFailed: starts.failed,
  });
  const sessionsLoading = select(useSessionUIStore, (state) => state.isLoading);
  const worktreesLoading = memo(() => ownProjects().some(({ normalizedPath }) => !["ready", "error"].includes(worktreeDiscovery().get(normalizedPath) ?? "loading")));
  const unresolvedWorktreeProjects = memo((): ReadonlySet<string> => new Set(
    input.projects().flatMap(({ normalizedPath }) => (worktreeDiscovery().get(normalizedPath) === "error" ? [normalizedPath] : [])),
  ), sameSet);
  useHook(() => useArchivedAutoFolders({
    enabled: true,
    normalizedProjects: input.projects(),
    ownership: ownership(),
    isSessionsLoading: sessionsLoading(),
    hasAuthoritativeGlobalSessions: collection().hasAuthoritativeGlobalSessions,
    isWorktreeTopologyLoading: worktreesLoading(),
    unresolvedWorktreeProjectPaths: unresolvedWorktreeProjects(),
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
  const nativeTurns = memo(() => liveTurns(input.native(), lists().sessions));
  const nativeActivity = memo(() => {
    const activityOf = turnActivity(nativeTurns());
    return (sessionId: string) => activityOf(sessionId) ?? null;
  });
  const readAhead = readOnPress({
    current: select(useSessionUIStore, (state) => state.currentSessionId),
    read: async (sessionId) => {
      noteHistoryPress(sessionId);
      await input.native()?.readAhead?.(sessionId);
    },
  });
  if (readsNeighbours()) readNeighbours({
    sortedSessions: () => collection().orderedSessions,
    workSessions: zones.workSessions,
    read: (sessionId) => input.native()?.readAhead?.(sessionId),
  });

  return {
    nativeActivity, readAhead, sidebarGrouping, projectSections, sectionsForRender, zones, showSubagentSessions, search, folders,
    collapsedGroups, pinnedSessionIds, sessionOrderIndex, groupStatusByKey, ownership, sessionBatchSize, runIndex, remote,
    worktreesByProject, projectRootBranches, projectRepoStatus, listedChildrenFor, sessionActions, toggleGroupOrWork, loads, starts,
    knownDirectories, worktreeMetadata, branches, lists, collection, order, holdProjectOrder: heldProjectOrder.set,
  };
}

export type SidebarSources = ReturnType<typeof sidebarSources>;
