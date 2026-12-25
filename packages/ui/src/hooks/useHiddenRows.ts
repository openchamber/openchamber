import * as React from 'react';
import type { IslandHub } from '@/components/chat/engine/native/islandHub';
import type { LiveTailStore } from '@/components/chat/timeline/liveTailStore';
import type { MessageListHandle } from '@/components/chat/timeline/types';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { onIdle } from '@/lib/timing/onIdle';

const UPKEEP_TIMEOUT_MS = 1000;

export type HiddenRowsReport = (list: TimelineListHandle, handle: MessageListHandle, islandsChanged: boolean) => void;

export const useHiddenRows = ({ onHiddenRows, takeHiddenRows, listRef, handle, liveTail, hub, onDrawn }: {
    onHiddenRows: HiddenRowsReport | undefined;
    takeHiddenRows: () => boolean;
    listRef: React.RefObject<TimelineListHandle | null>;
    handle: MessageListHandle;
    liveTail: LiveTailStore;
    hub: IslandHub;
    onDrawn: () => void;
}): void => {
    // external: https://react.dev/reference/react/Activity a hidden Activity runs neither layout nor passive effects; insertion effects still run with its commits.
    React.useInsertionEffect(() => {
        if (!onHiddenRows) return;
        return onIdle(() => {
            const list = listRef.current;
            if (!list || !takeHiddenRows()) return;
            const islands = hub.getSnapshot();
            liveTail.notify();
            const islandsChanged = islands !== hub.getSnapshot();
            if (!islandsChanged) onDrawn();
            onHiddenRows(list, handle, islandsChanged);
        }, UPKEEP_TIMEOUT_MS, 1);
    });
};
