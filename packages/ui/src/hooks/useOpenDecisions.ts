import React from 'react';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useBlockGuests, useMachineGuestsReadable } from '@/lib/guests/machine-store';
import { useGuestsStore } from '@/lib/guests/store';
import { nodeIdOfLocation, spaceIdOfLocation, upstreamKeyOf } from '@/lib/locations/location';
import { retryMachineLaterPages } from '@/lib/nodeToolView';
import { opencodeClient } from '@/lib/opencode/client';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useLaterPages, useLaterPagesRead } from '@/sync/later-pages';
import { retryLaterPages } from '@/sync/later-pages-sync';
import { getSessionRevertMessageID } from '@/sync/session-message-records';
import { subscribeStreamGap, subscribeUpstreamGap } from '@/sync/stream-gap';
import { useDirectoryStore } from '@/sync/sync-context';
import { NO_CATALOG, type ReplyCatalog } from '@/components/chat/uiBlocks/replyBlocks';
import { loadProgramCheck } from '@/components/chat/uiBlocks/taggedBlocks';
import { extensionBlocksFor } from '@/components/chat/uiBlocks/useExtensionBlocks';
import { liveUpdateOf } from '@/components/chat/work-status/openDecisions/live';
import { listDecisions, verdictCacheOf, type OpenPagesSource } from '@/components/chat/work-status/openDecisions/model';
import { DecisionScan, SCAN_FIRST_PAGE, type ScanSnapshot } from '@/components/chat/work-status/openDecisions/scan';

const CHECKING: ReplyCatalog = { state: 'checking' };
const UNKNOWN: ReplyCatalog = { state: 'unknown' };

const useReplyCatalog = (directory: string | null): ReplyCatalog => {
  const nodeId = nodeIdOfLocation(directory);
  const guests = useBlockGuests(nodeId);
  const readable = useMachineGuestsReadable(nodeId);
  const status = useGuestsStore((state) => state.status);
  const failed = useGuestsStore((state) => state.failure !== null);
  return React.useMemo(() => {
    if (isVSCodeRuntime()) return NO_CATALOG;
    if (nodeId) {
      if (guests === undefined) return CHECKING;
      return guests === null || !readable ? UNKNOWN : { state: 'ready', blocks: extensionBlocksFor(guests, nodeId) };
    }
    if (status === 'idle' || status === 'loading') return CHECKING;
    if (status === 'error' || failed) return UNKNOWN;
    return { state: 'ready', blocks: extensionBlocksFor(guests ?? [], null) };
  }, [failed, guests, nodeId, readable, status]);
};

const useOpenPages = (sessionId: string | null, directory: string | null): OpenPagesSource => {
  const nodeId = nodeIdOfLocation(directory);
  const read = useLaterPagesRead(sessionId ?? '', nodeId !== null);
  const pages = useLaterPages(sessionId ?? '');
  const unavailable = isVSCodeRuntime() || spaceIdOfLocation(directory) !== null;
  return React.useMemo((): OpenPagesSource => {
    if (unavailable) return { status: 'unavailable' };
    if (read !== 'loaded') return { status: read };
    return { status: 'loaded', open: pages.filter((page) => page.status === 'open').map((page) => page.callID) };
  }, [pages, read, unavailable]);
};

const EMPTY: ScanSnapshot = { status: 'scanning', rechecking: false, inbox: 'unread', messages: [], inboxAnswers: [], revertId: undefined, refreshFailed: false };
const noSubscribe = () => () => undefined;

export function useOpenDecisions(sessionId: string | null, directory: string | null, active: boolean) {
  const store = useDirectoryStore(directory ?? undefined);
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const owner = active && sessionId ? `${runtimeKey}\u0000${directory ?? ''}\u0000${sessionId}` : null;
  const [held, setHeld] = React.useState<{ owner: string; scan: DecisionScan } | null>(null);

  React.useEffect(() => {
    if (owner === null || !sessionId) return undefined;
    const read = new DecisionScan({
      readPage: (cursor, signal) => opencodeClient.getSessionMessages(
        sessionId,
        cursor ? { cursor, partShells: true, signal } : { limit: SCAN_FIRST_PAGE, order: 'desc', partShells: true, signal },
        directory,
      ),
      readMessage: (messageId, signal) => opencodeClient.getSessionMessage(sessionId, messageId, directory, signal),
      readInbox: (signal) => opencodeClient.getSessionInbox(sessionId, directory, signal),
      ready: async () => { await loadProgramCheck(); },
    }, getSessionRevertMessageID(store.getState().session, sessionId));
    setHeld({ owner, scan: read });
    read.start();
    const upstream = upstreamKeyOf(directory);
    const unsubscribes = [
      store.subscribe((state, previous) => {
        const revert = getSessionRevertMessageID(state.session, sessionId);
        if (revert !== getSessionRevertMessageID(previous.session, sessionId)) {
          read.setRevert(revert);
          return;
        }
        const update = liveUpdateOf(state, previous, sessionId);
        if (update === 'reread') read.refresh();
        else if (update) read.applyLive(update);
      }),
      subscribeStreamGap(() => read.start()),
      subscribeUpstreamGap((gap) => { if (gap === upstream) read.start(); }),
    ];
    let armed = false;
    unsubscribes.push(subscribeOpenchamberEvents((event) => { if (armed && event.type === 'event-stream-ready') read.start(); }));
    queueMicrotask(() => { armed = true; });
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
      read.dispose();
      setHeld(null);
    };
  }, [directory, owner, sessionId, store]);

  const live = held !== null && held.owner === owner && !held.scan.isDisposed ? held.scan : null;
  const snapshot = React.useSyncExternalStore(live?.subscribe ?? noSubscribe, live?.getSnapshot ?? (() => EMPTY), () => EMPTY);
  const catalog = useReplyCatalog(directory);
  const source = useOpenPages(sessionId, directory);
  const list = React.useMemo(
    () => listDecisions(snapshot, source, catalog, live ? verdictCacheOf(live) : undefined),
    [live, snapshot, source, catalog],
  );
  const more = React.useCallback(() => live?.more(), [live]);
  const retry = React.useCallback(() => live?.retry(), [live]);
  const nodeId = nodeIdOfLocation(directory);
  const retryPages = React.useCallback(() => {
    if (nodeId === null) void retryLaterPages();
    else if (sessionId) void retryMachineLaterPages(sessionId);
  }, [nodeId, sessionId]);
  return { list, more, retry, retryPages };
}
