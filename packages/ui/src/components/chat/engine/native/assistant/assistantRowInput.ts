import { getShownPages } from '../../../lib/turns/liveActivity';
import type { TurnRecord } from '../../../lib/turns/types';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import { messageRowInputs, turnMessageState } from '../../../timeline/turnMessageRows';
import type { RenderEntry, RenderRow } from '../../../timeline/types';
import type { AssistantMessageInput } from './assistantMessage';

const shownPageIds = new WeakMap<TurnRecord, ReadonlySet<string>>();

export function shownPageIdsOf(turn: TurnRecord): ReadonlySet<string> {
    let ids = shownPageIds.get(turn);
    if (!ids) {
        ids = new Set(getShownPages(turn.assistantMessages).map((part) => part.id));
        shownPageIds.set(turn, ids);
    }
    return ids;
}

export function assistantRowInput(row: RenderRow, entry: RenderEntry, env: TimelineRowContextValue, isLive: boolean): AssistantMessageInput | undefined {
    const activeId = isLive ? env.activeStreamingMessageId : null;
    const phase = isLive ? env.activeStreamingPhase : null;
    if (entry.kind === 'ungrouped') {
        const { message, nextMessage } = entry;
        if (message.info.role !== 'assistant') return;
        const isInActiveTurn = message.info.id === activeId;
        return {
            message, nextMessage, isInActiveTurn, activeStreamingPhase: isInActiveTurn ? phase : null,
            reviewTransferDirection: env.reviewTransferDirection,
        };
    }
    if (row.kind !== 'turn-message') return;
    const state = turnMessageState(entry.turn, activeId);
    const message = state.assistantById.get(row.messageId);
    if (!message || message.info.role !== 'assistant') return;
    return {
        message,
        ...messageRowInputs(entry.turn, state, message, {
            isLastTurn: entry.isLastTurn,
            nextEntryFirstMessage: entry.nextEntryFirstMessage,
            footerMovesOn: entry.footerMovesOn,
            sessionIsWorking: isLive && env.sessionIsWorking,
            activeStreamingPhase: phase,
        }),
        reviewTransferDirection: env.reviewTransferDirection,
        slice: row.slice,
        rollingPreview: row.rollingPreview,
    };
}
