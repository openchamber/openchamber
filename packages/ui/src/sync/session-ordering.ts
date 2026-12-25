import { create } from 'zustand';
import type { Session } from '@/lib/opencode/model';
import { isSessionPinned } from '@/lib/sessionPins';
import { countSyncPerformance } from './performance-diagnostics';

export type SessionActivityPhase = 'active' | 'settled';

export type SessionOrderingMutation =
  | { type: 'observe'; sessionId: string; phase: SessionActivityPhase }
  | { type: 'promote'; sessionId: string }
  | { type: 'remove'; sessionId: string };

type SessionOrderingState = {
  rankById: Map<string, number>;
};

export const EMPTY_SESSION_ORDER_RANKS: ReadonlyMap<string, number> = new Map();

const phaseById = new Map<string, SessionActivityPhase>();
const baselineRankById = new Map<string, { created?: number; updated?: number }>();
let lastRank = 0;

export const useSessionOrderingStore = create<SessionOrderingState>(() => ({
  rankById: new Map(),
}));
useSessionOrderingStore.subscribe(() => countSyncPerformance('orderingPublications'));

const nextRank = (): number => {
  lastRank = Math.max(lastRank + 1, Date.now());
  return lastRank;
};

const promoteSessions = (sessionIds: Iterable<string>, useSharedRank = false): void => {
  const ids = [...sessionIds];
  if (ids.length === 0) return;

  useSessionOrderingStore.setState((state) => {
    const rankById = new Map(state.rankById);
    const sharedRank = useSharedRank ? nextRank() : null;
    for (const sessionId of ids) {
      rankById.set(sessionId, sharedRank ?? nextRank());
    }
    return { rankById };
  });
};

export const promoteRestoredSessionOrdering = (sessionId: string): void => {
  if (!sessionId) return;
  promoteSessions([sessionId]);
};

export const promoteSessionAttentionOrdering = (sessionIds: Iterable<string>): void => {
  const mutations: SessionOrderingMutation[] = [];
  for (const sessionId of sessionIds) {
    if (sessionId) mutations.push({ type: 'promote', sessionId });
  }
  applySessionOrderingMutations(mutations);
};

export const observeSessionActivityEvent = (
  sessionId: string,
  phase: SessionActivityPhase,
): void => {
  applySessionOrderingMutations([{ type: 'observe', sessionId, phase }]);
};

export const applySessionOrderingMutations = (
  mutations: readonly SessionOrderingMutation[],
): void => {
  if (mutations.length === 0) return;
  const currentRanks = useSessionOrderingStore.getState().rankById;
  let rankById: Map<string, number> | null = null;

  for (const mutation of mutations) {
    if (mutation.type === 'remove') {
      phaseById.delete(mutation.sessionId);
      baselineRankById.delete(mutation.sessionId);
      if ((rankById ?? currentRanks).has(mutation.sessionId)) {
        rankById ??= new Map(currentRanks);
        rankById.delete(mutation.sessionId);
      }
      continue;
    }

    if (mutation.type === 'promote') {
      rankById ??= new Map(currentRanks);
      rankById.set(mutation.sessionId, nextRank());
      continue;
    }

    const previous = phaseById.get(mutation.sessionId);
    phaseById.set(mutation.sessionId, mutation.phase);
    if (previous === mutation.phase) continue;
    if (previous === undefined && mutation.phase === 'settled') continue;
    rankById ??= new Map(currentRanks);
    rankById.set(mutation.sessionId, nextRank());
  }

  if (rankById) useSessionOrderingStore.setState({ rankById });
};

export const reconcileSessionActivitySnapshot = (
  activeSessionIds: Iterable<string>,
  knownSessionIds: Iterable<string>,
): void => {
  const active = new Set(activeSessionIds);
  const observed = new Set([...knownSessionIds, ...active]);
  const promoted: string[] = [];

  for (const sessionId of observed) {
    const phase: SessionActivityPhase = active.has(sessionId) ? 'active' : 'settled';
    const previous = phaseById.get(sessionId);
    phaseById.set(sessionId, phase);
    if (previous !== undefined && previous !== phase) promoted.push(sessionId);
  }

  promoteSessions(promoted, true);
};

export const removeSessionOrdering = (sessionId: string): void => {
  applySessionOrderingMutations([{ type: 'remove', sessionId }]);
};

