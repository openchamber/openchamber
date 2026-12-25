import React from 'react';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useEarlySession } from '@/sync/session-select';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChatColumnActions, useChatSessionSelection, type ChatColumnSession } from '../chatColumnSession';

type ShownSession = { readonly session: ChatColumnSession; readonly early: boolean };

export const useShownSession = (): ShownSession => {
    const column = useChatSessionSelection();
    const { pinned } = useChatColumnActions();
    const earlyId = useEarlySession((sessionId) => (pinned || column.sessionId === null || sessionId === column.sessionId ? null : sessionId));
    const ownDirectory = useSessionUIStore((state) => (earlyId ? state.getDirectoryForSession(earlyId) : null));
    const fallbackDirectory = useDirectoryStore((state) => (earlyId ? state.currentDirectory : null));
    return React.useMemo(() => (
        earlyId ? { session: { sessionId: earlyId, directory: ownDirectory ?? fallbackDirectory }, early: true } : { session: column, early: false }
    ), [column, earlyId, fallbackDirectory, ownDirectory]);
};
