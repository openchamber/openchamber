import React from 'react';

import type { Part } from '@/lib/opencode/model';
import { readSessionReportPart } from '@/lib/opencode/session-notices';
import { AFTER_LAST_PART, groupAllKey, lineKey, type MessageSlice } from '../lib/turns/timelineRows';
import type { RenderEntry, RenderRow } from './types';

const sliceHolds = (parts: readonly Part[], slice: MessageSlice | null, partIndex: number): boolean => {
    if (!slice) return true;
    if (slice.from?.partId === AFTER_LAST_PART.partId) return false;
    const from = slice.from ? parts.findIndex((part) => part.id === slice.from?.partId) : 0;
    const to = slice.to ? parts.findIndex((part) => part.id === slice.to?.partId) : parts.length;
    return from <= partIndex && (slice.to?.offset ? partIndex <= to : partIndex < to);
};

export const useTimelineRowIndexes = (rows: RenderRow[], allEntries: RenderEntry[]) => {
    return React.useMemo(() => {
        const messageIndexes = new Map<string, number>();
        const turnIndexes = new Map<string, number>();
        const rowIndexes = new Map<string, number>();
        const foldKeys = new Map<string, string[]>();
        const directRowMessageIds = new Set<string>();
        const addFoldKey = (messageId: string, key: string) => {
            foldKeys.set(messageId, [...(foldKeys.get(messageId) ?? []), key]);
        };
        const earlierKeys = new Map<string, string>();
        const lineIndexes = new Map<string, number>();
        const all = new Map<string, string>();
        const foldIndexes = new Map<string, number>();
        const stepRows = new Map<string, Array<{ index: number; slice: MessageSlice | null }>>();
        rows.forEach((row, index) => {
            rowIndexes.set(row.key, index);
            if (row.kind === 'turn-message' && row.slice?.from) rowIndexes.set(`step:${row.messageId}:${row.slice.from.partId}:${row.slice.from.offset}`, index);
            if (row.kind === 'ungrouped') {
                messageIndexes.set(row.entry.message.info.id, index);
                directRowMessageIds.add(row.entry.message.info.id);
                return;
            }
            const { turnId, assistantMessageIds } = row.entry.turn;
            if (row.kind === 'turn-line') {
                lineIndexes.set(turnId, index);
                if (!row.open) for (const messageId of row.wake ? [turnId, ...assistantMessageIds] : assistantMessageIds) addFoldKey(messageId, row.key);
                if (!row.open) for (const group of row.groups) for (const messageId of group.messageIds) addFoldKey(messageId, group.key);
                return;
            }
            if (row.kind === 'earlier-lines') {
                if (row.open) return;
                for (const hiddenTurnId of row.hiddenTurnIds) {
                    lineIndexes.set(hiddenTurnId, index);
                    earlierKeys.set(hiddenTurnId, row.key);
                }
                for (const group of row.groups) for (const messageId of group.messageIds) addFoldKey(messageId, group.key);
                return;
            }
            if (row.kind === 'turn-group') {
                if (row.open && !row.preview) return;
                for (const messageId of row.messageIds) {
                    if (!row.open) addFoldKey(messageId, row.key);
                    addFoldKey(messageId, groupAllKey(row.key));
                    if (!messageIndexes.has(messageId)) messageIndexes.set(messageId, index);
                }
                return;
            }
            if (row.kind === 'turn-head') {
                turnIndexes.set(turnId, index);
                messageIndexes.set(row.entry.turn.userMessage.info.id, index);
                directRowMessageIds.add(row.entry.turn.userMessage.info.id);
            } else if (row.kind === 'turn-fold') {
                foldIndexes.set(turnId, index);
            } else if (row.kind === 'turn-message' && row.slice?.from?.partId !== AFTER_LAST_PART.partId) {
                if (!directRowMessageIds.has(row.messageId)) messageIndexes.set(row.messageId, index);
                directRowMessageIds.add(row.messageId);
            }
            if (row.kind === 'turn-message') stepRows.set(row.messageId, [...(stepRows.get(row.messageId) ?? []), { index, slice: row.slice }]);
        });
        for (const entry of allEntries) {
            if (entry.kind !== 'turn') continue;
            const { turnId, assistantMessages } = entry.turn;
            const fallback = foldIndexes.get(turnId) ?? lineIndexes.get(turnId) ?? turnIndexes.get(turnId);
            const lineIndex = lineIndexes.get(turnId);
            if (!turnIndexes.has(turnId) && lineIndex !== undefined) turnIndexes.set(turnId, lineIndex);
            if (fallback !== undefined && !messageIndexes.has(turnId)) messageIndexes.set(turnId, fallback);
            const earlierKey = earlierKeys.get(turnId);
            if (earlierKey) {
                for (const messageId of [turnId, ...entry.turn.assistantMessageIds]) {
                    addFoldKey(messageId, earlierKey);
                    addFoldKey(messageId, lineKey(turnId));
                }
            }
            assistantMessages.forEach((message, assistantIndex) => {
                const messageId = message.info.id;
                const ownRow = directRowMessageIds.has(messageId);
                if (!ownRow && fallback !== undefined) messageIndexes.set(messageId, fallback);
                all.set(messageId, turnId);
                const hiddenTail = !ownRow && foldIndexes.has(turnId);
                if (assistantIndex < assistantMessages.length - 1 || hiddenTail) addFoldKey(messageId, turnId);
                message.parts.forEach((part, partIndex) => {
                    const report = readSessionReportPart(part);
                    if (!report) return;
                    const row = (stepRows.get(messageId) ?? []).find(({ slice }) => sliceHolds(message.parts, slice, partIndex));
                    all.set(report.id, turnId);
                    if (row) {
                        messageIndexes.set(report.id, row.index);
                        directRowMessageIds.add(report.id);
                        return;
                    }
                    const index = messageIndexes.get(messageId);
                    if (index !== undefined) messageIndexes.set(report.id, index);
                    for (const key of foldKeys.get(messageId) ?? []) addFoldKey(report.id, key);
                    if (foldIndexes.has(turnId) && !foldKeys.get(report.id)?.includes(turnId)) addFoldKey(report.id, turnId);
                });
            });
        }
        return {
            messageIndexMap: messageIndexes,
            turnIndexMap: turnIndexes,
            rowIndexByKey: rowIndexes,
            foldKeysByMessageId: foldKeys,
            directRowMessageIds,
            turnByAssistantMessageId: all,
        };
    }, [allEntries, rows]);
};
