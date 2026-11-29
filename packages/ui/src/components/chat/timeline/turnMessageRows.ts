import { earlierAssistantText } from '../lib/turns/earlierAssistantText';
import { isEmptyTextPart } from '../message/partUtils';
import { areOptionalRenderRelevantMessagesEqual, areRelevantTurnGroupingContextsEqual, areRenderRelevantMessagesEqual } from '../message/renderCompare';
import type { ChatMessageEntry, TurnGroupingContext, TurnRecord } from '../lib/turns/types';
import type { StreamPhase } from '../message/types';
import { resolveMessageRole } from './messageRole';
import type { RenderRow, TurnEntry } from './types';

const isAssistantMessageCompleted = (message: ChatMessageEntry): boolean => {
    const info = message.info as { time?: { completed?: unknown }; status?: unknown };
    const completed = info.time?.completed;
    const status = info.status;
    if (typeof completed !== 'number' || completed <= 0) {
        return false;
    }
    if (typeof status === 'string') {
        return status === 'completed';
    }
    return true;
};

export type TurnMessageState = {
    streamingAssistantMessageId: string | null;
    streamingMessageCompleted: boolean;
    earlierText: string[];
    assistantIndexById: Map<string, number>;
    assistantById: Map<string, ChatMessageEntry>;
    activityOwnerMessageId: string | undefined;
    answerTextOpenerId: string | undefined;
    snapshotTurnId: string | undefined;
    groupingBase: {
        summaryBody: string | undefined;
        headerMessageId: string | undefined;
        changedFiles: TurnRecord['changedFiles'];
        userMessageCreatedAt: number | undefined;
        assistantVariant: string | undefined;
    };
};

const states = new WeakMap<TurnRecord, Map<string | null, TurnMessageState>>();

const buildTurnMessageState = (turn: TurnRecord, activeStreamingMessageId: string | null): TurnMessageState => {
    const { assistantMessages } = turn;
    let streamingAssistantMessageId: string | null = null;
    if (activeStreamingMessageId && assistantMessages.some((assistant) => assistant.info.id === activeStreamingMessageId)) {
        streamingAssistantMessageId = activeStreamingMessageId;
    } else {
        for (let index = assistantMessages.length - 1; index >= 0; index -= 1) {
            if (!isAssistantMessageCompleted(assistantMessages[index])) {
                streamingAssistantMessageId = assistantMessages[index].info.id;
                break;
            }
        }
    }
    const streamingMessage = assistantMessages.find((assistant) => assistant.info.id === streamingAssistantMessageId);
    const assistantIndexById = new Map<string, number>();
    const assistantById = new Map<string, ChatMessageEntry>();
    assistantMessages.forEach((assistant, index) => {
        assistantIndexById.set(assistant.info.id, index);
        if (!assistantById.has(assistant.info.id)) assistantById.set(assistant.info.id, assistant);
    });
    const turnIsInActiveStream = Boolean(streamingAssistantMessageId) && (
        turn.userMessage.info.id === streamingAssistantMessageId || assistantIndexById.has(streamingAssistantMessageId ?? '')
    );
    const userCreatedAt = (turn.userMessage.info.time as { created?: number } | undefined)?.created;
    let assistantVariant: string | undefined;
    for (const entry of assistantMessages) {
        const variant = entry.info.role === 'assistant' ? entry.info.variant?.trim() : undefined;
        if (variant) {
            assistantVariant = variant;
            break;
        }
    }
    return {
        streamingAssistantMessageId,
        streamingMessageCompleted: streamingMessage?.info.role === 'assistant' && (streamingMessage.info.time.completed ?? 0) > 0,
        earlierText: earlierAssistantText(assistantMessages),
        assistantIndexById,
        assistantById,
        activityOwnerMessageId: turnIsInActiveStream && streamingAssistantMessageId ? streamingAssistantMessageId : assistantMessages[0]?.info.id,
        answerTextOpenerId: assistantMessages.find((entry) => entry.parts.some((part) => part.type === 'text' && !isEmptyTextPart(part)))?.info.id,
        snapshotTurnId: turn.userMessage.info.role === 'user' ? turn.turnId : undefined,
        groupingBase: {
            summaryBody: turn.summaryText,
            headerMessageId: turn.headerMessageId,
            changedFiles: turn.changedFiles,
            userMessageCreatedAt: typeof userCreatedAt === 'number' ? userCreatedAt : undefined,
            assistantVariant,
        },
    };
};

export const turnMessageState = (turn: TurnRecord, activeStreamingMessageId: string | null | undefined): TurnMessageState => {
    const key = activeStreamingMessageId ?? null;
    let byActive = states.get(turn);
    if (!byActive) {
        byActive = new Map();
        states.set(turn, byActive);
    }
    let state = byActive.get(key);
    if (!state) {
        state = buildTurnMessageState(turn, key);
        byActive.set(key, state);
    }
    return state;
};

