import * as React from 'react';
import type { TranscriptUpkeep } from '@/components/chat/column/transcriptUpkeep';
import { registerComposerInsetReader } from '@/components/chat/composer/state/composerInsetReaders';
import { pinEndAtRest } from '@/components/chat/lib/scroll/followScroll';
import { isShownAtEnd, markShownPlace } from '@/components/chat/lib/scroll/placeOnEntry';
import { readSessionScrollPosition } from '@/components/chat/lib/scroll/sessionScrollMemory';
import { afterDelay } from '@/lib/timing/afterDelay';
import { catchUpTranscript, followTranscript } from '@/sync/transcript-tail';
import { isTranscriptCurrent, readTranscriptVersion, recordTranscript, type TranscriptVersion } from '@/sync/session-select';

const UPKEEP_INTERVAL_MS = 1500;

export const useTranscriptUpkeep = ({ boxRef, sessionId, hidden, shown, previewed, caughtUp, refreshing }: {
    boxRef: React.RefObject<HTMLElement | null>;
    sessionId: string;
    hidden: boolean;
    shown: boolean;
    previewed: boolean;
    caughtUp: boolean;
    refreshing: boolean;
}): TranscriptUpkeep | null => {
    const atEndRef = React.useRef(false);
    const [revision, setRevision] = React.useState(0);
    const startedRef = React.useRef<{ revision: number; version: TranscriptVersion } | null>(null);
    React.useEffect(() => {
        if (hidden) return;
        atEndRef.current = false;
        setRevision(0);
    }, [hidden]);
    React.useLayoutEffect(() => {
        const node = hidden && shown ? boxRef.current?.querySelector<HTMLElement>('[data-transcript]') : null;
        if (!node) return;
        const { sessionKey } = node.dataset;
        if (atEndRef.current || (!caughtUp && sessionKey !== undefined && readSessionScrollPosition(sessionKey) === null)) pinEndAtRest(node);
        if (!caughtUp) markShownPlace(node);
        const reserve = node.querySelector<HTMLElement>('[data-tail-reserve]');
        if (!reserve) return;
        const observer = globalThis.ResizeObserver ? new ResizeObserver(() => {
            if (isShownAtEnd(node)) pinEndAtRest(node);
        }) : null;
        observer?.observe(reserve);
        const releaseInset = registerComposerInsetReader(reserve);
        return () => {
            observer?.disconnect();
            releaseInset?.();
        };
    }, [boxRef, caughtUp, hidden, shown]);
    React.useLayoutEffect(() => {
        const node = hidden && previewed && !caughtUp ? boxRef.current?.querySelector<HTMLElement>('[data-transcript]') : null;
        if (!node) return;
        return followTranscript(sessionId, () => {
            if (catchUpTranscript(sessionId) && isShownAtEnd(node)) pinEndAtRest(node);
        });
    }, [boxRef, caughtUp, hidden, previewed, sessionId]);
    React.useEffect(() => {
        if (!hidden || shown || !refreshing) return;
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
    }, [hidden, refreshing, sessionId, shown]);
    const onApplied = React.useCallback((applied: number, { complete, atEnd }: { readonly complete: boolean; readonly atEnd: boolean }) => {
        const started = startedRef.current;
        if (started?.revision !== applied) return;
        atEndRef.current = atEnd;
        if (complete) recordTranscript(sessionId, started.version);
        else {
            startedRef.current = { ...started, revision: applied + 1 };
            setRevision(applied + 1);
        }
    }, [sessionId]);
    return React.useMemo(() => hidden && revision > 0 ? { revision, onApplied } : null, [hidden, onApplied, revision]);
};
