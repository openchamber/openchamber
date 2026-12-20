import React from 'react';
import { toast } from '@/components/ui';
import { isOpencodeNotFound, opencodeClient } from '@/lib/opencode/client';
import { useChatTimelineScroll, type LinkedMessageState } from '@/hooks/useChatTimelineScroll';
import { useI18n } from '@/lib/i18n';
import type { MessageListHandle } from '../MessageList';
import type { UseChatTimelineControllerResult } from '../hooks/useChatTimelineController';
import type { TimelineRevealGate } from '../timelineRevealGate';
import { markPinnedMessageMissing } from '@/hooks/usePinnedMessageLabels';
import { useTranscriptTopEdgeHold } from '@/hooks/useTranscriptTopEdgeHold';

const CHAT_FORCE_SCROLL_BOTTOM_EVENT = 'openchamber:chat-force-scroll-bottom';

export const useColumnTimelineScroll = ({
    pinned,
    currentSessionId,
    currentSessionKey,
    effectiveSessionDirectory,
    composerOverlayHeight,
    messageListRef,
    sessionIsWorking,
    revealGate,
}: {
    pinned: boolean;
    currentSessionId: string | null;
    currentSessionKey: string | null;
    effectiveSessionDirectory: string | undefined;
    composerOverlayHeight: number;
    messageListRef: React.RefObject<MessageListHandle | null>;
    sessionIsWorking: boolean;
    revealGate: TimelineRevealGate;
}) => {
    const { t } = useI18n();
    const activeTurnChangeRef = React.useRef<(turnId: string | null) => void>(() => {});
    const handleActiveTurnChange = React.useCallback((turnId: string | null) => {
        activeTurnChangeRef.current(turnId);
    }, []);
    const loadHistoryUntilMessageRef = React.useRef<UseChatTimelineControllerResult['loadHistoryUntilMessage']>(async () => false);
    const currentSessionKeyRef = React.useRef(currentSessionKey);
    currentSessionKeyRef.current = currentSessionKey;
    const loadHistoryUntilMessage = React.useCallback<UseChatTimelineControllerResult['loadHistoryUntilMessage']>(
        (messageId, options) => loadHistoryUntilMessageRef.current(messageId, options),
        [],
    );
    const showUndrawnMessageRef = React.useRef<((messageId: string) => boolean) | null>(null);
    const handleLinkedMessageMissing = React.useCallback((messageId?: string, showHidden?: boolean) => {
        if (messageId && showHidden && showUndrawnMessageRef.current?.(messageId)) return;
        toast.info(t('chat.messageLink.notFound'));
    }, [t]);
    const checkLinkedMessage = React.useCallback(async (messageId: string): Promise<LinkedMessageState> => {
        if (!currentSessionId) return 'unknown';
        try {
            await opencodeClient.getSessionMessage(currentSessionId, messageId, effectiveSessionDirectory);
            return 'exists';
        } catch (error) {
            if (!isOpencodeNotFound(error)) return 'unknown';
            markPinnedMessageMissing(currentSessionId, messageId);
            return 'missing';
        }
    }, [currentSessionId, effectiveSessionDirectory]);
    const scroll = useChatTimelineScroll({
        currentSessionId,
        currentSessionKey,
        composerOverlayHeight,
        messageListRef,
        loadHistoryUntilMessage,
        checkLinkedMessage,
        onLinkedMessageMissing: handleLinkedMessageMissing,
        sessionIsWorking,
        pinned,
        revealGate,
        onActiveTurnChange: handleActiveTurnChange,
    });
    const { goToBottom } = scroll;
    useTranscriptTopEdgeHold(scroll.scrollNode, scroll.isPinned && !scroll.userOwnsScroll);

    React.useEffect(() => {
        if (typeof window === 'undefined' || !currentSessionId) return;

        const handleForceScrollBottom = (event: Event) => {
            const customEvent = event as CustomEvent<{ sessionId?: string }>;
            if (customEvent.detail?.sessionId && customEvent.detail.sessionId !== currentSessionId) return;
            goToBottom('instant');
        };

        window.addEventListener(CHAT_FORCE_SCROLL_BOTTOM_EVENT, handleForceScrollBottom as EventListener);
        return () => {
            window.removeEventListener(CHAT_FORCE_SCROLL_BOTTOM_EVENT, handleForceScrollBottom as EventListener);
        };
    }, [currentSessionId, goToBottom]);

    return {
        ...scroll,
        activeTurnChangeRef,
        loadHistoryUntilMessageRef,
        currentSessionKeyRef,
        checkLinkedMessage,
        handleLinkedMessageMissing,
        showUndrawnMessageRef,
    };
};
