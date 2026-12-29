import type { Session } from '@/lib/opencode/model';
import { listedChildren, listedRoots, pageChildList } from './listedChildren';
import { indexNodes, type IndexedSessionNodes } from './sessionNodeIndex';
import type { SessionFolder, SessionFoldersMap } from '@/stores/useSessionFoldersStore';
import { remoteMembersOf, remotePinnedOf, type RemoteSessionRef, type RemoteSessionsByScope } from '@/lib/sessionFolders/remoteSessions';
import { nodeIdOfLocation } from '@/lib/locations/location';
import type { NodeMark } from '@/lib/locations/nodes-store';
import { isSessionPinned } from '@/lib/sessionPins';
import type { RowPlace, SessionGroup, SessionNode, WorktreePin } from './types';
import { computerHeadingRow, headedMachineOf, machineChatGroupsOf, type SessionSidebarBlock, type SessionSidebarProjectGroup } from './sessionSidebarBlocks';
import type { ProjectSection } from './projects/sessionProjectRender';
import { collectUnfiledRoots, compareNodes, orderRootNodes, splitSessionWorktrees } from './sessionRowWorktrees';
import { isPinnedWorktreePlacement, worktreeForSection, projectTimelineSessionFolders, registerSessionRowWorks } from './sessionRowFolders';
import { buildGroupRenderDescriptors } from './projects/sessionProjectRender';
import { normalizeFolderRoots, selectFolderIdsForProjection, selectFolderRootNodes, type BlockingBadgeSessionScope } from './sessions/sessionNodeItemUtils';
import { getAuthoritativeSessionFolderOwnerKey, getGroupFolderOwnerKey, getSessionFolderIdentityKey, getSessionFolderScopes, isArchivedFolderScope, createFolderOwnerKeys } from './sessions/sessionFolderIdentity';
import type { SessionRowOrderEntry, SessionRowOrderWork } from './sessions/sessionRowOrder';
import { computeSessionTreeGuides, type SessionTreeGuide } from './sessions/sessionTreeGeometry';
import { sessionTreeLevelOf } from './sessions/sessionTreeLevel';
import { EMPTY_MULTI_RUN_INDEX, type MultiRunIndex, type MultiRunSummary } from '@/lib/multirun/runs';
import { isGroupWork, projectsSessionRows, worktreeFolderMemberId } from './works/sidebarWorks';
import type { SessionDraft } from '@/stores/useSessionDraftsStore';
import type { DirectoryOwner } from './sessions/sessionOwnership';
import type { ConversationResult } from '@/hooks/useConversationSearch';
import { conversationContextFromLocation, type ConversationResultContext, type ConversationResultProject } from '@/components/search/conversationResultContext';
import type { SidebarSessionLocation } from './recent/sessionLocation';
import { SIDEBAR_SESSION_BATCH_DEFAULT } from '@/lib/sidebarSections';
import { splitTimelineDays, type TimelineActivity, type TimelineDay } from './timelineDates';
import { gatherRunMembers } from './sessionSidebarZoneRuns';
import { collapseRunEntries, isRunEntry, isWorktreeEntry, mergeWorktreeEntries, type ListedEntry, type RunEntry, type WorktreeInFolder } from './sessionSidebarEntries';
import { collectGroupActivityNodes, collectWorkEntryActivityNodes } from './sessions/collapsedActivityState';
import { createRunSubtreeSecondaryMeta, resolveGroupSecondaryMetaOptions } from './sessionRowSecondaryMeta';

export type SessionSidebarActivityItem = {
  node: SessionNode;
  blockingBadgeSessionScopes?: readonly BlockingBadgeSessionScope[];
  projectId: string | null;
  groupDirectory: string | null;
  secondaryMeta: { projectLabel?: string | null; branchLabel?: string | null; machineName?: string | null; place?: RowPlace | null } | null;
  getSecondaryMeta?: (sessionId: string) => SessionSidebarActivityItem['secondaryMeta'];
};

export type SessionSidebarWorkEntry =
  | { kind: 'session'; item: SessionSidebarActivityItem }
  | { kind: 'group'; groupKey: string; projectId: string; group: SessionGroup }
  | { kind: 'draft'; draft: SessionDraft; projectId: string };
export type SessionSidebarTimelineEntry = SessionSidebarWorkEntry & { activity: TimelineActivity };

export type SessionSidebarActivityKey = 'pages' | 'pinned' | 'work' | 'chats' | 'timeline' | 'workstreams' | `section:${string}`;

export const sidebarSectionActivityKey = (id: string): `section:${string}` => `section:${id}`;

const DEFAULT_BLOCKS: readonly SessionSidebarBlock[] = [{ kind: 'chats' }, { kind: 'pinned' }, { kind: 'work' }, { kind: 'projects' }];

export const SIDEBAR_ACTIVITY_KEYS: readonly SessionSidebarActivityKey[] = ['pages', 'chats', 'pinned', 'work', 'workstreams', 'timeline'];
export const isPinnedZoneRowKey = (rowKey: string): boolean => /^activity:(?:section:[^/:]+\/)?pinned:/.test(rowKey);
export const PROJECTS_CAPTION_COLLAPSE_KEY = 'projects';

export type SessionSidebarRenderContext = 'project' | 'timeline-mixed' | 'mixed-compact' | 'tree-chat';

export const isMultiLineTimelineContext = (context: SessionSidebarRenderContext): boolean => context === 'timeline-mixed';

export type SessionSidebarGroupStatus = {
  state: 'ready' | 'loading' | 'load-failed' | 'initialization-failed' | 'permission-denied' | 'trust-paused';
  directory: string | null;
  canGrantAccess: boolean;
  others?: readonly SessionSidebarGroupStatus[];
};

const statusRowsOf = (status: SessionSidebarGroupStatus): readonly SessionSidebarGroupStatus[] => (
  status.others && status.others.length > 0 ? [status, ...status.others] : [status]
);

const statusRowKey = (base: string, status: SessionSidebarGroupStatus): string => (
  status.directory && status.state !== 'loading' && status.state !== 'ready' ? `${base}:${status.directory}` : base
);

export type SessionSidebarOwnerAuthority = {
  scopeKeys: readonly string[];
  complete: boolean;
  incompleteScopeKeys?: readonly string[];
};

export const canWriteFolderScope = (authority: SessionSidebarOwnerAuthority | undefined, scopeKey: string): boolean => (
  authority?.complete === true && authority.scopeKeys.includes(scopeKey) && !authority.incompleteScopeKeys?.includes(scopeKey)
);

type RowBase = { key: string; estimateSize: number; underMachine?: true; treeGuides?: readonly SessionTreeGuide[] };

export type SessionSidebarRow =
  | (RowBase & { kind: 'activity-header'; activityKey: SessionSidebarActivityKey; collapsed: boolean; label?: string; preview?: boolean; loading?: boolean; collapsedNodes?: readonly SessionNode[] })
  | (RowBase & { kind: 'project-header'; section: ProjectSection; collapsed: boolean; collapsedNodes?: readonly SessionNode[] })
  | (RowBase & { kind: 'caption'; caption: 'projects' | 'workstreams-archived' | `section:${string}` | `computer:${string}` | `workstream:${string}`; collapsed: boolean; label?: string; preview?: boolean; computer?: { nodeId: string | null }; nested?: true; collapsedNodes?: readonly SessionNode[] })
  | (RowBase & { kind: 'date-header'; day: TimelineDay | null; detailed: boolean })
  | (RowBase & { kind: 'group-header'; group: SessionGroup; groupKey: string; projectId: string | null; collapsed: boolean; empty: boolean; allSessions: readonly Session[]; depth: number; mixed: boolean; detailed: boolean })
  | (RowBase & { kind: 'folder-header'; depth: number; group: SessionGroup; folder: SessionFolder; displayName: string; scopeKey: string; scopeDirectory: string | null; ownerKey: string | null; nodes: readonly SessionNode[]; activityNodes: readonly SessionNode[]; projectId: string | null; archived: boolean; collapsed: boolean; empty: boolean; deleteSessions: readonly Session[]; subFolderCount: number; memberCount: number; dropEnabled: boolean; mixed: boolean })
  | (RowBase & { kind: 'session'; node: SessionNode; blockingBadgeSessionScopes?: readonly BlockingBadgeSessionScope[]; depth: number; ownsWork: boolean; worktreePin?: WorktreePin; projectId: string | null; ownerProjectId: string | null; groupDirectory: string | null; ownerKey: string | null; selectionScopeKey: string | null; archived: boolean; renderContext: SessionSidebarRenderContext; secondaryMeta: SessionSidebarActivityItem['secondaryMeta']; detailed?: boolean; expanded?: boolean; repeat?: boolean })
  | (RowBase & { kind: 'draft'; draft: SessionDraft; depth: number; projectId: string | null; mixed: boolean; detailed: boolean })
  | (RowBase & { kind: 'remote-session'; remote: RemoteSessionRef; depth: number; mixed: boolean })
  | (RowBase & { kind: 'run'; run: MultiRunSummary; depth: number; laneNodes: readonly SessionNode[]; blockingSessionIds: readonly string[]; projectId: string | null; projectLabel: string | null; groupDirectory: string | null; renderContext: SessionSidebarRenderContext; expansionKey: string; expanded: boolean; detailed: boolean })
  | (RowBase & { kind: 'empty'; emptyKind: 'sidebar' | 'search' | 'archived' | 'section' | 'section-loading' | 'section-failed' | 'workstreams'; depth?: number })
  | (RowBase & { kind: 'status'; status: SessionSidebarGroupStatus; group: SessionGroup; groupKey: string; depth?: number; flat?: boolean; detailed?: boolean })
  | (RowBase & { kind: 'show-control'; more: boolean; fewer: boolean; hiddenNodes: SessionNode[]; containerKey: string; currentCount: number; requestedCount: number; increment: number; depth?: number; flat?: boolean; detailed?: boolean })
  | (RowBase & { kind: 'page'; pageId: string; open: boolean })
  | (RowBase & { kind: 'search-result'; result: ConversationResult; context: ConversationResultContext })
  | (RowBase & { kind: 'search-archived-caption' })
  | (RowBase & { kind: 'search-show-more'; section: SearchResultSection; hidden: number })
  | (RowBase & { kind: 'search-more'; section: SearchResultSection });

