import React from 'react';
import type { KeepAliveRetentionProps } from '@/components/ui/KeepAlive';
import { useKeptLayout } from '@/hooks/useKeptLayout';
import { useTranscriptUpkeep } from '@/hooks/useTranscriptUpkeep';
import { ShownEarlyContext } from '@/components/ui/shown-early';
import { useChatColumnActions } from '../chatColumnSession';
import { EarlyQuestionHighlight } from './EarlyQuestionHighlight';
import { TranscriptUpkeepContext } from './transcriptUpkeep';
import { useCaughtUpSession, usePreviewedSession, useReadyTranscript } from '@/sync/session-select';

const UPKEPT_TRANSCRIPTS = 4;
const SKIPPED_STYLE: React.CSSProperties = { contentVisibility: 'hidden', clipPath: 'inset(100%)' };

export function RetainedTranscriptBox({ entryKey, visible, activeKey, keys, newerEntries, children }: Omit<KeepAliveRetentionProps, 'evict'>) {
    const shown = usePreviewedSession((previewedId) => {
        const nextId = activeKey === null ? null : previewedId;
        return entryKey === (nextId !== null && keys.includes(nextId) ? nextId : activeKey);
    });
    const previewed = usePreviewedSession((previewedId) => previewedId === entryKey);
    const shownEarly = useCaughtUpSession((caughtUpId) => caughtUpId === entryKey) && !visible;
    const { pinned } = useChatColumnActions();
    useReadyTranscript(entryKey, activeKey !== null && !pinned);
    const boxRef = React.useRef<HTMLDivElement>(null);
    const upkeep = useTranscriptUpkeep({ boxRef, sessionId: entryKey, hidden: !visible, shown, caughtUp: shownEarly, refreshing: newerEntries <= UPKEPT_TRANSCRIPTS });
    useKeptLayout(boxRef, !visible && !shownEarly);
    return <div ref={boxRef} className="absolute inset-0" aria-hidden={!shown} data-previewed={previewed || undefined} style={shown ? undefined : SKIPPED_STYLE}><ShownEarlyContext.Provider value={shownEarly}><TranscriptUpkeepContext.Provider value={upkeep}>{children}</TranscriptUpkeepContext.Provider></ShownEarlyContext.Provider>{previewed && !visible ? <EarlyQuestionHighlight boxRef={boxRef} caughtUp={shownEarly} /> : null}</div>;
}
