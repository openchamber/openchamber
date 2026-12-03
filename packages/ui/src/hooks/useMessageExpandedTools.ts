import React from 'react';

import type { Part } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import {
    openQuestionSnapshot,
    questionIds,
    seedExpandedTools,
    subscribeQuestionOpen,
    writeExpandedToolsCache,
    writeQuestionOpen,
} from '@/components/chat/lib/questionExpandedState';

export const useMessageExpandedTools = (messageId: string, parts: readonly Part[], rowKey: string) => {
    const autoExpandAnsweredQuestions = useUIStore((state) => state.autoExpandAnsweredQuestions);
    const [cachedExpandedTools, setCachedExpandedTools] = React.useState<Set<string>>(
        () => seedExpandedTools(messageId, parts),
    );
    const questionPartIdList = React.useMemo(() => [...questionIds(parts)], [parts]);
    const questionIdsInParts = React.useMemo(() => new Set(questionPartIdList), [questionPartIdList]);
    const openQuestions = React.useSyncExternalStore(
        subscribeQuestionOpen,
        () => openQuestionSnapshot(questionPartIdList, autoExpandAnsweredQuestions),
    );
    const expandedTools = React.useMemo(() => {
        if (questionPartIdList.length === 0) return cachedExpandedTools;
        const open = new Set(openQuestions ? openQuestions.split('\u0000') : []);
        const next = new Set(cachedExpandedTools);
        for (const id of questionPartIdList) {
            if (open.has(id)) next.add(id);
            else next.delete(id);
        }
        return next;
    }, [cachedExpandedTools, openQuestions, questionPartIdList]);

    const seededKey = `${messageId}|${rowKey}`;
    const seededKeyRef = React.useRef(seededKey);
    React.useEffect(() => {
        if (seededKeyRef.current === seededKey) return;
        seededKeyRef.current = seededKey;
        setCachedExpandedTools(seedExpandedTools(messageId, parts));
    }, [messageId, parts, seededKey]);

    const toggleTool = React.useCallback((toolId: string) => {
        if (questionIdsInParts.has(toolId)) {
            writeQuestionOpen(toolId, !expandedTools.has(toolId));
            return;
        }
        setCachedExpandedTools((prev) => {
            const next = new Set(prev);
            if (next.has(toolId)) next.delete(toolId);
            else next.add(toolId);
            writeExpandedToolsCache(messageId, next);
            return next;
        });
    }, [expandedTools, messageId, questionIdsInParts]);

    return { expandedTools, toggleTool };
};