export type SessionSidebarStickyHeader = {
  rowIndex: number;
  kind: 'activity' | 'project' | 'search';
  id: string;
};

export type SessionSidebarFolderTarget = {
  rowKey: string;
  scopeKey: string;
  folderId: string;
  ownerKey: string;
  enabled: boolean;
};

export type SessionSidebarRowModel = {
  rows: readonly SessionSidebarRow[];
  selectionEntries: readonly SessionRowOrderEntry[];
  selectionDescendantIds: readonly string[];
  rowIndexByKey: ReadonlyMap<string, number>;
  stickyHeaders: readonly SessionSidebarStickyHeader[];
  folderDropTargets: readonly SessionSidebarFolderTarget[];
  folderAuthorityByOwner: ReadonlyMap<string, SessionSidebarOwnerAuthority>;
  sessionById: ReadonlyMap<string, Session>;
  folderOwnerKeyBySessionId: ReadonlyMap<string, string>;
  selectionWorks: readonly SessionRowOrderWork[];
  search: boolean;
  searchMatchCount: number;
};

export type SessionSidebarRowModelArgs = {
  sessionRows?: boolean;
  mode: 'normal' | 'search';
  sections: readonly ProjectSection[];
  authoritativeSections: readonly ProjectSection[];
  chatGroup: SessionGroup | null;
  archivedChatGroup?: SessionGroup | null;
  pinnedItems?: readonly SessionSidebarActivityItem[];
  pinnedWorktrees?: readonly SessionSidebarWorkEntry[];
  workEntries?: readonly SessionSidebarWorkEntry[];
  timeEntries?: readonly SessionSidebarTimelineEntry[] | null;
  timelineTodayStart?: number;
  draftsByGroupKey?: ReadonlyMap<string, readonly SessionDraft[]>;
  movedSessionIds?: ReadonlySet<string>;
  movedGroupKeys?: ReadonlySet<string>;
  detailedZoneRows?: boolean; showSubagentSessions?: boolean;
  foldersMap: SessionFoldersMap;
  remoteSessions?: RemoteSessionsByScope;
  machineNodes?: ReadonlyMap<string, Pick<NodeMark, 'reach' | 'serverId'> & { name?: string }>;
  contentSearchResults?: readonly ConversationResult[];
  revealedSearchSections?: ReadonlySet<SearchResultSection>;
  searchSectionsWithMore?: ReadonlySet<SearchResultSection>;
  searchIncomplete?: boolean;
  collapsedProjects: ReadonlySet<string>;
  collapsedGroups: ReadonlySet<string>;
  collapsedFolders: ReadonlySet<string>;
  collapsedActivities: ReadonlySet<string>;
  expandedParents: ReadonlySet<string>;
  visibleCountByContainer: ReadonlyMap<string, number>;
  pinnedSessionIds: ReadonlySet<string>;
  sessionOrderIndex: ReadonlyMap<string, number>;
  worktreeArchiveAnchors?: ReadonlyMap<string, number>;
  liveSpaceIds?: ReadonlySet<string>;
  groupStatusByKey: ReadonlyMap<string, SessionSidebarGroupStatus>;
  folderAuthorityByOwner: ReadonlyMap<string, SessionSidebarOwnerAuthority>;
  sessionOwnerById: ReadonlyMap<string, DirectoryOwner>;
  searchLocationById?: ReadonlyMap<string, SidebarSessionLocation>;
  searchProjectById?: ReadonlyMap<string, ConversationResultProject>;
  homeDirectory?: string | null;
  activeProjectId: string | null;
  singleProjectMode: boolean;
  singleProjectId: string | null;
  showOnlyMainWorkspace: boolean;
  hideDirectoryControls: boolean;
  projectsCaption?: boolean;
  projectsCaptionAtTop?: boolean;
  sessionBatchSize?: number;
  openNestedSessionId?: string | null;
  runIndex?: MultiRunIndex;
  blocks?: readonly SessionSidebarBlock[];
};

export const sessionExpansionKey = (renderContext: SessionSidebarRenderContext, archived: boolean, sessionId: string): string => (
  `${renderContext}:${archived ? 'archived' : 'active'}:${sessionId}`
);

export const runExpansionKey = (renderContext: SessionSidebarRenderContext, runKey: string): string => (
  `${renderContext}:active:run:${runKey}`
);

const EMPTY_FOLDERS: readonly SessionFolder[] = [];
const EMPTY_ZONE_SESSION_IDS: ReadonlySet<string> = new Set();
const EMPTY_DRAFTS: readonly SessionDraft[] = [];
const EMPTY_ARCHIVE_ANCHORS: ReadonlyMap<string, number> = new Map();
const EMPTY_SPACE_IDS: ReadonlySet<string> = new Set();
const SESSION_ESTIMATE = 32;
const TIMELINE_SESSION_ESTIMATE = 52;
const estimateSessionRow = (context: SessionSidebarRenderContext): number => (
  isMultiLineTimelineContext(context) ? TIMELINE_SESSION_ESTIMATE : SESSION_ESTIMATE
);
const CHATS_INITIAL_LIMIT = 3;
const CHATS_INCREMENT = 7;
const EMPTY_WORK_ENTRIES: readonly SessionSidebarWorkEntry[] = Object.freeze([]);
const SESSIONS_INITIAL_LIMIT = SIDEBAR_SESSION_BATCH_DEFAULT;
const SESSIONS_INCREMENT = SIDEBAR_SESSION_BATCH_DEFAULT;

const SEARCH_ROW_ESTIMATE = 32;
const SEARCH_EXCERPT_ESTIMATE = 20;
const searchRowEstimate = (hasExcerpt: boolean): number => SEARCH_ROW_ESTIMATE + (hasExcerpt ? SEARCH_EXCERPT_ESTIMATE : 0);
export const ACTIVE_SEARCH_INITIAL = 50;
export type SearchResultSection = 'active' | 'archived';

const HEADER_ESTIMATE = 32;
const SECTION_HEADER_ESTIMATE = 34;
const STATUS_ESTIMATE = 28;
const DATE_HEADER_ESTIMATE = 24;

type FolderProjection = {
  folder: SessionFolder;
  scopeKey: string;
  scopeDirectory: string | null;
  ownerKey: string | null;
  nodes: readonly SessionNode[];
  remote: readonly RemoteSessionRef[];
};

export const resolveSessionSidebarStickyHeader = (
  stickyHeaders: readonly SessionSidebarStickyHeader[],
  firstVisibleIndex: number,
): SessionSidebarStickyHeader | null => {
  let result: SessionSidebarStickyHeader | null = null;
  for (const descriptor of stickyHeaders) {
    if (descriptor.rowIndex > firstVisibleIndex) break;
    result = descriptor;
  }
  return result;
};

type GroupPlacement = { keyPrefix: string; depth: number; mixed: boolean; foldersOnly?: boolean; zoneScopeKey?: string };
const PROJECT_PLACEMENT: GroupPlacement = { keyPrefix: '', depth: 0, mixed: false };

