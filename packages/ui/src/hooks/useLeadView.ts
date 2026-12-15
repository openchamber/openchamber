import React from 'react';
import { create } from 'zustand';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { afterDelay } from '@/lib/timing/afterDelay';
import { isLeadSession } from '@/lib/sessionLead';
import { leadInput } from '@/lib/leadConversation';
import type { SessionMessageLoader } from '@/sync/session-message-loader';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionSelector, useSyncRuntime } from '@/sync/sync-context';
import type { ChatMessageEntry } from '@/components/chat/lib/turns/types';

const useActivityKey = create<string | null>(() => null);
const selectLead = (session?: Session) => session ? isLeadSession(session) : undefined;

export function useLeadView(sessionId: string | null, directory?: string) {
  const live = useSessionSelector(sessionId, directory, selectLead);
  const listed = useGlobalSessionsStore((state) => live === undefined && !!sessionId && isLeadSession(state.entityById.get(sessionId)));
  const { runtimeKey } = useSyncRuntime();
  const key = sessionId && (live ?? listed) ? `${runtimeKey}\n${sessionId}` : null;
  const activity = useActivityKey((current) => key !== null && current === key);
  return { key, activity, conversation: key !== null && !activity, toggle: () => useActivityKey.setState(activity ? null : key) };
}

export function useSeekLeadConversation(sessionId: string | null, directory: string | undefined, cursor: string | undefined, loader: SessionMessageLoader) {
  const seek = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    seek.current = controller;
    return () => controller.abort();
  }, [sessionId, directory, loader]);
  React.useEffect(() => {
    if (sessionId && directory && cursor) {
      const signal = seek.current?.signal;
      void loader.loadOlder({ sessionID: sessionId, directory }, (message) => signal?.aborted || leadInput(message) === 'human');
    }
  }, [sessionId, directory, cursor, loader]);
}

const watchPage = z.object({
  events: z.array(z.object({
    id: z.string(), at: z.number(), title: z.string().optional(), machine: z.string().optional(),
    state: z.string(), text: z.string(),
  })),
  cursor: z.string().nullable(),
  hasMore: z.boolean(),
});

type Page = z.infer<typeof watchPage> & { expanded?: boolean };

export function useLeadWatchHistory(sessionId: string, records: ChatMessageEntry[]) {
  const [page, setPage] = React.useState<Page>();
  const [failed, setFailed] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const request = React.useRef<AbortController | null>(null);
  const refreshPending = React.useRef(false);
  const { delivered, latest } = React.useMemo(() => {
    const ids = new Set<string>();
    let last: string | undefined;
    for (const { info } of records) {
      if (info.role !== 'synthetic' || info.pending) continue;
      if (info.metadata?.source !== 'openchamber-watch' && info.metadata?.source !== 'openchamber-session') continue;
      last = info.id;
      if (info.description) ids.add(info.id);
    }
    return { delivered: ids, latest: last };
  }, [records]);
  const read = React.useCallback(async function fetchPage(cursor?: string | null): Promise<void> {
    if (request.current) {
      if (!cursor) refreshPending.current = true;
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const response = await runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionId)}/watch`, {
        query: cursor ? { limit: '30', cursor } : { limit: '30' }, signal: controller.signal,
      });
      if (!response.ok) throw new Error(response.statusText);
      const next = watchPage.parse(await response.json());
      if (controller.signal.aborted) return;
      setPage((previous) => {
        if (!previous) return next;
        if (!cursor) {
          if (!previous.expanded) return next;
          const first = previous.events[0]?.id;
          const overlap = next.events.findIndex((event) => event.id === first);
          if (overlap < 0) return next;
          return { ...previous, events: [...next.events.slice(0, overlap), ...previous.events] };
        }
        const events = new Map(previous.events.map((event) => [event.id, event]));
        for (const event of next.events) events.set(event.id, event);
        return { ...next, expanded: true, events: [...events.values()] };
      });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(false);
        if (refreshPending.current) {
          refreshPending.current = false;
          if (!document.hidden) void fetchPage();
        }
      }
    }
  }, [sessionId]);
  React.useEffect(() => {
    let cancel: (() => void) | undefined;
    const refresh = () => {
      if (document.hidden) return;
      cancel ??= afterDelay(100, () => {
        cancel = undefined;
        if (!document.hidden) void read();
      });
    };
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'event-stream-ready' || (event.type === 'watch-changed' && event.sessionId === sessionId)) refresh();
    });
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      unsubscribe();
      cancel?.();
      document.removeEventListener('visibilitychange', refresh);
      request.current?.abort();
      request.current = null;
      refreshPending.current = false;
    };
  }, [read, latest, sessionId]);
  const events = page?.events.filter((event) => !delivered.has(event.id));
  return { failed, loading, events, hasMore: page?.hasMore, loadMore: () => read(page?.cursor) };
}
