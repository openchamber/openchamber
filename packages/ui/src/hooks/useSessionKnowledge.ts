import React from 'react';

import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import {
  pinnedIdsOf,
  readSessionKnowledgePins,
  sessionKnowledgePinsKey,
  type SessionKnowledgePins,
} from '@/lib/sessionKnowledgePins';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import {
  loadSessionKnowledge,
  sessionKnowledgeKey,
  useSessionKnowledgeStore,
  type SessionKnowledgeEntry,
} from '@/stores/useSessionKnowledgeStore';
import { useSessionSelector, useSyncRuntime } from '@/sync/sync-context';

const samePins = (left: SessionKnowledgePins | null, right: SessionKnowledgePins | null): boolean => (
  left === right || (left !== null && right !== null && JSON.stringify(left) === JSON.stringify(right))
);

const useSessionKnowledgePinsRecord = (sessionId: string | null, directory: string | null): SessionKnowledgePins | null => {
  const live = useSessionSelector(sessionId, directory ?? undefined, readSessionKnowledgePins, samePins);
  const listed = useGlobalSessionsStore(React.useCallback(
    (state) => (live === null && sessionId ? readSessionKnowledgePins(state.entityById.get(sessionId)) : null),
    [live, sessionId],
  ));
  return live ?? listed;
};

type Options = {
  enabled?: boolean | 'pinned';
  project?: ProjectRef | null;
};

type SessionKnowledgeView = {
  entry: SessionKnowledgeEntry | undefined;
  recordPins: SessionKnowledgePins | null;
};

export const useSessionKnowledge = (
  directory: string | null,
  sessionId: string | null,
  { enabled: wanted = true, project = null }: Options = {},
): SessionKnowledgeView => {
  const { runtimeKey } = useSyncRuntime();
  const recordPins = useSessionKnowledgePinsRecord(sessionId, directory);
  const recordPinsKey = recordPins ? sessionKnowledgePinsKey(pinnedIdsOf(recordPins)) : null;
  const enabled = wanted === 'pinned'
    ? recordPins !== null && recordPins.notes.length + recordPins.plans.length > 0
    : wanted;
  const key = React.useMemo(() => sessionKnowledgeKey(directory, sessionId), [directory, runtimeKey, sessionId]);
  const entry = useSessionKnowledgeStore((state) => state.entries[key]);

  React.useEffect(() => {
    if (!enabled) return;
    const held = useSessionKnowledgeStore.getState().entries[key];
    const stale = recordPinsKey !== null && held?.pinsKey !== recordPinsKey;
    if (held && held.status !== 'failed' && !stale) return;
    void loadSessionKnowledge(directory, sessionId, { force: Boolean(held) && stale, pinsKey: recordPinsKey });
  }, [directory, enabled, key, recordPinsKey, sessionId]);

  const projectContextId = project ? resolveProjectContextId(project) : null;
  React.useEffect(() => {
    if (!enabled || !projectContextId) return;
    let replaying = true;
    const release = subscribeOpenchamberEvents((event) => {
      const changed = event.type === 'project-context-changed' && event.nodeId === undefined && event.projectId === projectContextId;
      const reconnected = event.type === 'event-stream-ready' && !replaying;
      if (!changed && !reconnected) return;
      if (sessionKnowledgeKey(directory, sessionId) !== key) return;
      void loadSessionKnowledge(directory, sessionId, { force: true });
    });
    queueMicrotask(() => { replaying = false; });
    return release;
  }, [directory, enabled, key, projectContextId, sessionId]);

  return React.useMemo(() => ({ entry, recordPins }), [entry, recordPins]);
};
