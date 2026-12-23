import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useShallow } from 'zustand/react/shallow';
import { viewedChildIdsOf } from '@/stores/globalSessionStructure';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { getChildLinkVersion, getUnloadedChildIds, subscribeChildLinks } from '@/sync/session-children-window';
import { directoryCostMembership, withUnloadedChildren } from '@/sync/session-cost-tree';
import { readSessionCostTree, readDeferredGlobalUpdates, subscribeDeferredGlobalUpdates } from '@/sync/session-event-router';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useAllLiveSessions, useSyncRuntime } from '@/sync/sync-context';
import type { SessionTree } from './subagentCost';

export type SubagentCostRollup = {
  totalCost: number | null;
  ownCost: number;
  subagentCost: number;
  subagentCount: number;
  perChildCost: Map<string, number>;
};

const EMPTY_ROLLUP: SubagentCostRollup = {
  totalCost: null,
  ownCost: 0,
  subagentCost: 0,
  subagentCount: 0,
  perChildCost: new Map(),
};

export function computeRollup(tree: SessionTree, sessionId: string | null): SubagentCostRollup {
  const root = sessionId && tree.readSession(sessionId);
  if (!sessionId || !root) return EMPTY_ROLLUP;

  const visited = new Set([sessionId]);
  function sum(id: string): number | null {
    if (visited.has(id)) return 0;
    visited.add(id);
    let value = tree.readSession(id)?.cost ?? null;
    for (const child of tree.childIdsOf(id) ?? []) {
      const cost = sum(child);
      value = cost === null || value === null ? null : value + cost;
    }
    return value;
  }
  const perChildCost = new Map<string, number>();
  let subagentCost = 0;
  let totalCost: number | null = root.cost ?? null;
  for (const childId of tree.childIdsOf(sessionId) ?? []) {
    if (visited.has(childId)) continue;
    const childSubtree = sum(childId);
    if (childSubtree === null) {
      totalCost = null;
      continue;
    }
    if (totalCost !== null) totalCost += childSubtree;
    perChildCost.set(childId, childSubtree);
    subagentCost += childSubtree;
  }

  const subagentCount = visited.size - 1;
  if (totalCost === null) return { ...EMPTY_ROLLUP, subagentCount, perChildCost };
  return { totalCost, ownCost: totalCost - subagentCost, subagentCost, subagentCount, perChildCost };
}

const NO_SESSIONS: Session[] = [];

export function mergeListedChildSession(live: Session, listed: Session): Session {
  const agent = live.agent ?? listed.agent;
  const model = live.model ?? listed.model;
  const listedTitle = listed.title?.trim();
  const liveTitle = live.title?.trim();
  const useListedTitle = Boolean(listedTitle) && (!liveTitle || (listed.time?.updated ?? 0) > (live.time?.updated ?? 0));
  const title = useListedTitle ? listed.title : live.title;
  if (agent === live.agent && model === live.model && title === live.title) return live;
  return { ...live, agent, model, title };
}

export function useSessionsWithListedChildren(sessionId: string | null): Session[] {
  const liveSessions = useAllLiveSessions();
  const listedChildren = useGlobalSessionsStore(useShallow((state) => {
    const childIds = sessionId ? viewedChildIdsOf(state, sessionId) : undefined;
    if (!childIds) return NO_SESSIONS;
    return childIds.flatMap((id) => {
      const child = state.entityById.get(id);
      return child ? [child] : [];
    });
  }));
  return React.useMemo(() => {
    if (listedChildren.length === 0) return liveSessions;
    const listedById = new Map(listedChildren.map((child) => [child.id, child]));
    const merged = liveSessions.map((session) => {
      const listed = listedById.get(session.id);
      if (!listed) return session;
      listedById.delete(session.id);
      return mergeListedChildSession(session, listed);
    });
    return [...merged, ...listedById.values()];
  }, [listedChildren, liveSessions]);
}

type SessionSlices = ReadonlyArray<readonly [string, readonly Session[]]>;

const sameSlices = (left: SessionSlices, right: SessionSlices): boolean => (
  left.length === right.length
  && left.every(([directory, sessions], index) => right[index][0] === directory && right[index][1] === sessions)
);

type Source = Pick<ReturnType<typeof useGlobalSessionsStore.getState>, 'entityById' | 'structure' | 'archivedSessions'>;