export const resetSessionOrdering = (): void => {
  phaseById.clear();
  baselineRankById.clear();
  lastRank = 0;
  useSessionOrderingStore.setState({ rankById: new Map() });
};

const finiteTime = (value: unknown): number => (
  typeof value === 'number' && Number.isFinite(value) ? value : 0
);

export const getSessionActivityTime = (session: Session): number => (
  finiteTime(session.time?.idle) || finiteTime(session.time?.updated) || finiteTime(session.time?.created)
);

const createdAt = (session: Session): number => finiteTime(session.time?.created);

const parentIdOf = (session: Session): string | null => (
  (session as Session & { parentID?: string | null }).parentID ?? null
);

const sessionDirectory = (session: Session): string | null => {
  const record = session as Session & {
    directory?: string | null;
    project?: { worktree?: string | null } | null;
  };
  return record.directory ?? record.project?.worktree ?? null;
};

const baselineRank = (session: Session, pinned: boolean): number => {
  const existing = baselineRankById.get(session.id);
  const key = pinned ? 'created' : 'updated';
  const existingRank = existing?.[key];
  if (existingRank !== undefined) return existingRank;
  const rank = pinned ? createdAt(session) : getSessionActivityTime(session);
  baselineRankById.set(session.id, { ...existing, [key]: rank });
  return rank;
};

export const raiseSessionOrderingBaselines = (sessions: Iterable<Session>): void => {
  const currentRanks = useSessionOrderingStore.getState().rankById;
  let nextRanks: Map<string, number> | null = null;
  let baselinesChanged = false;

  for (const session of sessions) {
    const fresh = getSessionActivityTime(session);
    const liveRank = currentRanks.get(session.id);
    if (liveRank !== undefined) {
      if (fresh > liveRank) {
        nextRanks = nextRanks ?? new Map(currentRanks);
        nextRanks.set(session.id, fresh);
      }
      continue;
    }
    const existing = baselineRankById.get(session.id);
    if (existing?.updated !== undefined && existing.updated >= fresh) continue;
    baselineRankById.set(session.id, { ...existing, updated: fresh });
    baselinesChanged = true;
  }

  if (nextRanks) {
    useSessionOrderingStore.setState({ rankById: nextRanks });
  } else if (baselinesChanged) {
    useSessionOrderingStore.setState((state) => ({ rankById: new Map(state.rankById) }));
  }
};

export const getSessionLifecycleOrderValue = (
  session: Session,
  rankById: ReadonlyMap<string, number>,
  pinned = false,
): number => rankById.get(session.id) ?? baselineRank(session, pinned);

export const compareSessionsByLifecycleOrder = (
  left: Session,
  right: Session,
  pinnedSessionIds: Set<string>,
  rankById: ReadonlyMap<string, number>,
  sameParent = parentIdOf(left) === parentIdOf(right),
): number => {
  const leftPinned = isSessionPinned(pinnedSessionIds, sessionDirectory(left), left.id);
  const rightPinned = isSessionPinned(pinnedSessionIds, sessionDirectory(right), right.id);
  if (leftPinned !== rightPinned) return leftPinned ? -1 : 1;

  const leftFallback = baselineRank(left, leftPinned);
  const rightFallback = baselineRank(right, rightPinned);
  if (sameParent) {
    const rankDelta = getSessionLifecycleOrderValue(right, rankById, rightPinned)
      - getSessionLifecycleOrderValue(left, rankById, leftPinned);
    if (rankDelta !== 0) return rankDelta;
  }

  const baselineDelta = rightFallback - leftFallback;
  if (baselineDelta !== 0) return baselineDelta;
  const createdDelta = baselineRank(right, true) - baselineRank(left, true);
  if (createdDelta !== 0) return createdDelta;
  return left.id.localeCompare(right.id);
};

type SessionHierarchy = {
  rootIds: readonly string[];
  childrenByParentId: ReadonlyMap<string, readonly string[]>;
};

type LifecycleScopes = {
  hierarchy: SessionHierarchy | undefined;
  roots: readonly Session[];
  childrenByParent: ReadonlyMap<string, readonly Session[]>;
};

const scopesBySessions = new WeakMap<readonly Session[], LifecycleScopes>();

