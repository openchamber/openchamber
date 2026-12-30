import React from 'react';
import type { Message, Part } from '@/lib/opencode/model';
import { useStreamingStore } from '@/sync/streaming';
import {
    useSessionMessageRecords,
    useSessionMessageLoadState,
    useSessionRenderable,
    useSessionSelector,
    useSessionPartsForMessages,
} from '@/sync/sync-context';
import { useIsPageWaiting } from '@/sync/global-blocking-requests';
import { createFirstVisibleSessionPerformanceTracker } from '@/sync/session-load-performance';
import { holdPendingSynthetic } from '../lib/holdPendingSynthetic';
import { leadConversation, leadPublications, mayHaveReplyBlock, withLeadStream } from '@/lib/leadConversation';
import { compareLeadStream } from './leadStream';
import { useLeadReplyBlocks } from '../uiBlocks/useLeadReplyBlocks';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { Session } from '@/lib/opencode/model';
import { useLeadView } from '@/hooks/useLeadView';

const EMPTY_MESSAGES: Array<{ info: Message; parts: Part[] }> = [];
const selectPublished = (session?: Session) => session ? leadPublications(session.metadata) ?? null : undefined;

export const useColumnMessages = ({
    active,
    pinned = false,
    currentSessionId,
    currentSessionKey,
    effectiveSessionDirectory,
}: {
    active: boolean;
    pinned?: boolean;
    currentSessionId: string | null;
    currentSessionKey: string | null;
    effectiveSessionDirectory: string | undefined;
}) => {
    const streamingMessageId = useStreamingStore(
        React.useCallback(
            (s) => (currentSessionId ? s.streamingMessageIds.get(currentSessionId) ?? null : null),
            [currentSessionId],
        ),
    );
    const activeStreamingPhase = useStreamingStore(
        React.useCallback(
            (s) => {
                if (!streamingMessageId) return null;
                return s.messageStreamStates.get(streamingMessageId)?.phase ?? null;
            },
            [streamingMessageId],
        ),
    );
    const hasRenderableSessionSnapshot = useSessionRenderable(currentSessionId ?? '', effectiveSessionDirectory);
    const isPageWaiting = useIsPageWaiting(currentSessionId);
    const suspendedMessageId = isPageWaiting ? null : streamingMessageId;
    const sessionMessageRecords = useSessionMessageRecords(currentSessionId ?? '', effectiveSessionDirectory, {
        enabled: active,
        readsOnceDisabled: pinned,
        suspendPartUpdates: Boolean(suspendedMessageId),
        suspendPartUpdatesForMessageId: suspendedMessageId,
    });
    const allMessages = React.useMemo(() => {
        if (!currentSessionId) return EMPTY_MESSAGES;
        return isPageWaiting ? holdPendingSynthetic(sessionMessageRecords) : sessionMessageRecords;
    }, [currentSessionId, isPageWaiting, sessionMessageRecords]);
    const { conversation } = useLeadView(currentSessionId, effectiveSessionDirectory);
    const live = useSessionSelector(conversation ? currentSessionId : null, effectiveSessionDirectory, selectPublished);
    const published = useGlobalSessionsStore((state) => live === undefined && conversation && currentSessionId
        ? leadPublications(state.entityById.get(currentSessionId)?.metadata) : live ?? undefined);
    const historyBlocks = React.useMemo(() => conversation && allMessages.some((record) =>
        record.info.role === 'assistant' && record.info.id !== suspendedMessageId && record.parts.some(mayHaveReplyBlock)),
    [conversation, allMessages, suspendedMessageId]);
    const streamId = conversation && active ? suspendedMessageId : null;
    const historyReader = useLeadReplyBlocks(historyBlocks, effectiveSessionDirectory);
    const base = React.useMemo(() => conversation ? leadConversation(allMessages, published, historyReader, streamId) : null,
        [conversation, allMessages, published, historyReader, streamId]);
    const background = base?.stream?.background;
    const full = base?.stream?.full;
    const source = React.useMemo(() => streamId && background !== undefined
        ? { ids: [streamId], compare: full ? undefined : compareLeadStream(streamId, background) } : { ids: [] }, [streamId, background, full]);
    const streaming = useSessionPartsForMessages(source.ids, effectiveSessionDirectory, source.compare);
    const parts = streamId ? streaming[streamId] : undefined;
    const needsBlocks = React.useMemo(() => !!background && !!parts?.some(mayHaveReplyBlock), [background, parts]);
    const streamReader = useLeadReplyBlocks(needsBlocks && !historyBlocks, effectiveSessionDirectory);
    const blocks = historyReader ?? streamReader;
    const projection = React.useMemo(() => base && parts ? withLeadStream(base, parts, blocks) : base, [base, parts, blocks]);
    const sessionMessages = projection?.messages ?? allMessages;
    const sessionMessageLoadState = useSessionMessageLoadState(
        currentSessionId ?? '',
        effectiveSessionDirectory,
    );
    const [firstVisiblePerformance] = React.useState(createFirstVisibleSessionPerformanceTracker);

    React.useEffect(() => {
        if (!active || !currentSessionKey || !hasRenderableSessionSnapshot || sessionMessages.length === 0) return;
        return firstVisiblePerformance.schedule(currentSessionKey, sessionMessages.length);
    }, [active, currentSessionKey, firstVisiblePerformance, hasRenderableSessionSnapshot, sessionMessages.length]);

    const historyMeta = React.useMemo(() => {
        if (!currentSessionId) return null;
        return {
            limit: allMessages.length,
            complete: sessionMessageLoadState.complete || !sessionMessageLoadState.cursor,
            loading: sessionMessageLoadState.status === 'loading',
        };
    }, [currentSessionId, sessionMessageLoadState.complete, sessionMessageLoadState.cursor, sessionMessageLoadState.status, allMessages.length]);

    return {
        streamingMessageId: projection?.background ? null : streamingMessageId,
        activeStreamingPhase: projection?.background ? null : activeStreamingPhase,
        projection,
        published,
        allMessages,
        hasRenderableSessionSnapshot,
        sessionMessages,
        sessionMessageLoadState,
        historyMeta,
    };
};