export type MessageRowInputs = {
    nextMessage: ChatMessageEntry | undefined;
    turnGroupingContext: TurnGroupingContext | undefined;
    assistantHeaderMessageId: string | undefined;
    isInActiveTurn: boolean;
    activeStreamingPhase: StreamPhase | null;
};

type RowSettings = {
    isLastTurn: boolean;
    nextEntryFirstMessage?: ChatMessageEntry;
    sessionIsWorking: boolean;
    activeStreamingPhase?: StreamPhase | null;
};

export const messageRowInputs = (turn: TurnRecord, state: TurnMessageState, message: ChatMessageEntry, settings: RowSettings): MessageRowInputs => {
    const assistantIndex = state.assistantIndexById.get(message.info.id) ?? -1;
    const isAssistantMessage = assistantIndex >= 0;
    const isFirstAssistant = assistantIndex === 0;
    const isLastAssistant = assistantIndex === turn.assistantMessages.length - 1;
    const isActivityOwner = Boolean(state.activityOwnerMessageId) && message.info.id === state.activityOwnerMessageId;
    const shouldAttachFullTurnContext = isActivityOwner || isFirstAssistant || isLastAssistant;
    const streaming = state.streamingAssistantMessageId;
    return {
        nextMessage: isAssistantMessage && isLastAssistant ? settings.nextEntryFirstMessage : undefined,
        turnGroupingContext: isAssistantMessage
            ? {
                turnId: turn.turnId,
                snapshotTurnId: state.snapshotTurnId,
                isFirstAssistantInTurn: isFirstAssistant,
                isLastAssistantInTurn: isLastAssistant,
                opensAnswerText: message.info.id === state.answerTextOpenerId,
                earlierAssistantText: isLastAssistant && state.earlierText.length > 0 ? state.earlierText : undefined,
                isLatestTurn: settings.isLastTurn,
                isWorking: settings.isLastTurn && settings.sessionIsWorking && message.info.id === streaming,
                hasTools: turn.hasTools,
                hasReasoning: turn.hasReasoning,
                ...(shouldAttachFullTurnContext ? state.groupingBase : {}),
            } satisfies TurnGroupingContext
            : undefined,
        assistantHeaderMessageId: turn.assistantMessages[0]?.info.id ?? turn.headerMessageId,
        isInActiveTurn: Boolean(streaming) && message.info.id === streaming,
        activeStreamingPhase: message.info.id === streaming ? settings.activeStreamingPhase ?? null : null,
    };
};

export type TurnMessageRowProps = {
    row: Exclude<RenderRow, { kind: 'ungrouped' }>;
    entry: TurnEntry;
    sessionIsWorking: boolean;
    activeStreamingMessageId?: string | null;
    activeStreamingPhase?: StreamPhase | null;
};

type RowView = { message: ChatMessageEntry; state: TurnMessageState; inputs: MessageRowInputs } | null;

const rowView = (props: TurnMessageRowProps): RowView => {
    if (props.row.kind !== 'turn-message') return null;
    const { turn } = props.entry;
    const messageId = props.row.messageId;
    const state = turnMessageState(turn, props.activeStreamingMessageId);
    const message = state.assistantById.get(messageId);
    if (!message) return null;
    return {
        message,
        state,
        inputs: messageRowInputs(turn, state, message, {
            isLastTurn: props.entry.isLastTurn,
            nextEntryFirstMessage: props.entry.nextEntryFirstMessage,
            sessionIsWorking: props.sessionIsWorking,
            activeStreamingPhase: props.activeStreamingPhase,
        }),
    };
};

export const isSameTurnMessageRow = (prev: TurnMessageRowProps, next: TurnMessageRowProps): boolean => {
    const { row } = next;
    if (row !== prev.row || row.kind !== 'turn-message' || row.final || row.underFold) return false;
    if (prev.entry.turn.turnId !== next.entry.turn.turnId) return false;
    const before = rowView(prev);
    const after = rowView(next);
    if (!before || !after) return before === after;
    if (resolveMessageRole(after.message) === 'user' || resolveMessageRole(before.message) === 'user') return false;
    if (before.state.streamingAssistantMessageId !== after.state.streamingAssistantMessageId) return false;
    if (before.state.streamingMessageCompleted !== after.state.streamingMessageCompleted) return false;
    const a = before.inputs;
    const b = after.inputs;
    return areRenderRelevantMessagesEqual(before.message, after.message)
        && areOptionalRenderRelevantMessagesEqual(a.nextMessage, b.nextMessage)
        && areRelevantTurnGroupingContextsEqual(a.turnGroupingContext, b.turnGroupingContext, after.message.info.id, false)
        && a.assistantHeaderMessageId === b.assistantHeaderMessageId
        && a.isInActiveTurn === b.isInActiveTurn
        && a.activeStreamingPhase === b.activeStreamingPhase;
};
