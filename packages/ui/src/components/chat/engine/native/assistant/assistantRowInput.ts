import { finalActivityContentId } from '../../../components/useTurnFold';
import { getShownPages } from '../../../lib/turns/liveActivity';
import type { ChatMessageEntry, TurnRecord } from '../../../lib/turns/types';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import { messageRowInputs, turnMessageState } from '../../../timeline/turnMessageRows';
import type { RenderEntry, RenderRow, TurnEntry } from '../../../timeline/types';
import type { AssistantMessageInput } from './assistantMessage';

const foldPages = new WeakMap<TurnRecord, { final: ChatMessageEntry | undefined; pages: ReturnType<typeof getShownPages>; ids: ReadonlySet<string> }>();

export function foldActivityOf(turn: TurnRecord, finalMessageId?: string) {
    const final = finalMessageId ? turn.assistantMessages.find(({ info }) => info.id === finalMessageId) : undefined;
    let shown = foldPages.get(turn);
    if (!shown || shown.final !== final) {
        const pages = getShownPages(turn.assistantMessages, final);
        shown = { final, pages, ids: new Set(pages.map((part) => part.id)) };
        foldPages.set(turn, shown);
    }
    return shown;
}

export function turnAssistantInputs(entry: TurnEntry, env: TimelineRowContextValue, isLive: boolean) {
    const phase = isLive ? env.activeStreamingPhase : null;
    const state = turnMessageState(entry.turn, isLive ? env.activeStreamingMessageId : null);
    const shownPartStreamPhase = (messageId: string) => {
        const owner = state.assistantById.get(messageId)?.info;
        if (owner?.role === 'assistant' && (owner.time.completed ?? 0) > 0) return 'completed';
        return messageId === state.streamingAssistantMessageId ? phase ?? 'streaming' : 'completed';
    };
    const messageInputs = (message: ChatMessageEntry): AssistantMessageInput => ({
        message,
        ...messageRowInputs(entry.turn, state, message, {
            isLastTurn: entry.isLastTurn,
            nextEntryFirstMessage: entry.nextEntryFirstMessage,
            sessionIsWorking: isLive && env.sessionIsWorking,
            activeStreamingPhase: phase,
        }),
        reviewTransferDirection: env.reviewTransferDirection,
        shownPartStreamPhase,
    });
    return { state, messageInputs, shownPartStreamPhase };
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
    const { turn } = entry;
    const { state, messageInputs } = turnAssistantInputs(entry, env, isLive);
    const message = state.assistantById.get(row.messageId);
    if (!message || message.info.role !== 'assistant') return;
    const result: AssistantMessageInput = { ...messageInputs(message), slice: row.slice };
    if (row.final || row.underFold) {
        const shown = foldActivityOf(turn, row.finalMessageId);
        const { final } = shown;
        if (row.underFold) result.hoistedPages = shown.ids;
        if (row.final && final) {
            result.liveFinalActivity = {
                messageId: final.info.id,
                expanded: env.turnExpansion.get(turn.turnId) === true,
                contentId: finalActivityContentId(turn.turnId),
                pages: shown.pages,
            };
        }
    }
    return result;
}
