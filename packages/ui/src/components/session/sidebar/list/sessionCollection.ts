import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useLiveSessionsExcluding } from '@/sync/sync-context';
import { useWithoutPendingRemovals } from '@/sync/session-optimistic-edits';
import {
  compareSessionsByLifecycleOrder,
  EMPTY_SESSION_ORDER_RANKS,
  orderSessionsByLifecycleScopes,
  useSessionOrderingStore,
} from '@/sync/session-ordering';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { useClearHiddenMachineSelections } from '@/hooks/useMachines';
import { isSidebarMachineDirectoryShown, NO_HIDDEN_MACHINE_IDS } from './sidebarMachineVisibility';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getChatOnlyChildIds, subscribeChatOnlyChildren } from '@/sync/session-children-demand';
import { getChildLinkVersion, getIndexedParentId, isChildPlacementPending, subscribeChildLinks } from '@/sync/session-children-window';
import { isWindowedChildSession } from '@/lib/windowedChildSession';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { normalizePath } from '../utils';
import { getChatsRootsVersion, isChatDirectoryPath, subscribeChatsRoot } from '@/lib/chatDirectories';
import { isVSCodeWithoutWorkspace } from '@/lib/vscodeBootstrap';
import { upstreamKeyOf } from '@/lib/locations/location';
import { useCheckedFolders, useFolderPresenceStore } from '@/lib/locations/folderPresence';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { useGoneFolderArchivedIds, useGoneFolderProbe, useSameFolderList } from './goneFolderArchive';
import { isBtwSession } from '@/lib/sessionBtwMetadata';
import { isSessionlessWorkflowAgent } from '@/lib/sessionWorkflowMetadata';
import { isSubagentSession, resolveSessionNestingParentId } from '@/lib/sessionWorkLineage';
import type { GlobalSessionStructure } from '@/stores/globalSessionStructure';
import { countSyncPerformance } from '@/sync/performance-diagnostics';
import type { ProjectSortOrder } from '@/stores/useSessionDisplayStore';
import { useAfterChatPaint } from '@/hooks/useAfterChatPaint';
import { haveSameSidebarHierarchy, haveSameSidebarStructure, withoutHierarchyChildren } from './sidebarStructureKey';
import { useSidebarReadsActivityTime } from './useSidebarReadsActivityTime';
import type { SessionNode } from '../types';
import type { WorktreeMetadata } from '@/types/worktree';
import type { ReadOnlySessionAssociation } from '@/lib/worktrees/readOnlySessionAssociation';

type ProjectSidebarActiveSessionsArgs = {
  globalActiveSessions: Session[];
  liveSessions: Session[];
  knownDirectories: Set<string>;
  isVSCode: boolean;
  nestedSessionOwners?: ReadonlyMap<string, ReadOnlySessionAssociation>;
};

type SidebarSessionPartitions = {
  projectSessions: Session[];
  chatSessions: Session[];
};

const nestingParentResolver = (sessionById: ReadonlyMap<string, Session>) => (
  (session: Session): string | null => resolveSessionNestingParentId(session, (id) => sessionById.get(id))
);

export const partitionSidebarSessions = (
  sessions: readonly Session[],
  isVSCode: boolean,
): SidebarSessionPartitions => {
  const projectSessions: Session[] = [];
  const chatSessions: Session[] = [];
  const excludeChats = isVSCode && !isVSCodeWithoutWorkspace();
  for (const session of sessions) {
    if (isBtwSession(session) || isSessionlessWorkflowAgent(session)) continue;
    if (isChatDirectoryPath(session.directory)) {
      if (excludeChats) continue;
      chatSessions.push(session);
      continue;
    }
    projectSessions.push(session);
  }
  return { projectSessions, chatSessions };
};


const knownActiveSessionDirectory = (
  knownDirectories: ReadonlySet<string>,
  isVSCode: boolean,
): ((session: Session) => boolean) => {
  const rootPrefixes = isVSCode ? [] : [...knownDirectories].map((root) => (root.endsWith('/') ? root : `${root}/`));
  const verdicts = new Map<string, boolean>();
  return (session) => {
    const raw = resolveGlobalSessionDirectory(session);
    if (!raw) return false;
    const cached = verdicts.get(raw);
    if (cached !== undefined) return cached;
    const normalized = normalizePath(raw);
    const directory = isVSCode ? normalized?.toLowerCase() : normalized;
    const known = !directory ? false
      : !isVSCode && upstreamKeyOf(directory) !== 'host' ? true
        : knownDirectories.size === 0 ? false
          : knownDirectories.has(directory) || rootPrefixes.some((prefix) => directory.startsWith(prefix));
    verdicts.set(raw, known);
    return known;
  };
};

