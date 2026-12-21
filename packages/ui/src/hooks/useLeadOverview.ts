import React from 'react';
import { create } from 'zustand';
import { EMPTY_DIGEST_DRAFT, keepDigestItems, type DigestDraft } from '@/components/chat/column/leadDigestDraft';
import { nodeIdOfLocation, spaceIdOfLocation } from '@/lib/locations/location';
import type { getLeadDigest } from '@/lib/sessionLead';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { afterDelay } from '@/lib/timing/afterDelay';
import { runNextTask } from '@/lib/timing/runNextTask';
import { useSessionTurnActivity } from '@/sync/global-session-status';
import { useSessionMessagesSelector } from '@/sync/sync-context';
import { leadHistory } from '@/sync/message-fold';

const useDrafts = create<ReadonlyMap<string, { draft: DigestDraft; sending: boolean }>>(() => new Map());

export function saveDraft(owner: string, draft: DigestDraft, sending: boolean) {
  const entries = new Map(useDrafts.getState());
  if (sending || draft.answers.size || draft.suggestions.size || draft.sentAnswers.size || draft.sentSuggestions.size) {
    entries.set(owner, { draft, sending });
  } else entries.delete(owner);
  useDrafts.setState(entries, true);
}

export function useLeadDraft(owner: string, digest: ReturnType<typeof getLeadDigest> | undefined) {
  const entry = useDrafts((state) => state.get(owner));
  const sending = entry?.sending ?? false;
  const stored = entry?.draft ?? EMPTY_DIGEST_DRAFT;
  const current = sending || digest === undefined ? stored : keepDigestItems(stored, digest?.questions ?? [], digest?.suggestions ?? []);
  React.useEffect(() => {
    if (current !== stored && useDrafts.getState().get(owner) === entry) saveDraft(owner, current, false);
  }, [current, stored, entry, owner]);
  return { current, sending, isSending: () => useDrafts.getState().get(owner)?.sending };
}

const subscribe = (notify: () => void) => {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
};
const visible = () => !document.hidden;

export const useLeadVisible = () => React.useSyncExternalStore(subscribe, visible, () => true);

export function useVisibleDigest<T>(active: boolean, state: T) {
  const lastVisible = React.useRef(state);
  React.useLayoutEffect(() => { if (active) lastVisible.current = state; });
  return active ? state : lastVisible.current;
}

export function useSelectedDirection<T extends { id: string }>(sessionId: string, id: string | undefined,
  snapshot: unknown, load: (sessionId: string, id: string, signal: AbortSignal) => Promise<T>) {
  const visible = useLeadVisible();
  const [detail, setDetail] = React.useState<T>();
  const [failure, setFailure] = React.useState<string>();
  const paused = React.useRef<{ snapshot: unknown; id: string | undefined } | null>(null);
  React.useEffect(() => {
    if (!visible) paused.current = { snapshot, id };
    if (!id || !visible || (paused.current?.snapshot === snapshot && paused.current?.id === id)) return;
    paused.current = null;
    const controller = new AbortController();
    const { signal } = controller;
    void load(sessionId, id, signal).then(direction => {
      if (signal.aborted) return;
      setDetail(direction);
      setFailure(undefined);
    }).catch(() => { if (!signal.aborted) setFailure(id); });
    return () => controller.abort();
  }, [sessionId, id, snapshot, visible, load]);
  return { detail: detail?.id === id ? detail : undefined, failed: !!id && failure === id };
}

type OverviewSignals = {
  active: boolean;
  sessionId: string;
  directory: string;
  digestAt?: number;
  sent: number;
  deadline: number | null;
};

export function useLeadOverviewSync({ sessionId, directory, digestAt, sent, deadline, active }: OverviewSignals, run: () => Promise<void>, abort: () => void, stopRefresh?: () => void) {
  const viewing = useLeadVisible() && active;
  const activity = useSessionTurnActivity(viewing ? sessionId : '');
  const latest = useSessionMessagesSelector(viewing ? sessionId : '', directory, (messages) => viewing ? leadHistory(messages).latest : undefined);
  return useLeadReads(sessionId, directory, viewing, run, abort, 'lead-overview-changed', stopRefresh,
    JSON.stringify([directory, digestAt, latest, sent, activity]), deadline);
}

export function useLeadReads(sessionId: string, directory: string, viewing: boolean, run: () => Promise<void>, abort: () => void,
  type: 'lead-overview-changed' | 'lead-brief-changed', stopRefresh?: () => void, revision = '', deadline: number | null = null) {
  const schedule = React.useRef<() => void>(() => {});
  const reload = React.useCallback(() => schedule.current(), []);
  const previous = React.useRef(revision);
  React.useEffect(() => {
    if (!viewing) return;
    const nodeId = nodeIdOfLocation(directory);
    const spaceId = spaceIdOfLocation(directory);
    let disposed = false;
    let running = false;
    let dirty = false;
    let cancel: (() => void) | undefined;
    const read = async () => {
      cancel = undefined;
      if (disposed || document.hidden) return;
      if (running) { dirty = true; return; }
      running = true;
      try { await run(); } finally {
        running = false;
        if (dirty && !disposed) {
          dirty = false;
          reload();
        }
      }
    };
    schedule.current = () => { cancel ??= afterDelay(150, () => void read()); };
    cancel = runNextTask(() => void read());
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      const shouldReload = event.type === 'event-stream-ready'
        || (event.type === type && event.sessionId === sessionId)
        || (event.type === 'node-queue-stream' && event.nodeId === nodeId)
        || (event.type === 'space-queue-stream' && event.spaceId === spaceId);
      if (shouldReload) reload();
    });
    return () => {
      disposed = true;
      schedule.current = () => {};
      cancel?.();
      abort();
      unsubscribe();
      stopRefresh?.();
    };
  }, [sessionId, directory, viewing, stopRefresh, run, abort, type, reload]);
  React.useEffect(() => {
    if (previous.current !== revision) reload();
    previous.current = revision;
  }, [revision, reload]);
  React.useEffect(() => {
    if (!viewing || !deadline) return;
    return afterDelay(Math.max(0, deadline - Date.now()), reload);
  }, [deadline, viewing, reload]);
  return reload;
}
