import React from 'react';

import { turnHeaderCanStick } from '../lib/turns/stickyPrompt';
import { getLiveFinalMessage, getTurnsWithLaterAssistant } from '../lib/turns/liveActivity';
import type { ChatMessageEntry } from '../lib/turns/types';
import { useTurnRecords } from '../hooks/useTurnRecords';
import { buildHistoryEntries, findFirstVisibleMessageId } from '../lib/turns/timelineEntries';
import { mergeQuickPushRecordEntries } from '../lib/turns/quickPushEntries';
import type { GitQuickPushRecord } from '@maduoduo/ui/stores/useGitQuickPushStore';
import { useLiveRowEntry } from './useLiveRowEntry';
import { isTurnHeld, useSupersededTurns } from './useSupersededTurns';
import { withAllStepsOpen } from '../lib/turns/stepExpansion';
import { buildTimelineRows } from '../lib/turns/timelineRows';
import { streamPerfCount, streamPerfMeasure } from '@/stores/utils/streamDebug';
import { useUIStore } from '@/stores/useUIStore';
import { EMPTY_STATIC_ENTRY_MESSAGES, EMPTY_UNGROUPED_MESSAGE_IDS } from './emptyCollections';
import type { RenderEntry, RenderRow } from './types';

export const useTimelineRows = (
    sessionKey: string,
    displayMessages: ChatMessageEntry[],
    options: {
        showTurnChangedFiles: boolean;
        showReasoningTraces: boolean;
        stickyUserHeader: boolean;
        sessionIsWorking: boolean;
        directory?: string;
        turnExpansion: Map<string, boolean>;
        quickPushRecords?: readonly GitQuickPushRecord[];
    },
) => {
    const { showTurnChangedFiles, showReasoningTraces, stickyUserHeader, sessionIsWorking, directory, turnExpansion, quickPushRecords } = options;
    const { projection, staticTurns, streamingTurn, waitingTurns } = useTurnRecords(displayMessages, {
        sessionKey,
        showTurnChangedFiles,
    });
    const hasUngroupedStaticEntries = projection.ungroupedMessageIds.size > 0;
    const tailHasAssistant = Boolean(streamingTurn?.assistantMessages.length);
    const turnsWithLaterAssistant = React.useMemo(() => {
        const retired = getTurnsWithLaterAssistant(staticTurns);
        if (tailHasAssistant) {
            for (const turn of staticTurns) retired.add(turn.turnId);
        }
        return retired;
    }, [staticTurns, tailHasAssistant]);
    const staticEntryMessages = hasUngroupedStaticEntries ? displayMessages : EMPTY_STATIC_ENTRY_MESSAGES;
    const staticEntryUngroupedIds = hasUngroupedStaticEntries ? projection.ungroupedMessageIds : EMPTY_UNGROUPED_MESSAGE_IDS;
    const trailingStreamingEntry = React.useMemo<Exclude<RenderEntry, { kind: 'quick-push-record' }> | undefined>(() => {
        if (streamingTurn) {
            return {
                kind: 'turn',
                key: `turn:${streamingTurn.turnId}`,
                turn: streamingTurn,
                isLastTurn: streamingTurn.turnId === projection.lastTurnId,
            } satisfies RenderEntry;
        }

        if (projection.ungroupedMessageIds.size === 0) {
            return undefined;
        }

        const lastMessage = displayMessages[displayMessages.length - 1];
        if (!lastMessage || !projection.ungroupedMessageIds.has(lastMessage.info.id)) {
            return undefined;
        }

        return {
            kind: 'ungrouped',
            key: `msg:${lastMessage.info.id}`,
            message: lastMessage,
            nextMessage: undefined,
            isFirstRow: findFirstVisibleMessageId(displayMessages) === lastMessage.info.id,
        } satisfies RenderEntry;
    }, [displayMessages, projection.lastTurnId, projection.ungroupedMessageIds, streamingTurn]);

    if (trailingStreamingEntry) {
        streamPerfCount('ui.message_list.render.streaming');
    }

    const trailingEntryFirstMessage = trailingStreamingEntry
        ? (trailingStreamingEntry.kind === 'turn' ? trailingStreamingEntry.turn.userMessage : trailingStreamingEntry.message)
        : undefined;
    const trailingTurnAwaitsAnswer = sessionIsWorking === true && streamingTurn !== undefined && streamingTurn.turnId === projection.lastTurnId
        && !getLiveFinalMessage(streamingTurn.assistantMessages);
    const previousHistoryEntriesRef = React.useRef<RenderEntry[]>([]);
    const hasStreamingTurn = Boolean(streamingTurn);
    const historyEntries = React.useMemo(() => streamPerfMeasure('ui.message_list.render_entries_ms', () => {
        const entries = buildHistoryEntries({
            staticTurns,
            lastTurnId: projection.lastTurnId,
            turnsWithLaterAssistant,
            messages: staticEntryMessages,
            ungroupedMessageIds: staticEntryUngroupedIds,
            hasStreamingTurn,
            trailingEntryFirstMessage,
            trailingTurnAwaitsAnswer,
        }, previousHistoryEntriesRef.current);
        previousHistoryEntriesRef.current = entries;
        return entries;
    }), [hasStreamingTurn, projection.lastTurnId, staticEntryMessages, staticEntryUngroupedIds, staticTurns, trailingEntryFirstMessage, trailingTurnAwaitsAnswer, turnsWithLaterAssistant]);

    const liveRowEntry = useLiveRowEntry(trailingStreamingEntry, { enabled: true, directory, showTurnChangedFiles });

    const waitingEntries = React.useMemo(() => waitingTurns.map((turn): RenderEntry => (
        { kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: false }
    )), [waitingTurns]);

    const displayMessagesRef = React.useRef(displayMessages);
    displayMessagesRef.current = displayMessages;

    const mergedEntries = React.useMemo(
        () => mergeQuickPushRecordEntries(
            liveRowEntry ? [...historyEntries, liveRowEntry] : historyEntries,
            quickPushRecords ?? [],
        ),
        [historyEntries, liveRowEntry, quickPushRecords],
    );

    const allEntries = React.useMemo(() => {
        if (!liveRowEntry) return mergedEntries;
        if (waitingEntries.length === 0 || liveRowEntry.kind !== 'turn') {
            const tailIndex = mergedEntries.findIndex((entry) => entry.key === liveRowEntry.key);
            if (tailIndex < 0) return mergedEntries;
            const trailing = mergedEntries.slice(tailIndex + 1);
            if (trailing.length === 0) return mergedEntries;
            return [
                ...mergedEntries.slice(0, tailIndex + 1),
                ...trailing.map((entry, index) => (
                    entry.kind === 'quick-push-record'
                        ? { ...entry, isLastInFlow: index === trailing.length - 1 }
                        : entry
                )),
            ];
        }
        const position = new Map(displayMessagesRef.current.map((message, index) => [message.info.id, index] as const));
        const at = (entry: RenderEntry) => entry.kind === 'quick-push-record' ? -1 : position.get(entry.kind === 'turn' ? entry.turn.userMessageId : entry.message.info.id) ?? 0;
        const liveAt = at(liveRowEntry);
        const isAfterLive = (entry: RenderEntry) => entry.kind === 'ungrouped' && at(entry) > liveAt;
        const after = [...mergedEntries.filter(isAfterLive), ...waitingEntries].sort((a, b) => at(a) - at(b));
        return [...mergedEntries.filter((entry) => !isAfterLive(entry)), liveRowEntry, ...after];
    }, [liveRowEntry, mergedEntries, waitingEntries]);

    const superseded = useSupersededTurns(sessionKey, directory, allEntries);

    const keepStepNotes = useUIStore((state) => state.keepStepNotes);
    const expandAllSteps = useUIStore((state) => state.expandAllSteps);
    const filledExpansionRef = React.useRef<Map<string, boolean> | null>(null);
    const expandedTurns = React.useMemo(() => {
        filledExpansionRef.current = expandAllSteps ? withAllStepsOpen(turnExpansion, allEntries, filledExpansionRef.current) : null;
        return filledExpansionRef.current ?? turnExpansion;
    }, [allEntries, expandAllSteps, turnExpansion]);

    const previousRowsRef = React.useRef<RenderRow[]>([]);
    const rows = React.useMemo(() => streamPerfMeasure('ui.message_list.render_rows_ms', () => {
        const next = buildTimelineRows(allEntries, {
            isTurnHeld,
            working: sessionIsWorking,
            superseded,
            expandedTurns,
            showReasoningTraces,
            keepNotes: keepStepNotes,
        }, previousRowsRef.current);
        previousRowsRef.current = next;
        return next;
    }), [allEntries, expandedTurns, keepStepNotes, sessionIsWorking, showReasoningTraces, superseded]);

    const stickyRowIndices = React.useMemo(() => {
        if (!stickyUserHeader) return undefined;
        const indices: number[] = [];
        rows.forEach((row, index) => {
            if (row.kind === 'turn-head' && !row.sessionPrompt && turnHeaderCanStick(row.entry.turn.userMessage)) indices.push(index);
        });
        return indices.length > 0 ? indices : undefined;
    }, [rows, stickyUserHeader]);

    return { allEntries, trailingStreamingEntry, rows, stickyRowIndices, unreadSince: superseded.unreadSince, expandedTurns };
};