const hasExactActiveAssociation = (
  session: Session,
  nestedSessionOwners: ReadonlyMap<string, ReadOnlySessionAssociation> | undefined,
): boolean => {
  if (session.time?.archived || session.parentID) return false;
  const association = nestedSessionOwners?.get(session.id);
  return Boolean(association && normalizePath(resolveGlobalSessionDirectory(session)) === normalizePath(association.directory));
};

const keepKnownSessionsWithDescendants = (
  sessions: readonly Session[],
  isKnown: (session: Session) => boolean,
  anchors: readonly Session[],
): Session[] => {
  const sessionById = new Map([...anchors, ...sessions].map((session) => [session.id, session]));
  const nestingParentOf = nestingParentResolver(sessionById);
  const kept = new Map<string, boolean>(anchors.map((anchor) => [anchor.id, true]));
  const keeps = (session: Session): boolean => {
    const cached = kept.get(session.id);
    if (cached !== undefined) return cached;
    kept.set(session.id, false);
    const parent = isKnown(session) ? null : sessionById.get(nestingParentOf(session) ?? '');
    const result = parent === null || Boolean(parent && keeps(parent));
    kept.set(session.id, result);
    return result;
  };
  return sessions.filter(keeps);
};

export const projectSidebarActiveSessions = ({
  globalActiveSessions,
  liveSessions,
  knownDirectories,
  isVSCode,
  nestedSessionOwners,
}: ProjectSidebarActiveSessionsArgs): Session[] => {
  const sessions = [...globalActiveSessions];
  const knownIds = new Set(globalActiveSessions.map((session) => session.id));
  const isKnownDirectory = knownActiveSessionDirectory(new Set([...knownDirectories].map((directory) => isVSCode ? directory.toLowerCase() : directory)), isVSCode);

  for (const session of liveSessions) {
    if (knownIds.has(session.id)) continue;
    sessions.push(session);
  }

  const partition = partitionSidebarSessions(sessions, isVSCode);
  return keepKnownSessionsWithDescendants(
    partition.projectSessions,
    (session) => isKnownDirectory(session)
      || (!isVSCode && hasExactActiveAssociation(session, nestedSessionOwners)),
    partition.chatSessions,
  );
};

export const projectSidebarCollection = (args: ProjectSidebarActiveSessionsArgs): Session[] => {
  return projectSidebarActiveSessions(args);
};

const mergeSidebarSessionSources = (
  globalActiveSessions: readonly Session[],
  liveSessions: readonly Session[],
): Session[] => {
  const sessions = [...globalActiveSessions];
  const knownIds = new Set(globalActiveSessions.map((session) => session.id));
  for (const session of liveSessions) {
    if (knownIds.has(session.id)) continue;
    knownIds.add(session.id);
    sessions.push(session);
  }
  return sessions;
};

export const getDescendantIds = (
  childrenMap: ReadonlyMap<string, readonly Session[]>,
  sessionId: string,
): string[] => {
  const descendants: string[] = [];
  const visited = new Set<string>([sessionId]);
  const visit = (parentId: string): void => {
    for (const child of childrenMap.get(parentId) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      descendants.push(child.id);
      visit(child.id);
    }
  };
  visit(sessionId);
  return descendants;
};

export const listedAsRoot = (
  session: Session,
  nestedSessionIds: ReadonlySet<string>,
  showSubagentSessions: boolean,
): boolean => !nestedSessionIds.has(session.id) && (showSubagentSessions || !isSubagentSession(session));

export const buildActiveSessionNode = (
  childrenMap: ReadonlyMap<string, readonly Session[]>,
  session: Session,
  getWorktree?: (session: Session) => WorktreeMetadata | null,
): SessionNode => {
  const visited = new Set<string>([session.id]);
  const build = (current: Session): SessionNode => ({
    session: current,
    children: (childrenMap.get(current.id) ?? []).flatMap((child) => {
      if (child.time?.archived || visited.has(child.id)) return [];
      visited.add(child.id);
      return [build(child)];
    }),
    worktree: getWorktree ? getWorktree(current) : null,
  });
  return build(session);
};

type SidebarSessionProjectionArgs = ProjectSidebarActiveSessionsArgs & {
  pinnedSessionIds: Set<string>;
  sessionOrderRanks: ReadonlyMap<string, number>;
};

