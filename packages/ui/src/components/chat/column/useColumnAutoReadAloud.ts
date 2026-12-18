import React from 'react';
import type { Message, Part } from '@/lib/opencode/model';
import { useConfigStore } from '@/stores/useConfigStore';
import { useMessageTTS } from '@/hooks/useMessageTTS';
import { useAutoReadAloud } from '@/hooks/useAutoReadAloud';
import { findLatestCompletedReply } from '@/lib/messages/latestReply';
import type { Conversation } from '@/lib/voice/conversation';
import { useConversationReply } from '@/hooks/useConversation';

export const useColumnAutoReadAloud = ({
    conversation,
    pinned,
    currentSessionKey,
    ready,
    sessionIsWorking,
    sessionStatusType,
    sessionMessages,
    olderCompletedReplyIds,
}: {
    conversation?: Conversation | null;
    pinned: boolean;
    currentSessionKey: string | null;
    ready: boolean;
    sessionIsWorking: boolean;
    sessionStatusType: string | undefined;
    sessionMessages: Array<{ info: Message; parts: Part[] }>;
    olderCompletedReplyIds: Parameters<typeof useAutoReadAloud>[0]['olderCompletedReplyIds'];
}): void => {
    const latestCompletedReply = React.useMemo(
        () => findLatestCompletedReply(sessionMessages),
        [sessionMessages],
    );
    const autoReadAloudEnabled = useConfigStore((state) => state.autoReadAloudEnabled);
    const { play: playAutoReadAloud } = useMessageTTS(latestCompletedReply?.messageId);
    const sessionIsActive = sessionIsWorking
        || sessionStatusType === 'busy'
        || sessionStatusType === 'retry';
    useConversationReply(conversation ?? null, ready ? latestCompletedReply : null, sessionMessages);
    useAutoReadAloud({
        sessionKey: currentSessionKey ?? '',
        ready,
        sessionIsActive,
        reply: latestCompletedReply,
        history: sessionMessages,
        olderCompletedReplyIds,
        enabled: autoReadAloudEnabled && !pinned && !conversation,
        play: playAutoReadAloud,
    });
};
