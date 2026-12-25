import React from 'react';
import { ShownEarlyContext } from '@/components/ui/shown-early';
import type { HiddenRowsReport } from '@/hooks/useHiddenRows';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { useChatColumnActions } from '../chatColumnSession';
import MessageList, { type MessageListHandle } from '../MessageList';
import { placeOnEntry } from '../lib/scroll/placeOnEntry';
import { TranscriptUpkeepContext } from './transcriptUpkeep';
import { useEarlyPlacement, useEarlyTranscript } from './useEarlyTranscript';

type SessionTranscriptProps = Omit<React.ComponentPropsWithoutRef<typeof MessageList>, 'registerList' | 'onHiddenRows' | 'catchesUpOnPress'> & {
    columnKey: string;
    messageListRef: React.RefObject<MessageListHandle | null>;
    registerList: (list: TimelineListHandle | null) => void;
};

export function SessionTranscript({ columnKey, messageListRef, registerList, ...column }: SessionTranscriptProps) {
    const early = React.useContext(ShownEarlyContext);
    const upkeep = React.useContext(TranscriptUpkeepContext);
    const { pinned } = useChatColumnActions();
    const outsideColumn = early || upkeep !== null;
    const current = useEarlyTranscript(outsideColumn ? column.sessionKey : null, column.directory);
    const { earlyHandleRef, registerEarly } = useEarlyPlacement(columnKey, early);
    const onHiddenRows = React.useMemo((): HiddenRowsReport | undefined => upkeep ? (list, handle, islandsChanged) => {
        const atEnd = placeOnEntry(columnKey, list, handle) === 'end';
        upkeep.onApplied(upkeep.revision, { complete: !islandsChanged, atEnd });
    } : undefined, [columnKey, upkeep]);
    return outsideColumn
        ? <MessageList {...column} {...current} catchesUpOnPress={!pinned} ref={earlyHandleRef} registerList={registerEarly} onIsAtEndChange={undefined} onListMetricsChange={undefined} onTimelineDataChange={undefined} onHiddenRows={onHiddenRows} />
        : <MessageList {...column} catchesUpOnPress={!pinned} ref={messageListRef} registerList={registerList} />;
}
