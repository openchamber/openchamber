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
import { useChildStoreManager } from '@/sync/sync-context';
import { useGlobalSyncStore } from '@/sync/global-sync-store';
import { createSessionOwnershipIndex } from '../sessions/sessionOwnership';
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
import { getChatsRootFromDirectory, isChatDirectoryPath } from '@/lib/chatDirectories';
import { useChatsRoot } from '@/hooks/useChatsRoot';
import { isVSCodeWithoutWorkspace, sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import { isCapacitorApp } from '@/lib/platform';
import { deriveTimelineActivityItems } from '../recent/activitySections';
import { resolveSidebarSessionLocations, type SidebarSessionLocation } from '../recent/sessionLocation';
import { ACTIVITY_TITLE_KEY } from '../sessionSidebarActivityLabels';
import { sidebarComputerKey } from '../sessionSidebarBlocks';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { buildSessionSidebarRowModel, PROJECTS_CAPTION_COLLAPSE_KEY, sidebarSectionActivityKey, type SearchResultSection, type SessionSidebarOwnerAuthority, type SessionSidebarTimelineEntry, type SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import { useSidebarBlockDragStore } from './blockDrag';
import { retainSidebarRows } from '../retainSidebarRows';
import { resolveVisibleSidebarSections } from '../sections/sectionMembership';
import { buildSidebarBlocks, resolveComputersMembership, resolveSidebarComputer } from '../sections/sidebarComputers';
import { useSidebarPages } from '../pages/useSidebarPages';
import { buildSidebarWorkFacts } from '../sections/workFacts';
import { useSidebarClocks, useSidebarLiveFacts, useSidebarPlanKnownProjects, useSidebarPlanSessions } from '../sections/useSidebarLiveFacts';
import { useSidebarMachinePlans } from '../sections/useSidebarPlanKnownProjects';
import { useSidebarSectionsUiStore, useSidebarSectionsView } from '../sections/sectionActions';
import { DEFAULT_PIN_LIST, sidebarSectionReadsActivity, sidebarSectionReadsLiveState, sidebarSectionReadsPlans, type SidebarWorkFacts } from '@/lib/sidebarSections';
import { useRemovingWorktreePaths } from '@/lib/worktrees/worktreeRemovalState';
import { buildFolderMembershipIndex, buildSessionRootIndex, buildSidebarWorkIndex, buildWorktreeArchiveAnchors, isFiledInFolder, isGroupWork, orderInWorkWorks, selectInWorkSessions, orderSidebarWorks, type SidebarWorkRef } from '../works/sidebarWorks';
import { buildTimelineEntries } from './timelineEntries';
import { getSessionLifecycleOrderValue } from '@/sync/session-ordering';
import { useSessionDraftsStore, type SessionDraft } from '@/stores/useSessionDraftsStore';
import { useSidebarGroupStatus } from './useSidebarGroupStatus';
import { getGroupFolderOwnerKey, getSessionFolderOwnerKey, getSessionFolderScopes } from '../sessions/sessionFolderIdentity';
import { SessionRowOrderProvider } from '../sessions/sessionRowOrder';
import { canRequestNativeDirectoryAccess } from '@/lib/desktop';
import { useSidebarRemoteWorks } from './useSidebarRemoteWorks';
import { useRevealMachineCheckoutInTree } from '@/hooks/useMachineCheckoutNavigation';
import { useOpenSidebarTargets } from './useOpenSidebarTargets';
import { useSidebarWorkSettings } from '../sections/useSidebarWorkSettings';
import { useClosePinnedWork } from '../works/useClosePinnedWork';
import { getSessionPinList, isSessionPinned } from '@/lib/sessionPins';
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
const NO_REVEALED_SECTIONS: ReadonlySet<SearchResultSection> = new Set();
const EMPTY_SEARCH_LOCATIONS = new Map<string, SidebarSessionLocation>();
const EMPTY_SEARCH_PROJECTS = new Map<string, ConversationResultProject>();
const NO_DRAFTS: readonly SessionDraft[] = [];
const NO_PLAN_PROJECTS: readonly { id: string; path: string }[] = [];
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
    openNewSessionDraft: (options?: { selectedProjectId?: string | null; directoryOverride?: string | null; preserveDirectoryOverride?: boolean }) => void;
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
  const remoteSessions = useSessionFoldersStore((state) => state.remoteSessions);
  const { createFolder, addSessionToFolder } = useSessionFoldersStore.getState();
  const projectView = view.projectView;
  const { toggleGroup, toggleWork, toggleProject, setCollapsedActivities } = projectViewActions;
  const { draft: sectionDraft, draftIsNew: sectionDraftIsNew, focus: focusSection, focusPending } = useSidebarSectionsView();
  const { spaceList, spaceLabelById, liveSpaceIds, spacesByProject, machineWorks, machineNames, machineNodes, machineEvidence, machineSidebars } = useSidebarRemoteWorks(topology.projects, topology.isVSCode);
  const machineFiltersByActivity = view.isVisible && !focusSection && machineSidebars.some((machine) => (
    machine.sections.some((section) => section.kind === 'custom' && section.grouping === 'time'
      && !machine.hiddenSections.includes(section.id) && sidebarSectionReadsActivity(section.filter))
  ));
  const collection = useSessionProjectCollection({
    knownDirectories: topology.knownDirectories, isVSCode: topology.isVSCode, isVisible: true,
    searchActive: view.isVisible && view.hasSessionSearchQuery, projectSortOrder: view.projectSortOrder, machineFiltersByActivity,
  });
  const authoritativeProjects = useGlobalSyncStore((state) => state.projects);
  const ownership = React.useMemo(
    () => createSessionOwnershipIndex(collection.sessions, topology.projects, topology.availableWorktreesByProject, topology.isVSCode, collection.archivedSessions, authoritativeProjects, spaceList, collection.nestedSessionOwners, machineWorks.ownership, machineEvidence, collection.goneDirectories),
    [authoritativeProjects, collection.archivedSessions, collection.goneDirectories, collection.nestedSessionOwners, collection.sessions, machineEvidence, machineWorks.ownership, spaceList, topology.availableWorktreesByProject, topology.isVSCode, topology.projects],
  );
  const allSearchSessions = React.useMemo(() => [...collection.sessions, ...collection.chatSessions, ...collection.archivedSessions], [collection.sessions, collection.chatSessions, collection.archivedSessions]);
  const searchActive = view.isVisible && view.hasSessionSearchQuery;
  const knownChatsRoot = useChatsRoot();
  const searchKnownDirectories = React.useMemo(() => {
    if (topology.isVSCode && topology.knownDirectories.size > 0) return topology.knownDirectories;
    const directories = new Set(collection.knownDirectories);
    if (knownChatsRoot) for (const session of allSearchSessions) if (isChatDirectoryPath(session.directory)) directories.add(session.directory);
    return directories;
  }, [allSearchSessions, collection.knownDirectories, knownChatsRoot, topology.isVSCode, topology.knownDirectories]);
  const searchScope = React.useMemo(() => resolveSidebarSearchScope({
    projects: topology.projects, worktrees: topology.availableWorktreesByProject, knownDirectories: searchKnownDirectories, isVSCode: topology.isVSCode, nestedSessionOwners: collection.nestedSessionOwners, machineCheckouts: machineWorks.ownership,
  }), [topology.projects, topology.availableWorktreesByProject, searchKnownDirectories, topology.isVSCode, collection.nestedSessionOwners, machineWorks.ownership]);
  const searchMetadata = React.useMemo(() => searchActive ? sidebarSearchMetadata({ sessions: allSearchSessions,
    isAdmitted: searchScope.isSessionAdmitted, owners: ownership.bySessionId, projects: topology.projects, worktrees: topology.availableWorktreesByProject, goneArchivedIds: collection.goneArchivedIds,
  }) : [], [searchActive, allSearchSessions, searchScope, ownership.bySessionId, topology.projects, topology.availableWorktreesByProject, collection.goneArchivedIds]);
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
    ? createSessionOwnershipIndex(allSearchSessions, topology.projects, topology.availableWorktreesByProject, topology.isVSCode, [], authoritativeProjects, spaceList, collection.nestedSessionOwners, machineWorks.ownership, machineEvidence, collection.goneDirectories)
    : null, [allSearchSessions, authoritativeProjects, collection.goneDirectories, collection.nestedSessionOwners, machineEvidence, machineWorks.ownership, searchActive, spaceList, topology.availableWorktreesByProject, topology.isVSCode, topology.projects]);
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
  const runIndex = React.useMemo(() => buildMultiRunIndex(
    collection.rootSessions,
    (session) => normalizePath(topology.worktreeMetadata.get(session.id)?.projectDirectory ?? session.directory ?? null),
  ), [collection.rootSessions, topology.worktreeMetadata]);
  const runMembershipRef = React.useRef<{ signature: string; map: ReadonlyMap<string, string> } | null>(null);
  const runKeyBySessionId = React.useMemo(() => {
    const signature = Array.from(runIndex.runKeyBySessionId, ([id, key]) => `${id}\u0000${key}`).sort().join('\u0001');
    if (runMembershipRef.current?.signature !== signature) {
      runMembershipRef.current = { signature, map: runIndex.runKeyBySessionId };
    }
    return runMembershipRef.current.map;
  }, [runIndex]);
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
  const { buildGroupedSessions, getGroupingSessions } = useSessionGrouping({
    homeDirectory: view.homeDirectory,
    worktreeMetadata: topology.worktreeMetadata,
    pinnedSessionIds: collection.pinnedSessionIds,
    sessionOrderRanks: collection.sessionOrderRanks,
    gitBranches: topology.gitBranches,
    isVSCode: topology.isVSCode,
    sessionById: collection.sessionById,
    childrenMap: collection.childrenMap,
    nestedSessionIds: collection.nestedSessionIds,
    sessionOwners: ownership.bySessionId,
    spacesByProject,
    machineWorksByProject: machineWorks.worksByProject,
    machineWorktrees: machineWorks.worktrees, goneArchivedIds: collection.goneArchivedIds,
    machineNames,
    runKeyBySessionId,
  });
  const { getSessionsForProject, getArchivedSessionsForProject } = useProjectSessionLists({ ownership });
  const chatGroup = React.useMemo<SessionGroup | null>(() => {
    if (topology.isVSCode && !isVSCodeWithoutWorkspace()) return null;
    const chatsRoot = knownChatsRoot
      ?? collection.chatSessions.map((session) => getChatsRootFromDirectory(session.directory)).find(Boolean)
      ?? null;
    if (!chatsRoot) return null;
    const folderScopes = Array.from(new Set([
      chatsRoot,
      ...collection.chatSessions.map((session) => normalizePath(session.directory ?? null)).filter(Boolean),
    ])).filter((directory): directory is string => Boolean(directory))
      .map((directory) => ({ scopeKey: directory, directory }));
    return {
      id: 'managed-chats',
      label: '',
      branch: null,
      description: null,
      isMain: true,
      worktree: null,
      directory: chatsRoot,
      folderScopeKey: chatsRoot,
      folderScopes,
      draftTarget: 'chat',
      sessions: collection.chatSessions
        .filter((session) => !session.time?.archived && listedAsRoot(session, collection.nestedSessionIds, showSubagentSessions))
        .map((session) => buildActiveSessionNode(collection.childrenMap, session)),
    };
  }, [collection.chatSessions, collection.childrenMap, collection.nestedSessionIds, knownChatsRoot, showSubagentSessions, topology.isVSCode]);
  const archivedChatGroup = React.useMemo<SessionGroup | null>(() => {
    if (!chatGroup || !topology.isVSCode || !view.showInlineArchived) return null;
    const sessions = collection.archivedSessions
      .filter((session) => isChatDirectoryPath(session.directory) && !session.parentID)
      .map((session) => ({ session, children: [], worktree: null }));
    if (sessions.length === 0) return null;
    return { ...chatGroup, id: 'managed-chats-archived', label: t('sessions.sidebar.grouping.archived'), isMain: false, isArchivedBucket: true, directory: null, folderScopeKey: null, sessions, folderScopes: [] };
  }, [chatGroup, collection.archivedSessions, t, topology.isVSCode, view.showInlineArchived]);
  const { projectSections, flatSectionsForRender } = useSessionSidebarSections({
    normalizedProjects: topology.projects,
    getSessionsForProject,
    getArchivedSessionsForProject,
    availableWorktreesByProject: topology.availableWorktreesByProject,
    projectRepoStatus: topology.projectRepoStatus,
    projectRootBranches: topology.projectRootBranches,
    gitBranches: topology.gitBranches,
    sessionOrderRanks: collection.sessionOrderRanks,
    lastRepoStatus: topology.lastRepoStatus,
    buildGroupedSessions,
    getGroupingSessions,
  });

  const onSearchMatchCountChange = view.onSearchMatchCountChange;
  React.useEffect(() => () => onSearchMatchCountChange(0), [onSearchMatchCountChange]);

  const childStores = useChildStoreManager();
  const source = view.useGroupedSections ? projectSections : flatSectionsForRender;
  const sectionsForSidebarRender = React.useMemo(() => view.showInlineArchived ? source : source.map((section) => (
    section.groups.some((group) => group.isArchivedBucket)
      ? { ...section, groups: section.groups.filter((group) => !group.isArchivedBucket) }
      : section
  )), [source, view.showInlineArchived]);
  const getFolderScopesForProject = React.useCallback((projectId: string) => {
    const section = flatSectionsForRender.find((entry) => entry.project.id === projectId);
    return section?.groups.find((group) => !group.isArchivedBucket)?.folderScopes ?? [];
  }, [flatSectionsForRender]);
  useArchivedAutoFolders({
    enabled: true,
    normalizedProjects: topology.projects,
    ownership,
    isSessionsLoading: view.isSessionsLoading,
    hasAuthoritativeGlobalSessions: collection.hasAuthoritativeGlobalSessions,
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
  const sessionOrderIndex = React.useMemo(
    () => new Map(collection.orderedSessions.map((session, index) => [session.id, index])),
    [collection.orderedSessions],
  );
  const [heldProjectOrder, setHeldProjectOrder] = React.useState<readonly string[] | null>(null);
  const shownProjectOrderRef = React.useRef<readonly string[]>([]);
  const holdsProjectOrder = view.projectSortOrder === 'recent';
  React.useEffect(() => {
    if (!holdsProjectOrder) setHeldProjectOrder(null);
  }, [holdsProjectOrder]);
  const orderedSectionsForRender = React.useMemo(() => {
    const ranked = rankByLatestActivity(sectionsForSidebarRender, view.projectSortOrder, (section) => section.project.id, ownership.sessionsByProject);
    return [...(heldProjectOrder && holdsProjectOrder ? holdOrder(ranked, heldProjectOrder, (section) => section.project.id) : ranked)];
  }, [heldProjectOrder, holdsProjectOrder, ownership.sessionsByProject, sectionsForSidebarRender, view.projectSortOrder]);
  React.useEffect(() => {
    shownProjectOrderRef.current = orderedSectionsForRender.map((section) => section.project.id);
  }, [orderedSectionsForRender]);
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
  const computers = React.useMemo(() => (focusSection ? [] : machineSidebars.map((machine) => (
    resolveSidebarComputer(machine, { work: sessionWorkEnabled, keepWorkInPlace, keepPinnedInPlace })
  ))), [focusSection, keepPinnedInPlace, keepWorkInPlace, machineSidebars, sessionWorkEnabled]);
  const listedSections = React.useMemo(() => [...visibleSections, ...computers.flatMap((computer) => computer.sections)], [computers, visibleSections]);
  const showPinned = listedSections.some((section) => section.kind === 'pinned');
  const showWork = listedSections.some((section) => section.kind === 'work');
  const customTimeSections = listedSections.some((section) => section.kind === 'custom' && section.section.grouping === 'time');
  const customPinSections = listedSections.some((section) => section.kind === 'custom' && section.section.grouping === 'time' && section.section.filter.pins.length > 0);
  const liveFacts = useSidebarLiveFacts(view.isVisible && listedSections.some((section) => (
    section.kind === 'custom' && section.section.grouping === 'time' && sidebarSectionReadsLiveState(section.section.filter)
  )));
  const planProjectIds = React.useMemo(() => {
    if (!view.isVisible) return null;
    const ids = new Set<string>();
    for (const section of listedSections) {
      if (section.kind !== 'custom' || section.section.grouping !== 'time' || !sidebarSectionReadsPlans(section.section.filter)) continue;
      const named = section.section.filter.projectIds;
      if (named.length === 0) return 'all';
      named.forEach((id) => ids.add(id));
    }
    return ids.size > 0 ? ids : null;
  }, [view.isVisible, listedSections]);
  const planProjects = React.useMemo(() => {
    if (!planProjectIds) return NO_PLAN_PROJECTS;
    return topology.projects.filter((project) => planProjectIds === 'all' || planProjectIds.has(project.id));
  }, [planProjectIds, topology.projects]);
  const localPlanProjects = React.useMemo(() => planProjects.filter((project) => nodeIdOfLocation(project.path) === null), [planProjects]);
  const planSessionIds = useSidebarPlanSessions(localPlanProjects);
  const planKnownProjectIds = useSidebarPlanKnownProjects(localPlanProjects);
  const machinePlans = useSidebarMachinePlans(planProjects);
  const { activityFilterNow, timelineTodayStart } = useSidebarClocks(view.isVisible, timeGrouping, listedSections.some((section) => (
    section.kind === 'custom' && section.section.grouping === 'time' && sidebarSectionReadsActivity(section.section.filter)
  )));
  const workIndex = React.useMemo(() => buildSidebarWorkIndex(projectSections), [projectSections]);
  const worktreeArchive = React.useMemo(() => buildWorktreeArchiveAnchors({
    groupWorks: workIndex.groupWorks,
    archivedSessions: collection.archivedSessions,
    orderedSessions: collection.orderedSessions,
    orderValueOf: (session) => getSessionLifecycleOrderValue(session, collection.sessionOrderRanks),
    isPinned: (session) => isSessionPinned(collection.pinnedSessionIds, session.directory, session.id),
    isTopLevel: (session) => listedAsRoot(session, collection.nestedSessionIds, showSubagentSessions),
  }), [collection.archivedSessions, collection.nestedSessionIds, collection.orderedSessions, collection.pinnedSessionIds, collection.sessionOrderRanks, showSubagentSessions, workIndex]);
  const sessionRootIndex = React.useMemo(
    () => buildSessionRootIndex(collection.rootSessions, collection.childrenMap),
    [collection.childrenMap, collection.rootSessions],
  );
  const storedDrafts = useSessionDraftsStore((state) => (state.runtimeKey === getRuntimeKey() ? state.drafts : NO_DRAFTS));
  const { openDraftDirectory, openNestedSessionId, openDraftSpaceId } = useOpenSidebarTargets(collection.nestedSessionIds);
  const draftPlacement = React.useMemo(() => {
    const byGroupKey = new Map<string, SessionDraft[]>();
    const rootDrafts: Array<{ draft: SessionDraft; projectId: string }> = [];
    if (topology.isVSCode) return { byGroupKey, rootDrafts };
    const drafts = [...storedDrafts].sort((left, right) => right.updatedAt - left.updatedAt);
    for (const draft of drafts) {
      const directory = normalizePath(draft.directory);
      if (!directory) continue;
      const section = projectSections.find((entry) => entry.project.id === draft.projectId)
        ?? projectSections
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
  }, [projectSections, storedDrafts, topology.isVSCode]);
  const removingWorktreePaths = useRemovingWorktreePaths();
  const lastWorkKeysRef = React.useRef<readonly string[]>([]);
  const isPinnedWork = React.useCallback((ref: SidebarWorkRef): boolean => {
    if (ref.kind === 'group') return ref.group.worktree?.pinnedAt !== undefined;
    const root = collection.sessionById.get(ref.rootSessionId);
    return Boolean(root && isSessionPinned(collection.pinnedSessionIds, root.directory, root.id));
  }, [collection.pinnedSessionIds, collection.sessionById]);
  useClosePinnedWork({ orderedSessions: collection.orderedSessions, pinnedSessionIds: collection.pinnedSessionIds, sessionRootIndex, workIndex, isPinnedWork });
  const { getTimeOrderedSessions } = collection;
  const sectionCandidates = React.useMemo(() => {
    const sessionRef = (session: Session): SidebarWorkRef => {
      const chat = isChatDirectoryPath(session.directory);
      const ref = chat ? undefined : workIndex.bySessionId.get(session.id);
      return ref?.kind === 'session' && ref.rootSessionId === session.id
        ? ref
        : { kind: 'session', key: `session:${session.id}`, projectId: chat ? null : ownership.bySessionId.get(session.id)?.projectId ?? null, rootSessionId: session.id, chat };
    };
    const isPinnedRoot = (session: Session): boolean => (
      !session.time?.archived && listedAsRoot(session, collection.nestedSessionIds, showSubagentSessions) && isSessionPinned(collection.pinnedSessionIds, session.directory, session.id)
    );
    const pinnedSessions = showPinned
      ? collection.orderedSessions.filter((session) => {
        if (!isPinnedRoot(session)) return false;
        const pinList = getSessionPinList(session);
        return pinList === DEFAULT_PIN_LIST || (pinList === null && !isChatDirectoryPath(session.directory));
      })
      : [];
    const pinnedWorktrees = showPinned
      ? workIndex.groupWorks
        .filter((ref) => ref.group.worktree?.pinnedAt !== undefined && (ref.group.worktree.pinList ?? DEFAULT_PIN_LIST) === DEFAULT_PIN_LIST)
        .sort((left, right) => (right.group.worktree?.pinnedAt ?? 0) - (left.group.worktree?.pinnedAt ?? 0))
      : [];
    const work = showWork
      ? orderInWorkWorks(getTimeOrderedSessions(), workIndex, sessionRootIndex, isChatDirectoryPath).filter((ref) => pinnedInWork || !isPinnedWork(ref))
      : [];
    const begun = showWork
      ? workIndex.groupWorks.filter((ref) => ref.group.sessions.length === 0 && (pinnedInWork || !isPinnedWork(ref)) && !work.some((entry) => entry.key === ref.key) && (
        draftPlacement.byGroupKey.has(ref.key)
        || Boolean(openDraftDirectory && isPathWithinProject(openDraftDirectory, normalizePath(ref.group.directory ?? null)))
        || Boolean(openDraftSpaceId && ref.group.space?.id === openDraftSpaceId)
      ))
      : [];
    const listed = [...begun, ...work];
    if (showWork && removingWorktreePaths.size > 0) {
      const listedKeys = new Set(listed.map((ref) => ref.key));
      lastWorkKeysRef.current.forEach((key, index) => {
        if (listedKeys.has(key)) return;
        const ref = workIndex.groupWorks.find((entry) => entry.key === key);
        const path = normalizePath(ref?.group.directory ?? null);
        if (ref && path && removingWorktreePaths.has(path)) listed.splice(Math.min(index, listed.length), 0, ref);
      });
    }
    const pinned = [...pinnedSessions.map(sessionRef), ...pinnedWorktrees];
    if (!customTimeSections) return { pinned, work: listed, all: [] };
    const all = orderSidebarWorks(getTimeOrderedSessions(), workIndex, (session) => (
      !session.time?.archived && !collection.goneArchivedIds.has(session.id) && (!isChatDirectoryPath(session.directory) || (customPinSections && isPinnedRoot(session)) || (focusSection !== null && listedAsRoot(session, collection.nestedSessionIds, showSubagentSessions)))
    ), worktreeArchive.anchors, (session) => isChatDirectoryPath(session.directory) ? sessionRef(session) : undefined);
    const seen = new Set(all.map((ref) => ref.key));
    const unstarted = workIndex.groupWorks.filter((ref) => !seen.has(ref.key));
    const leads = (ref: SidebarWorkRef): boolean => ref.kind === 'group' && Boolean(ref.group.space && liveSpaceIds.has(ref.group.space.id));
    return { pinned, work: listed, all: [...unstarted.filter(leads), ...all, ...unstarted.filter((ref) => !leads(ref))] };
  }, [collection.orderedSessions, getTimeOrderedSessions, collection.goneArchivedIds, collection.nestedSessionIds, collection.pinnedSessionIds, customPinSections, customTimeSections, draftPlacement, focusSection, isPinnedWork, liveSpaceIds, openDraftDirectory, openDraftSpaceId, ownership.bySessionId, pinnedInWork, removingWorktreePaths, sessionRootIndex, showPinned, showSubagentSessions, showWork, workIndex, worktreeArchive]);
  const projectIds = React.useMemo(() => new Set(projectSections.map((section) => section.project.id)), [projectSections]);
  const folderByMember = React.useMemo(
    () => buildFolderMembershipIndex(topology.projects, foldersMap, machineWorks.worksByProject),
    [foldersMap, machineWorks.worksByProject, topology.projects],
  );
  const membership = React.useMemo(() => {
    const context = { sessionById: collection.sessionById, childrenMap: collection.childrenMap, runKeyBySessionId, live: liveFacts, planSessionIds, planKnownProjectIds, machinePlans, folderByMember, doneHintEnabled: sessionDoneHintEnabled };
    const factsByKey = new Map<string, SidebarWorkFacts>();
    const directoryByProject = new Map(topology.projects.map((project) => [project.id, project.normalizedPath]));
    return resolveComputersMembership({
      sections: visibleSections,
      computers,
      candidates: sectionCandidates,
      isPinned: isPinnedWork,
      projectIds,
      computerOf: (ref) => nodeIdOfLocation(ref.projectId ? directoryByProject.get(ref.projectId) : ref.kind === 'session' ? collection.sessionById.get(ref.rootSessionId)?.directory : null),
      factsOf: (ref) => {
        const cached = factsByKey.get(ref.key);
        if (cached) return cached;
        const facts = buildSidebarWorkFacts(ref, context);
        factsByKey.set(ref.key, facts);
        return facts;
      },
      now: Math.max(activityFilterNow, Date.now()),
    });
  }, [activityFilterNow, collection.childrenMap, collection.sessionById, computers, folderByMember, isPinnedWork, liveFacts, machinePlans, planSessionIds, planKnownProjectIds, projectIds, runKeyBySessionId, sectionCandidates, sessionDoneHintEnabled, topology.projects, visibleSections]);
  React.useEffect(() => {
    if (!sectionDraft) return;
    const count = sectionDraft.grouping === 'project'
      ? membership.projectGroups.get(sectionDraft.id)?.length ?? 0
      : membership.custom.get(sectionDraft.id)?.length ?? 0;
    if (useSidebarSectionsUiStore.getState().draftMatchCount !== count) useSidebarSectionsUiStore.setState({ draftMatchCount: count });
  }, [membership, sectionDraft]);
  const zoneWorks = React.useMemo((): ZoneWorks => {
    const pinned = membership.pinned.flatMap((ref) => {
      if (ref.kind !== 'session') return [];
      const session = collection.sessionById.get(ref.rootSessionId);
      return session ? [session] : [];
    });
    const pinnedWorktrees = membership.pinned.filter((ref) => ref.kind === 'group');
    if (pinned.length === 0 && pinnedWorktrees.length === 0 && membership.work.length === 0) return EMPTY_ZONE_WORKS;
    return { pinned, pinnedWorktrees, work: membership.work };
  }, [collection.sessionById, membership]);
  React.useEffect(() => {
    lastWorkKeysRef.current = sectionCandidates.work.map((ref) => ref.key);
  }, [sectionCandidates]);
  const worktreeWorkKeys = React.useMemo(() => new Set(workIndex.groupWorks.map((ref) => ref.key)), [workIndex]);
  const collapsedGroups = React.useMemo(() => {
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
  const workSessions = React.useMemo(
    () => selectInWorkSessions(zoneWorks.work, collection.orderedSessions, workIndex, sessionRootIndex, isChatDirectoryPath),
    [collection.orderedSessions, sessionRootIndex, workIndex, zoneWorks.work],
  );
  const buildZoneItems = React.useCallback((zone: readonly Session[]) => {
    if (zone.length === 0) return EMPTY_ZONE_ITEMS;
    const locations = resolveSidebarSessionLocations({
      sessions: zone.filter((session) => !isChatDirectoryPath(session.directory)),
      projects: topology.projects,
      ownerBySessionId: ownership.bySessionId,
      spaceLabelById,
      machineNameById: machineNames,
      availableWorktreesByProject: topology.availableWorktreesByProject,
      gitBranches: topology.gitBranches,
      homeDirectory: view.homeDirectory,
      rootBranchByProjectId: topology.projectRootBranches,
      hideBranchMatchingProjectLabel: false,
    });
    const nodes = new Map(zone.map((session) => [session.id, {
      ...buildActiveSessionNode(collection.childrenMap, session),
      worktree: locations.get(session.id)?.worktree ?? null,
    }]));
    return deriveTimelineActivityItems({
      sessions: zone,
      getSessionLocation: (sessionId) => locations.get(sessionId) ?? null,
      getSessionNode: (session) => nodes.get(session.id) ?? buildActiveSessionNode(collection.childrenMap, session),
    });
  }, [collection.childrenMap, machineNames, ownership.bySessionId, spaceLabelById, topology.availableWorktreesByProject, topology.gitBranches, topology.projectRootBranches, topology.projects, view.homeDirectory]);
  const toWorkEntries = React.useCallback((refs: readonly SidebarWorkRef[]): readonly SessionSidebarWorkEntry[] => {
    if (refs.length === 0) return EMPTY_WORK_ENTRIES;
    const roots = refs.flatMap((ref) => {
      if (ref.kind !== 'session') return [];
      const session = collection.sessionById.get(ref.rootSessionId);
      return session ? [session] : [];
    });
    const itemById = new Map(buildZoneItems(roots).map((item) => [item.node.session.id, item]));
    return refs.flatMap((ref): SessionSidebarWorkEntry[] => {
      if (ref.kind === 'group') return [{ kind: 'group', groupKey: ref.key, projectId: ref.projectId, group: ref.group }];
      const item = itemById.get(ref.rootSessionId);
      return item ? [{ kind: 'session', item }] : [];
    });
  }, [buildZoneItems, collection.sessionById]);
  const pinnedItems = React.useMemo(() => buildZoneItems(zoneWorks.pinned), [buildZoneItems, zoneWorks.pinned]);
  const pinnedWorktreeEntries = React.useMemo(() => toWorkEntries(zoneWorks.pinnedWorktrees), [toWorkEntries, zoneWorks.pinnedWorktrees]);
  const workEntries = React.useMemo(() => toWorkEntries(zoneWorks.work), [toWorkEntries, zoneWorks.work]);
  const customEntries = React.useMemo(() => new Map(
    [...membership.custom].map(([id, refs]) => [id, toWorkEntries(refs)] as const),
  ), [membership.custom, toWorkEntries]);
  const timeEntries = React.useMemo((): readonly SessionSidebarTimelineEntry[] | null => {
    if (!timeGrouping) return null;
    const listedKeys = new Set([...membership.claimedKeys, ...zoneWorks.work.flatMap((ref) => (isPinnedWork(ref) ? [] : [ref.key]))]);
    const inClaimedProject = (projectId: string | null): boolean => projectId !== null && membership.claimedProjectIds.has(projectId);
    return buildTimelineEntries({
      orderedSessions: collection.orderedSessions,
      workIndex,
      archive: worktreeArchive,
      include: (session) => !session.time?.archived && !isChatDirectoryPath(session.directory),
      isExcluded: (ref) => listedKeys.has(ref.key) || inClaimedProject(ref.projectId) || isFiledInFolder(ref, folderByMember),
      isLiveSpace: (ref) => ref.kind === 'group' && Boolean(ref.group.space && liveSpaceIds.has(ref.group.space.id)),
      orderValueOf: (session) => getSessionLifecycleOrderValue(session, collection.sessionOrderRanks),
      isPinned: (session) => isSessionPinned(collection.pinnedSessionIds, session.directory, session.id),
      rootDrafts: draftPlacement.rootDrafts.filter(({ projectId }) => !inClaimedProject(projectId)),
      toWorkEntries,
    });
  }, [collection.orderedSessions, collection.pinnedSessionIds, collection.sessionOrderRanks, draftPlacement, folderByMember, isPinnedWork, liveSpaceIds, membership.claimedKeys, membership.claimedProjectIds, timeGrouping, toWorkEntries, workIndex, worktreeArchive, zoneWorks]);
  const { movedSessionIds, movedGroupKeys } = React.useMemo(() => {
    const sessionIds: string[] = [];
    const groupKeys: string[] = [];
    const refs = [...sectionCandidates.pinned, ...sectionCandidates.work, ...sectionCandidates.all];
    const seen = new Set<string>();
    for (const ref of refs) {
      if (seen.has(ref.key) || !membership.claimedKeys.has(ref.key)) continue;
      seen.add(ref.key);
      if (ref.kind === 'session') sessionIds.push(ref.rootSessionId);
      else groupKeys.push(ref.key);
    }
    return {
      movedSessionIds: sessionIds.length > 0 ? new Set(sessionIds) : EMPTY_IDS,
      movedGroupKeys: groupKeys.length > 0 ? new Set(groupKeys) : EMPTY_IDS,
    };
  }, [membership.claimedKeys, sectionCandidates]);
  const pageStates = React.useMemo(() => sidebarPages.map((page) => ({ id: page.id, open: page.open })), [sidebarPages]);
  const sidebarBlocks = React.useMemo(() => buildSidebarBlocks({
    sections: visibleSections, computers, membership, entriesById: customEntries, pages: pageStates, focusPending,
    names: {
      hub: machineSidebars[0]?.hubName || t('chat.chatInput.machines.thisComputer'),
      machine: t('sessions.sidebar.grouping.machineUnnamed'),
      pinned: t(ACTIVITY_TITLE_KEY.pinned),
      work: t(ACTIVITY_TITLE_KEY.work),
      projects: t(ACTIVITY_TITLE_KEY.timeline),
    },
  }), [computers, customEntries, focusPending, machineSidebars, membership, pageStates, t, visibleSections]);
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
        for (const section of projectSections) {
          section.groups.find((group) => group.isMain)?.sessions.filter((node) => folderByMember.get(node.session.id)?.projectId === section.project.id).forEach(addNode);
        }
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
  }, [customEntries, folderByMember, pinnedItems, pinnedWorktreeEntries, projectSections, projectView.collapsedActivities, projectView.collapsedProjects, timeEntries, topology.gitBranches, topology.isVSCode, urlMatcher, workEntries, workIndex]);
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

  const { groupStatusByKey, bootstrapSnapshot } = useSidebarGroupStatus({
    childStores,
    sections: orderedSectionsForRender,
    chatGroup,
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
  const folderAuthorityByOwner = React.useMemo(() => {
    void bootstrapSnapshot;
    const nextFolderAuthorityByOwner = new Map<string, SessionSidebarOwnerAuthority>();
    for (const section of orderedSectionsForRender) {
      for (const group of section.groups) {
        const ownerKey = getGroupFolderOwnerKey(section.project.id, group);
        if (!ownerKey) continue;
        const scopes = getSessionFolderScopes(group);
        const current = nextFolderAuthorityByOwner.get(ownerKey);
        const scopeKeys = [...new Set([...(current?.scopeKeys ?? []), ...scopes.map((scope) => scope.scopeKey)])];
        const incompleteScopeKeys = [...new Set([...(current?.incompleteScopeKeys ?? []), ...scopes.flatMap((scope) => {
          const directory = normalizePath(scope.directory);
          return directory && childStores.getBootstrapState(directory) !== 'complete' ? [scope.scopeKey] : [];
        })])];
        nextFolderAuthorityByOwner.set(ownerKey, { scopeKeys, complete: collection.hasAuthoritativeGlobalSessions, incompleteScopeKeys });
      }
    }
    if (chatGroup) {
      const ownerKey = getSessionFolderOwnerKey(null, chatGroup.directory);
      if (ownerKey) nextFolderAuthorityByOwner.set(ownerKey, { scopeKeys: getSessionFolderScopes(chatGroup).map((scope) => scope.scopeKey), complete: collection.hasAuthoritativeGlobalSessions });
    }
    return nextFolderAuthorityByOwner;
  }, [bootstrapSnapshot, chatGroup, childStores, collection.hasAuthoritativeGlobalSessions, orderedSectionsForRender]);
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
    detailedZoneRows, showSubagentSessions,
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
  }), { temporary: blockDrag !== null, showSubagentSessions, liveSectionKeys: new Set(listedSections.flatMap((section) => (section.kind === 'custom' && (sidebarSectionReadsLiveState(section.section.filter) || sidebarSectionReadsPlans(section.section.filter)) ? [sidebarSectionActivityKey(section.section.id)] : []))) }), [listedSections, blockDrag, sidebarBlocks, runIndex, archivedChatGroup, chatGroup, showChatsSection, rowCollapsedActivities, pinnedItems, pinnedWorktreeEntries, workEntries, timeEntries, timelineTodayStart, draftPlacement, movedSessionIds, movedGroupKeys, detailedZoneRows, showSubagentSessions, collapsedFolderIds, collection.pinnedSessionIds, expandedParents, folderAuthorityByOwner, foldersMap, remoteSessions, machineNodes, groupStatusByKey, orderedSectionsForRender, ownership.bySessionId, projectSections, collapsedGroups, rowCollapsedProjects, selectedSingleProjectId, sessionOrderIndex, singleProjectMode, view.activeProjectId, view.hasSessionSearchQuery, view.hideDirectoryControls, view.homeDirectory, view.showOnlyMainWorkspace, sessionBatchSize, openNestedSessionId, visibleCountByContainer, worktreeArchive, liveSpaceIds, conversationResults, revealedSearchSections, searchSectionsWithMore, searchIncomplete, searchLocationById, searchProjectById]);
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
