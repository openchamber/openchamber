import React from 'react';

import type { ChatMessageEntry, TurnRecord } from '../lib/turns/types';
import type { ReviewTransferDirection } from '@/lib/reviewFlow';
import type { StreamPhase } from '../message/types';
import { MessageRow } from './MessageRow';
import { messageRowInputs, turnMessageState } from './turnMessageRows';

export interface TurnRendererInput {
    turn: TurnRecord;
    isLastTurn: boolean;
    nextEntryFirstMessage?: ChatMessageEntry;
    sessionIsWorking: boolean;
    scrollToBottom?: () => void;
    shouldAnimateUserMessage: (message: ChatMessageEntry) => boolean;
    onUserAnimationConsumed: (messageId: string) => void;
    activeStreamingMessageId?: string | null;
    activeStreamingPhase?: StreamPhase | null;
    reviewTransferDirection?: ReviewTransferDirection | null;
}

export const useTurnMessageRenderer = ({
    turn,
    isLastTurn,
    nextEntryFirstMessage,
    sessionIsWorking,
    scrollToBottom,
    shouldAnimateUserMessage,
    onUserAnimationConsumed,
    activeStreamingMessageId,
    activeStreamingPhase,
    reviewTransferDirection,
}: TurnRendererInput) => {
    const state = turnMessageState(turn, activeStreamingMessageId);
    const { streamingAssistantMessageId } = state;
    const streamPhaseOf = React.useCallback((messageId: string): StreamPhase => {
        const message = turn.assistantMessages.find((assistant) => assistant.info.id === messageId);
        if (message?.info.role === 'assistant' && (message.info.time.completed ?? 0) > 0) return 'completed';
        return messageId === streamingAssistantMessageId ? activeStreamingPhase ?? 'streaming' : 'completed';
    }, [activeStreamingPhase, streamingAssistantMessageId, turn.assistantMessages]);

    const renderMessage = React.useCallback(
        (message: ChatMessageEntry) => (
            <MessageRow
                key={message.info.id}
                message={message}
                {...messageRowInputs(turn, state, message, { isLastTurn, nextEntryFirstMessage, sessionIsWorking, activeStreamingPhase })}
                reviewTransferDirection={reviewTransferDirection}
                animateUserOnMount={shouldAnimateUserMessage(message)}
                onUserAnimationConsumed={onUserAnimationConsumed}
                scrollToBottom={scrollToBottom}
            />
        ),
        [turn, state, isLastTurn, nextEntryFirstMessage, sessionIsWorking, activeStreamingPhase, reviewTransferDirection, shouldAnimateUserMessage, onUserAnimationConsumed, scrollToBottom],
    );

    return { renderMessage, streamPhaseOf };
};
