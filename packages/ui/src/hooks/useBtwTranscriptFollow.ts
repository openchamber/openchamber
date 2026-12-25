import React from 'react';

import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { onFrameScroll, onRowExpand } from '@/components/chat/lib/scroll/timelineScrollIntent';

const AT_END_PX = 2;

type BtwTranscriptFollow = {
    readonly scroller: HTMLElement | null;
    readonly endPinningReleased: boolean;
    readonly registerList: (list: TimelineListHandle | null) => void;
    readonly onTimelineDataChange: () => void;
    readonly scrollToBottomOnSend: () => void;
};

export const useBtwTranscriptFollow = (
    sendScrollRef?: React.RefObject<(() => void) | null>,
): BtwTranscriptFollow => {
    const listRef = React.useRef<TimelineListHandle | null>(null);
    const followingRef = React.useRef(true);
    const [endPinningReleased, setEndPinningReleased] = React.useState(false);
    const [scroller, setScroller] = React.useState<HTMLElement | null>(null);
    const lastTopRef = React.useRef(0);
    const rowExpandReleaseRef = React.useRef<{ grew: boolean } | null>(null);

    const follow = React.useCallback(() => {
        const list = listRef.current;
        if (!list) return;
        const state = list.getState();
        if (!followingRef.current) {
            const opened = rowExpandReleaseRef.current;
            if (opened) {
                const below = state.contentLength - state.scroll - state.scrollLength;
                if (below > 1) opened.grew = true;
                else if (opened.grew) {
                    rowExpandReleaseRef.current = null;
                    followingRef.current = true;
                    list.resumeEnd?.();
                    setEndPinningReleased(false);
                }
            }
            return;
        }
        if (state.contentLength - state.scroll - state.scrollLength <= AT_END_PX) return;
        void list.scrollToEnd({ animated: false });
        lastTopRef.current = list.getScrollableNode()?.scrollTop ?? lastTopRef.current;
    }, []);

    const setFollowing = React.useCallback((next: boolean) => {
        if (followingRef.current === next) return;
        followingRef.current = next;
        if (next) {
            rowExpandReleaseRef.current = null;
            listRef.current?.resumeEnd?.();
        } else {
            listRef.current?.releaseEnd?.();
        }
        setEndPinningReleased(!next);
    }, []);

    const scrollToBottomOnSend = React.useCallback(() => {
        rowExpandReleaseRef.current = null;
        setFollowing(true);
        const list = listRef.current;
        if (!list) return;
        void list.scrollToEnd({ animated: false });
        lastTopRef.current = list.getScrollableNode()?.scrollTop ?? lastTopRef.current;
    }, [setFollowing]);

    React.useEffect(() => {
        if (!sendScrollRef) return;
        sendScrollRef.current = scrollToBottomOnSend;
        return () => {
            if (sendScrollRef.current === scrollToBottomOnSend) sendScrollRef.current = null;
        };
    }, [scrollToBottomOnSend, sendScrollRef]);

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
            if (scroller.scrollHeight - top - scroller.clientHeight <= AT_END_PX) {
                rowExpandReleaseRef.current = null;
                setFollowing(true);
            } else if (top < lastTopRef.current - 0.5) {
                rowExpandReleaseRef.current = null;
                setFollowing(false);
            }
            lastTopRef.current = top;
        };
        const stopRowExpand = onRowExpand(scroller, () => {
            if (followingRef.current && scroller.scrollHeight > scroller.clientHeight + AT_END_PX) {
                rowExpandReleaseRef.current = { grew: false };
                setFollowing(false);
                listRef.current?.scrollToOffset?.({ offset: scroller.scrollTop, animated: false });
            }
        });
        const stopFrameScroll = onFrameScroll(scroller, (direction) => {
            if (scroller.scrollHeight <= scroller.clientHeight + AT_END_PX) return;
            const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= AT_END_PX;
            if (direction === 'up' || !atEnd) {
                rowExpandReleaseRef.current = null;
                setFollowing(false);
            }
        });
        scroller.addEventListener('scroll', handleScroll, { passive: true });
        follow();
        return () => {
            stopTotalSize?.();
            stopRowExpand();
            stopFrameScroll();
            scroller.removeEventListener('scroll', handleScroll);
        };
    }, [follow, scroller, setFollowing]);

    return { scroller, endPinningReleased, registerList, onTimelineDataChange: follow, scrollToBottomOnSend };
};
