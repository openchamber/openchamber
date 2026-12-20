import React from 'react';
import { projectTurnRecords } from '../lib/turns/projectTurnRecords';
import type { ChatMessageEntry, TurnProjectionResult, TurnRecord } from '../lib/turns/types';
import { buildProjectionCacheKey, getCachedProjection, setCachedProjection } from '../lib/turns/turnProjectionCache';
import { streamPerfMeasure } from '@/stores/utils/streamDebug';

interface UseTurnRecordsOptions {
    sessionKey?: string;
    showTurnChangedFiles: boolean;
}

interface TurnRecordsResult {
    projection: TurnProjectionResult;
    staticTurns: TurnProjectionResult['turns'];
    streamingTurn: TurnProjectionResult['turns'][number] | undefined;
    waitingTurns: TurnProjectionResult['turns'];
}

const NO_TURNS: TurnRecord[] = [];

export const useTurnRecords = (
    messages: ChatMessageEntry[],
    options: UseTurnRecordsOptions,
): TurnRecordsResult => {
    const previousProjectionRef = React.useRef<TurnProjectionResult | null>(null);
    const staticTurnsRef = React.useRef<TurnRecord[]>([]);
    const streamingTurnRef = React.useRef<TurnRecord | undefined>(undefined);
    const waitingTurnsRef = React.useRef<TurnRecord[]>(NO_TURNS);
    const previousSessionKeyRef = React.useRef<string | undefined>(options.sessionKey);
    const previousShowTurnChangedFilesRef = React.useRef(options.showTurnChangedFiles);

    if (
        previousSessionKeyRef.current !== options.sessionKey
        || previousShowTurnChangedFilesRef.current !== options.showTurnChangedFiles
    ) {
        previousSessionKeyRef.current = options.sessionKey;
        previousShowTurnChangedFilesRef.current = options.showTurnChangedFiles;
        previousProjectionRef.current = null;
        staticTurnsRef.current = [];
        streamingTurnRef.current = undefined;
        waitingTurnsRef.current = NO_TURNS;
    }

    React.useEffect(() => {
        previousProjectionRef.current = null;
        staticTurnsRef.current = [];
        streamingTurnRef.current = undefined;
        waitingTurnsRef.current = NO_TURNS;
    }, [options.sessionKey, options.showTurnChangedFiles]);

    const projection = React.useMemo(() => {
        const sessionKey = options.sessionKey ?? '';
        const cacheKey = buildProjectionCacheKey(
            sessionKey,
            messages,
            options.showTurnChangedFiles,
            'merge',
        );
        const cached = getCachedProjection(cacheKey);
        if (cached) {
            previousProjectionRef.current = cached;
            return cached;
        }

        return streamPerfMeasure('ui.turns.projection_ms', () => {
            const nextProjection = projectTurnRecords(messages, {
                previousProjection: previousProjectionRef.current,
                showTurnChangedFiles: options.showTurnChangedFiles,
                mergeHiddenUserTurns: true,
            });
            previousProjectionRef.current = nextProjection;

            setCachedProjection(cacheKey, nextProjection);

            return nextProjection;
        });
    }, [messages, options.showTurnChangedFiles, options.sessionKey]);

    const lastMessageId = messages[messages.length - 1]?.info.id;
    const tailIsTurn = !lastMessageId || !projection.ungroupedMessageIds.has(lastMessageId);

    const staticTurns = React.useMemo(() => {
        const liveIndex = projection.turns.findIndex((turn) => turn.turnId === projection.lastTurnId);
        const nextStatic = tailIsTurn && liveIndex >= 0
            ? projection.turns.slice(0, liveIndex)
            : projection.turns;
        const previousStatic = staticTurnsRef.current;

        if (previousStatic.length === nextStatic.length) {
            let isSame = true;
            for (let index = 0; index < nextStatic.length; index += 1) {
                if (previousStatic[index] !== nextStatic[index]) {
                    isSame = false;
                    break;
                }
            }
            if (isSame) {
                return previousStatic;
            }
        }

        staticTurnsRef.current = nextStatic;
        return nextStatic;
    }, [projection.lastTurnId, projection.turns, tailIsTurn]);

    const streamingTurn = React.useMemo(() => {
        const nextStreamingTurn = projection.turns.length === 0 || !tailIsTurn
            ? undefined
            : projection.turns.find((turn) => turn.turnId === projection.lastTurnId);
        if (streamingTurnRef.current === nextStreamingTurn) {
            return streamingTurnRef.current;
        }
        streamingTurnRef.current = nextStreamingTurn;
        return nextStreamingTurn;
    }, [projection.lastTurnId, projection.turns, tailIsTurn]);

    const waitingTurns = React.useMemo(() => {
        const liveIndex = projection.turns.findIndex((turn) => turn.turnId === projection.lastTurnId);
        const next = tailIsTurn && liveIndex >= 0 ? projection.turns.slice(liveIndex + 1) : NO_TURNS;
        const previous = waitingTurnsRef.current;
        if (previous.length === next.length && previous.every((turn, index) => turn === next[index])) return previous;
        waitingTurnsRef.current = next;
        return next;
    }, [projection.lastTurnId, projection.turns, tailIsTurn]);

    return {
        projection,
        staticTurns,
        streamingTurn,
        waitingTurns,
    };
};