export function createCostSnapshot(sessionId: string | null, unloaded = getUnloadedChildIds) {
  let previous: {
    source: Source; slices: SessionSlices; runtime: string; links: number;
    memberships: ReturnType<typeof directoryCostMembership>[];
    deferred: ReturnType<typeof readDeferredGlobalUpdates>; result: SubagentCostRollup;
  } | undefined;
  const costs = new Map<string, Session['cost']>();
  return (source: Source, slices: SessionSlices, deferred: ReturnType<typeof readDeferredGlobalUpdates>, runtime: string, links: number) => {
    if (!sessionId) return EMPTY_ROLLUP;
    const last = previous;
    const stable = last && last.runtime === runtime && last.links === links
      && last.source.structure === source.structure && last.source.archivedSessions === source.archivedSessions;
    if (stable && last.deferred === deferred && last.source.entityById === source.entityById && sameSlices(last.slices, slices)) {
      return last.result;
    }
    const memberships = slices.map(([dir, rows]) => directoryCostMembership(dir, rows));
    const base = readSessionCostTree(source, deferred, slices);
    if (stable && last.slices.length === slices.length && slices.every(([dir], i) =>
      last.slices[i][0] === dir && memberships[i] === last.memberships[i])) {
      let changed = false;
      for (const [id, cost] of costs) {
        if (base.readSession(id)?.cost !== cost) { changed = true; break; }
      }
      if (!changed) {
        previous = { source, slices, memberships, deferred, runtime, links, result: last.result };
        return last.result;
      }
    }
    costs.clear();
    const tree = withUnloadedChildren({
      childIdsOf: base.childIdsOf,
      readSession: (id) => {
        const row = base.readSession(id);
        if (row) costs.set(id, row.cost);
        return row;
      },
    }, unloaded);
    const calculate = () => computeRollup(tree, sessionId);
    const result = calculate();
    previous = { source, slices, memberships, deferred, runtime, links, result };
    return result;
  };
}

type CostReader = ReturnType<typeof createCostSnapshot>;
type MountedReader = { read: CostReader; subscribers: number };
type CostScope = Pick<ReturnType<typeof useSyncRuntime>['childStores'], 'children'>;
const mountedReaders = new WeakMap<CostScope, Map<string, MountedReader>>();

export function createCostConsumer(scope: CostScope, sessionId: string | null, unloaded = getUnloadedChildIds) {
  let local = createCostSnapshot(sessionId, unloaded);
  return {
    read: (...args: Parameters<CostReader>) => {
      const shared = sessionId ? mountedReaders.get(scope)?.get(sessionId) : undefined;
      return (shared?.read ?? local)(...args);
    },
    mount: () => {
      if (!sessionId) return () => {};
      const readers = mountedReaders.get(scope) ?? new Map<string, MountedReader>();
      mountedReaders.set(scope, readers);
      const entry = readers.get(sessionId) ?? { read: local, subscribers: 0 };
      local = entry.read;
      readers.set(sessionId, entry);
      entry.subscribers++;
      return () => {
        if (--entry.subscribers === 0) readers.delete(sessionId);
        if (!readers.size) mountedReaders.delete(scope);
      };
    },
  };
}

export function useSubagentCostRollup(sessionId: string | null): SubagentCostRollup {
  const { childStores } = useSyncRuntime();
  const consumer = React.useMemo(() => createCostConsumer(childStores, sessionId), [childStores, sessionId]);
  const getSnapshot = React.useMemo(() => {
    const { read } = consumer;
    return () => {
      const next = Array.from(childStores.children, ([directory, store]) => [directory, store.getState().session] as const);
      return read(useGlobalSessionsStore.getState(), next, readDeferredGlobalUpdates(), getRuntimeKey(), getChildLinkVersion());
    };
  }, [childStores, consumer]);
  const subscribe = React.useCallback((notify: () => void) => {
    const stops = [
      consumer.mount(),
      useGlobalSessionsStore.subscribe(notify), subscribeDeferredGlobalUpdates(notify), subscribeChildLinks(notify),
      childStores.subscribeAllSelected((state) => state.session, notify),
    ];
    return () => stops.forEach(stop => stop());
  }, [childStores, consumer]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
