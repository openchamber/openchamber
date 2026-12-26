import React from 'react';
import type { KeepAliveRetentionProps } from '@/components/ui/KeepAlive';
import { useWithdrawnChat } from '@/hooks/useWithdrawnChat';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { useKeptLayout } from '@/hooks/useKeptLayout';
import { useTranscriptUpkeep } from '@/hooks/useTranscriptUpkeep';
import { ShownEarlyContext } from '@/components/ui/shown-early';
import { useChatColumnActions } from '../chatColumnSession';
import { EarlyQuestionHighlight } from './EarlyQuestionHighlight';
import { TranscriptUpkeepContext } from './transcriptUpkeep';
import { retainTranscript, useCaughtUpSession, usePreviewedSession, useReadyTranscript } from '@/sync/session-select';

const UPKEPT_TRANSCRIPTS = 4;
const HIDDEN_STYLE: React.CSSProperties = { clipPath: 'inset(100%)' };

export function RetainedTranscriptBox({ entryKey, visible, activeKey, keys, newerEntries, children }: Omit<KeepAliveRetentionProps, 'evict'>) {
    const { pinned } = useChatColumnActions();
    const shown = usePreviewedSession((previewedId) => {
        const nextId = pinned || activeKey === null ? null : previewedId;
        return entryKey === (nextId !== null && keys.includes(nextId) ? nextId : activeKey);
    });
    const previewed = usePreviewedSession((previewedId) => previewedId === entryKey) && !pinned;
    const shownEarly = useCaughtUpSession((caughtUpId) => caughtUpId === entryKey) && !visible && !pinned;
    React.useEffect(() => pinned ? undefined : retainTranscript(entryKey), [entryKey, pinned]);
    useReadyTranscript(entryKey, activeKey !== null && !pinned);
    const boxRef = React.useRef<HTMLDivElement>(null);
    const upkeep = useTranscriptUpkeep({ boxRef, sessionId: entryKey, hidden: !visible, shown, previewed, caughtUp: shownEarly, refreshing: !pinned && newerEntries <= UPKEPT_TRANSCRIPTS });
    const withdrawn = useWithdrawnChat(boxRef, !shown, upkeep?.revision ?? 0);
    React.useLayoutEffect(() => {
        const box = boxRef.current;
        if (shown) return onNextFrame(() => box?.removeAttribute('data-unseen'));
        box?.setAttribute('data-unseen', '');
    }, [shown]);
    useKeptLayout(boxRef, !visible && !shownEarly);
    return <div ref={boxRef} className="absolute inset-0" aria-hidden={withdrawn} aria-busy={!shown || undefined} data-previewed={previewed || undefined} style={shown ? undefined : HIDDEN_STYLE}><ShownEarlyContext.Provider value={shownEarly}><TranscriptUpkeepContext.Provider value={upkeep}>{children}</TranscriptUpkeepContext.Provider></ShownEarlyContext.Provider>{previewed && !visible ? <EarlyQuestionHighlight boxRef={boxRef} caughtUp={shownEarly} /> : null}</div>;
}
