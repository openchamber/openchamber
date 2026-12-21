import React from 'react';
import { create } from 'zustand';
import { isLeadSession } from '@/lib/sessionLead';
import { leadInput } from '@/lib/leadConversation';
import type { SessionMessageLoader } from '@/sync/session-message-loader';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useLeadSessionSelector, useSyncRuntime } from '@/sync/sync-context';

const useActivityKey = create<string | null>(() => null);
const selectLead = (session?: Session) => session ? isLeadSession(session) : undefined;

export function useLeadView(sessionId: string | null, directory?: string) {
  const live = useLeadSessionSelector(sessionId, directory, selectLead);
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
