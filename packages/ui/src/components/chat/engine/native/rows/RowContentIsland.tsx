import React from 'react';

import TurnItem from '../../../components/TurnItem';
import { TurnFold, TurnPagesRow } from '../../../components/LiveTurnActivity';
import { useTurnFoldContexts } from '../../../components/useTurnFold';
import { LiveFinalActivityContext, LiveTurnHoistedPagesContext, ShownPartStreamPhaseContext } from '../../../components/liveActivityContext';
import { MessageSliceContext } from '../../../message/messageSliceContext';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import { turnMessageState } from '../../../timeline/turnMessageRows';
import type { RenderRow, TurnEntry } from '../../../timeline/types';
import { UngroupedMessageRow } from '../../../timeline/UngroupedMessageRow';
import { useTurnMessageRenderer } from '../../../timeline/useTurnMessageRenderer';
import type { ChatMessageEntry } from '../../../lib/turns/types';

export type TurnKindRow = Exclude<RenderRow, { kind: 'ungrouped' }>;

type TurnContentProps = { row: TurnKindRow; entry: TurnEntry; env: TimelineRowContextValue; live: boolean };

export const TurnRowContent = React.memo(({ row, entry, env, live }: TurnContentProps) => {
    const { turn } = entry;
    const activeStreamingMessageId = live ? env.activeStreamingMessageId : null;
    const { renderMessage, streamPhaseOf } = useTurnMessageRenderer({
        turn,
        isLastTurn: entry.isLastTurn,
        nextEntryFirstMessage: entry.nextEntryFirstMessage,
        sessionIsWorking: live && env.sessionIsWorking,
        scrollToBottom: env.scrollToBottom,
        shouldAnimateUserMessage: env.shouldAnimateUserMessage,
        onUserAnimationConsumed: env.onUserAnimationConsumed,
        activeStreamingMessageId,
        activeStreamingPhase: live ? env.activeStreamingPhase : null,
        reviewTransferDirection: env.reviewTransferDirection,
    });
    const isActivityExpanded = env.turnExpansion.get(turn.turnId) === true;
    const hasLaterAssistant = entry.hasLaterAssistant === true;
    const foldContexts = useTurnFoldContexts(turn, hasLaterAssistant, isActivityExpanded, row.finalMessageId);
    const toggleActivity = React.useCallback(() => env.onToggleTurnActivity(turn.turnId), [env, turn.turnId]);

    if (row.kind === 'turn-head') {
        return <TurnItem turn={turn} gapBelow={row.gapBelow} sessionPrompt={row.sessionPrompt} renderMessage={renderMessage} />;
    }

    let content: React.ReactNode = null;
    if (row.kind === 'turn-fold') {
        content = (
            <TurnFold turn={turn} hasLaterAssistant={hasLaterAssistant} expanded={isActivityExpanded}
                closed={env.turnExpansion.get(turn.turnId) === false} finalMessageId={row.finalMessageId} onToggle={toggleActivity} renderMessage={renderMessage} />
        );
    } else if (row.kind === 'turn-pages') {
        content = <TurnPagesRow turn={turn} />;
    } else if (row.kind === 'turn-message') {
        const message: ChatMessageEntry | undefined = turnMessageState(turn, activeStreamingMessageId).assistantById.get(row.messageId);
        if (message) {
            content = (
                <MessageSliceContext.Provider value={row.slice}>
                    {row.final ? (
                        <LiveFinalActivityContext.Provider value={foldContexts.finalContext}>
                            {renderMessage(message)}
                        </LiveFinalActivityContext.Provider>
                    ) : renderMessage(message)}
                </MessageSliceContext.Provider>
            );
        }
    }
    return (
        <ShownPartStreamPhaseContext.Provider value={streamPhaseOf}>
            {row.underFold ? (
                <LiveTurnHoistedPagesContext.Provider value={foldContexts.hoistedPages}>{content}</LiveTurnHoistedPagesContext.Provider>
            ) : content}
        </ShownPartStreamPhaseContext.Provider>
    );
});
TurnRowContent.displayName = 'TurnRowContent';

type UngroupedContentProps = { entry: Extract<RenderRow['entry'], { kind: 'ungrouped' }>; env: TimelineRowContextValue; live: boolean };

export const UngroupedRowContent = React.memo(({ entry, env, live }: UngroupedContentProps) => (
    <UngroupedMessageRow
        message={entry.message}
        nextMessage={entry.nextMessage}
        isFirstRow={entry.isFirstRow}
        scrollToBottom={env.scrollToBottom}
        shouldAnimateUserMessage={env.shouldAnimateUserMessage}
        onUserAnimationConsumed={env.onUserAnimationConsumed}
        activeStreamingMessageId={live ? env.activeStreamingMessageId : null}
        activeStreamingPhase={live ? env.activeStreamingPhase : null}
        reviewTransferDirection={env.reviewTransferDirection}
    />
));
UngroupedRowContent.displayName = 'UngroupedRowContent';
