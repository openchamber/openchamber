import { z } from 'zod';
import { earlierAssistantText } from '../lib/turns/earlierAssistantText';
import { isEmptyTextPart } from '../message/partUtils';
import type { ChatMessageEntry, TurnGroupingContext, TurnRecord } from '../lib/turns/types';
import type { StreamPhase } from '../message/types';

const LegacyStatus = z.string();

const isAssistantMessageCompleted = ({ info }: ChatMessageEntry): boolean => {
    if (info.role !== 'assistant' || !(info.time.completed && info.time.completed > 0)) return false;
    const status = 'status' in info ? LegacyStatus.safeParse(info.status).data : undefined;
    return status === undefined || status === 'completed';
};

type TurnMessageState = {
    streamingAssistantMessageId: string | null;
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
    const assistantIndexById = new Map<string, number>();
    const assistantById = new Map<string, ChatMessageEntry>();
    assistantMessages.forEach((assistant, index) => {
        assistantIndexById.set(assistant.info.id, index);
        if (!assistantById.has(assistant.info.id)) assistantById.set(assistant.info.id, assistant);
    });
    const turnIsInActiveStream = Boolean(streamingAssistantMessageId) && (
        turn.userMessage.info.id === streamingAssistantMessageId || assistantIndexById.has(streamingAssistantMessageId ?? '')
    );
    const userCreatedAt = turn.userMessage.info.time?.created;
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
            userMessageCreatedAt: userCreatedAt,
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

type MessageRowInputs = {
    nextMessage: ChatMessageEntry | undefined;
    turnGroupingContext: TurnGroupingContext | undefined;
    assistantHeaderMessageId: string | undefined;
    isInActiveTurn: boolean;
    activeStreamingPhase: StreamPhase | null;
};

type RowSettings = {
    isLastTurn: boolean;
    nextEntryFirstMessage?: ChatMessageEntry;
    footerMovesOn?: boolean;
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
    let turnGroupingContext: TurnGroupingContext | undefined;
    if (isAssistantMessage) {
        turnGroupingContext = {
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
        };
        if (isLastAssistant && settings.footerMovesOn) turnGroupingContext.footerMovesOn = true;
        if (shouldAttachFullTurnContext) Object.assign(turnGroupingContext, state.groupingBase);
    }
    return {
        nextMessage: isAssistantMessage && isLastAssistant ? settings.nextEntryFirstMessage : undefined,
        turnGroupingContext,
        assistantHeaderMessageId: turn.assistantMessages[0]?.info.id ?? turn.headerMessageId,
        isInActiveTurn: Boolean(streaming) && message.info.id === streaming,
        activeStreamingPhase: message.info.id === streaming ? settings.activeStreamingPhase ?? null : null,
    };
};