type SidebarSessionStructureArgs = Omit<ProjectSidebarActiveSessionsArgs, 'globalActiveSessions'> & {
  globalActiveSessions?: readonly Session[];
  globalStructure?: GlobalSessionStructure;
};

const buildSidebarSessionStructure = ({
  globalActiveSessions,
  liveSessions,
  knownDirectories,
  isVSCode,
  nestedSessionOwners,
  globalStructure,
}: SidebarSessionStructureArgs) => {
  countSyncPerformance('sidebarStructureBuilds');
  const indexedGlobalSessions = globalActiveSessions ?? [];
  const visibleSessions = mergeSidebarSessionSources(indexedGlobalSessions, liveSessions);
  const partition = partitionSidebarSessions(visibleSessions, isVSCode);
  const isKnownDirectory = knownActiveSessionDirectory(new Set([...knownDirectories].map((directory) => isVSCode ? directory.toLowerCase() : directory)), isVSCode);
  const projectSessions = keepKnownSessionsWithDescendants(
    partition.projectSessions,
    (session) => isKnownDirectory(session)
      || (!isVSCode && hasExactActiveAssociation(session, nestedSessionOwners)),
    partition.chatSessions,
  );
  const sessions = [...projectSessions, ...partition.chatSessions];
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  return {
    chatSessionIds: new Set(partition.chatSessions.map((session) => session.id)),
    projectSessions,
    sessionById,
    sessions,
    hierarchy: globalStructure ? {
      rootIds: globalStructure.activeRootIds,
      childrenByParentId: globalStructure.activeChildrenByParentId,
    } : undefined,
  };
};

export const withArchivedChildren = (
  activeChildren: ReadonlyMap<string, Session[]>,
  archivedSessions: readonly Session[],
): Map<string, Session[]> => {
  const children = new Map(activeChildren);
  const extended = new Set<string>();
  for (const session of archivedSessions) {
    const parentID = session.parentID;
    if (!parentID) continue;
    if (!extended.has(parentID)) {
      extended.add(parentID);
      children.set(parentID, [...(activeChildren.get(parentID) ?? [])]);
    }
    children.get(parentID)?.push(session);
  }
  return children;
};

const EMPTY_PINNED_SESSION_IDS = new Set<string>();

const orderStructureSessions = (
  structure: ReturnType<typeof buildSidebarSessionStructure>,
  pinnedSessionIds: Set<string>,
  sessionOrderRanks: ReadonlyMap<string, number>,
): Session[] => orderSessionsByLifecycleScopes(structure.sessions, pinnedSessionIds, sessionOrderRanks, structure.hierarchy);

const orderSidebarSessionStructure = (
  structure: ReturnType<typeof buildSidebarSessionStructure>,
  pinnedSessionIds: Set<string>,
  sessionOrderRanks: ReadonlyMap<string, number>,
) => {
  const orderedSessions = orderStructureSessions(structure, pinnedSessionIds, sessionOrderRanks);
  const childrenMap = new Map<string, Session[]>();
  const nestingParentOf = nestingParentResolver(structure.sessionById);
  for (const session of orderedSessions) {
    const parentID = nestingParentOf(session);
    if (!parentID) continue;
    const siblings = childrenMap.get(parentID) ?? [];
    siblings.push(session);
    childrenMap.set(parentID, siblings);
  }
  for (const siblings of childrenMap.values()) {
    const firstParentID = siblings[0]?.parentID;
    if (siblings.every((session) => session.parentID === firstParentID)) continue;
    siblings.sort((left, right) => compareSessionsByLifecycleOrder(left, right, pinnedSessionIds, sessionOrderRanks, true));
  }
  return {
    chatSessions: orderedSessions.filter((session) => structure.chatSessionIds.has(session.id)),
    childrenMap,
    orderedSessions,
  };
};

export const buildSidebarSessionProjection = ({
  globalActiveSessions,
  liveSessions,
  knownDirectories,
  isVSCode,
  pinnedSessionIds,
  sessionOrderRanks,
  nestedSessionOwners,
}: SidebarSessionProjectionArgs) => {
  const structure = buildSidebarSessionStructure({
    globalActiveSessions,
    liveSessions,
    knownDirectories,
    isVSCode,
    nestedSessionOwners,
  });
  const ordering = orderSidebarSessionStructure(structure, pinnedSessionIds, sessionOrderRanks);
  const projectSessionIds = new Set(structure.projectSessions.map((session) => session.id));
  return {
    ...ordering,
    projectSessions: ordering.orderedSessions.filter((session) => projectSessionIds.has(session.id)),
    sessionById: structure.sessionById,
  };
};

