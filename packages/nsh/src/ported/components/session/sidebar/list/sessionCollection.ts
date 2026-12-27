import { useCallback, useMemo } from "react";

import type { Session } from "@/lib/opencode/model";
import type { ProjectSortOrder } from "@/stores/useSessionDisplayStore";
import type { ReadOnlySessionAssociation } from "@/lib/worktrees/readOnlySessionAssociation";
import type { SessionNode } from "@/components/session/sidebar/types";
import { isBtwSession } from "@/lib/sessionBtwMetadata";
import { useClearHiddenMachineSelections } from "@/hooks/useMachines";
import { nodeIdOfLocation, upstreamKeyOf } from "@/lib/locations/directoryKey";
import { normalizePath } from "@/lib/pathNormalization";
import { resolveGlobalSessionDirectory } from "@/stores/globalSessionStructure";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { withoutPendingRemovals } from "@/sync/session-optimistic-edits";
import { orderSessionsByLifecycleScopes, useSessionOrderingStore } from "@/sync/session-ordering";
import {
  isNativeChatDirectory,
  isNativeSubagentSession,
  nativeNestingParentId,
  useNativeSidebarLists,
} from "../nativeSidebarLists";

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

export const partitionSidebarSessions = (
  sessions: readonly Session[],
  isVSCode: boolean,
): SidebarSessionPartitions => {
  const projectSessions: Session[] = [];
  const chatSessions: Session[] = [];
  for (const session of sessions) {
    if (isBtwSession(session)) continue;
    if (isNativeChatDirectory(session.directory)) {
      if (isVSCode) continue;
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
  const rootPrefixes = isVSCode ? [] : [...knownDirectories].map((root) => (root.endsWith("/") ? root : `${root}/`));
  const verdicts = new Map<string, boolean>();
  return (session) => {
    const raw = resolveGlobalSessionDirectory(session);
    if (!raw) return false;
    const cached = verdicts.get(raw);
    if (cached !== undefined) return cached;
    const normalized = normalizePath(raw);
    const directory = isVSCode ? normalized?.toLowerCase() : normalized;
    const known = !directory ? false
      : !isVSCode && upstreamKeyOf(directory) !== "host" ? true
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
  const kept = new Map<string, boolean>(anchors.map((anchor) => [anchor.id, true]));
  const keeps = (session: Session): boolean => {
    const cached = kept.get(session.id);
    if (cached !== undefined) return cached;
    kept.set(session.id, false);
    const parent = isKnown(session) ? null : sessionById.get(nativeNestingParentId(session) ?? "");
    const result = parent === null || Boolean(parent && keeps(parent));
    kept.set(session.id, result);
    return result;
  };
  return sessions.filter(keeps);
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

const knownDirectoryKeysOf = (knownDirectories: Set<string>, isVSCode: boolean): Set<string> => (
  new Set([...knownDirectories].map((directory) => (isVSCode ? directory.toLowerCase() : directory)))
);

const keepKnownProjectSessions = (
  partition: SidebarSessionPartitions,
  knownDirectories: Set<string>,
  isVSCode: boolean,
  nestedSessionOwners: ReadonlyMap<string, ReadOnlySessionAssociation> | undefined,
): Session[] => {
  const isKnownDirectory = knownActiveSessionDirectory(knownDirectoryKeysOf(knownDirectories, isVSCode), isVSCode);
  return keepKnownSessionsWithDescendants(
    partition.projectSessions,
    (session) => isKnownDirectory(session)
      || (!isVSCode && hasExactActiveAssociation(session, nestedSessionOwners)),
    partition.chatSessions,
  );
};

export const projectSidebarActiveSessions = ({
  globalActiveSessions,
  liveSessions,
  knownDirectories,
  isVSCode,
  nestedSessionOwners,
}: ProjectSidebarActiveSessionsArgs): Session[] => {
  const partition = partitionSidebarSessions(mergeSidebarSessionSources(globalActiveSessions, liveSessions), isVSCode);
  return keepKnownProjectSessions(partition, knownDirectories, isVSCode, nestedSessionOwners);
};

export const projectSidebarCollection = (args: ProjectSidebarActiveSessionsArgs): Session[] => projectSidebarActiveSessions(args);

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
): boolean => !nestedSessionIds.has(session.id) && (showSubagentSessions || !isNativeSubagentSession(session));

export const buildActiveSessionNode = (
  childrenMap: ReadonlyMap<string, readonly Session[]>,
  session: Session,
): SessionNode => {
  const visited = new Set<string>([session.id]);
  const build = (current: Session): SessionNode => ({
    session: current,
    children: (childrenMap.get(current.id) ?? []).flatMap((child) => {
      if (child.time?.archived || visited.has(child.id)) return [];
      visited.add(child.id);
      return [build(child)];
    }),
    worktree: null,
  });
  return build(session);
};

type SidebarSessionProjectionArgs = ProjectSidebarActiveSessionsArgs & {
  pinnedSessionIds: Set<string>;
  sessionOrderRanks: ReadonlyMap<string, number>;
};

type SidebarSessionStructure = {
  chatSessionIds: Set<string>;
  projectSessions: Session[];
  sessionById: Map<string, Session>;
  sessions: Session[];
};

const buildSidebarSessionStructure = ({
  globalActiveSessions,
  liveSessions,
  knownDirectories,
  isVSCode,
  nestedSessionOwners,
}: ProjectSidebarActiveSessionsArgs): SidebarSessionStructure => {
  const partition = partitionSidebarSessions(mergeSidebarSessionSources(globalActiveSessions, liveSessions), isVSCode);
  const projectSessions = keepKnownProjectSessions(partition, knownDirectories, isVSCode, nestedSessionOwners);
  const sessions = [...projectSessions, ...partition.chatSessions];
  return {
    chatSessionIds: new Set(partition.chatSessions.map((session) => session.id)),
    projectSessions,
    sessionById: new Map(sessions.map((session) => [session.id, session])),
    sessions,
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

const orderSidebarSessionStructure = (
  structure: SidebarSessionStructure,
  sessionOrderRanks: ReadonlyMap<string, number>,
  pinnedSessionIds: Set<string> = NO_PINNED_IDS,
) => {
  const orderedSessions = orderSessionsByLifecycleScopes(structure.sessions, pinnedSessionIds, sessionOrderRanks);
  const childrenMap = new Map<string, Session[]>();
  for (const session of orderedSessions) {
    const parentID = nativeNestingParentId(session);
    if (!parentID) continue;
    const siblings = childrenMap.get(parentID) ?? [];
    siblings.push(session);
    childrenMap.set(parentID, siblings);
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
  const ordering = orderSidebarSessionStructure(structure, sessionOrderRanks);
  const projectSessionIds = new Set(structure.projectSessions.map((session) => session.id));
  return {
    ...ordering,
    projectSessions: ordering.orderedSessions.filter((session) => projectSessionIds.has(session.id)),
    sessionById: structure.sessionById,
  };
};

type UseSessionProjectCollectionArgs = {
  knownDirectories: Set<string>;
  isVSCode: boolean;
  showOtherMachines?: boolean;
  isVisible: boolean;
  searchActive: boolean;
  projectSortOrder: ProjectSortOrder;
  pinnedSessionIds?: Set<string>;
  nestedSessionOwners?: ReadonlyMap<string, ReadOnlySessionAssociation>;
  goneArchivedIds?: ReadonlySet<string>;
  hiddenSessionIds?: ReadonlySet<string>;
};

const NO_SESSIONS: Session[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
const NO_PINNED_IDS = new Set<string>();
const NO_RANKS: ReadonlyMap<string, number> = new Map();
const NO_NESTED_OWNERS: ReadonlyMap<string, ReadOnlySessionAssociation> = new Map();

export const withoutHiddenMachines = (sessions: readonly Session[], showOtherMachines: boolean): readonly Session[] => (
  showOtherMachines ? sessions : sessions.filter((session) => nodeIdOfLocation(resolveGlobalSessionDirectory(session)) === null)
);

export const useSessionProjectCollection = ({
  knownDirectories,
  isVSCode,
  showOtherMachines = true,
  isVisible,
  pinnedSessionIds = NO_PINNED_IDS,
  nestedSessionOwners = NO_NESTED_OWNERS,
  goneArchivedIds = NO_IDS,
  hiddenSessionIds = NO_IDS,
}: UseSessionProjectCollectionArgs) => {
  const lists = useNativeSidebarLists();
  const sessionOrderRanks = useSessionOrderingStore(useCallback(
    (state: { rankById: ReadonlyMap<string, number> }) => (isVisible ? state.rankById : NO_RANKS),
    [isVisible],
  ));
  const available = useMemo(() => withoutPendingRemovals([...lists.sessions], hiddenSessionIds), [hiddenSessionIds, lists.sessions]);
  const visibleSessions = useMemo(() => [...withoutHiddenMachines(available, showOtherMachines)], [available, showOtherMachines]);
  const structure = useMemo(() => buildSidebarSessionStructure({
    globalActiveSessions: visibleSessions,
    liveSessions: NO_SESSIONS,
    knownDirectories,
    isVSCode,
    nestedSessionOwners,
  }), [isVSCode, knownDirectories, nestedSessionOwners, visibleSessions]);
  const ordering = useMemo(
    () => orderSidebarSessionStructure(structure, sessionOrderRanks, pinnedSessionIds),
    [pinnedSessionIds, sessionOrderRanks, structure],
  );
  const { chatSessions, childrenMap, orderedSessions } = ordering;
  const getTimeOrderedSessions = useMemo(() => {
    let cached: Session[] | null = null;
    return (): readonly Session[] => {
      if (pinnedSessionIds.size === 0) return orderedSessions;
      cached ??= orderSidebarSessionStructure(structure, sessionOrderRanks).orderedSessions;
      return cached;
    };
  }, [orderedSessions, pinnedSessionIds, sessionOrderRanks, structure]);
  const sessionById = structure.sessionById;
  useClearHiddenMachineSelections(!isVSCode && !showOtherMachines, sessionById);
  const nestedSessionIds = useMemo(() => {
    const nested = new Set<string>();
    for (const [parentId, children] of childrenMap) {
      if (!sessionById.has(parentId)) continue;
      for (const child of children) nested.add(child.id);
    }
    return nested;
  }, [childrenMap, sessionById]);
  const projectSessionIds = useMemo(
    () => new Set(structure.projectSessions.map((session) => session.id)),
    [structure.projectSessions],
  );
  const sessions = useMemo(
    () => orderedSessions.filter((session) => projectSessionIds.has(session.id)),
    [orderedSessions, projectSessionIds],
  );
  const rootSessions = useMemo(
    () => sessions.filter((session) => !nestedSessionIds.has(session.id)),
    [nestedSessionIds, sessions],
  );
  const getDescendantIdsForAction = useCallback(
    (sessionId: string, options: { includeArchived: boolean }) => getDescendantIds(childrenMap, sessionId)
      .filter((id) => options.includeArchived || !sessionById.get(id)?.time?.archived),
    [childrenMap, sessionById],
  );
  const hasAuthoritativeGlobalSessions = useGlobalSessionsStore((state) => state.status === "ready");

  return {
    archivedSessions: NO_SESSIONS,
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
    rootSessions,
    sessionById,
    nestedSessionOwners,
    goneArchivedIds,
    knownDirectories,
  };
};
