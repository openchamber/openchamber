import type { Message } from '@/lib/opencode/model';
import { readPromptOrigin } from '@/lib/opencode/prompt-origin';
import { readSessionNotice } from '@/lib/opencode/session-notices';
import { isSkippedTimelineMessage } from '../timelineRoles';
import { isLeadBoundary } from '@/lib/leadConversation';
import { isUserReply } from './exchanges';
import { getLiveFinalMessage } from './liveActivity';
import type { ChatMessageEntry, TurnRecord } from './types';

export type TimelineEntry =
    | {
        kind: 'ungrouped';
        key: string;
        message: ChatMessageEntry;
        nextMessage?: ChatMessageEntry;
        isFirstRow?: boolean;
    }
    | {
        kind: 'turn';
        key: string;
        turn: TurnRecord;
        isLastTurn: boolean;
        hasLaterAssistant?: boolean;
        nextEntryFirstMessage?: ChatMessageEntry;
        carriesOn?: boolean;
        footerMovesOn?: boolean;
    };

type HistoryEntriesInput = {
    staticTurns: readonly TurnRecord[];
    lastTurnId: string | null;
    turnsWithLaterAssistant: ReadonlySet<string>;
    messages: readonly ChatMessageEntry[];
    ungroupedMessageIds: ReadonlySet<string>;
    hasStreamingTurn: boolean;
    trailingEntryFirstMessage: ChatMessageEntry | undefined;
    trailingTurnAwaitsAnswer?: boolean;
    trailingWakeReplier?: string;
    sessionPromptsAreOwn?: boolean;
};

const replierOf = (info: Message | undefined): string | undefined => (
    info?.role === 'assistant' ? [info.agent, info.providerID, info.modelID, info.variant?.trim() ?? ''].join('\u0000') : undefined
);

const opensByUser = (turn: TurnRecord, sessionPromptsAreOwn: boolean): boolean => {
    const { info } = turn.userMessage;
    if (info.role === 'user') return sessionPromptsAreOwn || readPromptOrigin(info) === undefined;
    return info.role === 'compaction' || isUserReply(turn);
};

export const wakeReplierOf = (turn: TurnRecord, sessionPromptsAreOwn: boolean): string | undefined => {
    if (opensByUser(turn, sessionPromptsAreOwn) || isLeadBoundary(turn.userMessage.info)) return undefined;
    const last = turn.assistantMessages.at(-1)?.info;
    const drawsFooter = getLiveFinalMessage(turn.assistantMessages) !== undefined || (last?.role === 'assistant' && last.error !== undefined);
    return drawsFooter ? replierOf(turn.assistantMessages[0]?.info) : undefined;
};

const answeredBy = (turn: TurnRecord): string | undefined => {
    const last = turn.assistantMessages.at(-1)?.info;
    return last?.role === 'assistant' && last.finish === 'stop' ? replierOf(last) : undefined;
};

export const findFirstVisibleMessageId = (messages: readonly ChatMessageEntry[]): string | undefined => (
    messages.find((message) => !isSkippedTimelineMessage(message.info) || readSessionNotice(message.info))?.info.id
);

const entryFirstMessage = (entry: TimelineEntry): ChatMessageEntry => (
    entry.kind === 'turn' ? entry.turn.userMessage : entry.message
);

const orderHistoryEntries = ({
    staticTurns,
    lastTurnId,
    turnsWithLaterAssistant,
    messages,
    ungroupedMessageIds,
    hasStreamingTurn,
}: HistoryEntriesInput): TimelineEntry[] => {
    const turnEntries: TimelineEntry[] = staticTurns.map((turn) => ({
        kind: 'turn',
        key: `turn:${turn.turnId}`,
        turn,
        isLastTurn: turn.turnId === lastTurnId,
        hasLaterAssistant: turnsWithLaterAssistant.has(turn.turnId),
    }));
    if (ungroupedMessageIds.size === 0) return turnEntries;

    const turnEntryByUserMessageId = new Map<string, TimelineEntry>();
    for (const entry of turnEntries) {
        turnEntryByUserMessageId.set(entryFirstMessage(entry).info.id, entry);
    }

    const firstVisibleMessageId = findFirstVisibleMessageId(messages);
    const ordered: TimelineEntry[] = [];
    messages.forEach((message, index) => {
        const turnEntry = turnEntryByUserMessageId.get(message.info.id);
        if (turnEntry) {
            ordered.push(turnEntry);
            return;
        }
        if (!ungroupedMessageIds.has(message.info.id)) return;
        if (!hasStreamingTurn && index === messages.length - 1) return;
        ordered.push({
            kind: 'ungrouped',
            key: `msg:${message.info.id}`,
            message,
            nextMessage: index < messages.length - 1 ? messages[index + 1] : undefined,
            isFirstRow: message.info.id === firstVisibleMessageId,
        });
    });
    return ordered;
};

const endsBetweenSteps = (turn: TurnRecord): boolean => {
    const last = turn.assistantMessages.at(-1)?.info;
    return last?.role === 'assistant' && last.finish === 'tool-calls';
};

const isSameEntry = (previous: TimelineEntry, next: TimelineEntry): boolean => {
    if (previous.kind === 'turn' && next.kind === 'turn') {
        return previous.turn === next.turn
            && previous.isLastTurn === next.isLastTurn
            && previous.hasLaterAssistant === next.hasLaterAssistant
            && previous.nextEntryFirstMessage === next.nextEntryFirstMessage
            && previous.carriesOn === next.carriesOn
            && previous.footerMovesOn === next.footerMovesOn;
    }
    if (previous.kind === 'ungrouped' && next.kind === 'ungrouped') {
        return previous.message === next.message
            && previous.nextMessage === next.nextMessage
            && previous.isFirstRow === next.isFirstRow;
    }
    return false;
};

export const buildHistoryEntries = (
    input: HistoryEntriesInput,
    previous: TimelineEntry[],
): TimelineEntry[] => {
    const ordered = orderHistoryEntries(input);
    const previousByKey = new Map<string, TimelineEntry>();
    for (const entry of previous) previousByKey.set(entry.key, entry);

    let unchanged = ordered.length === previous.length;
    const entries = ordered.map((entry, index) => {
        let next = entry;
        if (entry.kind === 'turn') {
            const following = ordered[index + 1];
            const nextEntryFirstMessage = following ? entryFirstMessage(following) : input.trailingEntryFirstMessage;
            const carriesOn = !following && input.trailingTurnAwaitsAnswer === true && nextEntryFirstMessage?.info.role === 'user' && endsBetweenSteps(entry.turn);
            const nextReplier = following ? (following.kind === 'turn' ? wakeReplierOf(following.turn, input.sessionPromptsAreOwn === true) : undefined) : input.trailingWakeReplier;
            const footerMovesOn = nextReplier !== undefined && nextReplier === answeredBy(entry.turn);
            if (nextEntryFirstMessage) {
                const withNext: Extract<TimelineEntry, { kind: 'turn' }> = { ...entry, nextEntryFirstMessage };
                if (carriesOn) withNext.carriesOn = true;
                if (footerMovesOn) withNext.footerMovesOn = true;
                next = withNext;
            }
        }
        const reusable = previousByKey.get(next.key);
        if (reusable && isSameEntry(reusable, next)) next = reusable;
        if (next !== previous[index]) unchanged = false;
        return next;
    });
    return unchanged ? previous : entries;
};