type UseSessionProjectCollectionArgs = {
  machineFiltersByActivity?: boolean;
  knownDirectories: Set<string>;
  isVSCode: boolean;
  showOtherMachines: boolean;
  hiddenMachineIds?: ReadonlySet<string>;
  isVisible: boolean;
  searchActive: boolean;
  projectSortOrder: ProjectSortOrder;
};

const useStructurallyStableSessions = (sessions: Session[], readsActivityTime: boolean): Session[] => {
  const previousRef = React.useRef<{ sessions: Session[]; readsActivityTime: boolean } | null>(null);
  return React.useMemo(() => {
    const previous = previousRef.current;
    if (previous && previous.readsActivityTime === readsActivityTime && haveSameSidebarStructure(previous.sessions, sessions, readsActivityTime)) {
      countSyncPerformance('sidebarStructureReuses');
      return previous.sessions;
    }
    previousRef.current = { sessions, readsActivityTime };
    return sessions;
  }, [readsActivityTime, sessions]);
};

const haveSameChildren = (previous: ReadonlyMap<string, readonly Session[]>, next: ReadonlyMap<string, readonly Session[]>): boolean => {
  if (previous.size !== next.size) return false;
  for (const [parentId, children] of next) {
    const before = previous.get(parentId);
    if (!before || before.length !== children.length || children.some((child, index) => child !== before[index])) return false;
  }
  return true;
};

const useStableChildren = (childrenMap: Map<string, Session[]>): Map<string, Session[]> => {
  const previousRef = React.useRef(childrenMap);
  return React.useMemo(() => {
    if (!haveSameChildren(previousRef.current, childrenMap)) previousRef.current = childrenMap;
    return previousRef.current;
  }, [childrenMap]);
};

const useStableIds = (ids: ReadonlySet<string>): ReadonlySet<string> => {
  const previousRef = React.useRef(ids);
  return React.useMemo(() => {
    const previous = previousRef.current;
    if (previous.size !== ids.size || [...ids].some((id) => !previous.has(id))) previousRef.current = ids;
    return previousRef.current;
  }, [ids]);
};

const useStableSessionList = (sessions: Session[]): Session[] => {
  const previousRef = React.useRef(sessions);
  return React.useMemo(() => {
    const previous = previousRef.current;
    if (previous.length === sessions.length && previous.every((session, index) => session === sessions[index])) return previous;
    previousRef.current = sessions;
    return sessions;
  }, [sessions]);
};

const useWithoutChatOnlyChildren = (sessions: Session[], chatOnly: ReadonlySet<string>): Session[] => React.useMemo(() => {
  const shown = chatOnly.size === 0 ? sessions : sessions.filter((session) => !chatOnly.has(session.id));
  return shown.length === sessions.length ? sessions : shown;
}, [chatOnly, sessions]);

const useHierarchyWithoutChatOnlyChildren = (structure: GlobalSessionStructure, chatOnly: ReadonlySet<string>): GlobalSessionStructure => React.useMemo(
  () => withoutHierarchyChildren(structure, chatOnly),
  [chatOnly, structure],
);

const useStableHierarchy = (structure: GlobalSessionStructure): GlobalSessionStructure => {
  const previousRef = React.useRef<GlobalSessionStructure | null>(null);
  return React.useMemo(() => {
    const previous = previousRef.current;
    if (previous && haveSameSidebarHierarchy(previous, structure)) return previous;
    previousRef.current = structure;
    return structure;
  }, [structure]);
};

const underAny = (directory: string, roots: readonly string[]): boolean => roots.some((root) => directory === root || directory.startsWith(`${root}/`));

