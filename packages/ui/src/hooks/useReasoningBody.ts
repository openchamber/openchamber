import React from 'react';
import { animate } from 'motion';
import { readLiveReasoning } from '@/lib/relay/held-deltas';

export const REASONING_BODY_EXIT_MS = 200;

export type ReasoningScroll = { followEnd: boolean; top: number };

export function useReasoningBody(expanded: boolean, streaming: boolean, savedScroll?: ReasoningScroll) {
    const contentRef = React.useRef<HTMLDivElement>(null);
    const hasMounted = React.useRef(false);
    const scrollBoxRef = React.useRef<HTMLElement>(null);
    const [localScroll] = React.useState<ReasoningScroll>(() => ({ followEnd: true, top: 0 }));
    const scroll = savedScroll ?? localScroll;
    const touchStartY = React.useRef<number | null>(null);
    const reading = expanded && streaming;

    React.useEffect(() => (reading ? readLiveReasoning() : undefined), [reading]);

    React.useLayoutEffect(() => {
        const element = contentRef.current;
        if (!element) return;
        const wasMounted = hasMounted.current;
        hasMounted.current = true;
        element.style.height = !expanded && wasMounted ? `${element.scrollHeight}px` : '0px';
        element.style.overflow = 'hidden';
        if (!expanded && !wasMounted) return;

        const animation = animate(element, { height: expanded ? 'auto' : '0px' }, {
            duration: REASONING_BODY_EXIT_MS / 1000,
            ease: 'easeOut',
        });
        let stopped = false;
        void animation.finished.then(() => {
            if (stopped || !expanded) return;
            element.style.overflow = 'visible';
            element.style.height = 'auto';
        }).catch(() => undefined);
        return () => {
            stopped = true;
            animation.stop();
        };
    }, [expanded]);

    React.useLayoutEffect(() => {
        if (!streaming || !savedScroll || savedScroll.followEnd) return;
        const node = scrollBoxRef.current;
        if (node) node.scrollTop = savedScroll.top;
    }, [savedScroll, streaming]);

    React.useEffect(() => {
        if (!streaming) return;
        if (!savedScroll) scroll.followEnd = true;
        const node = scrollBoxRef.current;
        const content = node?.firstElementChild;
        if (!node || !content || !globalThis.ResizeObserver) return;
        const follow = () => {
            if (!scroll.followEnd) return;
            const end = node.scrollHeight - node.clientHeight;
            if (end - node.scrollTop > 1) node.scrollTop = end;
            scroll.top = node.scrollTop;
        };
        const observer = new ResizeObserver(follow);
        observer.observe(content);
        follow();
        return () => observer.disconnect();
    }, [savedScroll, scroll, streaming]);

    const onWheel = React.useCallback((event: React.WheelEvent<HTMLElement>) => {
        if (event.deltaY < 0) scroll.followEnd = false;
    }, [scroll]);
    const onTouchStart = React.useCallback((event: React.TouchEvent<HTMLElement>) => {
        touchStartY.current = event.touches[0]?.clientY ?? null;
    }, []);
    const onTouchMove = React.useCallback((event: React.TouchEvent<HTMLElement>) => {
        const startY = touchStartY.current;
        const touch = event.touches[0];
        if (startY !== null && touch && touch.clientY > startY + 4) scroll.followEnd = false;
    }, [scroll]);
    const onScroll = React.useCallback((event: React.UIEvent<HTMLElement>) => {
        const node = event.currentTarget;
        const distanceToEnd = node.scrollHeight - node.clientHeight - node.scrollTop;
        if (distanceToEnd <= 2) scroll.followEnd = true;
        else if (node.scrollTop < scroll.top - 1) scroll.followEnd = false;
        scroll.top = node.scrollTop;
    }, [scroll]);

    return { contentRef, scrollBoxRef, onWheel, onTouchStart, onTouchMove, onScroll };
}
