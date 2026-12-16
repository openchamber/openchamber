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

type OverviewSignals = {
  active: boolean;
  sessionId: string;
  directory: string;
  digestAt?: number;
  sent: number;
  deadline: number | null;
};

export function useLeadOverviewSync({ sessionId, directory, digestAt, sent, deadline, active }: OverviewSignals, run: () => Promise<void>, abort: () => void, stopRefresh?: () => void) {
  const viewing = React.useSyncExternalStore(subscribe, visible) && active;
  const activity = useSessionTurnActivity(sessionId);
  const latest = useSessionMessagesSelector(sessionId, directory, (messages) => {
    for (let index = messages.length - 1; index >= 0; index--) {
      if (messages[index].role === 'synthetic') return messages[index].id;
    }
    return undefined;
  });
  const [revision, reload] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!viewing) return;
    const nodeId = nodeIdOfLocation(directory);
    const spaceId = spaceIdOfLocation(directory);
    let cancel: (() => void) | undefined;
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      const shouldReload = event.type === 'event-stream-ready'
        || (event.type === 'lead-overview-changed' && event.sessionId === sessionId)
        || (event.type === 'node-queue-stream' && event.nodeId === nodeId)
        || (event.type === 'space-queue-stream' && event.spaceId === spaceId);
      if (!shouldReload) return;
      cancel ??= afterDelay(150, () => {
        cancel = undefined;
        reload();
      });
    });
    return () => {
      cancel?.();
      unsubscribe();
      stopRefresh?.();
    };
  }, [sessionId, directory, viewing, stopRefresh]);
  React.useEffect(() => {
    if (!viewing) return;
    const cancel = runNextTask(() => void run());
    return () => {
      cancel();
      abort();
    };
  }, [viewing, run, abort, revision, digestAt, latest, sent, activity]);
  React.useEffect(() => {
    if (!viewing || !deadline) return;
    return afterDelay(Math.max(0, deadline - Date.now()), reload);
  }, [deadline, viewing]);
  return reload;
}
