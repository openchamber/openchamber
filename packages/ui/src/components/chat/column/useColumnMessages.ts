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
import { leadConversation, leadPublications, mayHaveReplyBlock } from '@/lib/leadConversation';
import { renderedPage } from '@/lib/opencode/tools';
import { useOnDemandValue } from '@/hooks/useOnDemandComponent';
import { loadProgramCheck, replyBlockFences } from '../uiBlocks/taggedBlocks';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { Session } from '@/lib/opencode/model';
import { useLeadView } from '@/hooks/useLeadView';

const EMPTY_MESSAGES: Array<{ info: Message; parts: Part[] }> = [];
const selectPublished = (session?: Session) => session ? leadPublications(session.metadata) ?? null : undefined;
const loadBlocks = async () => {
    const [{ parseUiBlock }, { extensionBlocksFor }] = await Promise.all([
        import('../uiBlocks/catalog'), import('../uiBlocks/useExtensionBlocks'), loadProgramCheck(),
    ]);
    return (guests: InstalledGuest[]) => {
        const extensions = extensionBlocksFor(guests);
        return (text: string) => replyBlockFences(text, (source) => parseUiBlock(source, true, true, extensions).kind === 'ready');
    };
};
const keepPages = () => undefined;
const drawsContent = (part: Part) => mayHaveReplyBlock(part) || (part.type === 'tool' && renderedPage(part.tool, part.state) !== null);
const sameContent = (previous: Record<string, Part[]>, next: Record<string, Part[]>) => {
    const id = Object.keys(next)[0];
    const before = previous[id].filter(drawsContent);
    const after = next[id].filter(drawsContent);
    return before.length === after.length && before.every((part, index) => part === after[index]);
};

export const useColumnMessages = ({
    active,
    currentSessionId,
    currentSessionKey,
    effectiveSessionDirectory,
}: {
    active: boolean;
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
        suspendPartUpdates: Boolean(suspendedMessageId),
        suspendPartUpdatesForMessageId: suspendedMessageId,
    });
    const allMessages = React.useMemo(() => {
        if (!currentSessionId) return EMPTY_MESSAGES;
        return isPageWaiting ? holdPendingSynthetic(sessionMessageRecords) : sessionMessageRecords;
    }, [currentSessionId, isPageWaiting, sessionMessageRecords]);
    const { key, activity, conversation } = useLeadView(currentSessionId, effectiveSessionDirectory);
    const live = useSessionSelector(conversation ? currentSessionId : null, effectiveSessionDirectory, selectPublished);
    const published = useGlobalSessionsStore((state) => live === undefined && conversation && currentSessionId
        ? leadPublications(state.entityById.get(currentSessionId)?.metadata) : live ?? undefined);
    const ids = React.useMemo(() => conversation && suspendedMessageId ? [suspendedMessageId] : [], [conversation, suspendedMessageId]);
    const streaming = useSessionPartsForMessages(ids, effectiveSessionDirectory, sameContent);
    const records = React.useMemo(() => {
        const parts = streaming[ids[0]];
        if (!parts?.length) return allMessages;
        return allMessages.map((record) => record.info.id === ids[0] ? { ...record, parts } : record);
    }, [allMessages, ids, streaming]);
    const needsBlocks = React.useMemo(() => conversation && records.some((record) =>
        record.info.role === 'assistant' && record.parts.some(mayHaveReplyBlock)), [conversation, records]);
    const reader = useOnDemandValue(needsBlocks, loadBlocks, keepPages);
    const guests = useGuestsStore((state) => needsBlocks ? state.guests : undefined);
    const blocks = React.useMemo(() => guests ? reader?.(guests) : undefined, [guests, reader]);
    const projection = React.useMemo(() => conversation ? leadConversation(records, published, blocks) : null, [conversation, records, published, blocks]);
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
        activityKey: activity ? key : null,
        projection,
        allMessages,
        hasRenderableSessionSnapshot,
        sessionMessages,
        sessionMessageLoadState,
        historyMeta,
    };
};