export const buildSessionSidebarRowModel = (args: SessionSidebarRowModelArgs): SessionSidebarRowModel => {
  const rows: SessionSidebarRow[] = [];
  const shownSessionIds = new Set<string>();
  const selectionEntries: SessionRowOrderEntry[] = [];
  const selectionDescendantIds: string[] = [];
  const selectionWorks = new Map<string, SessionRowOrderWork>();
  const stickyHeaders: SessionSidebarStickyHeader[] = [];
  const folderDropTargets: SessionSidebarFolderTarget[] = [];
  const sessionById = new Map<string, Session>();
  const folderOwnerKeyBySessionId = new Map<string, string>();
  const keyOccurrences = new Map<string, number>();
  const search = args.mode === 'search';
  const pinned = args.pinnedSessionIds instanceof Set ? args.pinnedSessionIds : new Set(args.pinnedSessionIds);
  const movedSessionIds = args.movedSessionIds ?? EMPTY_ZONE_SESSION_IDS;
  const movedGroupKeys = args.movedGroupKeys ?? EMPTY_ZONE_SESSION_IDS;
  const isMovedToZone = (sessionId: string): boolean => movedSessionIds.has(sessionId);
  const movedFolderMembers = new Set<string>();
  const runIndex = args.runIndex ?? EMPTY_MULTI_RUN_INDEX;
  const listBatchSize = args.sessionBatchSize ?? (args.hideDirectoryControls ? 10 : SESSIONS_INITIAL_LIMIT);
  const folderOwnerKeyOf = createFolderOwnerKeys(args.sessionOwnerById, runIndex.runKeyBySessionId);

  const authoritativeRoots = [
    ...args.authoritativeSections.flatMap((section) => section.groups.flatMap((group) => group.sessions)),
    ...(args.chatGroup?.sessions ?? []),
    ...machineChatGroupsOf(args.blocks).flatMap((group) => group.sessions),
    ...(args.archivedChatGroup?.sessions ?? []),
  ];
  const worktreePinByRootId = search ? undefined : registerSessionRowWorks(args.authoritativeSections, selectionWorks, args.sessionRows === true);
  const authorityStack = [...authoritativeRoots];
  while (authorityStack.length > 0) {
    const node = authorityStack.pop();
    if (!node) continue;
    sessionById.set(node.session.id, node.session);
    const folderOwnerKey = folderOwnerKeyOf(node.session);
    if (folderOwnerKey) folderOwnerKeyBySessionId.set(node.session.id, folderOwnerKey);
    for (const child of node.children) authorityStack.push(child);
  }

  const keyFor = (base: string): string => {
    const occurrence = keyOccurrences.get(base) ?? 0;
    keyOccurrences.set(base, occurrence + 1);
    return occurrence === 0 ? base : `${base}:${occurrence}`;
  };
  let underMachine = false;
  const push = (pushed: SessionSidebarRow): void => {
    const row: SessionSidebarRow = underMachine ? { ...pushed, underMachine: true } : pushed;
    if (row.kind === 'session') {
      const repeat = shownSessionIds.has(row.node.session.id);
      shownSessionIds.add(row.node.session.id);
      if (repeat) {
        rows.push(Object.freeze({ ...row, repeat: true }));
        return;
      }
    }
    rows.push(Object.freeze(row));
  };
  const appendRemoteSessions = (refs: readonly RemoteSessionRef[], containerKey: string, depth: number, mixed: boolean): void => {
    for (const remote of refs) push({ kind: 'remote-session', key: keyFor(`${containerKey}:remote:${remote.id}`), estimateSize: SESSION_ESTIMATE, remote, depth, mixed });
  };
  const appendFoldedSelection = (
    nodes: readonly SessionNode[],
    indexed: IndexedSessionNodes,
    selectionPoolOffset: number,
    scopeKey: string,
    archived: boolean,
  ): void => {
    for (const node of nodes) {
      const range = indexed.subtreeRangeByNode.get(node);
      selectionEntries.push(Object.freeze({
        id: node.session.id,
        rowKey: null,
        scopeKey,
        archived,
        descendantRange: range && range[1] > range[0] + 1
          ? Object.freeze([selectionPoolOffset + range[0] + 1, selectionPoolOffset + range[1]] as const)
          : undefined,
      }));
    }
  };
  const projectRootById = new Map(args.authoritativeSections.map((section) => [section.project.id, section.project.normalizedPath]));
  const searchContext = (result: ConversationResult): ConversationResultContext => {
    const location = args.searchLocationById?.get(result.sessionId);
    const projectId = location?.projectId ?? null;
    return conversationContextFromLocation({
      location,
      directory: result.directory,
      project: projectId ? args.searchProjectById?.get(projectId) ?? null : null,
      projectRoot: projectId ? projectRootById.get(projectId) ?? null : null,
      homeDirectory: args.homeDirectory ?? null,
    });
  };
  type AppendOptions = {
    nodes: readonly SessionNode[];
    blockingBadgeSessionScopes?: readonly BlockingBadgeSessionScope[];
    containerKey: string;
    projectId: string | null;
    groupDirectory: string | null;
    selectionScopeKey: string | null;
    zoneScopeKey?: string;
    archived: boolean;
    renderContext: SessionSidebarRenderContext;
    secondaryMeta?: SessionSidebarActivityItem['secondaryMeta'];
    getSecondaryMeta?: (sessionId: string, node?: SessionNode, isRoot?: boolean) => SessionSidebarActivityItem['secondaryMeta'];
    getBlockingBadgeSessionScopes?: (sessionId: string) => readonly BlockingBadgeSessionScope[] | undefined;
    indexedNodes?: IndexedSessionNodes;
    selectionPoolOffset?: number;
    detailedRoots?: boolean;
    baseDepth?: number;
    insideWork?: boolean;
  };
  const appendRun = (entry: RunEntry, options: AppendOptions): void => {
    const expansionKey = runExpansionKey(options.renderContext, entry.run.key);
    const expanded = args.expandedParents.has(expansionKey);
    const detailed = options.renderContext === 'timeline-mixed' || options.detailedRoots === true;
    const firstLaneId = entry.lanes[0]?.session.id;
    const meta = firstLaneId && options.getSecondaryMeta ? options.getSecondaryMeta(firstLaneId) : options.secondaryMeta;
    const blockingSessionIds = Object.freeze([...new Set(entry.lanes.flatMap((lane) => (
      options.getBlockingBadgeSessionScopes?.(lane.session.id) ?? []
    ).flatMap((scope) => scope.sessionIDs)))]);
    push({
      kind: 'run',
      key: keyFor(`${options.containerKey}:run:${entry.run.key}`),
      estimateSize: detailed ? TIMELINE_SESSION_ESTIMATE : estimateSessionRow(options.renderContext),
      detailed,
      run: entry.run,
      depth: options.baseDepth ?? 0,
      laneNodes: Object.freeze([...entry.lanes]),
      blockingSessionIds,
      projectId: options.projectId,
      projectLabel: meta?.projectLabel ?? null,
      groupDirectory: options.groupDirectory,
      renderContext: options.renderContext,
      expansionKey,
      expanded,
    });
    if (!expanded) {
      if (options.zoneScopeKey && options.indexedNodes) {
        appendFoldedSelection(entry.lanes, options.indexedNodes, options.selectionPoolOffset ?? 0, options.zoneScopeKey, options.archived);
      }
      return;
    }
    appendTrees(entry.lanes, (options.baseDepth ?? 0) + 1, {
      ...options,
      detailedRoots: false,
      insideWork: true,
      renderContext: options.renderContext === 'timeline-mixed' ? 'mixed-compact' : options.renderContext,
    });
  };
  const appendSessions = (options: AppendOptions): void => {
    for (const entry of collapseRunEntries(options.nodes, runIndex, options.archived)) {
      if (isRunEntry(entry)) appendRun(entry, options);
      else appendTrees([entry], options.baseDepth ?? 0, options);
    }
  };
  const appendTrees = (nodes: readonly SessionNode[], baseDepth: number, options: AppendOptions): void => {
    type TreeItem = { node: SessionNode; depth: number; directory: string | null } | { control: Extract<SessionSidebarRow, { kind: 'show-control' }> };
    const stack: TreeItem[] = [];
    for (let index = nodes.length - 1; index >= 0; index -= 1) stack.push({ node: nodes[index], depth: baseDepth, directory: options.groupDirectory });
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      if ('control' in current) {
        push(current.control);
        continue;
      }
      const rowKey = keyFor(`${options.containerKey}:session:${current.node.session.id}`);
      const directory = current.node.session.directory ?? current.directory;
      sessionById.set(current.node.session.id, current.node.session);
      const detailed = options.detailedRoots === true && current.depth === baseDepth;
      const rowContext: SessionSidebarRenderContext = current.depth > baseDepth && options.renderContext === 'timeline-mixed'
        ? 'mixed-compact'
        : options.renderContext;
      const sessionOwner = args.sessionOwnerById.get(current.node.session.id);
      const ownerKey = folderOwnerKeyOf(current.node.session)
        ?? folderOwnerKeyBySessionId.get(current.node.session.id)
        ?? null;
      const selectionScopeKey = options.zoneScopeKey ?? (options.selectionScopeKey === null
        ? null
        : getAuthoritativeSessionFolderOwnerKey(current.node.session, sessionOwner) ?? ownerKey);
      const expanded = args.expandedParents.has(sessionExpansionKey(rowContext, options.archived, current.node.session.id));
      const children = listedChildren(current.node, args.showSubagentSessions ?? true);
      push({
        kind: 'session',
        key: rowKey,
        estimateSize: detailed ? TIMELINE_SESSION_ESTIMATE : estimateSessionRow(rowContext),
        expanded: children.length > 0 ? expanded : undefined,
        detailed,
        node: current.node,
        blockingBadgeSessionScopes: current.depth === baseDepth
          ? options.getBlockingBadgeSessionScopes?.(current.node.session.id) ?? options.blockingBadgeSessionScopes
          : undefined,
        depth: current.depth,
        ownsWork: options.insideWork !== true && current.depth === baseDepth, worktreePin: worktreePinByRootId?.get(current.node.session.id),
        projectId: options.projectId,
        ownerProjectId: sessionOwner?.projectId ?? null,
        groupDirectory: current.directory,
        ownerKey,
        selectionScopeKey,
        archived: options.archived,
        renderContext: rowContext,
        secondaryMeta: options.getSecondaryMeta
          ? options.getSecondaryMeta(current.node.session.id, current.node, current.depth === baseDepth && options.insideWork !== true)
          : options.secondaryMeta ?? null,
      });
      const subtreeRange = options.indexedNodes?.subtreeRangeByNode.get(current.node);
      const descendantRange = subtreeRange && subtreeRange[1] > subtreeRange[0] + 1
        ? Object.freeze([
          (options.selectionPoolOffset ?? 0) + subtreeRange[0] + 1,
          (options.selectionPoolOffset ?? 0) + subtreeRange[1],
        ] as const)
        : undefined;
      selectionEntries.push(Object.freeze({
        id: current.node.session.id,
        rowKey,
        scopeKey: selectionScopeKey,
        archived: options.archived,
        descendantRange,
      }));
      if (!expanded) continue;
      const childContainerKey = `children:${sessionExpansionKey(rowContext, options.archived, current.node.session.id)}`;
      const page = pageChildList(children, listBatchSize, args.visibleCountByContainer.get(childContainerKey), args.openNestedSessionId ?? null);
      if (page.control) stack.push({ control: { kind: 'show-control', key: `${rowKey}:children:show`, estimateSize: STATUS_ESTIMATE, containerKey: childContainerKey, depth: current.depth + 1, flat: false, detailed: false, ...page.control } });
      for (let index = page.shown.length - 1; index >= 0; index -= 1) {
        const child = page.shown[index];
        if (child) stack.push({ node: child, depth: current.depth + 1, directory });
      }
    }
  };

  const appendGroup = (
    group: SessionGroup,
    groupKey: string,
    projectId: string | null,
    hideHeader: boolean,
    limits?: { initial?: number; increment?: number; pinnedAlwaysVisible?: boolean; renderContext: SessionSidebarRenderContext; loadingInHeader?: boolean },
    placement: GroupPlacement = PROJECT_PLACEMENT,
    worktreesByMemberId?: ReadonlyMap<string, WorktreeInFolder>,
    listedWorktrees: readonly WorktreeInFolder[] = [],
    sessionWorktrees: readonly WorktreeInFolder[] = [],
  ): void => {
    const sessionGroup = projectsSessionRows(group, args.sessionRows === true) && !isPinnedWorktreePlacement(group, placement.zoneScopeKey);
    hideHeader = hideHeader || sessionGroup;
    const rowKeyBase = `${placement.keyPrefix}${groupKey}`;
    const { nodes: worktreeNodes, worktreeByRootId } = collectUnfiledRoots(sessionWorktrees, args.foldersMap);
    const sourceNodes = orderRootNodes([...(group.listedSessions ?? group.sessions), ...worktreeNodes].filter((node) => !isMovedToZone(node.session.id)), pinned, args.sessionOrderIndex, worktreePinByRootId);
    const indexed = indexNodes(sourceNodes);
    const selectionPoolOffset = selectionDescendantIds.length;
    selectionDescendantIds.push(...indexed.preorderIds);
    for (const [id, session] of indexed.sessionsById) sessionById.set(id, session);
    if (projectId && isGroupWork(group) && !selectionWorks.has(groupKey)) selectionWorks.set(groupKey, Object.freeze({ group, projectId }));
    const ownerKey = getGroupFolderOwnerKey(projectId, group);
    const storedCollapsed = !sessionGroup && args.collapsedGroups.has(groupKey);
    const contentDepth = sessionGroup ? placement.depth : hideHeader ? 0 : placement.depth + 1;
    const status = args.groupStatusByKey.get(groupKey);
    const groupLoaded = !status || status.state === 'ready';
    const groupDrafts = args.draftsByGroupKey?.get(groupKey) ?? EMPTY_DRAFTS;
    const detailedWorks = args.detailedZoneRows === true && (group.isMain === true || sessionGroup) && limits?.renderContext !== 'tree-chat';
    const groupMeta = resolveGroupSecondaryMetaOptions({ group, detailedWorks, sessionById, sessionOwnerById: args.sessionOwnerById, machineNodes: args.machineNodes });
    const insideWork = isGroupWork(group) && !sessionGroup && (!group.worktree || Boolean(group.space));
    const empty = sourceNodes.length === 0
      && groupDrafts.length === 0
      && groupLoaded
      && getSessionFolderScopes(group).every(({ scopeKey }) => (args.foldersMap[scopeKey] ?? EMPTY_FOLDERS).length === 0);
    const appendDrafts = (): void => {
      for (const draft of [...groupDrafts, ...sessionWorktrees.flatMap(({ groupKey: key }) => args.draftsByGroupKey?.get(key) ?? EMPTY_DRAFTS)]) {
        push({ kind: 'draft', key: keyFor(`${rowKeyBase}:draft:${draft.id}`), estimateSize: detailedWorks ? TIMELINE_SESSION_ESTIMATE : SESSION_ESTIMATE, draft, depth: contentDepth, projectId, mixed: false, detailed: detailedWorks });
      }
    };
    if (!hideHeader) {
      const allSessions = indexed.preorderIds.flatMap((id) => indexed.sessionsById.get(id) ?? []);
      const detailed = args.detailedZoneRows === true && isGroupWork(group);
      const estimateSize = detailed ? TIMELINE_SESSION_ESTIMATE : isGroupWork(group) ? SESSION_ESTIMATE : HEADER_ESTIMATE;
      push({ kind: 'group-header', key: `${rowKeyBase}:header`, estimateSize, group, groupKey, projectId, collapsed: storedCollapsed && !empty, empty, allSessions: Object.freeze(allSessions), depth: placement.depth, mixed: placement.mixed, detailed });
    }
    if (storedCollapsed && !empty) {
      if (placement.zoneScopeKey) appendFoldedSelection(sourceNodes, indexed, selectionPoolOffset, placement.zoneScopeKey, group.isArchivedBucket === true);
      return;
    }

    const folderEntries = getSessionFolderScopes(group).flatMap(({ scopeKey, directory }) => (
      (args.foldersMap[scopeKey] ?? EMPTY_FOLDERS).map((folder): FolderProjection => ({
        folder,
        scopeKey,
        scopeDirectory: directory,
        ownerKey,
        nodes: selectFolderRootNodes(folder.sessionIds, indexed.byId).sort((left, right) => compareNodes(left, right, pinned, args.sessionOrderIndex)),
        remote: remoteMembersOf(folder.sessionIds, args.remoteSessions?.get(scopeKey), { has: (id) => indexed.byId.has(id) || isMovedToZone(id) || movedFolderMembers.has(id) }),
      }))
    ));
    const visibleFolderKeys = selectFolderIdsForProjection(folderEntries.map((entry) => ({
      id: entry.folder.id,
      name: entry.folder.name,
      parentId: entry.folder.parentId,
      nodeCount: entry.nodes.length + entry.remote.length,
    })), { archivedBucket: group.isArchivedBucket === true, searchQuery: '' });
    const visibleFolders = folderEntries.filter((entry) => visibleFolderKeys.has(entry.folder.id));
    const entryByIdentity = new Map(visibleFolders.map((entry) => [getSessionFolderIdentityKey(entry.scopeKey, entry.folder.id), entry]));
    const childFolders = new Map<string, FolderProjection[]>();
    for (const entry of visibleFolders) {
      if (!entry.folder.parentId) continue;
      const parentKey = getSessionFolderIdentityKey(entry.scopeKey, entry.folder.parentId);
      const list = childFolders.get(parentKey) ?? [];
      list.push(entry);
      childFolders.set(parentKey, list);
    }
    const roots = normalizeFolderRoots(visibleFolders.map((entry) => ({ ...entry.folder, scopeKey: entry.scopeKey })))
      .map((folder) => entryByIdentity.get(getSessionFolderIdentityKey(folder.scopeKey ?? '', folder.id)))
      .filter((entry): entry is FolderProjection => Boolean(entry));
    const sessionsInFolders = new Set(visibleFolders.flatMap((entry) => entry.folder.sessionIds));
    const ungrouped = sourceNodes.filter((node) => !sessionsInFolders.has(node.session.id));

    const folderSessionsByIdentity = new Map<string, readonly Session[]>();
    const folderStack = roots.map((folder) => ({ folder, visited: false }));
    const seenFolderIds = new Set<string>();
    while (folderStack.length > 0) {
      const current = folderStack.pop();
      if (!current) continue;
      const identity = getSessionFolderIdentityKey(current.folder.scopeKey, current.folder.folder.id);
      if (!current.visited) {
        if (seenFolderIds.has(identity)) continue;
        seenFolderIds.add(identity);
        folderStack.push({ folder: current.folder, visited: true });
        for (const child of childFolders.get(identity) ?? []) folderStack.push({ folder: child, visited: false });
        continue;
      }
      const sessions = current.folder.nodes.flatMap((node) => {
        const range = indexed.subtreeRangeByNode.get(node);
        return range ? indexed.preorderIds.slice(range[0], range[1]).flatMap((id) => indexed.sessionsById.get(id) ?? []) : [node.session];
      });
      for (const child of childFolders.get(identity) ?? []) {
        sessions.push(...(folderSessionsByIdentity.get(getSessionFolderIdentityKey(child.scopeKey, child.folder.id)) ?? []));
      }
      folderSessionsByIdentity.set(identity, Object.freeze(sessions));
    }

    const renderedFolders = new Set<string>();
    const appendFolder = (entry: FolderProjection, folderDepth: number): void => {
      const identity = getSessionFolderIdentityKey(entry.scopeKey, entry.folder.id);
      if (renderedFolders.has(identity)) return;
      renderedFolders.add(identity);
      const folderKey = `${rowKeyBase}:folder:${identity}`;
      const folderWorktrees = worktreesByMemberId
        ? entry.folder.sessionIds.flatMap((memberId) => worktreesByMemberId.get(memberId) ?? [])
        : [];
      const folderEmpty = groupLoaded && entry.nodes.length === 0 && entry.remote.length === 0 && folderWorktrees.length === 0 && (childFolders.get(identity)?.length ?? 0) === 0;
      const folderCollapsed = !folderEmpty && args.collapsedFolders.has(entry.folder.id);
      const deleteSessions = folderSessionsByIdentity.get(identity) ?? [];
      const movedMembers = entry.folder.sessionIds.filter((memberId) => isMovedToZone(memberId) || movedFolderMembers.has(memberId)).length;
      const activityNodes = folderCollapsed && !group.isArchivedBucket
        ? selectFolderRootNodes([...new Set(deleteSessions.map((session) => session.id))], indexed.byId)
        : [];
      const authority = ownerKey ? args.folderAuthorityByOwner.get(ownerKey) : undefined;
      const dropEnabled = Boolean(ownerKey)
        && !group.isArchivedBucket
        && !isArchivedFolderScope(entry.scopeKey)
        && canWriteFolderScope(authority, entry.scopeKey);
      push({
        kind: 'folder-header', key: folderKey, estimateSize: HEADER_ESTIMATE, depth: folderDepth, group,
        folder: entry.folder, displayName: entry.folder.name, scopeKey: entry.scopeKey, scopeDirectory: entry.scopeDirectory,
        ownerKey, nodes: entry.nodes, activityNodes, projectId, archived: group.isArchivedBucket === true,
        collapsed: folderCollapsed, empty: folderEmpty,
        deleteSessions,
        subFolderCount: childFolders.get(identity)?.length ?? 0,
        memberCount: entry.nodes.length + entry.remote.length + folderWorktrees.length + movedMembers, dropEnabled, mixed: placement.mixed,
      });
      if (ownerKey) folderDropTargets.push(Object.freeze({ rowKey: folderKey, scopeKey: entry.scopeKey, folderId: entry.folder.id, ownerKey, enabled: dropEnabled }));
      if (folderCollapsed) {
        if (placement.zoneScopeKey) {
          const folded = selectFolderRootNodes([...new Set(deleteSessions.map((session) => session.id))], indexed.byId);
          appendFoldedSelection(folded, indexed, selectionPoolOffset, placement.zoneScopeKey, group.isArchivedBucket === true);
        }
        return;
      }
      appendSessions({ nodes: listedRoots(entry.nodes, args.showSubagentSessions ?? true), containerKey: folderKey, projectId, groupDirectory: entry.scopeDirectory ?? group.directory, selectionScopeKey: ownerKey, zoneScopeKey: placement.zoneScopeKey, archived: group.isArchivedBucket === true, renderContext: 'project', indexedNodes: indexed, selectionPoolOffset, baseDepth: folderDepth + 1, detailedRoots: detailedWorks, ...groupMeta, insideWork });
      appendRemoteSessions(entry.remote, folderKey, folderDepth + 1, false);
      for (const worktree of folderWorktrees) {
        appendGroup(worktree.group, worktree.groupKey, projectId, false, undefined, {
          keyPrefix: '', depth: folderDepth + 1, mixed: false, zoneScopeKey: placement.zoneScopeKey,
        });
      }
      for (const child of childFolders.get(identity) ?? []) appendFolder(child, folderDepth + 1);
    };
    for (const folder of roots) appendFolder(folder, contentDepth);
    if (placement.foldersOnly) return;
    for (const worktree of sessionWorktrees) appendGroup(worktree.group, worktree.groupKey, projectId, true, undefined, { ...placement, foldersOnly: true });

    const sessionBatchSize = projectId ? args.sessionBatchSize : undefined;
    const initialLimit = limits?.initial ?? sessionBatchSize ?? (args.hideDirectoryControls ? 10 : SESSIONS_INITIAL_LIMIT);
    const increment = limits?.increment ?? sessionBatchSize ?? SESSIONS_INCREMENT;
    const requested = Math.max(initialLimit, args.visibleCountByContainer.get(groupKey) ?? initialLimit);
    const isPinnedNode = (entry: ListedEntry): boolean => !isWorktreeEntry(entry) && !isRunEntry(entry) && limits?.pinnedAlwaysVisible === true
      && isSessionPinned(pinned, entry.session.directory ?? group.directory, entry.session.id);
    const ungroupedEntries = mergeWorktreeEntries(collapseRunEntries(ungrouped, runIndex, group.isArchivedBucket === true), listedWorktrees, args.sessionOrderIndex, args.worktreeArchiveAnchors ?? EMPTY_ARCHIVE_ANCHORS, args.liveSpaceIds ?? EMPTY_SPACE_IDS);
    const limitedNodes = ungroupedEntries.filter((entry) => !isPinnedNode(entry));
    let budget = requested;
    const visibleEntries = group.isArchivedBucket
      ? ungroupedEntries
      : ungroupedEntries.filter((entry) => {
        if (isPinnedNode(entry)) return true;
        if (budget <= 0) return false;
        budget -= 1;
        return true;
      });
    if (group.isMain) appendDrafts();
    let pendingNodes: SessionNode[] = [];
    let pendingWorktree: WorktreeInFolder | undefined;
    const flushSessions = (): void => {
      if (pendingNodes.length === 0) return;
      const worktreeMeta = pendingWorktree
        ? resolveGroupSecondaryMetaOptions({ group: pendingWorktree.group, detailedWorks, sessionById, sessionOwnerById: args.sessionOwnerById, machineNodes: args.machineNodes })
        : groupMeta;
      appendSessions({ nodes: pendingNodes, containerKey: pendingWorktree ? `${placement.keyPrefix}${pendingWorktree.groupKey}` : rowKeyBase, projectId, groupDirectory: (pendingWorktree?.group ?? group).directory, selectionScopeKey: ownerKey, zoneScopeKey: placement.zoneScopeKey, archived: group.isArchivedBucket === true, renderContext: limits?.renderContext ?? 'project', indexedNodes: indexed, selectionPoolOffset, baseDepth: contentDepth, detailedRoots: detailedWorks, ...worktreeMeta, insideWork });
      pendingNodes = [];
    };
    for (const entry of visibleEntries) {
      if (!isWorktreeEntry(entry)) {
        const nodes = isRunEntry(entry) ? entry.lanes : [entry];
        const worktree = nodes[0] && worktreeByRootId.get(nodes[0].session.id);
        if (worktree !== pendingWorktree) flushSessions();
        pendingWorktree = worktree;
        pendingNodes.push(...nodes);
        continue;
      }
      flushSessions();
      appendGroup(entry.listedWorktree.group, entry.listedWorktree.groupKey, projectId, false, undefined, {
        keyPrefix: placement.keyPrefix, depth: contentDepth, mixed: placement.mixed, zoneScopeKey: placement.zoneScopeKey,
      });
    }
    flushSessions();
    if (!group.isMain) appendDrafts();
    const remaining = ungroupedEntries.length - visibleEntries.length;
    const limitedVisibleCount = requested - budget;
    const more = remaining > 0;
    if (more && placement.zoneScopeKey) {
      const visibleSet = new Set(visibleEntries);
      const hidden = ungroupedEntries.flatMap((entry) => (
        visibleSet.has(entry) || isWorktreeEntry(entry) ? [] : isRunEntry(entry) ? entry.lanes : [entry]
      ));
      appendFoldedSelection(hidden, indexed, selectionPoolOffset, placement.zoneScopeKey, group.isArchivedBucket === true);
    }
    const fewer = requested > initialLimit && limitedNodes.length > initialLimit;
    if (!group.isArchivedBucket && (more || fewer)) {
      const visibleSet = new Set(visibleEntries);
      const hiddenNodes = ungroupedEntries.filter((entry) => !visibleSet.has(entry)).flatMap((entry) => (
        isWorktreeEntry(entry)
          ? entry.listedWorktree.group.sessions.filter((node) => !isMovedToZone(node.session.id))
          : isRunEntry(entry) ? entry.lanes : [entry]
      ));
      push({ kind: 'show-control', key: `${rowKeyBase}:show`, estimateSize: STATUS_ESTIMATE, more, fewer, hiddenNodes, containerKey: groupKey, currentCount: limitedVisibleCount, requestedCount: requested, increment, depth: contentDepth, flat: false, detailed: detailedWorks });
    }

    const pushStatus = (shown: SessionSidebarGroupStatus, of: WorktreeInFolder = { group, groupKey }): void => {
      statusRowsOf(shown).forEach((entry) => push({ kind: 'status', key: statusRowKey(`${placement.keyPrefix}${of.groupKey}:status`, entry), estimateSize: STATUS_ESTIMATE, status: entry, group: of.group, groupKey: of.groupKey, depth: contentDepth, detailed: detailedWorks }));
    };
    if (sourceNodes.length === 0 && visibleFolders.length === 0) {
      if (status && status.state !== 'ready' && !(limits?.loadingInHeader && status.state === 'loading')) pushStatus(status);
      else if (group.isArchivedBucket) push({ kind: 'empty', key: `${rowKeyBase}:empty`, estimateSize: STATUS_ESTIMATE, emptyKind: 'archived', depth: contentDepth });
    } else if (status && status.state !== 'ready' && status.state !== 'loading') {
      pushStatus(status);
    }
    for (const worktree of sessionWorktrees) {
      const worktreeStatus = args.groupStatusByKey.get(worktree.groupKey);
      if (worktreeStatus && worktreeStatus.state !== 'ready' && worktreeStatus.state !== 'loading') pushStatus(worktreeStatus, worktree);
    }
  };

  const appendActivityHeader = (activityKey: SessionSidebarActivityKey, named?: { label: string; preview: boolean }, loading?: boolean, getCollapsedNodes?: () => readonly SessionNode[]): boolean => {
    const collapsed = args.collapsedActivities.has(activityKey);
    const rowIndex = rows.length;
    push({ kind: 'activity-header', key: `activity:${activityKey}:header`, estimateSize: SECTION_HEADER_ESTIMATE, activityKey, collapsed, loading, collapsedNodes: collapsed && getCollapsedNodes ? getCollapsedNodes() : undefined, ...named });
    stickyHeaders.push(Object.freeze({ rowIndex, kind: 'activity', id: activityKey }));
    return collapsed;
  };

  type ActivityRunEntry = { run: MultiRunSummary; items: SessionSidebarActivityItem[] };
  type ActivityEntry = SessionSidebarActivityItem | ActivityRunEntry;
  const isActivityRunEntry = (entry: ActivityEntry): entry is ActivityRunEntry => 'run' in entry;
  const collapseActivityItems = (items: readonly SessionSidebarActivityItem[]): ActivityEntry[] => {
    if (runIndex.runKeyBySessionId.size === 0) return [...items];
    const entries = collapseRunEntries(items.map((item) => item.node), runIndex, false);
    const itemByNode = new Map(items.map((item) => [item.node, item]));
    return entries.flatMap((entry): ActivityEntry[] => {
      if (!isRunEntry(entry)) {
        const item = itemByNode.get(entry);
        return item ? [item] : [];
      }
      return [{ run: entry.run, items: entry.lanes.flatMap((lane) => itemByNode.get(lane) ?? []) }];
    });
  };
  const appendActivityRun = (
    entry: ActivityRunEntry,
    containerKey: string,
    renderContext: SessionSidebarRenderContext,
    zoneScopeKey: string | undefined,
  ): void => {
    const first = entry.items[0];
    if (!first) return;
    const lanes = entry.items.map((item) => item.node);
    const indexed = indexNodes(lanes);
    const selectionPoolOffset = selectionDescendantIds.length;
    selectionDescendantIds.push(...indexed.preorderIds);
    const badgeScopesById = new Map(entry.items.map((item) => [item.node.session.id, item.blockingBadgeSessionScopes]));
    appendRun({ run: entry.run, lanes }, {
      nodes: lanes, containerKey, projectId: first.projectId, groupDirectory: first.groupDirectory,
      selectionScopeKey: null, zoneScopeKey, archived: false, renderContext,
      getSecondaryMeta: createRunSubtreeSecondaryMeta(entry.items),
      getBlockingBadgeSessionScopes: (sessionId) => badgeScopesById.get(sessionId),
      indexedNodes: indexed, selectionPoolOffset,
    });
  };

  const appendActivityItems = (
    items: readonly SessionSidebarActivityItem[],
    containerKey: string,
    renderContext: SessionSidebarRenderContext,
    zoneScopeKey: string | undefined,
  ): void => {
    const entries = collapseActivityItems(items);
    const indexed = indexNodes(entries.flatMap((entry) => (isActivityRunEntry(entry) ? [] : [entry.node])));
    const selectionPoolOffset = selectionDescendantIds.length;
    for (const id of indexed.preorderIds) selectionDescendantIds.push(id);
    for (const entry of entries) {
      if (isActivityRunEntry(entry)) {
        appendActivityRun(entry, containerKey, renderContext, zoneScopeKey);
        continue;
      }
      const item = entry;
      const nodes = [item.node];
      appendTrees(nodes, 0, {
        nodes, containerKey, projectId: item.projectId, groupDirectory: item.groupDirectory,
        selectionScopeKey: null, zoneScopeKey, archived: false, renderContext,
        blockingBadgeSessionScopes: item.blockingBadgeSessionScopes,
        secondaryMeta: item.secondaryMeta, getSecondaryMeta: item.getSecondaryMeta, indexedNodes: indexed, selectionPoolOffset,
      });
    }
  };

  const appendChats = ({ machine }: Extract<SessionSidebarBlock, { kind: 'chats' }>): void => {
    const chatGroup = machine?.group ?? args.chatGroup;
    if (!chatGroup || (machine && chatGroup.sessions.every((node) => isMovedToZone(node.session.id)))) return;
    const activityKey = machine ? sidebarSectionActivityKey(machine.id) : 'chats';
    const groupKey = `activity:${activityKey}`;
    const chatsLoading = chatGroup.sessions.length === 0 && args.groupStatusByKey.get(groupKey)?.state === 'loading';
    if (appendActivityHeader(activityKey, machine && { label: machine.name, preview: false }, chatsLoading, () => chatGroup.sessions)) return;
    appendGroup(chatGroup, groupKey, null, true, {
      initial: CHATS_INITIAL_LIMIT, increment: CHATS_INCREMENT, pinnedAlwaysVisible: true,
      renderContext: 'tree-chat', loadingInHeader: true,
    });
    if (args.archivedChatGroup && !machine) appendGroup(args.archivedChatGroup, 'activity:chats:archived', null, false, { renderContext: 'tree-chat' });
  };

  const zoneRenderContext: SessionSidebarRenderContext = args.detailedZoneRows ? 'timeline-mixed' : 'mixed-compact';

  const runKeyOfEntry = (entry: SessionSidebarWorkEntry): string | undefined => (
    entry.kind === 'session' ? runIndex.runKeyBySessionId.get(entry.item.node.session.id) : undefined
  );

  const limitZoneEntries = (entries: readonly SessionSidebarWorkEntry[], containerKey: string) => {
    const requested = Math.max(listBatchSize, args.visibleCountByContainer.get(containerKey) ?? listBatchSize);
    let slots = 0;
    let lastRunKey: string | undefined;
    let cut = entries.length;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const runKey = runKeyOfEntry(entry);
      if (runKey !== undefined && runKey === lastRunKey) continue;
      lastRunKey = runKey;
      if (slots === requested) {
        cut = index;
        break;
      }
      slots += 1;
    }
    return { shown: entries.slice(0, cut), hidden: entries.slice(cut), requested, shownCount: slots };
  };

  const appendWorkEntries = (
    allEntries: readonly SessionSidebarWorkEntry[],
    containerKey: string,
    zoneScopeKey: string | undefined,
    limited = false,
    preGathered = false,
    offlinePins?: ReadonlyMap<string, RemoteSessionRef>,
  ): void => {
    const gathered = preGathered ? allEntries : gatherRunMembers(allEntries, runKeyOfEntry);
    const { shown: entries, hidden, requested, shownCount } = limited && !search
      ? limitZoneEntries(gathered, containerKey)
      : { shown: gathered, hidden: EMPTY_WORK_ENTRIES, requested: 0, shownCount: 0 };
    let pending: SessionSidebarActivityItem[] = [];
    const flush = (): void => {
      if (pending.length === 0) return;
      appendActivityItems(pending, containerKey, zoneRenderContext, zoneScopeKey);
      pending = [];
    };
    for (const entry of entries) {
      if (entry.kind === 'session') {
        const offline = offlinePins?.get(entry.item.node.session.id);
        if (offline) {
          flush();
          appendRemoteSessions([offline], containerKey, 0, true);
        } else {
          pending.push(entry.item);
        }
        continue;
      }
      flush();
      if (entry.kind === 'draft') {
        const detailed = args.detailedZoneRows === true;
        push({ kind: 'draft', key: keyFor(`${containerKey}:draft:${entry.draft.id}`), estimateSize: detailed ? TIMELINE_SESSION_ESTIMATE : SESSION_ESTIMATE, draft: entry.draft, depth: 0, projectId: entry.projectId, mixed: true, detailed });
        continue;
      }
      appendGroup(worktreeForSection(entry.group, zoneScopeKey, runIndex.runKeyBySessionId, movedGroupKeys.has(entry.groupKey)), entry.groupKey, entry.projectId, false, undefined, {
        keyPrefix: `${containerKey}:`, depth: 0, mixed: true, zoneScopeKey,
      });
    }
    flush();
    if (!limited || search) return;
    const more = hidden.length > 0;
    const fewer = requested > listBatchSize && shownCount > listBatchSize;
    if (!more && !fewer) return;
    const hiddenNodes = hidden.flatMap((entry) => (
      entry.kind === 'session' ? [entry.item.node]
        : entry.kind === 'group' ? (worktreeForSection(entry.group, zoneScopeKey, runIndex.runKeyBySessionId, movedGroupKeys.has(entry.groupKey)).listedSessions ?? entry.group.sessions).filter((node) => !isMovedToZone(node.session.id))
          : []
    ));
    if (zoneScopeKey && hiddenNodes.length > 0) {
      const indexed = indexNodes(hiddenNodes);
      const selectionPoolOffset = selectionDescendantIds.length;
      selectionDescendantIds.push(...indexed.preorderIds);
      appendFoldedSelection(hiddenNodes, indexed, selectionPoolOffset, zoneScopeKey, false);
    }
    push({ kind: 'show-control', key: `${containerKey}:show`, estimateSize: STATUS_ESTIMATE, more, fewer, hiddenNodes, containerKey, currentCount: shownCount, requestedCount: requested, increment: listBatchSize, depth: 0, flat: false, detailed: args.detailedZoneRows === true });
  };

  let pageRowCount = 0;
  const appendPages = (block: Extract<SessionSidebarBlock, { kind: 'pages' }>): void => {
    if (block.pages.length === 0) return;
    const start = rows.length;
    const collapsed = appendActivityHeader('pages');
    if (!collapsed) {
      for (const page of block.pages) {
        push({ kind: 'page', key: `page:${page.id}`, estimateSize: SESSION_ESTIMATE, pageId: page.id, open: page.open });
      }
    }
    pageRowCount += rows.length - start;
  };

  const appendPinned = ({ machine: pinnedOn }: Extract<SessionSidebarBlock, { kind: 'pinned' }>): void => {
    const entries = pinnedOn?.entries ?? [...(args.pinnedItems ?? []).map((item) => ({ kind: 'session' as const, item })), ...(args.pinnedWorktrees ?? [])];
    const cachedPins = new Map(entries.flatMap((entry) => (entry.kind === 'session' ? [[entry.item.node.session.id, entry.item.node.session] as const] : [])));
    const remotePinned = remotePinnedOf(args.remoteSessions, ({ id, serverId }) => {
      if (headedMachineOf(args, serverId) !== pinnedOn?.nodeId) return true;
      const cached = cachedPins.get(id);
      if (!cached) return sessionById.has(id) || args.sessionOwnerById.has(id);
      const nodeId = nodeIdOfLocation(cached.directory);
      const machine = nodeId && args.machineNodes?.get(nodeId);
      return !machine || !serverId || machine.serverId !== serverId || machine.reach === 'online';
    });
    if (entries.length === 0 && remotePinned.length === 0) return;
    const activityKey = pinnedOn ? sidebarSectionActivityKey(pinnedOn.id) : 'pinned';
    if (appendActivityHeader(activityKey, pinnedOn && { label: pinnedOn.name, preview: false }, undefined, () => collectWorkEntryActivityNodes(entries))) return;
    const zoneKey = `activity:${activityKey}`;
    const offlinePins = new Map(remotePinned.filter(({ id }) => cachedPins.has(id)).map((ref) => [ref.id, ref]));
    appendWorkEntries(entries, zoneKey, zoneKey, true, false, offlinePins);
    appendRemoteSessions(remotePinned.filter(({ id }) => !offlinePins.has(id)), zoneKey, 0, true);
  };
  const appendWork = (): void => {
    const workEntries = args.workEntries ?? [];
    if (workEntries.length === 0) return;
    if (!appendActivityHeader('work', undefined, undefined, () => collectWorkEntryActivityNodes(workEntries))) appendWorkEntries(workEntries, 'activity:work', 'activity:work');
  };
  const appendCustom = (block: Extract<SessionSidebarBlock, { kind: 'custom' }>): void => {
    const entries = block.entries;
    if (entries.length === 0 && block.hideWhenEmpty && !block.preview) return;
    const activityKey = sidebarSectionActivityKey(block.id);
    if (appendActivityHeader(activityKey, { label: block.name, preview: block.preview }, undefined, () => collectWorkEntryActivityNodes(entries))) return;
    if (entries.length === 0) {
      push({ kind: 'empty', key: `activity:${activityKey}:empty`, estimateSize: STATUS_ESTIMATE, emptyKind: block.pending ? `section-${block.pending}` : 'section' });
      return;
    }
    appendWorkEntries(entries, `activity:${activityKey}`, `activity:${activityKey}`, true);
  };

  const appendWorkstreams = (block: Extract<SessionSidebarBlock, { kind: 'workstreams' }>): void => {
    const activeWorkstreams = block.workstreams.filter((workstream) => workstream.archivedAt === undefined);
    const archivedWorkstreams = block.workstreams.filter((workstream) => workstream.archivedAt !== undefined);
    const allNodes = (): readonly SessionNode[] => activeWorkstreams.flatMap((workstream) => collectWorkEntryActivityNodes(workstream.entries));
    if (appendActivityHeader('workstreams', undefined, undefined, allNodes)) return;
    if (activeWorkstreams.length === 0) {
      push({ kind: 'empty', key: 'activity:workstreams:empty', estimateSize: STATUS_ESTIMATE, emptyKind: 'workstreams', depth: 1 });
    }
    const appendWorkstream = (workstream: Extract<SessionSidebarBlock, { kind: 'workstreams' }>['workstreams'][number]): void => {
      const caption = `workstream:${workstream.id}` as const;
      const collapsed = args.collapsedActivities.has(caption);
      const nodes = collectWorkEntryActivityNodes(workstream.entries);
      push({
        kind: 'caption',
        key: keyFor(`caption:${caption}`),
        estimateSize: SECTION_HEADER_ESTIMATE,
        caption,
        collapsed,
        label: workstream.name,
        nested: true,
        collapsedNodes: collapsed ? nodes : undefined,
      });
      if (collapsed || workstream.entries.length === 0) return;
      const containerKey = `workstream:${workstream.id}`;
      appendWorkEntries(workstream.entries, containerKey, containerKey, true);
    };
    for (const workstream of activeWorkstreams) appendWorkstream(workstream);
    if (archivedWorkstreams.length === 0) return;
    const archivedCaption = 'workstreams-archived' as const;
    const archivedCollapsed = args.collapsedActivities.has(archivedCaption);
    push({
      kind: 'caption',
      key: keyFor(`caption:${archivedCaption}`),
      estimateSize: SECTION_HEADER_ESTIMATE,
      caption: archivedCaption,
      collapsed: archivedCollapsed,
      nested: true,
      collapsedNodes: archivedCollapsed
        ? archivedWorkstreams.flatMap((workstream) => collectWorkEntryActivityNodes(workstream.entries))
        : undefined,
    });
    if (archivedCollapsed) return;
    for (const workstream of archivedWorkstreams) appendWorkstream(workstream);
  };

  const selectedSection = args.singleProjectMode
    ? args.sections.find((section) => section.project.id === args.singleProjectId)
      ?? args.authoritativeSections.find((section) => section.project.id === args.singleProjectId)
    : undefined;
  const sections = args.singleProjectMode ? selectedSection ? [selectedSection] : [] : args.sections;

  const collectFiledWorktrees = (descriptors: ReturnType<typeof buildGroupRenderDescriptors>): Map<string, WorktreeInFolder> => {
    const worktreesByMemberId = new Map<string, WorktreeInFolder>();
    const rootGroup = descriptors.find((descriptor) => descriptor.group.isMain)?.group;
    const rootFolderMembers = new Set(rootGroup
      ? getSessionFolderScopes(rootGroup).flatMap(({ scopeKey }) => (args.foldersMap[scopeKey] ?? EMPTY_FOLDERS).flatMap((folder) => folder.sessionIds))
      : []);
    for (const descriptor of descriptors) {
      const memberId = isGroupWork(descriptor.group) ? worktreeFolderMemberId(descriptor.group.directory) : null;
      if (!memberId || !rootFolderMembers.has(memberId)) continue;
      if (movedGroupKeys.has(descriptor.groupKey)) movedFolderMembers.add(memberId);
      else worktreesByMemberId.set(memberId, { group: descriptor.group, groupKey: descriptor.groupKey });
    }
    return worktreesByMemberId;
  };

  const appendProjectSections = (
    projectSections: readonly ProjectSection[],
    caption: { key: 'projects' | `section:${string}`; label?: string; preview?: boolean; always: boolean },
  ): void => {
    const captionHidden = !caption.always && (!args.projectsCaption || args.singleProjectMode || args.showOnlyMainWorkspace || (rows.length === 0 && !args.projectsCaptionAtTop && projectSections.length > 0));
    if (caption.always && projectSections.length === 0) {
      push({ kind: 'caption', key: `caption:${caption.key}`, estimateSize: SECTION_HEADER_ESTIMATE, caption: caption.key, collapsed: false, label: caption.label, preview: caption.preview });
      push({ kind: 'empty', key: `caption:${caption.key}:empty`, estimateSize: STATUS_ESTIMATE, emptyKind: 'section' });
      return;
    }
    if (!captionHidden && sections.length > 0) {
      const collapseKey = caption.key === 'projects' ? PROJECTS_CAPTION_COLLAPSE_KEY : caption.key;
      const captionCollapsed = args.collapsedActivities.has(collapseKey);
      push({ kind: 'caption', key: `caption:${caption.key}`, estimateSize: SECTION_HEADER_ESTIMATE, caption: caption.key, collapsed: captionCollapsed, label: caption.label, preview: caption.preview, collapsedNodes: captionCollapsed ? projectSections.flatMap((section) => collectGroupActivityNodes(section.groups, { projectId: section.project.id, movedSessionIds, movedGroupKeys })) : undefined });
      if (captionCollapsed) return;
    }
    for (const section of projectSections) {
      const descriptors = buildGroupRenderDescriptors(section, { mainWorkspaceOnly: args.showOnlyMainWorkspace });
      const projectCollapsed = !args.singleProjectMode && !args.showOnlyMainWorkspace && args.collapsedProjects.has(section.project.id);
      if (!args.showOnlyMainWorkspace) {
        const rowIndex = rows.length;
        push({ kind: 'project-header', key: `project:${section.project.id}:header`, estimateSize: SECTION_HEADER_ESTIMATE, section, collapsed: projectCollapsed, collapsedNodes: projectCollapsed ? collectGroupActivityNodes(section.groups, { projectId: section.project.id, movedSessionIds, movedGroupKeys }) : undefined });
        stickyHeaders.push(Object.freeze({ rowIndex, kind: 'project', id: section.project.id }));
      }
      if (projectCollapsed) continue;
      const worktreesByMemberId = collectFiledWorktrees(descriptors);
      const filedGroupKeys = new Set([...worktreesByMemberId.values()].map((entry) => entry.groupKey));
      const hasRootGroup = descriptors.some((descriptor) => descriptor.group.isMain);
      const listedWorktrees = hasRootGroup ? descriptors
        .filter((descriptor) => isGroupWork(descriptor.group)
          && !movedGroupKeys.has(descriptor.groupKey) && !filedGroupKeys.has(descriptor.groupKey))
        .map((descriptor): WorktreeInFolder => ({ group: descriptor.group, groupKey: descriptor.groupKey })) : [];
      const listedGroupKeys = new Set(listedWorktrees.map((entry) => entry.groupKey));
      const worktreeLists = splitSessionWorktrees(listedWorktrees, args.sessionRows);
      for (const descriptor of descriptors) {
        if (movedGroupKeys.has(descriptor.groupKey) || filedGroupKeys.has(descriptor.groupKey) || listedGroupKeys.has(descriptor.groupKey)) continue;
        appendGroup(descriptor.group, descriptor.groupKey, descriptor.projectId, descriptor.hideGroupLabel, undefined, PROJECT_PLACEMENT,
          descriptor.group.isMain ? worktreesByMemberId : undefined, descriptor.group.isMain ? worktreeLists.grouped : undefined, descriptor.group.isMain ? worktreeLists.ungrouped : undefined);
      }
    }
  };

  const appendProjectGroup = (block: SessionSidebarProjectGroup): void => {
    if (args.singleProjectMode || args.showOnlyMainWorkspace) return;
    const byId = new Map(args.sections.map((section) => [section.project.id, section]));
    const projectSections = block.projectIds.flatMap((id) => byId.get(id) ?? []);
    if (projectSections.length === 0 && block.hideWhenEmpty && !block.preview) return;
    appendProjectSections(projectSections, { key: sidebarSectionActivityKey(block.id), label: block.name, preview: block.preview, always: true });
  };

  const appendProjects = (block: Extract<SessionSidebarBlock, { kind: 'projects' }>): void => {
    const excluded = block.excludedProjectIds;
    const timeEntries = args.singleProjectMode ? null : args.timeEntries ?? null;
    if (timeEntries) {
      const { foldered, entries } = projectTimelineSessionFolders(args.sections, args.foldersMap, args.sessionRows, excluded, timeEntries,
        (section) => collectFiledWorktrees(buildGroupRenderDescriptors(section, { mainWorkspaceOnly: false })));
      const headed = entries.length > 0 || foldered.length > 0;
      if (headed) {
        const collapsed = appendActivityHeader('timeline', undefined, undefined, () => [...collectWorkEntryActivityNodes(entries), ...foldered.flatMap(({ rootGroup }) => rootGroup.sessions.filter((node) => !isMovedToZone(node.session.id)))]);
        if (!collapsed) {
          for (const { section, rootGroup } of foldered) {
            const filedWorktrees = collectFiledWorktrees(buildGroupRenderDescriptors(section, { mainWorkspaceOnly: false }));
            appendGroup(rootGroup, `${section.project.id}:${rootGroup.id}`, section.project.id, true, undefined, {
              keyPrefix: 'activity:timeline:', depth: 0, mixed: args.sections.length > 1, foldersOnly: true,
            }, filedWorktrees);
          }
          for (const section of splitTimelineDays(gatherRunMembers(entries, runKeyOfEntry), args.timelineTodayStart ?? 0, runKeyOfEntry)) {
            if (section.headed) push({ kind: 'date-header', key: keyFor(`activity:timeline:date:${section.day?.dayKey ?? 'none'}`), estimateSize: DATE_HEADER_ESTIMATE, day: section.day, detailed: args.detailedZoneRows === true });
            appendWorkEntries(section.entries, 'activity:timeline', 'activity:timeline', false, true);
          }
        }
      }
      if (!(headed && args.collapsedActivities.has('timeline'))) {
        const listedProjects = new Set(timeEntries.map((entry) => entry.kind === 'session' ? entry.item.projectId : entry.projectId));
        const shown = new Set<string>();
        for (const section of args.sections) {
          if (excluded?.has(section.project.id)) continue;
          const mainGroup = section.groups.find((group) => group.isMain);
          if (!mainGroup) continue;
          const groupKey = `${section.project.id}:${mainGroup.id}`;
          const status = args.groupStatusByKey.get(groupKey);
          if (!status || status.state === 'ready') continue;
          for (const entry of statusRowsOf(status)) {
            if (entry.state === 'loading' && listedProjects.has(section.project.id)) continue;
            const identity = entry.state === 'loading' ? 'loading' : `${entry.state}:${entry.directory ?? ''}`;
            if (shown.has(identity)) continue;
            shown.add(identity);
            push({ kind: 'status', key: keyFor(statusRowKey(`activity:timeline:status:${groupKey}`, entry)), estimateSize: STATUS_ESTIMATE, status: entry, group: mainGroup, groupKey, flat: true });
          }
        }
      }
      return;
    }
    let projectSections = excluded && excluded.size > 0 && !args.singleProjectMode
      ? sections.filter((section) => !excluded.has(section.project.id))
      : [...sections];
    if (args.showOnlyMainWorkspace) {
      const active = projectSections.find((section) => section.project.id === args.activeProjectId) ?? projectSections[0];
      projectSections = active ? [active] : [];
    }
    appendProjectSections(projectSections, { key: 'projects', always: false });
  };

  const appendFlatSearch = (): void => {
    const results = args.contentSearchResults ?? [];
    const appendResult = (result: ConversationResult): void => {
      const key = `search-result:${result.sessionId}`;
      const scopeKey = args.searchLocationById?.get(result.sessionId)?.projectId ?? null;
      selectionEntries.push({ id: result.sessionId, rowKey: key, scopeKey, archived: result.archived });
      push({ kind: 'search-result', key, estimateSize: searchRowEstimate(Boolean(result.excerpt)), result, context: searchContext(result) });
    };
    const appendSection = (section: SearchResultSection, sectionResults: readonly ConversationResult[], initial: number): void => {
      const shown = args.revealedSearchSections?.has(section) ? sectionResults.length : Math.min(sectionResults.length, initial);
      for (let index = 0; index < shown; index += 1) appendResult(sectionResults[index]);
      if (shown < sectionResults.length) push({ kind: 'search-show-more', key: `search:${section}:more`, estimateSize: STATUS_ESTIMATE, section, hidden: sectionResults.length - shown });
      else if (args.searchSectionsWithMore?.has(section)) push({ kind: 'search-more', key: `search:${section}:page`, estimateSize: 36, section });
    };
    appendSection('active', results.filter((result) => !result.archived), ACTIVE_SEARCH_INITIAL);
    const archived = results.filter((result) => result.archived);
    if (archived.length === 0 && !args.searchSectionsWithMore?.has('archived')) return;
    stickyHeaders.push(Object.freeze({ rowIndex: rows.length, kind: 'search', id: 'archived' }));
    push({ kind: 'search-archived-caption', key: 'search:archived', estimateSize: SECTION_HEADER_ESTIMATE });
    appendSection('archived', archived, archived.length);
  };

  let computerCollapsed = false;
  if (search) appendFlatSearch();
  else for (const [blockIndex, block] of (args.blocks ?? DEFAULT_BLOCKS).entries()) {
    if (block.kind === 'computer') {
      const heading = computerHeadingRow(block, args, blockIndex);
      push({ ...heading, estimateSize: SECTION_HEADER_ESTIMATE });
      computerCollapsed = heading.collapsed;
      underMachine = block.nodeId !== null;
    } else if (!computerCollapsed) switch (block.kind) {
      case 'pages': appendPages(block); break;
      case 'chats': appendChats(block); break;
      case 'pinned': appendPinned(block); break;
      case 'work': appendWork(); break;
      case 'custom': appendCustom(block); break;
      case 'workstreams': appendWorkstreams(block); break;
      case 'project-group': appendProjectGroup(block); break;
      case 'projects': appendProjects(block); break;
    }
  }

  if ((!search || !args.searchIncomplete) && rows.length === pageRowCount) {
    push({ kind: 'empty', key: search ? 'sidebar:search-empty' : 'sidebar:empty', estimateSize: 72, emptyKind: search ? 'search' : 'sidebar' });
  }
  const guides = computeSessionTreeGuides(rows.map(sessionTreeLevelOf));
  guides.forEach((treeGuides, index) => {
    const row = rows[index];
    if (treeGuides && row) rows[index] = Object.freeze({ ...row, treeGuides });
  });
  const rowIndexByKey = new Map<string, number>();
  rows.forEach((row, index) => rowIndexByKey.set(row.key, index));
  return Object.freeze({
    rows: Object.freeze(rows),
    selectionEntries: Object.freeze(selectionEntries),
    selectionDescendantIds: Object.freeze(selectionDescendantIds),
    rowIndexByKey,
    stickyHeaders: Object.freeze(stickyHeaders),
    folderDropTargets: Object.freeze(folderDropTargets),
    folderAuthorityByOwner: args.folderAuthorityByOwner,
    folderOwnerKeyBySessionId,
    sessionById,
    selectionWorks: Object.freeze([...selectionWorks.values()]),
    search,
    searchMatchCount: search ? args.contentSearchResults?.length ?? 0 : 0,
  });
};
