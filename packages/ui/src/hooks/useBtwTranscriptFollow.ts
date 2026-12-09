import React from 'react';

import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { onRowExpand } from '@/components/chat/lib/scroll/timelineScrollIntent';

const AT_END_PX = 2;

type BtwTranscriptFollow = {
    readonly scroller: HTMLElement | null;
    readonly endPinningReleased: boolean;
    readonly registerList: (list: TimelineListHandle | null) => void;
    readonly onTimelineDataChange: () => void;
};

export const useBtwTranscriptFollow = (): BtwTranscriptFollow => {
    const listRef = React.useRef<TimelineListHandle | null>(null);
    const followingRef = React.useRef(true);
    const [endPinningReleased, setEndPinningReleased] = React.useState(false);
    const [scroller, setScroller] = React.useState<HTMLElement | null>(null);
    const lastTopRef = React.useRef(0);

    const follow = React.useCallback(() => {
        const list = listRef.current;
        if (!followingRef.current || !list) return;
        const state = list.getState();
        if (state.contentLength - state.scroll - state.scrollLength <= AT_END_PX) return;
        void list.scrollToEnd({ animated: false });
        lastTopRef.current = list.getScrollableNode()?.scrollTop ?? lastTopRef.current;
    }, []);

    const setFollowing = React.useCallback((next: boolean) => {
        if (followingRef.current === next) return;
        followingRef.current = next;
        if (next) listRef.current?.resumeEnd?.();
        else listRef.current?.releaseEnd?.();
        setEndPinningReleased(!next);
    }, []);

    const registerList = React.useCallback((list: TimelineListHandle | null) => {
        listRef.current = list;
        setScroller(list?.getScrollableNode() ?? null);
        follow();
    }, [follow]);

    React.useEffect(() => {
        if (!scroller) return;
        const stopTotalSize = listRef.current?.getState().listen?.('totalSize', follow);
        lastTopRef.current = scroller.scrollTop;
        const handleScroll = () => {
            const top = scroller.scrollTop;
            if (scroller.scrollHeight - top - scroller.clientHeight <= AT_END_PX) setFollowing(true);
            else if (top < lastTopRef.current - 0.5) setFollowing(false);
            lastTopRef.current = top;
        };
        const stopRowExpand = onRowExpand(scroller, () => {
            if (scroller.scrollHeight > scroller.clientHeight + AT_END_PX) setFollowing(false);
        });
        scroller.addEventListener('scroll', handleScroll, { passive: true });
        follow();
        return () => {
            stopTotalSize?.();
            stopRowExpand();
            scroller.removeEventListener('scroll', handleScroll);
        };
    }, [follow, scroller, setFollowing]);

    return { scroller, endPinningReleased, registerList, onTimelineDataChange: follow };
};