const buildLifecycleScopes = (sessions: readonly Session[], hierarchy: SessionHierarchy | undefined): LifecycleScopes => {
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const roots: Session[] = [];
  const childrenByParent = new Map<string, Session[]>();
  const indexedIds = new Set<string>();

  if (hierarchy) {
    for (const sessionId of hierarchy.rootIds) {
      const session = sessionById.get(sessionId);
      if (!session) continue;
      indexedIds.add(sessionId);
      roots.push(session);
    }
    for (const [parentId, childIds] of hierarchy.childrenByParentId) {
      if (!sessionById.has(parentId)) continue;
      const children = childIds.flatMap((sessionId) => {
        const session = sessionById.get(sessionId);
        if (!session) return [];
        indexedIds.add(sessionId);
        return [session];
      });
      if (children.length > 0) childrenByParent.set(parentId, children);
    }
  }

  for (const session of sessions) {
    if (indexedIds.has(session.id)) continue;
    const parentId = parentIdOf(session);
    if (!parentId || !sessionById.has(parentId)) {
      roots.push(session);
      continue;
    }

    const siblings = childrenByParent.get(parentId);
    if (siblings) {
      siblings.push(session);
    } else {
      childrenByParent.set(parentId, [session]);
    }
  }
  return { hierarchy, roots, childrenByParent };
};

/** Who is whose child holds for a session set, and one set is ordered again with every rank. */
const lifecycleScopesOf = (sessions: readonly Session[], hierarchy: SessionHierarchy | undefined): LifecycleScopes => {
  const known = scopesBySessions.get(sessions);
  if (known && known.hierarchy?.rootIds === hierarchy?.rootIds && known.hierarchy?.childrenByParentId === hierarchy?.childrenByParentId) return known;
  const scopes = buildLifecycleScopes(sessions, hierarchy);
  scopesBySessions.set(sessions, scopes);
  return scopes;
};

export const orderSessionsByLifecycleScopes = (
  sessions: Session[],
  pinnedSessionIds: Set<string>,
  rankById: ReadonlyMap<string, number>,
  hierarchy?: SessionHierarchy,
): Session[] => {
  countSyncPerformance('sidebarOrderBuilds');
  const { roots, childrenByParent } = lifecycleScopesOf(sessions, hierarchy);
  const metadataById = new Map(sessions.map((session) => {
    const parentId = parentIdOf(session);
    const pinned = isSessionPinned(pinnedSessionIds, sessionDirectory(session), session.id);
    const fallback = baselineRank(session, pinned);
    return [session.id, {
      parentId,
      pinned,
      fallback,
      lifecycle: rankById.get(session.id) ?? fallback,
      created: baselineRank(session, true),
    }] as const;
  }));
  countSyncPerformance('sidebarOrderMetadataEntries', metadataById.size);
  const compare = (left: Session, right: Session): number => {
    const leftMetadata = metadataById.get(left.id);
    const rightMetadata = metadataById.get(right.id);
    if (!leftMetadata || !rightMetadata) return left.id.localeCompare(right.id);
    if (leftMetadata.pinned !== rightMetadata.pinned) return leftMetadata.pinned ? -1 : 1;
    if (leftMetadata.parentId === rightMetadata.parentId) {
      const rankDelta = rightMetadata.lifecycle - leftMetadata.lifecycle;
      if (rankDelta !== 0) return rankDelta;
    }
    const baselineDelta = rightMetadata.fallback - leftMetadata.fallback;
    if (baselineDelta !== 0) return baselineDelta;
    const createdDelta = rightMetadata.created - leftMetadata.created;
    if (createdDelta !== 0) return createdDelta;
    return left.id.localeCompare(right.id);
  };
  const ordered: Session[] = [];
  const visited = new Set<string>();
  const append = (session: Session): void => {
    if (visited.has(session.id)) return;
    visited.add(session.id);
    ordered.push(session);
    const children = childrenByParent.get(session.id);
    if (!children) return;
    for (const child of children.length > 1 ? [...children].sort(compare) : children) {
      append(child);
    }
  };
  for (const root of [...roots].sort(compare)) {
    append(root);
  }
  if (ordered.length === sessions.length) return ordered;
  const remaining = sessions.filter((session) => !visited.has(session.id)).sort(compare);
  for (const session of remaining) {
    append(session);
  }
  return ordered;
};
