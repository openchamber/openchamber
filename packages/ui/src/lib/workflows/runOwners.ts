import React from 'react';
import { create } from 'zustand';

import { isOpencodeNotFound, opencodeClient } from '@/lib/opencode/client';
import type { SyncEvent } from '@/lib/opencode/events';
import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export type RunOwnerRead =
  | { state: 'found'; title: string; at: number }
  | { state: 'deleted' }
  | { state: 'failed'; at: number };

interface RunOwnersState {
  byId: Record<string, RunOwnerRead>;
  generation: number;
}

export const useRunOwnersStore = create<RunOwnersState>(() => ({ byId: {}, generation: 0 }));

const RETRY_FAILED_MS = 30_000;
const RECHECK_FOUND_MS = 5 * 60_000;
const MAX_PARALLEL_READS = 4;

type Reads = {
  generation: number;
  queue: string[];
  started: Set<string>;
  wanted: Map<string, number>;
  changed: Map<string, number>;
  active: number;
};

const newReads = (generation: number): Reads => ({ generation, queue: [], started: new Set(), wanted: new Map(), changed: new Map(), active: 0 });

let reads = newReads(0);

const record = (sessionId: string, read: RunOwnerRead): void => {
  useRunOwnersStore.setState((state) => ({ byId: { ...state.byId, [sessionId]: read } }));
};

const readOwner = async (current: Reads, sessionId: string): Promise<void> => {
  const changedBefore = current.changed.get(sessionId) ?? 0;
  const owns = () => reads === current && (current.changed.get(sessionId) ?? 0) === changedBefore;
  try {
    const session = await opencodeClient.getSessionUnscoped(sessionId);
    if (owns()) record(sessionId, { state: 'found', title: session.title ?? '', at: Date.now() });
  } catch (error) {
    if (owns()) record(sessionId, isOpencodeNotFound(error) ? { state: 'deleted' } : { state: 'failed', at: Date.now() });
  }
};

const pump = (current: Reads): void => {
  while (reads === current && current.active < MAX_PARALLEL_READS && current.queue.length > 0) {
    const sessionId = current.queue.shift();
    if (!sessionId) break;
    current.active += 1;
    current.started.add(sessionId);
    void readOwner(current, sessionId).finally(() => {
      current.active -= 1;
      current.started.delete(sessionId);
      pump(current);
    });
  }
};

const needsRead = (sessionId: string): boolean => {
  if (reads.started.has(sessionId) || reads.queue.includes(sessionId)) return false;
  const known = useRunOwnersStore.getState().byId[sessionId];
  if (!known) return true;
  if (known.state === 'failed') return Date.now() - known.at >= RETRY_FAILED_MS;
  if (known.state === 'found') return Date.now() - known.at >= RECHECK_FOUND_MS;
  return false;
};

export const requestRunOwners = (sessionIds: readonly string[]): (() => void) => {
  const current = reads;
  for (const sessionId of sessionIds) {
    current.wanted.set(sessionId, (current.wanted.get(sessionId) ?? 0) + 1);
    if (needsRead(sessionId)) current.queue.push(sessionId);
  }
  pump(current);
  return () => {
    for (const sessionId of sessionIds) {
      const left = (current.wanted.get(sessionId) ?? 1) - 1;
      if (left > 0) current.wanted.set(sessionId, left);
      else current.wanted.delete(sessionId);
    }
    current.queue = current.queue.filter((sessionId) => current.wanted.has(sessionId));
  };
};

const isTracked = (sessionId: string): boolean => (
  Boolean(useRunOwnersStore.getState().byId[sessionId]) || reads.started.has(sessionId) || reads.wanted.has(sessionId)
);

export const applyRunOwnerEvents = (events: readonly SyncEvent[]): void => {
  for (const event of events) {
    if (event.type !== 'session.deleted' && event.type !== 'session.patched') continue;
    const sessionId = event.properties.sessionID;
    if (!isTracked(sessionId)) continue;
    if (event.type === 'session.deleted') {
      reads.changed.set(sessionId, (reads.changed.get(sessionId) ?? 0) + 1);
      record(sessionId, { state: 'deleted' });
    } else if (event.properties.patch.title !== undefined) {
      reads.changed.set(sessionId, (reads.changed.get(sessionId) ?? 0) + 1);
      record(sessionId, { state: 'found', title: event.properties.patch.title, at: Date.now() });
    }
  }
};

subscribeRuntimeEndpointWillChange(() => {
  const generation = reads.generation + 1;
  reads = newReads(generation);
  useRunOwnersStore.setState({ byId: {}, generation });
});

export type RunOwner = { deleted: true } | { deleted: false; title: string | undefined };

export const useRunOwners = (ownerIds: readonly string[]): ((sessionId: string) => RunOwner) => {
  const sessions = useGlobalSessionsStore((state) => state.entityById);
  const known = useRunOwnersStore((state) => state.byId);
  const generation = useRunOwnersStore((state) => state.generation);
  const missing = [...new Set(ownerIds.filter((sessionId) => !sessions.has(sessionId)))].sort().join('\n');
  React.useEffect(() => (missing ? requestRunOwners(missing.split('\n')) : undefined), [missing, generation]);
  return React.useCallback((sessionId: string): RunOwner => {
    const session = sessions.get(sessionId);
    if (session) return { deleted: false, title: session.title };
    const read = known[sessionId];
    if (read?.state === 'deleted') return { deleted: true };
    return { deleted: false, title: read?.state === 'found' ? read.title : undefined };
  }, [known, sessions]);
};
