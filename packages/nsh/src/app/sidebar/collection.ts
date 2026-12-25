import type { DirectorySessions } from "openchamber-native";
import { effect, signal, untracked, type Accessor } from "nsh";
import { touchType } from "../../host/touch-type";

import { useRevealMachineCheckoutInTree } from "@/hooks/useMachineCheckoutNavigation";
import type { Session } from "@/lib/opencode/model";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import {
  resolveSessionWorktreeMenuProject,
  startSessionWorktreeMenuLoad,
  type StartSessionWorktreeMenuLoadArgs,
} from "@/components/session/sidebar/sessionWorktreeMenu";
import { publishSessionWorktreeMenuLoader } from "@/components/session/sidebar/sessionWorktreeMenuLoader";
import { recordWorktreesSeen } from "@/components/session/sidebar/projects/worktreeFirstSeen";
import { isPinnedZoneRowKey, PROJECTS_CAPTION_COLLAPSE_KEY, type SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { saveSidebarSections, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectoryRoots";
import { getPinnedSessionKey, isSessionPinnedInMetadata } from "@/lib/sessionPins";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { refreshGlobalSessions, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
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
import { setSidebarBlockDrag } from "@/components/session/sidebar/list/blockDrag";
import { goneFolderArchivedIds } from "@/components/session/sidebar/list/goneFolderArchive";
import { rankByLatestActivity } from "@/components/session/sidebar/list/projectSort";
import { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import { buildSessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import { useArchivedAutoFolders } from "@/components/session/sidebar/folders/useArchivedAutoFolders";
import { useSidebarRemoteWorks } from "@/components/session/sidebar/list/useSidebarRemoteWorks";
import { traitsOf } from "@/lib/locations/traits";
import { buildMultiRunIndex } from "@/lib/multirun/runs";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { normalizePath } from "@/lib/pathNormalization";
import { isCapacitorApp } from "@/lib/platform";
import { resolveSidebarGrouping, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { SearchScope } from "@/lib/search/omniQuery";

import type { SessionFoldersView } from "../../ui/session-bulk-actions";
import { useSessionProjectCollection, withoutHiddenMachines } from "../../ported/components/session/sidebar/list/sessionCollection";
import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { useSessionGrouping } from "../../ported/components/session/sidebar/projects/useSessionGrouping";
import { retainSidebarRows } from "../../ported/components/session/sidebar/retainSidebarRows";
import { rawWorktreesByProjectRef } from "../worktrees/worktree-topology";
import { memo, select } from "../../state/bind";
import { trace, tracing } from "../../testbuild/trace";
import { useHook } from "../../state/hooks/use-hook";
import { sameData } from "../../state/same-data";
import { shallow } from "../../state/zustand-shallow";
import type { SessionProjectCollectionModel, SessionProjectCollectionProps } from "../../ui/session-project-collection";
import type { SessionProjectScrollerActions, SessionProjectScrollerModel } from "../../ui/session-project-scroller";
import type { SessionSidebarProps } from "../../ui/session-sidebar";
import type { SessionTreeItemProps } from "../../ui/session-tree-item";
import type { DraftOptions } from "./actions";
import { coalesceSidebarEntries, listedInSidebar, parentsWithChildren, sidebarArchivedSessions, type SidebarNative } from "./native-source";
import { isWorkExpanded, type sidebarProjectView } from "./project-view";
import { liveTurns, turnActivity } from "../session-switcher/switcher-status";
import { sidebarBlockDrag } from "./block-drag";
import { noteHistoryPress } from "../chat/history-window";
import { readOnPress } from "./read-ahead";
import { sidebarRowBindings, sessionTreeItemFolders } from "./row-bindings";
import { isSubagentSession, isWorkflowAgentSession } from "./session-lineage";
import { sidebarFolders } from "./folders";
import { sidebarGroupStatus } from "./group-status";
import { followNativeLoads } from "./native-loads";
import { nestedSessionOwners } from "./nested-owners";
import type { SidebarPages } from "./pages";
import { projectActions, projectNames } from "./project-actions";
import { sidebarSessionActions } from "./session-actions";
import { followShownReferences } from "./shown-references";
import { SidebarWorktreeWorkRow } from "./worktree-work";
import { sidebarSearch } from "./search";
import { sidebarSearchRow } from "./search-rows";
import { sidebarWorktrees } from "./worktree-lists";
import { sidebarZones } from "./zones";

type Topology = NonNullable<SessionSidebarProps["topology"]>;
export type SidebarProject = Topology["projects"][number] & { online?: boolean };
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

const ARCHIVED_FOLDER_SCOPE = "__archived__";
const NO_IDS: ReadonlySet<string> = new Set();
const NO_UNRESOLVED: ReadonlySet<string> = new Set();
const sameRuns = (left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): boolean => (
  left.size === right.size && [...left].every(([id, key]) => right.get(id) === key)
);
const sameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean => (
  left.size === right.size && [...left].every((value) => right.has(value))
);
const ignore = (): undefined => undefined;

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

type ScrollerExtras = Pick<SessionProjectScrollerModel, "orderedPickerProjects" | "pages" | "savedSectionIds" | "editingSection" | "isWorktreeWork" | "isPinnedZoneRow" | "worktreeWorkRow" | "searchRow" | "projectLabel" | "projectDescription">;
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
  const goneArchivedIds = memo((): ReadonlySet<string> => {
    const gone = goneDirectories();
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
  const sectionsForRender = memo(() => [...rankByLatestActivity(
    projectSections().map((section) => section.groups.some((group) => group.isArchivedBucket)
      ? { ...section, groups: section.groups.filter((group) => !group.isArchivedBucket) }
      : section),
    order(), (section) => section.project.id, ownership().sessionsByProject,
  )], sameData);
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
  const groupStatusByKey = sidebarGroupStatus({
    sections: projectSections,
    chatGroup: () => zones.chatGroup(),
    loaded: () => lists().loadedDirectories,
    failed: loads.failed,
  });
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
  const rowBindings = sidebarRowBindings(nativeActivity, () => {
    const { selectionEntries, selectionDescendantIds } = untracked(rowModel);
    return { entries: selectionEntries, descendantIds: selectionDescendantIds };
  }, readAhead);

  const projectDisplayMode = select(useSessionDisplayStore, (state) => state.projectDisplayMode);
  const savedSingleProjectId = select(useSessionDisplayStore, (state) => state.singleProjectId);
  const singleProjectMode = memo(() => !isCapacitorApp() && projectDisplayMode() === "single" && sidebarGrouping() !== "time");
  const singleProjectId = memo((): string | null => {
    if (!singleProjectMode()) return null;
    const ids = projectSections().map((section) => section.project.id);
    return [savedSingleProjectId(), input.activeProjectId()].find((id) => id !== null && ids.includes(id)) ?? ids[0] ?? null;
  });
  const pickerProjects = memo(() => {
    const projects = sectionsForRender().map((section) => section.project);
    const foreign = (project: SidebarProject) => traitsOf(project.normalizedPath).foreignDisk;
    return [...projects.filter((project) => !foreign(project)), ...projects.filter(foreign)];
  });

  const visibleSessionCountByGroup = signal(new Map<string, number>());
  const visibleActivityCountByKey = signal(new Map<string, number>());
  const blockDrag = sidebarBlockDrag({
    projectIds: () => sectionsForRender().map((section) => section.project.id),
    blocks: zones.blocks,
    saved: input.view.state,
  });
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
    collapsedProjects: blockDrag.collapsedProjects(),
    collapsedGroups: collapsedGroups(),
    collapsedFolders: folders.collapsedFolderIds(),
    collapsedActivities: blockDrag.collapsedActivities(),
    expandedParents: input.view.expandedParents(),
    visibleCountByContainer: new Map([...visibleSessionCountByGroup(), ...visibleActivityCountByKey()]),
    pinnedSessionIds: pinnedSessionIds(),
    sessionOrderIndex: sessionOrderIndex(),
    groupStatusByKey: groupStatusByKey(),
    folderAuthorityByOwner: folders.authorityByOwner(),
    sessionOwnerById: ownership().bySessionId,
    activeProjectId: input.activeProjectId(),
    singleProjectMode: singleProjectMode(),
    singleProjectId: singleProjectId(),
    showOnlyMainWorkspace: false,
    hideDirectoryControls: false,
    projectsCaption: true,
    projectsCaptionAtTop: blockDrag.movesSections(),
    sessionBatchSize: sessionBatchSize() ?? undefined,
    runIndex: runIndex(),
    machineNodes: remote().machineNodes,
    liveSpaceIds: remote().liveSpaceIds,
    timelineTodayStart: zones.timelineTodayStart(),
    timeEntries: zones.timeEntries(),
    draftsByGroupKey: zones.draftsByGroupKey(),
    worktreeArchiveAnchors: zones.worktreeArchiveAnchors(),
    blocks: zones.blocks(),
  }), { temporary: blockDrag.active(), showSubagentSessions: showSubagentSessions(), liveSectionKeys: zones.liveSectionKeys() }));

  effect(() => {
    const rows = rowModel().rows;
    const groups = untracked(() => input.view.state().collapsedGroups);
    const folderIds = untracked(folders.collapsedFolderIds);
    for (const row of rows) {
      if (row.kind === "group-header" && row.empty && groups.has(row.groupKey)) untracked(() => input.view.actions.toggleGroup(row.groupKey));
      else if (row.kind === "folder-header" && row.memberCount === 0 && row.empty && folderIds.has(row.folder.id)) useSessionFoldersStore.getState().toggleFolderCollapse(row.folder.id);
    }
  });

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

  const editingSection = select(useSidebarSectionsUiStore, (state) => state.draft !== null);
  const model = memo((): SessionProjectCollectionModel => withScrollerExtras({
    rowModel: rowModel(),
    search: search.presentation(),
    sectionsForRender: sectionsForRender(),
    projectSections: projectSections(),
    singleProjectMode: singleProjectMode(),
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
      alwaysShowActions: input.mobileVariant() || touchType(),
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
    orderedPickerProjects: pickerProjects(),
    pages: zones.pageById(),
    savedSectionIds: zones.savedSectionIds(),
    editingSection: editingSection(),
    isWorktreeWork: isGroupWork,
    isPinnedZoneRow: isPinnedZoneRowKey,
    worktreeWorkRow: SidebarWorktreeWorkRow,
    searchRow: sidebarSearchRow,
    ...projectNames,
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
    onVisibleSessionRow: loads.onVisibleSessionRow,
    onBlockDragChange: setSidebarBlockDrag,
    retryStatus: () => {
      loads.retry();
      void refreshGlobalSessions().catch(ignore);
    },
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
  Object.defineProperties(scrollerActions, Object.getOwnPropertyDescriptors(projectActions()));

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
