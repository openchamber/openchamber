import * as React from 'react';
import type { TranscriptUpkeep } from '@/components/chat/column/transcriptUpkeep';
import { afterDelay } from '@/lib/timing/afterDelay';
import { isTranscriptCurrent, readTranscriptVersion, recordTranscript, type TranscriptVersion } from '@/sync/session-select';

const UPKEEP_INTERVAL_MS = 1500;

export const useTranscriptUpkeep = (sessionId: string, hidden: boolean, refreshing: boolean): TranscriptUpkeep | null => {
    const [revision, setRevision] = React.useState(0);
    const startedRef = React.useRef<{ revision: number; version: TranscriptVersion } | null>(null);
    React.useEffect(() => {
        if (!hidden) setRevision(0);
    }, [hidden]);
    React.useEffect(() => {
        if (!hidden || !refreshing) return;
        let cancel = () => {};
        const check = () => {
            cancel = afterDelay(UPKEEP_INTERVAL_MS, check);
            if (document.hidden || isTranscriptCurrent(sessionId)) return;
            const version = readTranscriptVersion(sessionId);
            setRevision((current) => {
                startedRef.current = { revision: current + 1, version };
                return current + 1;
            });
        };
        cancel = afterDelay(UPKEEP_INTERVAL_MS, check);
        return () => cancel();
    }, [hidden, refreshing, sessionId]);
    const onApplied = React.useCallback((applied: number, complete: boolean) => {
        const started = startedRef.current;
        if (started?.revision !== applied) return;
        if (complete) recordTranscript(sessionId, started.version);
        else {
            startedRef.current = { ...started, revision: applied + 1 };
            setRevision(applied + 1);
        }
    }, [sessionId]);
    return React.useMemo(() => hidden && revision > 0 ? { revision, onApplied } : null, [hidden, onApplied, revision]);
};
