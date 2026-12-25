import { SidebarTerminalActivity } from './SidebarTerminalActivity';
import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { usePrefetchSessionMessages } from '@/sync/use-sync';
import {
  getSourceControlAuthKey,
  getSourceControlReadContextAuthState,
  useSourceControlAuthStore,
} from '@/stores/useSourceControlAuthStore';
import {
  getActiveSourceControlStatusKeys,
  getGitHubPrStatusKey,
  getSourceControlStatusKey,
  useBranchTrackedPulls,
  useGitHubPrStatusStore,
} from '@/stores/useGitHubPrStatusStore';
import { repositoryBindingOwner } from '@/lib/source-control/repository-binding';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { nodeIdOfLocation } from '@/lib/locations/location';
import type { SourceControlReadContext } from '@/lib/api/types';
import { limitSourceControlDiscoveryCandidates, readWithConcurrency, RELAY_BINDING_READ_CONCURRENCY, sourceControlDiscoverySignature } from '../sourceControlDiscovery';
import { isRelayModeActive } from '@/lib/relay/runtime-tunnel';
import { reconcileRegisteredContextDirectories, type RegisteredContextDirectories } from './registeredContextDirectories';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getLinkedSidebarChanges, getLinkedSidebarIssues, type RepositoryThreadRef } from '@/lib/linkedIssues';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useTrackedItems } from '@/lib/trackedItems/interest';
import { linkedWorkItem, repositoryThread } from '@/lib/trackedItems/fromLinks';
import type { TrackedItem } from '@/lib/trackedItems/model';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { SessionTreeItemProps } from '../sessions/SessionTreeItem';
import { useArchivedAutoFolders } from '../folders/useArchivedAutoFolders';
import { ProjectSessionSelectionEffect } from '../projects/useProjectSessionSelection';
import type { WorktreeMetadata } from '@/types/worktree';
import { buildActiveSessionNode, listedAsRoot, useSessionProjectCollection } from './sessionCollection';
import { useAfterChatPaint } from './useAfterChatPaint';
import { useSidebarChatGroups } from './useSidebarChatGroups';
import type { MachineSidebar } from './machineProjects';
import { useChildStoreManager } from '@/sync/sync-context';
import { useGlobalSyncStore } from '@/sync/global-sync-store';
import { createSessionOwnershipIndex, orderSessionOwnership, type SessionOwnershipIndex } from '../sessions/sessionOwnership';
import { useProjectSessionLists } from '../projects/useProjectSessionLists';
import { useSessionSidebarSections } from '../projects/useSessionSidebarSections';
import { SessionPrefetchProvider } from './useSessionPrefetch';
import { isPathWithinProject, normalizePath } from '../utils';
import type { SessionGroup, SessionNode } from '../types';
import { SessionProjectScroller, type SessionProjectListProps } from '../projects/SessionProjectScroller';
import { useSessionGrouping } from '../projects/useSessionGrouping';
import { SessionBulkActions } from '../folders/SessionBulkActions';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { isWorkExpanded, type useSessionProjectViewState } from '../projects/useSessionProjectViewState';
import { resolveSidebarGrouping, useSessionDisplayStore, useSidebarRowDisplay } from '@/stores/useSessionDisplayStore';
import { holdOrder, rankByLatestActivity } from './projectSort';
import { useExpandedParents } from '../sessions/useExpandedParents';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { useChatsRoot } from '@/hooks/useChatsRoot';
import { sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import { isCapacitorApp } from '@/lib/platform';
import { collectActiveZoneLocationSessions, deriveTimelineActivityItems } from '../recent/activitySections';
import { resolveSidebarSessionLocations, type SidebarSessionLocation } from '../recent/sessionLocation';
import { buildWorktreeByPathIndex } from '../worktreeIndex';
import { ACTIVITY_TITLE_KEY } from '../sessionSidebarActivityLabels';
import { sidebarComputerKey } from '../sessionSidebarBlocks';
import { buildSessionSidebarRowModel, PROJECTS_CAPTION_COLLAPSE_KEY, sidebarSectionActivityKey, type SearchResultSection, type SessionSidebarTimelineEntry, type SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import { useSidebarBlockDragStore } from './blockDrag';
import { retainSidebarRows } from '../retainSidebarRows';
import { resolveVisibleSidebarSections } from '../sections/sectionMembership';
import { buildSidebarBlocks, resolveComputersMembership, resolveSidebarComputer } from '../sections/sidebarComputers';
import { useSidebarPages } from '../pages/useSidebarPages';
import { buildSidebarWorkFacts } from '../sections/workFacts';
import { useSidebarClocks, useSidebarLiveFacts, useSidebarSectionPlans } from '../sections/useSidebarLiveFacts';
import { useSidebarSectionsUiStore, useSidebarSectionsView } from '../sections/sectionActions';
import { sidebarSectionReadsActivity, sidebarSectionReadsLiveState, sidebarSectionReadsPlans, type SidebarWorkFacts } from '@/lib/sidebarSections';
import { useRemovingWorktreePaths } from '@/lib/worktrees/worktreeRemovalState';
import { buildFolderMembershipIndex, buildSessionRootIndex, buildSidebarWorkIndex, buildWorktreeArchiveAnchors, isFiledInFolder, isGroupWork, orderInWorkWorks, selectInWorkSessions, orderSidebarWorks, projectsSessionRows, type SidebarWorkRef } from '../works/sidebarWorks';
import { addSessionFolderMembership, collectTimelineFolderNodes, matchesProjectedSection, projectDefaultPins, projectSessionRowDrafts, retainsSectionWorktree } from './sessionRowProjection';
import { buildTimelineEntries } from './timelineEntries';
import { getSessionLifecycleOrderValue } from '@/sync/session-ordering';
import type { SessionDraft } from '@/stores/useSessionDraftsStore';
import { useDraftsInSidebarOrder } from './draftOrder';
import { useSidebarGroupStatus } from './useSidebarGroupStatus';
import { SessionRowOrderProvider } from '../sessions/sessionRowOrder';
import { canRequestNativeDirectoryAccess } from '@/lib/desktop';
import { useSidebarRemoteWorks } from './useSidebarRemoteWorks';
import { useRevealMachineCheckoutInTree } from '@/hooks/useMachineCheckoutNavigation';
import { useOpenSidebarTargets } from './useOpenSidebarTargets';
import { useSidebarWorkSettings } from '../sections/useSidebarWorkSettings';
import { useClosePinnedWork } from '../works/useClosePinnedWork';
import { isSessionPinned } from '@/lib/sessionPins';
import { buildMultiRunIndex } from '@/lib/multirun/runs';
import { useI18n } from '@/lib/i18n';
import type { ContentSearchStatus } from '@/hooks/useConversationSearch';
import { useSidebarConversationSearch } from '../useSidebarConversationSearch';
import { searchScopeQuery, type SearchScope } from '@/lib/search/omniQuery';
import { resolveSidebarSearchScope, sidebarSearchMetadata, useExcludeChildSearchResults } from '../sidebarConversationSearch';
import type { ConversationResultProject } from '@/components/search/conversationResultContext';
import { formatDirectoryName } from '@/lib/utils';

const SIDEBAR_MISSING_CHANGE_REQUEST_RETURN_MS = 60_000;
const EMPTY_ZONE_ITEMS: ReturnType<typeof deriveTimelineActivityItems> = [];
const EMPTY_WORK_ENTRIES: readonly SessionSidebarWorkEntry[] = [];
const EMPTY_IDS: ReadonlySet<string> = new Set();
const NO_MACHINE_SIDEBARS: readonly MachineSidebar[] = [];
const NO_MACHINE_CHATS: ReadonlyMap<string, SessionGroup> = new Map();
const NO_REVEALED_SECTIONS: ReadonlySet<SearchResultSection> = new Set();
const EMPTY_SEARCH_LOCATIONS = new Map<string, SidebarSessionLocation>();
const EMPTY_SEARCH_PROJECTS = new Map<string, ConversationResultProject>();
type ZoneWorks = { pinned: readonly Session[]; pinnedWorktrees: readonly SidebarWorkRef[]; work: readonly SidebarWorkRef[] };
const EMPTY_ZONE_WORKS: ZoneWorks = { pinned: [], pinnedWorktrees: [], work: [] };

type Project = {
  id: string;
  path: string;
  label?: string;
  normalizedPath: string;
  icon?: string;
  color?: string;
  iconImage?: { mime: string; updatedAt: number; source: 'custom' | 'auto' };
  iconBackground?: string;
};

type SessionProjectCollectionProps = {
  topology: {
    projects: Project[];
    availableWorktreesByProject: Map<string, WorktreeMetadata[]>;
    knownDirectories: Set<string>;
    isVSCode: boolean;
    worktreeMetadata: Map<string, WorktreeMetadata>;
    gitBranches: Map<string, string | null>;
    projectRepoStatus: Map<string, boolean | null>;
    projectRootBranches: Map<string, string | null>;
    lastRepoStatus: boolean;
  };
  view: {
    isVisible: boolean;
    hasSessionSearchQuery: boolean;
    searchText: string;
    searchScope: SearchScope;
    activeProjectId: string | null;
    showInlineArchived: boolean;
    useGroupedSections: boolean;
    homeDirectory: string | null;
    mobileVariant: boolean;
    hideDirectoryControls: boolean;
    showOnlyMainWorkspace: boolean;
    isDesktopShellRuntime: boolean;
    projectSortOrder: import('@/stores/useSessionDisplayStore').ProjectSortOrder;
    emptyState: React.ReactNode;
    searchEmptyState: React.ReactNode;
    isSessionsLoading: boolean;
    isWorktreeTopologyLoading: boolean;
    unresolvedWorktreeProjectPaths: ReadonlySet<string>;
    projectView: ReturnType<typeof useSessionProjectViewState>['state'];
    onSearchMatchCountChange: (count: number | null) => void;
    onSearchStatusChange: (status: ContentSearchStatus) => void;
    renderList?: (props: SessionProjectListProps) => React.ReactNode;
  };
  actions: {
    rowActions: {
      allowReselect: boolean;
      onSessionSelected?: (sessionId: string) => void;
    };
    alwaysShowActions: boolean;
    setActiveProjectIdOnly: (id: string) => void;
    setSessionSwitcherOpen: (open: boolean) => void;
    openNewSessionDraft: (options?: { selectedProjectId?: string | null; directoryOverride?: string | null; preserveDirectoryOverride?: boolean; preferLastUsedMachine?: boolean }) => void;
    openNewWorktreeDialog: (project: { id: string; path: string }) => void;
    openWorktreesPage: (id: string) => void;
    openProjectEditDialog: (id: string) => void;
    removeProject: (id: string) => void;
    reorderProjects: (fromIndex: number, toIndex: number) => void;
    startSessionWorktreeMenuLoad: SessionTreeItemProps['startSessionWorktreeMenuLoad'];
    renderProjectStatusIndicator?: (projectId: string, groups: SessionGroup[]) => React.ReactNode;
    initialActiveSessionByProject: Map<string, string>;
    persistActiveSessionByProject: (value: Map<string, string>) => void;
    projectViewActions: Pick<
      ReturnType<typeof useSessionProjectViewState>['actions'],
      'toggleGroup' | 'toggleWork' | 'toggleProject' | 'setCollapsedActivities'
    >;
  };
};

const VisibleSessionProjects: React.FC<SessionProjectCollectionProps> = ({ topology, view, actions }) => {
  const { t } = useI18n();
  const { alwaysShowActions, projectViewActions, rowActions, ...scrollerActions } = actions;
  const foldersMap = useSessionFoldersStore((state) => state.foldersMap);
  const collapsedFolderIds = useSessionFoldersStore((state) => state.collapsedFolderIds);
  const showOtherMachines = useSessionDisplayStore((state) => !topology.isVSCode && state.showOtherMachines);
  const remoteSessions = useSessionFoldersStore((state) => showOtherMachines ? state.remoteSessions : undefined);
  const { createFolder, addSessionToFolder } = useSessionFoldersStore.getState();
  const projectView = view.projectView;
  const { toggleGroup, toggleWork, toggleProject, setCollapsedActivities } = projectViewActions;
  const { draft: sectionDraft, draftIsNew: sectionDraftIsNew, focus: focusSection, focusPending } = useSidebarSectionsView();
  const { spaceList, spaceLabelById, liveSpaceIds, spacesByProject, machineWorks, machineNames, machineNodes, machineEvidence, machineSidebars } = useSidebarRemoteWorks(topology.projects, topology.isVSCode);
  const machineFiltersByActivity = view.isVisible && !focusSection && machineSidebars.some((machine) => (
    machine.sections.some((section) => section.kind === 'custom' && section.grouping === 'time'
      && !machine.hiddenSections.includes(section.id) && sidebarSectionReadsActivity(section.filter))
  ));
  const latest = useSessionProjectCollection({
    knownDirectories: topology.knownDirectories, isVSCode: topology.isVSCode, showOtherMachines, isVisible: true,
    searchActive: view.isVisible && view.hasSessionSearchQuery, projectSortOrder: view.projectSortOrder, machineFiltersByActivity,
  });
  const authoritativeProjects = useGlobalSyncStore((state) => state.projects);
  const sessionOwners = React.useMemo(
    () => createSessionOwnershipIndex(latest.unorderedSessions, topology.projects, topology.availableWorktreesByProject, topology.isVSCode, latest.archivedSessions, authoritativeProjects, spaceList, latest.nestedSessionOwners, machineWorks.ownership, machineEvidence, latest.goneDirectories),
    [authoritativeProjects, latest.archivedSessions, latest.goneDirectories, latest.nestedSessionOwners, latest.unorderedSessions, machineEvidence, machineWorks.ownership, spaceList, topology.availableWorktreesByProject, topology.isVSCode, topology.projects],
  );
  const orderedOwnershipRef = React.useRef<SessionOwnershipIndex | null>(null);
  const latestOwnership = React.useMemo(() => {
    orderedOwnershipRef.current = orderSessionOwnership(sessionOwners, latest.sessions, orderedOwnershipRef.current);
    return orderedOwnershipRef.current;
  }, [latest.sessions, sessionOwners]);
  const allSearchSessions = React.useMemo(() => [...latest.sessions, ...latest.chatSessions, ...latest.archivedSessions], [latest.sessions, latest.chatSessions, latest.archivedSessions]);
  const searchActive = view.isVisible && view.hasSessionSearchQuery;
  const knownChatsRoot = useChatsRoot();
  const searchKnownDirectories = React.useMemo(() => {
    if (topology.isVSCode && topology.knownDirectories.size > 0) return topology.knownDirectories;
    const directories = new Set(latest.knownDirectories);
    if (knownChatsRoot) for (const session of allSearchSessions) if (isChatDirectoryPath(session.directory)) directories.add(session.directory);
    return directories;
  }, [allSearchSessions, latest.knownDirectories, knownChatsRoot, topology.isVSCode, topology.knownDirectories]);
  const searchScope = React.useMemo(() => resolveSidebarSearchScope({
    projects: topology.projects, worktrees: topology.availableWorktreesByProject, knownDirectories: searchKnownDirectories, isVSCode: topology.isVSCode,
    nestedSessionOwners: latest.nestedSessionOwners, machineCheckouts: machineWorks.ownership, showOtherMachines,
  }), [topology.projects, topology.availableWorktreesByProject, searchKnownDirectories, topology.isVSCode, latest.nestedSessionOwners, machineWorks.ownership, showOtherMachines]);
  const searchMetadata = React.useMemo(() => searchActive ? sidebarSearchMetadata({ sessions: allSearchSessions,
    isAdmitted: searchScope.isSessionAdmitted, owners: latestOwnership.bySessionId, projects: topology.projects, worktrees: topology.availableWorktreesByProject, goneArchivedIds: latest.goneArchivedIds,
  }) : [], [searchActive, allSearchSessions, searchScope, latestOwnership.bySessionId, topology.projects, topology.availableWorktreesByProject, latest.goneArchivedIds]);
  const searchQuery = React.useMemo(() => searchScopeQuery(view.searchScope), [view.searchScope]);
  const conversationSearch = useSidebarConversationSearch({
    enabled: searchActive && searchScope.available,
    text: view.searchText,
    searchIn: searchQuery.searchIn,
    author: searchQuery.author,
    metadataItems: searchMetadata,
    isAdmitted: searchScope.isSessionAdmitted,
    directories: searchScope.directories,
  });
  const conversationResults = useExcludeChildSearchResults(conversationSearch.results, allSearchSessions);
  const searchTotalCount = conversationSearch.totalCount;
  const searchRevealKey = `${view.searchText}\0${view.searchScope}`;
  const [revealedSearchSections, setRevealedSearchSections] = React.useState<ReadonlySet<SearchResultSection>>(NO_REVEALED_SECTIONS);
  const showMoreSearchResults = React.useCallback((section: SearchResultSection) => setRevealedSearchSections((current) => new Set([...current, section])), []);
  React.useEffect(() => setRevealedSearchSections(NO_REVEALED_SECTIONS), [searchRevealKey]);
  const contentSearchStatus = conversationSearch.contentStatus;
  const onSearchStatusChange = view.onSearchStatusChange;
  React.useEffect(() => { onSearchStatusChange(contentSearchStatus); }, [contentSearchStatus, onSearchStatusChange]);
  const searchOwnership = React.useMemo(() => searchActive
    ? createSessionOwnershipIndex(allSearchSessions, topology.projects, topology.availableWorktreesByProject, topology.isVSCode, [], authoritativeProjects, spaceList, latest.nestedSessionOwners, machineWorks.ownership, machineEvidence, latest.goneDirectories)
    : null, [allSearchSessions, authoritativeProjects, latest.goneDirectories, latest.nestedSessionOwners, machineEvidence, machineWorks.ownership, searchActive, spaceList, topology.availableWorktreesByProject, topology.isVSCode, topology.projects]);
  const searchResultSessions = React.useMemo(() => {
    if (!searchActive) return [];
    const sessionsById = new Map(allSearchSessions.map((session) => [session.id, session]));
    return conversationResults.flatMap((result) => sessionsById.get(result.sessionId) ?? []);
  }, [allSearchSessions, conversationResults, searchActive]);
  const searchLocationById = React.useMemo(() => searchOwnership
    ? resolveSidebarSessionLocations({
      sessions: searchResultSessions,
      projects: topology.projects,
      ownerBySessionId: searchOwnership.bySessionId,
      spaceLabelById,
      machineNameById: machineNames,
      availableWorktreesByProject: topology.availableWorktreesByProject,
      gitBranches: topology.gitBranches,
      homeDirectory: view.homeDirectory,
      rootBranchByProjectId: topology.projectRootBranches,
      hideBranchMatchingProjectLabel: false,
    })
    : EMPTY_SEARCH_LOCATIONS, [machineNames, searchOwnership, searchResultSessions, spaceLabelById, topology.availableWorktreesByProject, topology.gitBranches, topology.projectRootBranches, topology.projects, view.homeDirectory]);
  const searchProjectById = React.useMemo(() => searchActive
    ? new Map(topology.projects.map((project): [string, ConversationResultProject] => [project.id, {
      id: project.id,
      label: project.label?.trim() || formatDirectoryName(project.normalizedPath, view.homeDirectory) || project.normalizedPath,
      icon: project.icon,
      color: project.color,
      iconImage: project.iconImage,
      iconBackground: project.iconBackground,
    }]))
    : EMPTY_SEARCH_PROJECTS, [searchActive, topology.projects, view.homeDirectory]);
  const [visibleSessionCountByGroup, setVisibleSessionCountByGroup] = React.useState<Map<string, number>>(new Map());
  const [visibleActivityCountByKey, setVisibleActivityCountByKey] = React.useState<Map<string, number>>(new Map());
  const showMoreGroupSessions = React.useCallback((groupId: string, currentVisibleCount: number, increment = 7) => {
    setVisibleSessionCountByGroup((current) => new Map(current).set(groupId, currentVisibleCount + increment));
  }, []);
  const resetGroupSessionLimit = React.useCallback((groupId: string) => {
    setVisibleSessionCountByGroup((current) => {
      if (!current.has(groupId)) return current;
      const next = new Map(current);
      next.delete(groupId);
      return next;
    });
  }, []);
  React.useEffect(() => {
    setVisibleSessionCountByGroup((current) => {
      if (current.size === 0) return current;
      const isCollapsedKey = (key: string): boolean => (
        projectView.collapsedGroups.has(key)
        || [...projectView.collapsedProjects].some((projectId) => key.startsWith(`${projectId}:`))
      );
      const stale = [...current.keys()].filter(isCollapsedKey);
      if (stale.length === 0) return current;
      const next = new Map(current);
      for (const key of stale) next.delete(key);
      return next;
    });
  }, [projectView.collapsedGroups, projectView.collapsedProjects]);
  const { showChatsSection, showSubagentSessions } = useSidebarRowDisplay();
  const projectDisplayMode = useSessionDisplayStore((state) => state.projectDisplayMode);
  const singleProjectId = useSessionDisplayStore((state) => state.singleProjectId);
  const setSingleProjectId = useSessionDisplayStore((state) => state.setSingleProjectId);
  const sidebarGrouping = useSessionDisplayStore(resolveSidebarGrouping);
  const keepWorkInPlaceSetting = useSessionDisplayStore((state) => state.keepWorkInPlace);
  const timeGrouping = !topology.isVSCode && sidebarGrouping === 'time';
  const supportsSingleProjectMode = !topology.isVSCode && !isCapacitorApp();
  const singleProjectMode = supportsSingleProjectMode && projectDisplayMode === 'single' && !timeGrouping;
  const keepWorkInPlace = topology.isVSCode || keepWorkInPlaceSetting;
  const latestRunIndex = React.useMemo(() => buildMultiRunIndex(
    latest.rootSessions,
    (session) => normalizePath(topology.worktreeMetadata.get(session.id)?.projectDirectory ?? session.directory ?? null),
  ), [latest.rootSessions, topology.worktreeMetadata]);
  const runMembershipRef = React.useRef<{ signature: string; map: ReadonlyMap<string, string> } | null>(null);
  const runKeyBySessionId = React.useMemo(() => {
    const signature = Array.from(latestRunIndex.runKeyBySessionId, ([id, key]) => `${id}\u0000${key}`).sort().join('\u0001');
    if (runMembershipRef.current?.signature !== signature) {
      runMembershipRef.current = { signature, map: latestRunIndex.runKeyBySessionId };
    }
    return runMembershipRef.current.map;
  }, [latestRunIndex]);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingRowKey, setEditingRowKey] = React.useState<string | null>(null);
  const [editTitle, setEditTitle] = React.useState('');
  const [openSidebarMenuKey, setOpenSidebarMenuKey] = React.useState<string | null>(null);
  const [folderRename, setFolderRename] = React.useState<{ scopeKey: string; folderId: string; draft: string } | null>(null);
  const startFolderRename = React.useCallback((scopeKey: string, folder: { id: string; name: string }) => {
    setFolderRename({ scopeKey, folderId: folder.id, draft: folder.name });
  }, []);
  const setFolderRenameDraft = React.useCallback((draft: string) => {
    setFolderRename((current) => current ? { ...current, draft } : null);
  }, []);
  const clearFolderRename = React.useCallback(() => setFolderRename(null), []);
  const { expandedParents, toggleParent } = useExpandedParents();
  const setCurrentSession = useSessionUIStore((state) => state.setCurrentSession);
  const selectSessionForProject = React.useCallback((sessionId: string, sessionDirectory: string | null) => {
    if (sessionId === useSessionUIStore.getState().currentSessionId) return;
    setCurrentSession(sessionId, sessionDirectory);
  }, [setCurrentSession]);
  const prefetchSession = usePrefetchSessionMessages();
  const allWorktreeByPath = React.useMemo(() => buildWorktreeByPathIndex(topology.availableWorktreesByProject, topology.projects), [topology.availableWorktreesByProject, topology.projects]);
  const { buildGroupedSessions, getGroupingSessions } = useSessionGrouping({
    homeDirectory: view.homeDirectory,
    worktreeMetadata: topology.worktreeMetadata,
    pinnedSessionIds: latest.pinnedSessionIds,
    sessionOrderRanks: latest.sessionOrderRanks,
    gitBranches: topology.gitBranches,
    isVSCode: topology.isVSCode,
    sessionById: latest.sessionById,
    childrenMap: latest.childrenMap,
    nestedSessionIds: latest.nestedSessionIds,
    sessionOwners: latestOwnership.bySessionId,
    spacesByProject,
    machineWorksByProject: machineWorks.worksByProject,
    machineWorktrees: machineWorks.worktrees, allWorktreeByPath, goneArchivedIds: latest.goneArchivedIds,
    machineNames,
    runKeyBySessionId,
  });
  const { getSessionsForProject, getArchivedSessionsForProject } = useProjectSessionLists({ ownership: latestOwnership });
  const separateMachines = focusSection ? NO_MACHINE_SIDEBARS : machineSidebars;
  const latestChats = useSidebarChatGroups({
    collection: latest, separateMachines, showSubagentSessions, isVSCode: topology.isVSCode, showInlineArchived: view.showInlineArchived, worktreeMetadata: topology.worktreeMetadata, allWorktreeByPath, sessionOwners: latestOwnership.bySessionId,
  });
  const latestSections = useSessionSidebarSections({
    normalizedProjects: topology.projects,
    getSessionsForProject,
    getArchivedSessionsForProject,
    availableWorktreesByProject: topology.availableWorktreesByProject,
    projectRepoStatus: topology.projectRepoStatus,
    projectRootBranches: topology.projectRootBranches,
    gitBranches: topology.gitBranches,
    sessionOrderRanks: latest.sessionOrderRanks,
    lastRepoStatus: topology.lastRepoStatus,
    buildGroupedSessions,
    getGroupingSessions,
    sessionById: latest.sessionById,
    childrenMap: latest.childrenMap,
  });
  // Each step below draws from one moment: rows never mix a new order with old projects.
  const indexed = useAfterChatPaint({
    collection: latest, ownership: latestOwnership, ...latestChats, ...latestSections, runIndex: latestRunIndex,
  }, 2);
  const sessionRows = useSessionDisplayStore((state) => !state.groupWorktreeSessions);
  const latestWorkIndex = React.useMemo(() => buildSidebarWorkIndex(indexed.projectSections, sessionRows), [indexed.projectSections, sessionRows]);
  const latestWorktreeArchive = React.useMemo(() => buildWorktreeArchiveAnchors({
    groupWorks: latestWorkIndex.groupWorks.filter((ref) => !projectsSessionRows(ref.group, sessionRows)),
    archivedSessions: indexed.collection.archivedSessions,
    orderedSessions: indexed.collection.orderedSessions,
    orderValueOf: (session) => getSessionLifecycleOrderValue(session, indexed.collection.sessionOrderRanks),
    isPinned: (session) => isSessionPinned(indexed.collection.pinnedSessionIds, session.directory, session.id),
    isTopLevel: (session) => listedAsRoot(session, indexed.collection.nestedSessionIds, showSubagentSessions),
  }), [indexed.collection.archivedSessions, indexed.collection.nestedSessionIds, indexed.collection.orderedSessions, indexed.collection.pinnedSessionIds, indexed.collection.sessionOrderRanks, sessionRows, showSubagentSessions, latestWorkIndex]);
  const latestSessionRootIndex = React.useMemo(
    () => buildSessionRootIndex(indexed.collection.rootSessions, indexed.collection.childrenMap),
    [indexed.collection.childrenMap, indexed.collection.rootSessions],
  );
  const picked = useAfterChatPaint({
    ...indexed, workIndex: latestWorkIndex, worktreeArchive: latestWorktreeArchive, sessionRootIndex: latestSessionRootIndex,
  }, 3);

  const onSearchMatchCountChange = view.onSearchMatchCountChange;
  React.useEffect(() => () => onSearchMatchCountChange(0), [onSearchMatchCountChange]);

  const childStores = useChildStoreManager();
  const source = view.useGroupedSections ? picked.projectSections : picked.flatSectionsForRender;
  const sectionsForSidebarRender = React.useMemo(() => view.showInlineArchived ? source : source.map((section) => (
    section.groups.some((group) => group.isArchivedBucket)
      ? { ...section, groups: section.groups.filter((group) => !group.isArchivedBucket) }
      : section
  )), [source, view.showInlineArchived]);
  const getFolderScopesForProject = React.useCallback((projectId: string) => {
    const section = picked.flatSectionsForRender.find((entry) => entry.project.id === projectId);
    if (!section) return [];
    const scopes = section.groups.find((group) => !group.isArchivedBucket)?.folderScopes ?? [];
    const hidden = machineWorks.hiddenFolderScopes.get(section.project.normalizedPath);
    return hidden ? [...scopes, ...hidden] : scopes;
  }, [picked.flatSectionsForRender, machineWorks.hiddenFolderScopes]);
  useArchivedAutoFolders({
    enabled: true,
    normalizedProjects: topology.projects,
    ownership: picked.ownership,
    isSessionsLoading: view.isSessionsLoading,
    hasAuthoritativeGlobalSessions: picked.collection.hasAuthoritativeGlobalSessions,
    isWorktreeTopologyLoading: view.isWorktreeTopologyLoading,
    unresolvedWorktreeProjectPaths: view.unresolvedWorktreeProjectPaths,
    foldersMap,
    createFolder,
    addSessionToFolder,
  });
  const { sourceControl } = useRuntimeAPIs();
  const ensurePrStatusEntry = useGitHubPrStatusStore((state) => state.ensureEntry);
  const setPrStatusParams = useGitHubPrStatusStore((state) => state.setParams);
  const refreshPrStatusTargets = useGitHubPrStatusStore((state) => state.refreshTargets);
  const clearDirectoryStatus = useGitHubPrStatusStore((state) => state.clearDirectoryStatus);
  const beginActiveSourceControlContextsLoad = useGitHubPrStatusStore((state) => state.beginActiveContextsLoad);
  const commitActiveSourceControlContexts = useGitHubPrStatusStore((state) => state.commitActiveContexts);
  const releaseActiveSourceControlContexts = useGitHubPrStatusStore((state) => state.releaseActiveContexts);
  const sourceControlContextsOwnerId = React.useId();
  const retriedMissingChangeRequestKeysRef = React.useRef<Set<string>>(new Set());
  const registeredContextDirectoriesRef = React.useRef<RegisteredContextDirectories>(new Map());
  const latestSessionOrderIndex = React.useMemo(
    () => new Map(picked.collection.orderedSessions.map((session, index) => [session.id, index])),
    [picked.collection.orderedSessions],
  );
  const [heldProjectOrder, setHeldProjectOrder] = React.useState<readonly string[] | null>(null);
  const shownProjectOrderRef = React.useRef<readonly string[]>([]);
  const holdsProjectOrder = view.projectSortOrder === 'recent';
  React.useEffect(() => {
    if (!holdsProjectOrder) setHeldProjectOrder(null);
  }, [holdsProjectOrder]);
  const latestOrderedSectionsForRender = React.useMemo(() => {
    const ranked = rankByLatestActivity(sectionsForSidebarRender, view.projectSortOrder, (section) => section.project.id, picked.ownership.sessionsByProject);
    return [...(heldProjectOrder && holdsProjectOrder ? holdOrder(ranked, heldProjectOrder, (section) => section.project.id) : ranked)];
  }, [heldProjectOrder, holdsProjectOrder, picked.ownership.sessionsByProject, sectionsForSidebarRender, view.projectSortOrder]);
  React.useEffect(() => {
    shownProjectOrderRef.current = latestOrderedSectionsForRender.map((section) => section.project.id);
  }, [latestOrderedSectionsForRender]);
  const { sessionWorkEnabled, doneHintEnabled: sessionDoneHintEnabled } = useSidebarWorkSettings();
  const showWorkSection = useSessionDisplayStore((state) => state.showWorkSection);
  const showPinnedSection = useSessionDisplayStore((state) => state.showPinnedSection);
  const keepPinnedInPlace = useSessionDisplayStore((state) => state.keepPinnedInPlace);
  const pinnedInWork = useSessionDisplayStore((state) => state.pinnedInWork);
  const detailedZoneRows = useSessionDisplayStore((state) => state.detailedZoneRows);
  const savedSections = useSessionDisplayStore((state) => state.sections);
  const hiddenSections = useSessionDisplayStore((state) => state.hiddenSections);
  const listsPages = !topology.isVSCode && !view.mobileVariant;
  const sidebarPages = useSidebarPages(listsPages);
  const visibleSections = React.useMemo(() => resolveVisibleSidebarSections({
    sections: savedSections,
    hiddenSections,
    draft: sectionDraft,
    draftIsNew: sectionDraftIsNew,
    focus: focusSection,
    show: { chats: showChatsSection, pinned: showPinnedSection, work: sessionWorkEnabled && showWorkSection },
    keepWorkInPlace,
    keepPinnedInPlace,
    customSections: !topology.isVSCode,
    pages: listsPages,
  }), [hiddenSections, keepPinnedInPlace, keepWorkInPlace, listsPages, savedSections, sectionDraft, sectionDraftIsNew, focusSection, sessionWorkEnabled, showChatsSection, showPinnedSection, showWorkSection, topology.isVSCode]);
  const latestMachineChats = showChatsSection ? picked.machineChatGroups : NO_MACHINE_CHATS;
  const latestComputers = React.useMemo(() => separateMachines
    .filter((machine) => machine.projectIds.size > 0 || picked.machineChatGroups.has(machine.nodeId))
    .map((machine) => resolveSidebarComputer(machine, { work: sessionWorkEnabled, keepWorkInPlace, keepPinnedInPlace })),
  [keepPinnedInPlace, keepWorkInPlace, separateMachines, sessionWorkEnabled, picked.machineChatGroups]);
  const listedSections = React.useMemo(() => [...visibleSections, ...latestComputers.flatMap((computer) => computer.sections)], [latestComputers, visibleSections]);
  const showPinned = listedSections.some((section) => section.kind === 'pinned');
  const showWork = listedSections.some((section) => section.kind === 'work');
  const customTimeSections = listedSections.some((section) => section.kind === 'custom' && section.section.grouping === 'time');
  const customPinSections = listedSections.some((section) => section.kind === 'custom' && section.section.grouping === 'time' && section.section.filter.pins.length > 0);
  const { liveFacts } = useAfterChatPaint({ liveFacts: useSidebarLiveFacts(view.isVisible && listedSections.some((section) => (
    section.kind === 'custom' && section.section.grouping === 'time' && sidebarSectionReadsLiveState(section.section.filter)
  ))) });
  const { planSessionIds, planKnownProjectIds, machinePlans } = useSidebarSectionPlans(view.isVisible, listedSections, topology.projects);
  const { activityFilterNow, timelineTodayStart } = useSidebarClocks(view.isVisible, timeGrouping, listedSections.some((section) => (
    section.kind === 'custom' && section.section.grouping === 'time' && sidebarSectionReadsActivity(section.section.filter)
  )));
  const orderedDrafts = useDraftsInSidebarOrder();
  const { openDraftDirectory, openNestedSessionId, openDraftSpaceId } = useOpenSidebarTargets(picked.collection.nestedSessionIds);
  const latestDraftPlacement = React.useMemo(() => {
    const byGroupKey = new Map<string, SessionDraft[]>();
    const rootDrafts: Array<{ draft: SessionDraft; projectId: string }> = [];
    if (topology.isVSCode) return { byGroupKey, rootDrafts };
    for (const draft of orderedDrafts) {
      const directory = normalizePath(draft.directory);
      if (!directory || (!showOtherMachines && nodeIdOfLocation(directory))) continue;
      const section = picked.projectSections.find((entry) => entry.project.id === draft.projectId)
        ?? picked.projectSections
          .filter((entry) => isPathWithinProject(directory, entry.project.normalizedPath))
          .sort((left, right) => right.project.normalizedPath.length - left.project.normalizedPath.length)[0];
      if (!section) continue;
      const worktreeGroup = section.groups.find((group) => isGroupWork(group) && isPathWithinProject(directory, group.directory));
      const group = worktreeGroup ?? section.groups.find((entry) => entry.isMain);
      if (!group) continue;
      const groupKey = `${section.project.id}:${group.id}`;
      byGroupKey.set(groupKey, [...(byGroupKey.get(groupKey) ?? []), draft]);
      if (!worktreeGroup) rootDrafts.push({ draft, projectId: section.project.id });
    }
    return { byGroupKey, rootDrafts };
  }, [orderedDrafts, picked.projectSections, showOtherMachines, topology.isVSCode]);
  const removingWorktreePaths = useRemovingWorktreePaths();
  const lastWorkKeysRef = React.useRef<readonly string[]>([]);
  const latestIsPinnedWork = React.useCallback((ref: SidebarWorkRef): boolean => {
    if (ref.kind === 'group') return ref.group.worktree?.pinnedAt !== undefined;
    if (ref.originGroup?.worktree?.pinnedAt !== undefined) return true;
    const root = picked.collection.sessionById.get(ref.rootSessionId);
    return Boolean(root && isSessionPinned(picked.collection.pinnedSessionIds, root.directory, root.id));
  }, [picked.collection.pinnedSessionIds, picked.collection.sessionById]);
  useClosePinnedWork({ orderedSessions: picked.collection.orderedSessions, pinnedSessionIds: picked.collection.pinnedSessionIds, sessionRootIndex: picked.sessionRootIndex, workIndex: picked.workIndex, isPinnedWork: latestIsPinnedWork });
  const { getTimeOrderedSessions } = picked.collection;
  const latestSectionCandidates = React.useMemo(() => {
    const sessionRef = (session: Session): SidebarWorkRef => {
      const chat = isChatDirectoryPath(session.directory);
      const ref = chat ? undefined : picked.workIndex.bySessionId.get(session.id);
      return ref?.kind === 'session' && ref.rootSessionId === session.id
        ? ref
        : { kind: 'session', key: `session:${session.id}`, projectId: chat ? null : picked.ownership.bySessionId.get(session.id)?.projectId ?? null, rootSessionId: session.id, chat };
    };
    const isPinnedRoot = (session: Session): boolean => (
      !session.time?.archived && listedAsRoot(session, picked.collection.nestedSessionIds, showSubagentSessions) && isSessionPinned(picked.collection.pinnedSessionIds, session.directory, session.id)
    );
    const pinned = showPinned
      ? projectDefaultPins(sessionRows, picked.collection.orderedSessions, picked.workIndex.groupWorks, isPinnedRoot, sessionRef)
      : [];
    const work = showWork
      ? orderInWorkWorks(getTimeOrderedSessions(), picked.workIndex, picked.sessionRootIndex, isChatDirectoryPath).filter((ref) => pinnedInWork || !latestIsPinnedWork(ref))
      : [];
    const begun = showWork
      ? picked.workIndex.groupWorks.filter((ref) => ref.group.sessions.length === 0 && (pinnedInWork || !latestIsPinnedWork(ref)) && !work.some((entry) => entry.key === ref.key) && (
        latestDraftPlacement.byGroupKey.has(ref.key)
        || Boolean(openDraftDirectory && isPathWithinProject(openDraftDirectory, normalizePath(ref.group.directory ?? null)))
        || Boolean(openDraftSpaceId && ref.group.space?.id === openDraftSpaceId)
      ))
      : [];
    const listed = [...begun, ...work];
    if (showWork && removingWorktreePaths.size > 0) {
      const listedKeys = new Set(listed.map((ref) => ref.key));
      lastWorkKeysRef.current.forEach((key, index) => {
        if (listedKeys.has(key)) return;
        const ref = picked.workIndex.groupWorks.find((entry) => entry.key === key);
        const path = normalizePath(ref?.group.directory ?? null);
        if (ref && path && removingWorktreePaths.has(path)) listed.splice(Math.min(index, listed.length), 0, ref);
      });
    }
    if (!customTimeSections) return { pinned, work: listed, all: [] };
    const all = orderSidebarWorks(getTimeOrderedSessions(), picked.workIndex, (session) => (
      !session.time?.archived && !picked.collection.goneArchivedIds.has(session.id) && (!isChatDirectoryPath(session.directory) || (customPinSections && isPinnedRoot(session)) || (focusSection !== null && listedAsRoot(session, picked.collection.nestedSessionIds, showSubagentSessions)))
    ), picked.worktreeArchive.anchors, (session) => isChatDirectoryPath(session.directory) ? sessionRef(session) : undefined);
    const seen = new Set(all.map((ref) => ref.key));
    const unstarted = picked.workIndex.groupWorks.filter((ref) => !seen.has(ref.key) && retainsSectionWorktree(sessionRows, ref));
    const leads = (ref: SidebarWorkRef): boolean => ref.kind === 'group' && Boolean(ref.group.space && liveSpaceIds.has(ref.group.space.id));
    return { pinned, work: listed, all: [...unstarted.filter(leads), ...all, ...unstarted.filter((ref) => !leads(ref))] };
  }, [picked.collection.orderedSessions, getTimeOrderedSessions, picked.collection.goneArchivedIds, picked.collection.nestedSessionIds, picked.collection.pinnedSessionIds, customPinSections, customTimeSections, latestDraftPlacement, focusSection, latestIsPinnedWork, liveSpaceIds, openDraftDirectory, openDraftSpaceId, picked.ownership.bySessionId, pinnedInWork, removingWorktreePaths, picked.sessionRootIndex, sessionRows, showPinned, showSubagentSessions, showWork, picked.workIndex, picked.worktreeArchive]);
  const projectIds = React.useMemo(() => new Set(picked.projectSections.map((section) => section.project.id)), [picked.projectSections]);
  const latestFolderByMember = React.useMemo(
    () => addSessionFolderMembership(
      buildFolderMembershipIndex(topology.projects, foldersMap, machineWorks.worksByProject), picked.projectSections, foldersMap, sessionRows,
    ),
    [foldersMap, machineWorks.worksByProject, picked.projectSections, sessionRows, topology.projects],
  );
  const latestMembership = React.useMemo(() => {
    const context = { sessionById: picked.collection.sessionById, childrenMap: picked.collection.childrenMap, runKeyBySessionId, live: liveFacts, planSessionIds, planKnownProjectIds, machinePlans, folderByMember: latestFolderByMember, doneHintEnabled: sessionDoneHintEnabled };
    const factsByKey = new Map<string, SidebarWorkFacts>();
    const directoryByProject = new Map(topology.projects.map((project) => [project.id, project.normalizedPath]));
    return resolveComputersMembership({
      sections: visibleSections,
      computers: latestComputers,
      candidates: latestSectionCandidates,
      isEligible: (ref, pins) => matchesProjectedSection(sessionRows, ref, pins),
      isPinned: latestIsPinnedWork,
      projectIds,
      computerOf: (ref) => nodeIdOfLocation(ref.projectId ? directoryByProject.get(ref.projectId) : ref.kind === 'session' ? picked.collection.sessionById.get(ref.rootSessionId)?.directory : null),
      factsOf: (ref) => {
        const cached = factsByKey.get(ref.key);
        if (cached) return cached;
        const facts = buildSidebarWorkFacts(ref, context);
        factsByKey.set(ref.key, facts);
        return facts;
      },
      now: Math.max(activityFilterNow, Date.now()),
    });
  }, [activityFilterNow, picked.collection.childrenMap, picked.collection.sessionById, latestComputers, latestFolderByMember, latestIsPinnedWork, liveFacts, machinePlans, planSessionIds, planKnownProjectIds, projectIds, runKeyBySessionId, latestSectionCandidates, sessionDoneHintEnabled, sessionRows, topology.projects, visibleSections]);
  const placed = useAfterChatPaint({
    ...picked,
    computers: latestComputers,
    shownMachineChats: latestMachineChats,
    sectionCandidates: latestSectionCandidates,
    folderByMember: latestFolderByMember,
    membership: latestMembership,
    isPinnedWork: latestIsPinnedWork,
    draftPlacement: latestDraftPlacement,
    orderedSectionsForRender: latestOrderedSectionsForRender,
    sessionOrderIndex: latestSessionOrderIndex,
  }, 4);
  React.useEffect(() => {
    if (!sectionDraft) return;
    const count = sectionDraft.grouping === 'project'
      ? placed.membership.projectGroups.get(sectionDraft.id)?.length ?? 0
      : placed.membership.custom.get(sectionDraft.id)?.length ?? 0;
    if (useSidebarSectionsUiStore.getState().draftMatchCount !== count) useSidebarSectionsUiStore.setState({ draftMatchCount: count });
  }, [placed.membership, sectionDraft]);
  const zoneWorks = React.useMemo((): ZoneWorks => {
    const pinned = placed.membership.pinned.flatMap((ref) => {
      if (ref.kind !== 'session') return [];
      const session = placed.collection.sessionById.get(ref.rootSessionId);
      return session ? [session] : [];
    });
    const pinnedWorktrees = placed.membership.pinned.filter((ref) => ref.kind === 'group');
    if (pinned.length === 0 && pinnedWorktrees.length === 0 && placed.membership.work.length === 0) return EMPTY_ZONE_WORKS;
    return { pinned, pinnedWorktrees, work: placed.membership.work };
  }, [placed.collection.sessionById, placed.membership]);
  React.useEffect(() => {
    lastWorkKeysRef.current = placed.sectionCandidates.work.map((ref) => ref.key);
  }, [placed.sectionCandidates]);
  const worktreeWorkKeys = React.useMemo(() => new Set(placed.workIndex.groupWorks.map((ref) => ref.key)), [placed.workIndex]);
  const latestCollapsedGroups = React.useMemo(() => {
    if (worktreeWorkKeys.size === 0) return projectView.collapsedGroups;
    const next = new Set(projectView.collapsedGroups);
    for (const key of worktreeWorkKeys) {
      if (isWorkExpanded(projectView.workExpansion, key)) next.delete(key);
      else next.add(key);
    }
    return next;
  }, [projectView.collapsedGroups, projectView.workExpansion, worktreeWorkKeys]);
  const toggleGroupOrWork = React.useCallback((key: string) => {
    if (worktreeWorkKeys.has(key)) toggleWork(key);
    else toggleGroup(key);
  }, [toggleGroup, toggleWork, worktreeWorkKeys]);
  const latestWorkSessions = React.useMemo(
    () => selectInWorkSessions(zoneWorks.work, placed.collection.orderedSessions, placed.workIndex, placed.sessionRootIndex, isChatDirectoryPath),
    [placed.collection.orderedSessions, placed.sessionRootIndex, placed.workIndex, zoneWorks.work],
  );
  const buildZoneItems = React.useCallback((zone: readonly Session[]) => {
    if (zone.length === 0) return EMPTY_ZONE_ITEMS;
    const locations = resolveSidebarSessionLocations({
      sessions: collectActiveZoneLocationSessions(zone, placed.collection.childrenMap),
      projects: topology.projects,
      ownerBySessionId: placed.ownership.bySessionId,
      spaceLabelById,
      machineNameById: machineNames,
      availableWorktreesByProject: topology.availableWorktreesByProject,
      gitBranches: topology.gitBranches,
      homeDirectory: view.homeDirectory,
      rootBranchByProjectId: topology.projectRootBranches,
      hideBranchMatchingProjectLabel: false,
    });
    const worktreeOf = (entry: Session): WorktreeMetadata | null => locations.get(entry.id)?.worktree ?? null;
    const nodes = new Map(zone.map((session) => [session.id, buildActiveSessionNode(placed.collection.childrenMap, session, worktreeOf)]));
    return deriveTimelineActivityItems({
      sessions: zone,
      getSessionLocation: (sessionId) => locations.get(sessionId) ?? null,
      getSessionNode: (session) => nodes.get(session.id) ?? buildActiveSessionNode(placed.collection.childrenMap, session, worktreeOf),
    });
  }, [placed.collection.childrenMap, machineNames, placed.ownership.bySessionId, spaceLabelById, topology.availableWorktreesByProject, topology.gitBranches, topology.projectRootBranches, topology.projects, view.homeDirectory]);
  const toWorkEntries = React.useCallback((refs: readonly SidebarWorkRef[]): readonly SessionSidebarWorkEntry[] => {
    if (refs.length === 0) return EMPTY_WORK_ENTRIES;
    const roots = refs.flatMap((ref) => {
      if (ref.kind !== 'session') return [];
      const session = placed.collection.sessionById.get(ref.rootSessionId);
      return session ? [session] : [];
    });
    const itemById = new Map(buildZoneItems(roots).map((item) => [item.node.session.id, item]));
    return refs.flatMap((ref): SessionSidebarWorkEntry[] => {
      if (ref.kind === 'group') return [{ kind: 'group', groupKey: ref.key, projectId: ref.projectId, group: ref.group }];
      const item = itemById.get(ref.rootSessionId);
      return item ? [{ kind: 'session', item }] : [];
    });
  }, [buildZoneItems, placed.collection.sessionById]);
  const latestPinnedItems = React.useMemo(() => buildZoneItems(zoneWorks.pinned), [buildZoneItems, zoneWorks.pinned]);
  const latestPinnedWorktreeEntries = React.useMemo(() => toWorkEntries(zoneWorks.pinnedWorktrees), [toWorkEntries, zoneWorks.pinnedWorktrees]);
  const latestWorkEntries = React.useMemo(() => toWorkEntries(zoneWorks.work), [toWorkEntries, zoneWorks.work]);
  const latestCustomEntries = React.useMemo(() => new Map(
    [...placed.membership.custom].map(([id, refs]) => [id, toWorkEntries(refs)] as const),
  ), [placed.membership.custom, toWorkEntries]);
  const latestTimeEntries = React.useMemo((): readonly SessionSidebarTimelineEntry[] | null => {
    if (!timeGrouping) return null;
    const listedKeys = new Set([...placed.membership.claimedKeys, ...zoneWorks.work.flatMap((ref) => (placed.isPinnedWork(ref) ? [] : [ref.key]))]);
    const inClaimedProject = (projectId: string | null): boolean => projectId !== null && placed.membership.claimedProjectIds.has(projectId);
    return buildTimelineEntries({
      orderedSessions: placed.collection.orderedSessions,
      workIndex: placed.workIndex,
      archive: placed.worktreeArchive,
      include: (session) => !session.time?.archived && !isChatDirectoryPath(session.directory),
      isExcluded: (ref) => listedKeys.has(ref.key) || inClaimedProject(ref.projectId) || isFiledInFolder(ref, placed.folderByMember),
      sessionRows,
      isLiveSpace: (ref) => ref.kind === 'group' && Boolean(ref.group.space && liveSpaceIds.has(ref.group.space.id)),
      orderValueOf: (session) => getSessionLifecycleOrderValue(session, placed.collection.sessionOrderRanks),
      isPinned: (session) => isSessionPinned(placed.collection.pinnedSessionIds, session.directory, session.id),
      rootDrafts: placed.draftPlacement.rootDrafts.filter(({ projectId }) => !inClaimedProject(projectId)),
      sessionRowDrafts: projectSessionRowDrafts(sessionRows, placed.workIndex.groupWorks, placed.draftPlacement.byGroupKey, inClaimedProject, (ref) => isFiledInFolder(ref, placed.folderByMember), listedKeys),
      toWorkEntries,
    });
  }, [placed.collection.orderedSessions, placed.collection.pinnedSessionIds, placed.collection.sessionOrderRanks, placed.draftPlacement, placed.folderByMember, placed.isPinnedWork, liveSpaceIds, placed.membership.claimedKeys, placed.membership.claimedProjectIds, sessionRows, timeGrouping, toWorkEntries, placed.workIndex, placed.worktreeArchive, zoneWorks]);
  const moved = React.useMemo(() => {
    const sessionIds: string[] = [];
    const groupKeys: string[] = [];
    const refs = [...placed.sectionCandidates.pinned, ...placed.sectionCandidates.work, ...placed.sectionCandidates.all];
    const seen = new Set<string>();
    for (const ref of refs) {
      if (seen.has(ref.key) || !placed.membership.claimedKeys.has(ref.key)) continue;
      seen.add(ref.key);
      if (ref.kind === 'session') sessionIds.push(ref.rootSessionId);
      else groupKeys.push(ref.key);
    }
    return {
      movedSessionIds: sessionIds.length > 0 ? new Set(sessionIds) : EMPTY_IDS,
      movedGroupKeys: groupKeys.length > 0 ? new Set(groupKeys) : EMPTY_IDS,
    };
  }, [placed.membership.claimedKeys, placed.sectionCandidates]);
  const rowSource = useAfterChatPaint({
    ...placed,
    ...moved,
    collapsedGroups: latestCollapsedGroups,
    workSessions: latestWorkSessions,
    pinnedItems: latestPinnedItems,
    pinnedWorktreeEntries: latestPinnedWorktreeEntries,
    workEntries: latestWorkEntries,
    customEntries: latestCustomEntries,
    timeEntries: latestTimeEntries,
  }, 5);
  const { collection, ownership, chatGroup, archivedChatGroup, machineChatGroups, projectSections } = rowSource;
  const { computers, runIndex, shownMachineChats, workIndex, worktreeArchive, folderByMember, membership, draftPlacement, orderedSectionsForRender, sessionOrderIndex } = rowSource;
  const { collapsedGroups, workSessions, pinnedItems, pinnedWorktreeEntries, workEntries, customEntries, timeEntries, movedSessionIds, movedGroupKeys } = rowSource;
  const pageStates = React.useMemo(() => sidebarPages.map((page) => ({ id: page.id, open: page.open })), [sidebarPages]);
  const sidebarBlocks = React.useMemo(() => buildSidebarBlocks({
    sections: visibleSections, computers, membership, chatGroups: shownMachineChats, entriesById: customEntries, pages: pageStates, focusPending,
    names: {
      hub: machineSidebars[0]?.hubName || t('chat.chatInput.machines.thisComputer'),
      machine: t('sessions.sidebar.grouping.machineUnnamed'),
      chats: t(ACTIVITY_TITLE_KEY.chats),
      pinned: t(ACTIVITY_TITLE_KEY.pinned),
      work: t(ACTIVITY_TITLE_KEY.work),
      projects: t(ACTIVITY_TITLE_KEY.timeline),
    },
  }), [computers, customEntries, focusPending, machineSidebars, membership, pageStates, shownMachineChats, t, visibleSections]);
  useRevealMachineCheckoutInTree(projectSections, membership.projectGroups, projectView, projectViewActions);
  const urlMatcher = useRepositoryUrlMatcher();
  const shownPrs = React.useMemo(() => {
    const targets = new Map<string, { directory: string; branch: string }>();
    const repositoryRefs = new Map<string, RepositoryThreadRef>();
    const trackerItems = new Map<string, { provider: string; identifier: string; url: string; instance?: string }>();
    const addTarget = (directory: string | null, branch: string | null | undefined) => {
      const trimmed = branch?.trim();
      if (directory && trimmed) targets.set(getGitHubPrStatusKey(directory, trimmed), { directory, branch: trimmed });
    };
    const addNode = (node: SessionNode) => {
      addTarget(normalizePath(node.worktree?.path ?? null), node.worktree?.branch);
      if (!topology.isVSCode) {
        for (const change of getLinkedSidebarChanges(node.session, urlMatcher)) {
          if (change.repository) repositoryRefs.set(change.repository.key, change.repository);
        }
        for (const issue of getLinkedSidebarIssues(node.session, urlMatcher)) {
          if (issue.source === 'repository') repositoryRefs.set(issue.ref.key, issue.ref);
          else if (issue.source === 'tracker') {
            const identifier = issue.identifier.toUpperCase();
            trackerItems.set(`${issue.provider}|${issue.instance ?? issue.url}|${identifier}`, { provider: issue.provider, identifier, url: issue.url, instance: issue.instance });
          }
        }
      }
      node.children.forEach(addNode);
    };
    const addGroup = (group: SessionGroup) => {
      group.sessions.forEach(addNode);
      if (group.isMain || group.isArchivedBucket) return;
      const directory = normalizePath(group.directory ?? null);
      addTarget(directory, group.branch?.trim() || topology.gitBranches.get(directory || ''));
    };
    const addEntry = (entry: SessionSidebarWorkEntry) => {
      if (entry.kind === 'session') addNode(entry.item.node);
      else if (entry.kind === 'group') addGroup(entry.group);
    };
    pinnedItems.forEach((item) => addNode(item.node));
    pinnedWorktreeEntries.forEach(addEntry);
    if (!projectView.collapsedActivities.has('work')) workEntries.forEach(addEntry);
    for (const [id, entries] of customEntries) {
      if (!projectView.collapsedActivities.has(sidebarSectionActivityKey(id))) entries.forEach(addEntry);
    }
    if (timeEntries) {
      if (!projectView.collapsedActivities.has('timeline')) {
        timeEntries.forEach(addEntry);
        for (const ref of workIndex.groupWorks) if (isFiledInFolder(ref, folderByMember)) addGroup(ref.group);
        collectTimelineFolderNodes(projectSections, folderByMember, sessionRows).forEach(addNode);
      }
      return { targets, repositoryRefs: [...repositoryRefs.values()], trackerItems: [...trackerItems.values()] };
    }
    projectSections.forEach((section) => {
      if (projectView.collapsedProjects.has(section.project.id)) return;
      section.groups.forEach((group) => {
        if (!group.isArchivedBucket) addGroup(group);
      });
    });
    return { targets, repositoryRefs: [...repositoryRefs.values()], trackerItems: [...trackerItems.values()] };
  }, [customEntries, folderByMember, pinnedItems, pinnedWorktreeEntries, projectSections, projectView.collapsedActivities, projectView.collapsedProjects, sessionRows, timeEntries, topology.gitBranches, topology.isVSCode, urlMatcher, workEntries, workIndex]);
  const shownPrTargets = shownPrs.targets;
  const discoveryCandidatesRef = React.useRef<{ signature: string; candidates: Array<{ directory: string; branch: string }> } | null>(null);
  const discoveryCandidates = React.useMemo(() => {
    const candidates = limitSourceControlDiscoveryCandidates(shownPrTargets.values());
    const signature = sourceControlDiscoverySignature(candidates);
    if (discoveryCandidatesRef.current?.signature !== signature) {
      discoveryCandidatesRef.current = { signature, candidates };
    }
    return discoveryCandidatesRef.current.candidates;
  }, [shownPrTargets]);
  React.useEffect(() => {
    const candidates = discoveryCandidates;
    const discoveryRuntimeKey = getRuntimeKey();
    const isCurrent = captureRuntimeInstance();
    const candidateDirectories = new Set(candidates.map((candidate) => candidate.directory));
    reconcileRegisteredContextDirectories(
      registeredContextDirectoriesRef.current,
      discoveryRuntimeKey,
      candidateDirectories,
      (runtimeKey, directory) => releaseActiveSourceControlContexts(runtimeKey, directory, sourceControlContextsOwnerId),
    );
    if (candidates.length === 0) return;

    let cancelled = false;
    const discover = async (changedDirectory?: string, retryAfterMs = SIDEBAR_MISSING_CHANGE_REQUEST_RETURN_MS) => {
      if (cancelled || !isCurrent()) return;
      const now = Date.now();
      const contextsByDirectory = new Map<string, Promise<SourceControlReadContext[] | null>>();
      const readBinding = (directory: string) => repositoryBindingOwner.read(repositoryBindingOwner.scope(directory), sourceControl);
      const relayBindings = isRelayModeActive()
        ? runBackgroundNetworkTask(() => readWithConcurrency(
          candidates.filter((candidate) => !changedDirectory || candidate.directory === changedDirectory).map((candidate) => candidate.directory),
          RELAY_BINDING_READ_CONCURRENCY,
          readBinding,
        ))
        : null;
      const loadContexts = (directory: string): Promise<SourceControlReadContext[] | null> => {
        const pending = contextsByDirectory.get(directory);
        if (pending) return pending;
        const contextRequestId = beginActiveSourceControlContextsLoad(
          discoveryRuntimeKey,
          directory,
          sourceControlContextsOwnerId,
        );
        const loading = (relayBindings
          ? relayBindings.then(() => readBinding(directory))
          : runBackgroundNetworkTask(() => readBinding(directory))
        ).then((load) => {
          if (!load || cancelled || !isCurrent()) return null;
          const primaryContext = load.contexts[0];
          const contexts = primaryContext && getSourceControlReadContextAuthState(
            useSourceControlAuthStore.getState().entries[getSourceControlAuthKey(primaryContext)],
            primaryContext,
          ).connected ? [primaryContext] : [];
          const accepted = commitActiveSourceControlContexts(
            discoveryRuntimeKey,
            directory,
            sourceControlContextsOwnerId,
            contextRequestId,
            contexts,
          );
          if (!accepted) return null;
          if (contexts.length === 0) clearDirectoryStatus(directory);
          return contexts;
        });
        contextsByDirectory.set(directory, loading);
        return loading;
      };
      const resolvedTargets = await Promise.all(candidates
        .filter((candidate) => !changedDirectory || candidate.directory === changedDirectory)
        .map(async (candidate) => {
          const contexts = await loadContexts(candidate.directory);
          return (contexts ?? []).map((context) => ({ ...candidate, context }));
        }));

      if (cancelled || !isCurrent()) return;

      type DiscoveryTarget = { context: SourceControlReadContext; branch: string };
      const targetsByKey = new Map<string, DiscoveryTarget>();
      const activeTargetsByKey = new Map<string, DiscoveryTarget>();
      for (const target of resolvedTargets.flat()) {
        const key = getSourceControlStatusKey(target.context, target.branch);
        activeTargetsByKey.set(key, { context: target.context, branch: target.branch });
        const entry = useGitHubPrStatusStore.getState().entries[key];
        const changeRequest = entry?.status?.changeRequest ?? entry?.status?.pr;
        const changeRequestState = changeRequest?.state;
        const isTerminalChangeRequest = changeRequestState === 'closed' || changeRequestState === 'merged';
        const hasLiveChangeRequest = Boolean(changeRequest) && !isTerminalChangeRequest;
        const lastCheckedAt = Math.max(entry?.lastRefreshAt ?? 0, entry?.lastDiscoveryPollAt ?? 0);
        const shouldRetryMissingChangeRequest = Boolean(
          entry?.isInitialStatusResolved
          && !hasLiveChangeRequest
          && (
            !retriedMissingChangeRequestKeysRef.current.has(key)
            || now - lastCheckedAt >= retryAfterMs
          ),
        );
        if (!entry || !entry.isInitialStatusResolved || shouldRetryMissingChangeRequest) {
          if (shouldRetryMissingChangeRequest) retriedMissingChangeRequestKeysRef.current.add(key);
          if (!targetsByKey.has(key)) targetsByKey.set(key, { context: target.context, branch: target.branch });
        }
      }

      activeTargetsByKey.forEach((target, key) => {
        ensurePrStatusEntry(key);
        setPrStatusParams(key, {
          directory: target.context.directory,
          branch: target.branch,
          remoteName: target.context.primaryRemote,
          canShow: true,
          identity: target.context,
          readContext: target.context,
          sourceControl,
          authChecked: true,
          connected: true,
        });
      });

      if (targetsByKey.size === 0) return;

      await refreshPrStatusTargets([...targetsByKey.values()], { silent: true, markInitialResolved: true });
    };

    const bindingScopes = [...new Set(candidates.map((candidate) => candidate.directory))]
      .map((directory) => repositoryBindingOwner.scope(directory));
    const releases = bindingScopes.map((scope) => {
      let previous = repositoryBindingOwner.snapshot(scope);
      return repositoryBindingOwner.subscribe(scope, () => {
        const next = repositoryBindingOwner.snapshot(scope);
        const changed = previous.read !== null && previous !== next;
        previous = next;
        if (changed && !cancelled) void discover(scope.directory);
      });
    });
    const releaseAuth = useSourceControlAuthStore.subscribe((next, previous) => {
      if (cancelled || discoveryRuntimeKey !== getRuntimeKey() || next.entries === previous.entries) return;
      for (const scope of bindingScopes) {
        const context = repositoryBindingOwner.snapshot(scope).contexts[0];
        if (!context) continue;
        const key = getSourceControlAuthKey(context);
        if (next.entries[key] !== previous.entries[key]) void discover(scope.directory);
      }
    });
    void discover();
    const releaseActivity = subscribeOpenchamberEvents((event) => {
      if (!cancelled && event.type === 'source-control-activity' && candidateDirectories.has(event.directory)) {
        void discover(event.directory, 0);
      }
    });
    const onReturn = () => {
      if (!cancelled && document.visibilityState === 'visible') void discover();
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      cancelled = true;
      releaseAuth();
      releases.forEach((release) => release());
      releaseActivity();
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [
    beginActiveSourceControlContextsLoad,
    clearDirectoryStatus,
    commitActiveSourceControlContexts,
    discoveryCandidates,
    ensurePrStatusEntry,
    refreshPrStatusTargets,
    releaseActiveSourceControlContexts,
    setPrStatusParams,
    sourceControl,
    sourceControlContextsOwnerId,
  ]);
  React.useEffect(() => () => reconcileRegisteredContextDirectories(
    registeredContextDirectoriesRef.current,
    getRuntimeKey(),
    new Set(),
    (runtimeKey, directory) => releaseActiveSourceControlContexts(runtimeKey, directory, sourceControlContextsOwnerId),
  ), [releaseActiveSourceControlContexts, sourceControlContextsOwnerId]);
  const shownPrKeySignature = useGitHubPrStatusStore((state) => getActiveSourceControlStatusKeys(state.activeContextRegistrations, shownPrTargets.values()).join('\n'));
  const shownPrKeys = React.useMemo(() => (shownPrKeySignature ? shownPrKeySignature.split('\n') : []), [shownPrKeySignature]);
  const branchPulls = useBranchTrackedPulls(shownPrKeys);
  const shownTrackedItems = React.useMemo((): TrackedItem[] => [
    ...branchPulls,
    ...shownPrs.repositoryRefs.map((ref) => repositoryThread(ref.thread, ref)),
    ...shownPrs.trackerItems.map(linkedWorkItem),
  ], [branchPulls, shownPrs]);
  useTrackedItems(shownTrackedItems);

  const { groupStatusByKey, folderAuthorityByOwner } = useSidebarGroupStatus({
    childStores,
    sections: orderedSectionsForRender,
    hiddenFolderScopes: machineWorks.hiddenFolderScopes,
    chatGroup,
    machineChatGroups,
    canGrantAccess: canRequestNativeDirectoryAccess(),
  });
  let selectedSingleProjectId: string | null = null;
  if (singleProjectMode) {
    if (projectSections.some((section) => section.project.id === singleProjectId)) {
      selectedSingleProjectId = singleProjectId;
    } else if (projectSections.some((section) => section.project.id === view.activeProjectId)) {
      selectedSingleProjectId = view.activeProjectId;
    } else {
      selectedSingleProjectId = projectSections[0]?.project.id ?? null;
    }
  }
  const userSessionBatchSize = useSessionDisplayStore((state) => state.sessionBatchSize);
  const sessionBatchSize = userSessionBatchSize ?? (singleProjectMode && !view.useGroupedSections ? 20 : undefined);
  const groupProps = React.useMemo(() => ({
    collapsedGroups: projectView.collapsedGroups,
    hideDirectoryControls: view.hideDirectoryControls,
    mobileVariant: view.mobileVariant,
    alwaysShowActions,
    activeProjectId: view.activeProjectId,
    pinnedSessionIds: collection.pinnedSessionIds,
    sessionOrderIndex,
    expandedParents,
    editingId,
    editingRowKey,
    editTitle,
    sessionBatchSize,
    setEditingId,
    setEditingRowKey,
    setEditTitle,
    toggleParent,
    allowReselect: rowActions.allowReselect,
    onSessionSelected: rowActions.onSessionSelected,
    startFolderRename,
    startSessionWorktreeMenuLoad: actions.startSessionWorktreeMenuLoad,
    folderRename,
    setFolderRenameDraft,
    clearFolderRename,
  }), [
    collection.pinnedSessionIds,
    alwaysShowActions,
    projectView.collapsedGroups,
    sessionOrderIndex,
    editTitle,
    editingId,
    editingRowKey,
    expandedParents,
    folderRename,
    setFolderRenameDraft,
    clearFolderRename,
    startFolderRename,
    actions.startSessionWorktreeMenuLoad,
    rowActions,
    toggleParent,
    view.hideDirectoryControls,
    view.activeProjectId,
    view.mobileVariant,
    sessionBatchSize,
  ]);
  const groupActions = React.useMemo(() => ({
    showMoreGroupSessions,
    resetGroupSessionLimit,
    setActiveProjectIdOnly: scrollerActions.setActiveProjectIdOnly,
    setSessionSwitcherOpen: scrollerActions.setSessionSwitcherOpen,
    openNewSessionDraft: scrollerActions.openNewSessionDraft,
    onToggleCollapsedGroup: toggleGroupOrWork,
  }), [
    resetGroupSessionLimit,
    showMoreGroupSessions,
    toggleGroupOrWork,
    scrollerActions.openNewSessionDraft,
    scrollerActions.setActiveProjectIdOnly,
    scrollerActions.setSessionSwitcherOpen,
  ]);
  const visibleCountByContainer = React.useMemo(() => new Map([
    ...visibleSessionCountByGroup,
    ...visibleActivityCountByKey,
  ]), [visibleActivityCountByKey, visibleSessionCountByGroup]);
  const blockDrag = useSidebarBlockDragStore((state) => state.kind);
  const rowCollapsedProjects = React.useMemo(() => (blockDrag
    ? new Set(orderedSectionsForRender.map((section) => section.project.id))
    : projectView.collapsedProjects), [blockDrag, orderedSectionsForRender, projectView.collapsedProjects]);
  const rowCollapsedActivities = React.useMemo(() => (blockDrag === 'section'
    ? new Set<string>(['chats', 'pinned', 'work', 'timeline', PROJECTS_CAPTION_COLLAPSE_KEY, ...visibleSections.flatMap((section) => (
      section.kind === 'custom' ? [sidebarSectionActivityKey(section.section.id)] : [])), ...computers.map((computer) => sidebarComputerKey(computer.nodeId))])
    : projectView.collapsedActivities), [blockDrag, computers, projectView.collapsedActivities, visibleSections]);
  const searchSectionsWithMore = conversationSearch.sectionsWithMore;
  const searchIncomplete = conversationSearch.contentStatus.kind === 'loading' || (conversationSearch.contentStatus.kind === 'ready'
    && (conversationSearch.contentStatus.indexing !== null || !conversationSearch.contentStatus.lifecycleComplete));
  const sidebarRowModel = React.useMemo(() => retainSidebarRows(buildSessionSidebarRowModel({
    mode: view.hasSessionSearchQuery ? 'search' : 'normal',
    sections: orderedSectionsForRender,
    authoritativeSections: projectSections,
    chatGroup: showChatsSection ? chatGroup : null,
    archivedChatGroup: showChatsSection ? archivedChatGroup : null,
    pinnedItems,
    pinnedWorktrees: pinnedWorktreeEntries,
    workEntries,
    timeEntries,
    timelineTodayStart,
    draftsByGroupKey: draftPlacement.byGroupKey,
    movedSessionIds,
    movedGroupKeys,
    detailedZoneRows, showSubagentSessions, sessionRows,
    foldersMap, remoteSessions, machineNodes,
    contentSearchResults: conversationResults,
    revealedSearchSections,
    searchSectionsWithMore,
    searchIncomplete,
    searchLocationById,
    searchProjectById,
    homeDirectory: view.homeDirectory,
    collapsedProjects: rowCollapsedProjects,
    collapsedGroups,
    collapsedFolders: collapsedFolderIds,
    collapsedActivities: rowCollapsedActivities,
    expandedParents,
    visibleCountByContainer,
    pinnedSessionIds: collection.pinnedSessionIds,
    sessionOrderIndex,
    worktreeArchiveAnchors: worktreeArchive.anchors,
    liveSpaceIds,
    groupStatusByKey,
    folderAuthorityByOwner,
    sessionOwnerById: ownership.bySessionId,
    activeProjectId: view.activeProjectId,
    singleProjectMode,
    singleProjectId: selectedSingleProjectId,
    showOnlyMainWorkspace: view.showOnlyMainWorkspace,
    hideDirectoryControls: view.hideDirectoryControls,
    projectsCaption: !view.hideDirectoryControls,
    projectsCaptionAtTop: blockDrag === 'section',
    sessionBatchSize,
    openNestedSessionId,
    runIndex,
    blocks: sidebarBlocks,
  }), { temporary: blockDrag !== null, showSubagentSessions, liveSectionKeys: new Set(listedSections.flatMap((section) => (section.kind === 'custom' && (sidebarSectionReadsLiveState(section.section.filter) || sidebarSectionReadsPlans(section.section.filter)) ? [sidebarSectionActivityKey(section.section.id)] : []))) }), [listedSections, blockDrag, sidebarBlocks, runIndex, archivedChatGroup, chatGroup, showChatsSection, rowCollapsedActivities, pinnedItems, pinnedWorktreeEntries, workEntries, timeEntries, timelineTodayStart, draftPlacement, movedSessionIds, movedGroupKeys, detailedZoneRows, showSubagentSessions, sessionRows, collapsedFolderIds, collection.pinnedSessionIds, expandedParents, folderAuthorityByOwner, foldersMap, remoteSessions, machineNodes, groupStatusByKey, orderedSectionsForRender, ownership.bySessionId, projectSections, collapsedGroups, rowCollapsedProjects, selectedSingleProjectId, sessionOrderIndex, singleProjectMode, view.activeProjectId, view.hasSessionSearchQuery, view.hideDirectoryControls, view.homeDirectory, view.showOnlyMainWorkspace, sessionBatchSize, openNestedSessionId, visibleCountByContainer, worktreeArchive, liveSpaceIds, conversationResults, revealedSearchSections, searchSectionsWithMore, searchIncomplete, searchLocationById, searchProjectById]);
  React.useEffect(() => {
    onSearchMatchCountChange(searchTotalCount);
  }, [searchTotalCount, onSearchMatchCountChange]);
  React.useEffect(() => {
    const toggleFolderCollapse = useSessionFoldersStore.getState().toggleFolderCollapse;
    for (const row of sidebarRowModel.rows) {
      if (row.kind === 'group-header' && row.empty && projectView.collapsedGroups.has(row.groupKey)) {
        toggleGroup(row.groupKey);
      } else if (row.kind === 'folder-header' && row.memberCount === 0 && row.empty && collapsedFolderIds.has(row.folder.id)) {
        toggleFolderCollapse(row.folder.id);
      }
    }
  }, [collapsedFolderIds, projectView.collapsedGroups, sidebarRowModel.rows, toggleGroup]);
  const scrollerModel = React.useMemo(() => ({
    rowModel: sidebarRowModel,
    search: { query: view.searchText, author: searchQuery.author, searchIn: searchQuery.searchIn, loadMore: conversationSearch.loadMore, showMore: showMoreSearchResults },
    sectionsForRender: orderedSectionsForRender,
    projectSections,
    singleProjectMode,
    emptyState: view.emptyState,
    searchEmptyState: view.searchEmptyState,
    projectRepoStatus: topology.projectRepoStatus,
    state: {
      editingId,
      openSidebarMenuKey,
      setOpenSidebarMenuKey,
      visibleSessionCountByGroup,
      collapsedActivityKeys: projectView.collapsedActivities,
      setCollapsedActivityKeys: setCollapsedActivities,
      visibleActivityCountByKey,
      setVisibleActivityCountByKey,
    },
    groupProps,
  }), [
    view.searchText, searchQuery, conversationSearch.loadMore, showMoreSearchResults,
    groupProps,
    editingId,
    openSidebarMenuKey,
    projectSections,
    orderedSectionsForRender,
    sidebarRowModel,
    topology.projectRepoStatus,
    view.emptyState,
    view.searchEmptyState,
    visibleSessionCountByGroup,
    visibleActivityCountByKey,
    projectView.collapsedActivities,
    setCollapsedActivities,
    singleProjectMode,
  ]);
  const scrollerView = React.useMemo(() => ({
    homeDirectory: view.homeDirectory,
    hasSessionSearchQuery: view.hasSessionSearchQuery,
    hideDirectoryControls: view.hideDirectoryControls,
    mobileVariant: view.mobileVariant,
    alwaysShowActions,
    isVSCode: topology.isVSCode,
    projectSortOrder: view.projectSortOrder,
  }), [
    view.homeDirectory,
    view.hasSessionSearchQuery,
    view.hideDirectoryControls,
    view.mobileVariant,
    alwaysShowActions,
    topology.isVSCode,
    view.projectSortOrder,
  ]);
  const scrollerActionSet = React.useMemo(() => ({
    group: groupActions,
    toggleProject,
    setActiveProjectIdOnly: scrollerActions.setActiveProjectIdOnly,
    setSessionSwitcherOpen: scrollerActions.setSessionSwitcherOpen,
    openNewSessionDraft: scrollerActions.openNewSessionDraft,
    openNewWorktreeDialog: scrollerActions.openNewWorktreeDialog,
    openWorktreesPage: scrollerActions.openWorktreesPage,
    openProjectEditDialog: scrollerActions.openProjectEditDialog,
    removeProject: scrollerActions.removeProject,
    reorderProjects: scrollerActions.reorderProjects,
    renderProjectStatusIndicator: scrollerActions.renderProjectStatusIndicator,
    setSingleProjectId,
  }), [
    groupActions,
    scrollerActions.openNewSessionDraft,
    scrollerActions.openNewWorktreeDialog,
    scrollerActions.openProjectEditDialog,
    scrollerActions.openWorktreesPage,
    scrollerActions.removeProject,
    scrollerActions.reorderProjects,
    scrollerActions.setActiveProjectIdOnly,
    scrollerActions.setSessionSwitcherOpen,
    toggleProject,
    scrollerActions.renderProjectStatusIndicator,
    setSingleProjectId,
  ]);
  return <>
    <SidebarTerminalActivity />
    {!sidebarOpensVSCodeSessionTabs() && <ProjectSessionSelectionEffect
      projectSections={projectSections}
      activeProjectId={view.activeProjectId}
      initialActiveSessionByProject={actions.initialActiveSessionByProject}
      persistActiveSessionByProject={actions.persistActiveSessionByProject}
      mobileVariant={view.mobileVariant}
      openNewSessionDraft={actions.openNewSessionDraft}
      setSessionSwitcherOpen={actions.setSessionSwitcherOpen}
      sessionOwnerBySessionId={ownership.bySessionId}
      handleSessionSelect={selectSessionForProject}
    />}
    <SessionPrefetchProvider
      sortedSessions={collection.orderedSessions}
      workSessions={workSessions}
      prefetchSession={prefetchSession}
    >
    <SessionRowOrderProvider
      entries={sidebarRowModel.selectionEntries}
      descendantIds={sidebarRowModel.selectionDescendantIds}
      sessionsById={sidebarRowModel.sessionById}
      works={sidebarRowModel.selectionWorks}
    >
      <SessionBulkActions
        getFolderScopesForProject={getFolderScopesForProject}
        folderOwnerKeyBySessionId={sidebarRowModel.folderOwnerKeyBySessionId}
        isInlineEditing={editingId !== null}
        startFolderRename={startFolderRename}
      />
      <div
        className="contents"
        onPointerEnter={(event) => {
          if (holdsProjectOrder && event.pointerType === 'mouse') setHeldProjectOrder(shownProjectOrderRef.current);
        }}
        onPointerLeave={() => setHeldProjectOrder(null)}
      >
        {view.renderList
          ? view.renderList({ model: scrollerModel, view: scrollerView, actions: scrollerActionSet })
          : <SessionProjectScroller model={scrollerModel} view={scrollerView} actions={scrollerActionSet} />}
      </div>
    </SessionRowOrderProvider>
    </SessionPrefetchProvider>
  </>;
};

export const SessionProjectCollection: React.FC<SessionProjectCollectionProps> = (props) => {
  const [shown, setShown] = React.useState(props.view.isVisible);
  if (props.view.isVisible && !shown) setShown(true);
  return shown ? <VisibleSessionProjects {...props} /> : null;
};