const useKnownOrGoneDirectories = (knownDirectories: Set<string>, active: readonly Session[], archived: readonly Session[], isVSCode: boolean): Set<string> => {
  const reportedCheckouts = useNodesStore((state) => state.reportedCheckouts);
  const machineRoots = React.useMemo(() => [...reportedCheckouts.values()].flat().flatMap((path) => normalizePath(path) ?? []), [reportedCheckouts]);
  const candidates = useSameFolderList(React.useMemo(() => {
    if (isVSCode || knownDirectories.size === 0) return [];
    const isKnownDirectory = knownActiveSessionDirectory(knownDirectories, false);
    const unknown = new Set<string>();
    const checked = new Set<string>();
    const seen = new Set<string>();
    for (const session of [...active, ...archived]) {
      if (session.parentID && !session.time?.archived) continue;
      if (session.directory) {
        if (seen.has(session.directory)) continue;
        seen.add(session.directory);
      }
      if (isChatDirectoryPath(session.directory)) continue;
      const directory = normalizePath(resolveGlobalSessionDirectory(session));
      if (!directory || checked.has(directory)) continue;
      checked.add(directory);
      const upstream = upstreamKeyOf(directory);
      if (upstream === 'host' ? !isKnownDirectory(session) : upstream.startsWith('node:') && !underAny(directory, machineRoots)) unknown.add(directory);
    }
    return [...unknown].sort();
  }, [active, archived, isVSCode, knownDirectories, machineRoots]));
  useCheckedFolders(candidates, active);
  const gone = useFolderPresenceStore((state) => state.missing);
  return React.useMemo(() => {
    const goneCandidates = candidates.filter((directory) => gone.has(directory));
    return goneCandidates.length === 0 ? knownDirectories : new Set([...knownDirectories, ...goneCandidates]);
  }, [candidates, gone, knownDirectories]);
};

const useVisibleSessions = (sessions: Session[], showOtherMachines: boolean, hiddenMachineIds: ReadonlySet<string>) => {
  const available = useWithoutPendingRemovals(sessions);
  return React.useMemo(() => available.filter((session) => isSidebarMachineDirectoryShown(resolveGlobalSessionDirectory(session), showOtherMachines, hiddenMachineIds)), [available, showOtherMachines, hiddenMachineIds]);
};

