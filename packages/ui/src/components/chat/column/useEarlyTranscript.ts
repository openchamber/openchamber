import React from 'react';
import { useSessionSelector, useSessionStartTimes } from '@/sync/sync-context';
import { useSync } from '@/sync/use-sync';
import type { Session } from '@/lib/opencode/model';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { markShownAtEnd } from '../lib/scroll/followScroll';
import { placeOnEntry } from '../lib/scroll/placeOnEntry';
import type { MessageListHandle } from '../timeline/types';
import { projectColumnHistory } from './useColumnHistory';
import { useColumnMessages } from './useColumnMessages';
import { useColumnSessionActivity, useRetryOverlay } from './useColumnSessionActivity';

const selectLastIdleAt = (session?: Session): number | null => session?.time.idle ?? null;

export const useEarlyTranscript = (sessionId: string | null, directory: string | undefined) => {
    const active = sessionId !== null;
    const { allMessages, projection, streamingMessageId, activeStreamingPhase } = useColumnMessages({
        active,
        currentSessionId: sessionId,
        currentSessionKey: null,
        effectiveSessionDirectory: directory,
    });
    const { sessionStatusForCurrent, sessionIsWorking } = useColumnSessionActivity({
        active: false,
        currentSessionId: sessionId,
        effectiveSessionDirectory: directory,
        sessionMessages: allMessages,
        sync: useSync(),
    });
    const lastIdleAt = useSessionSelector(sessionId, directory, selectLastIdleAt);
    const retryOverlay = useRetryOverlay(sessionId, sessionStatusForCurrent, lastIdleAt);
    const sessionStartTimes = useSessionStartTimes(directory);
    const { viewportMessages, subagentHistory } = React.useMemo(
        () => projectColumnHistory(allMessages, projection?.messages, sessionStartTimes),
        [allMessages, projection?.messages, sessionStartTimes],
    );
    const background = projection?.background === true;
    return {
        messages: viewportMessages,
        subagentHistory,
        sessionIsWorking: sessionIsWorking && !background,
        activeStreamingMessageId: streamingMessageId,
        activeStreamingPhase,
        retryOverlay: background ? null : retryOverlay,
    };
};

export const useEarlyPlacement = (columnKey: string, early: boolean) => {
    const earlyHandleRef = React.useRef<MessageListHandle | null>(null);
    const [list, registerEarly] = React.useState<TimelineListHandle | null>(null);
    React.useLayoutEffect(() => {
        const node = early ? list?.getScrollableNode() : null;
        if (node && list && earlyHandleRef.current) markShownAtEnd(node, placeOnEntry(columnKey, list, earlyHandleRef.current) === 'end');
    }, [columnKey, early, list]);
    return { earlyHandleRef, registerEarly };
};
