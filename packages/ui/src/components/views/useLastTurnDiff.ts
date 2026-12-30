import React from 'react';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import type { Message } from '@/lib/opencode/model';
import { useSessionMessagesSelector, useSessionStatus } from '@/sync/sync-context';
import { refreshShown } from '@/lib/keepShown';
import { keepSameTurnDiffs, type TurnSnapshotDiff } from './turnSnapshotDiff';

const EMPTY_DIFFS: TurnSnapshotDiff[] = [];

const selectTranscriptKey = (messages: Message[]): string => {
    const last = messages[messages.length - 1];
    if (!last) return '';
    const completed = last.role === 'assistant' ? last.time.completed ?? '' : '';
    return `${last.id}:${completed}`;
};

const selectTurnId = (messages: Message[]): string => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index].role === 'user') return messages[index].id;
    }
    return '';
};

type LastTurnDiff = {
    diffs: TurnSnapshotDiff[];
    count: number | null;
    loaded: boolean;
    settled: boolean;
    error: string | null;
    retry: () => void;
};

export function useLastTurnDiff(
    sessionId: string | null,
    directory: string | undefined,
    { enabled, live, from }: { enabled: boolean; live: boolean; from?: string },
): LastTurnDiff {
    const { t } = useI18n();
    const transcriptKey = useSessionMessagesSelector(enabled ? sessionId ?? '' : '', directory, selectTranscriptKey);
    const latestTurnId = useSessionMessagesSelector(enabled ? sessionId ?? '' : '', directory, selectTurnId);
    const turnId = from ?? latestTurnId;
    const statusType = useSessionStatus(enabled ? sessionId ?? '' : '', directory)?.type;
    const running = statusType !== undefined && statusType !== 'idle';
    const [result, setResult] = React.useState<{ sessionId: string; directory: string | undefined; from?: string; turnId: string; readKey: string; diffs: TurnSnapshotDiff[] } | null>(null);
    const [failure, setFailure] = React.useState<{ sessionId: string; readKey: string; message: string } | null>(null);
    const [attempt, nextAttempt] = React.useReducer((value: number) => value + 1, 0);
    const retry = React.useCallback(() => {
        setFailure(null);
        nextAttempt();
    }, []);
    const resultRef = React.useRef(result);
    resultRef.current = result;
    const waiting = running && !live;
    const readKey = JSON.stringify([attempt, running, transcriptKey, from, directory]);

    React.useEffect(() => {
        if (!enabled || !sessionId || waiting) return;
        let cancelled = false;
        const read = () => opencodeClient.getSessionTurnDiff(sessionId, { directory, from });
        const shown = resultRef.current;
        const refreshing = shown?.sessionId === sessionId && shown.directory === directory && shown.from === from && shown.turnId === turnId && shown.diffs.length > 0;
        void (refreshing ? refreshShown(read, () => !cancelled) : read())
            .then((files) => {
                if (cancelled) return;
                setResult((previous) => ({
                    sessionId,
                    directory,
                    from,
                    turnId,
                    readKey,
                    diffs: keepSameTurnDiffs(previous?.diffs ?? EMPTY_DIFFS, files.map((entry) => ({
                        file: entry.file,
                        patch: entry.patch,
                        status: entry.status,
                        additions: entry.additions,
                        deletions: entry.deletions,
                    }))),
                }));
                setFailure(null);
            })
            .catch((error) => {
                if (cancelled) return;
                console.warn('[last-turn-diff] turn diff unavailable:', error instanceof Error ? error.message : error);
                setFailure({ sessionId, readKey, message: error instanceof Error && error.message ? error.message : t('diffView.state.failedToLoadDiff') });
            });
        return () => {
            cancelled = true;
        };
    }, [directory, enabled, from, readKey, sessionId, t, turnId, waiting]);

    const own = result && result.sessionId === sessionId && result.directory === directory && result.from === from ? result : null;
    const diffs = own?.diffs ?? EMPTY_DIFFS;
    const error = failure && failure.sessionId === sessionId && failure.readKey === readKey ? failure.message : null;
    return {
        diffs,
        count: own && !waiting ? diffs.length : null,
        loaded: own !== null,
        settled: own !== null && own.readKey === readKey,
        error,
        retry,
    };
}
