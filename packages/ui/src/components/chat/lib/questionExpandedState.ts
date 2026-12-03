import React from 'react';

import type { Part } from '@/lib/opencode/model';
import { isQuestionTool } from '@/lib/opencode/tools';
import { readExpandedToolsCache, writeExpandedToolsCache } from '../message/expandedToolsCache';

export { writeExpandedToolsCache };

const EXPANDED_TOOLS_CACHE_MAX = 4000;
const questionOpenChoices = new Map<string, boolean>();
const questionOpenListeners = new Set<() => void>();

const trimCache = (cache: Map<string, unknown>, key: string): void => {
    if (cache.size >= EXPANDED_TOOLS_CACHE_MAX && !cache.has(key)) {
        const oldest = cache.keys().next().value;
        if (typeof oldest === 'string') {
            cache.delete(oldest);
        }
    }
};

const notifyQuestionOpen = (): void => {
    for (const listener of questionOpenListeners) listener();
};

export const subscribeQuestionOpen = (listener: () => void): (() => void) => {
    questionOpenListeners.add(listener);
    return () => {
        questionOpenListeners.delete(listener);
    };
};

export const isQuestionOpen = (partId: string, autoExpandAnsweredQuestions: boolean): boolean =>
    questionOpenChoices.get(partId) ?? autoExpandAnsweredQuestions;

export const openQuestionSnapshot = (
    partIds: readonly string[],
    autoExpandAnsweredQuestions: boolean,
): string => partIds.filter((partId) => isQuestionOpen(partId, autoExpandAnsweredQuestions)).join('\u0000');

export const writeQuestionOpen = (partId: string, open: boolean): void => {
    if (questionOpenChoices.get(partId) === open) return;
    trimCache(questionOpenChoices, partId);
    questionOpenChoices.set(partId, open);
    notifyQuestionOpen();
};

export const useQuestionOpen = (partId: string, autoExpandAnsweredQuestions: boolean): boolean => {
    const read = () => isQuestionOpen(partId, autoExpandAnsweredQuestions);
    return React.useSyncExternalStore(subscribeQuestionOpen, read, read);
};

export const questionIds = (parts: readonly Part[]): Set<string> =>
    new Set(parts.filter((part) => part.type === 'tool' && isQuestionTool(part.tool)).map((part) => part.id));

export const seedExpandedTools = (messageId: string, parts: readonly Part[]): Set<string> => {
    const expanded = readExpandedToolsCache(messageId);
    for (const id of questionIds(parts)) expanded.delete(id);
    return expanded;
};