export const useSessionProjectCollection = ({
  knownDirectories: registeredDirectories,
  isVSCode,
  showOtherMachines,
  hiddenMachineIds = NO_HIDDEN_MACHINE_IDS,
  isVisible,
  searchActive,
  projectSortOrder,
  machineFiltersByActivity = false,
}: UseSessionProjectCollectionArgs) => {
  const nestedSessionOwners = useSessionUIStore((state) => state.nestedSessionOwners);
  const chatsRootsVersion = React.useSyncExternalStore(subscribeChatsRoot, getChatsRootsVersion, getChatsRootsVersion);
  const readsActivityTime = useSidebarReadsActivityTime(searchActive, projectSortOrder);
  const chatOnlyChildIds = React.useSyncExternalStore(subscribeChatOnlyChildren, getChatOnlyChildIds, getChatOnlyChildIds);
  const stored = useAfterChatPaint({
    activeSessions: useGlobalSessionsStore((state) => state.activeSessions),
    structure: useGlobalSessionsStore((state) => state.structure),
    archivedSessions: useGlobalSessionsStore((state) => state.archivedSessions),
    ranks: useSessionOrderingStore((state) => (isVisible ? state.rankById : EMPTY_SESSION_ORDER_RANKS)),
  });
  const { activeSessions: heldActiveSessions, archivedSessions: heldArchivedSessions } = stored;
  const storedActiveSessions = useStructurallyStableSessions(useWithoutChatOnlyChildren(heldActiveSessions, chatOnlyChildIds), readsActivityTime || machineFiltersByActivity);
  const globalActiveSessions = useVisibleSessions(storedActiveSessions, showOtherMachines, hiddenMachineIds);
  const globalStructure = useStableHierarchy(useHierarchyWithoutChatOnlyChildren(stored.structure, chatOnlyChildIds));
  const storedArchivedSessions = useStableSessionList(useWithoutChatOnlyChildren(heldArchivedSessions, chatOnlyChildIds));
  const rawArchivedSessions = useVisibleSessions(storedArchivedSessions, showOtherMachines, hiddenMachineIds);
  const knownDirectories = useKnownOrGoneDirectories(registeredDirectories, globalActiveSessions, rawArchivedSessions, isVSCode);
  const goneArchivedIds = useGoneFolderArchivedIds(globalActiveSessions, useGoneFolderProbe(globalActiveSessions));
  const goneDirectories = useFolderPresenceStore((state) => state.missing);
  const archivedSessions = React.useMemo(() => {
    const isKnownDirectory = knownActiveSessionDirectory(new Set([...knownDirectories].map((directory) => isVSCode ? directory.toLowerCase() : directory)), isVSCode);
    return rawArchivedSessions.filter((session) => (
      isChatDirectoryPath(session.directory) ? !isVSCode : isKnownDirectory(session)
    ));
  }, [chatsRootsVersion, isVSCode, knownDirectories, rawArchivedSessions]);
  const hasAuthoritativeGlobalSessions = useGlobalSessionsStore((state) => state.status === 'ready');
  const pinnedSessionIds = useSessionPinnedStore((state) => state.ids);
  const sessionOrderRanks = stored.ranks;
  const globalSessionIds = React.useMemo(
    () => new Set([...heldActiveSessions, ...heldArchivedSessions].map((session) => session.id)),
    [heldActiveSessions, heldArchivedSessions],
  );
  const storedLiveGapSessions = useLiveSessionsExcluding(globalSessionIds);
  const liveGapSessions = useVisibleSessions(storedLiveGapSessions, showOtherMachines, hiddenMachineIds);
  const structure = React.useMemo(() => buildSidebarSessionStructure({
    globalActiveSessions,
    globalStructure,
    liveSessions: liveGapSessions,
    knownDirectories,
    isVSCode,
    nestedSessionOwners,
  }), [chatsRootsVersion, globalActiveSessions, globalStructure, isVSCode, knownDirectories, liveGapSessions, nestedSessionOwners]);
  const ordering = React.useMemo(
    () => orderSidebarSessionStructure(structure, pinnedSessionIds, sessionOrderRanks),
    [pinnedSessionIds, sessionOrderRanks, structure],
  );
  const { chatSessions, orderedSessions } = ordering;
  const activeChildrenMap = useStableChildren(ordering.childrenMap);
  const getTimeOrderedSessions = React.useMemo(() => {
    let cached: Session[] | null = null;
    return (): readonly Session[] => {
      if (pinnedSessionIds.size === 0) return orderedSessions;
      cached ??= orderStructureSessions(structure, EMPTY_PINNED_SESSION_IDS, sessionOrderRanks);
      return cached;
    };
  }, [orderedSessions, pinnedSessionIds, sessionOrderRanks, structure]);
  const sessionById = React.useMemo(() => new Map(
    [...structure.sessions, ...archivedSessions].map((session) => [session.id, session]),
  ), [archivedSessions, structure.sessions]);
  const hidingMachines = !isVSCode && (!showOtherMachines || hiddenMachineIds.size > 0);
  useClearHiddenMachineSelections(hidingMachines, sessionById);
  const childrenMap = React.useMemo(
    () => withArchivedChildren(activeChildrenMap, archivedSessions),
    [activeChildrenMap, archivedSessions],
  );
  const childLinkVersion = React.useSyncExternalStore(subscribeChildLinks, getChildLinkVersion, getChildLinkVersion);
  const nestedSessionIds = useStableIds(React.useMemo(() => {
    const placementPending = isChildPlacementPending();
    const nested = new Set<string>();
    for (const [parentId, children] of childrenMap) {
      const parentKnown = sessionById.has(parentId) || getIndexedParentId(parentId) !== null;
      for (const child of children) {
        if (parentKnown || (placementPending && isWindowedChildSession(child))) nested.add(child.id);
      }
    }
    return nested;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- childLinkVersion invalidates the window and index lookups
  }, [childLinkVersion, childrenMap, sessionById]));
  const projectSessionIds = React.useMemo(
    () => new Set(structure.projectSessions.map((session) => session.id)),
    [structure.projectSessions],
  );
  const sessions = React.useMemo(
    () => orderedSessions.filter((session) => projectSessionIds.has(session.id)),
    [orderedSessions, projectSessionIds],
  );
  const rootSessions = React.useMemo(
    () => sessions.filter((session) => !nestedSessionIds.has(session.id)),
    [nestedSessionIds, sessions],
  );
  const getDescendantIdsForAction = React.useCallback(
    (sessionId: string, options: { includeArchived: boolean }) => getDescendantIds(childrenMap, sessionId)
      .filter((id) => options.includeArchived || !sessionById.get(id)?.time?.archived),
    [childrenMap, sessionById],
  );

  return useAfterChatPaint({
    archivedSessions,
    childrenMap,
    chatSessions,
    getDescendantIds: getDescendantIdsForAction,
    hasAuthoritativeGlobalSessions,
    nestedSessionIds,
    orderedSessions,
    getTimeOrderedSessions,
    pinnedSessionIds,
    sessionOrderRanks,
    sessions,
    unorderedSessions: structure.projectSessions,
    rootSessions,
    sessionById,
    nestedSessionOwners,
    knownDirectories,
    goneArchivedIds,
    goneDirectories,
  }, 1);
};
