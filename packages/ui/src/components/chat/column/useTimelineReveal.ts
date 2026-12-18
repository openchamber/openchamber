import React from 'react';
import type { TimelineRevealGate } from '../timelineRevealGate';

const TIMELINE_SETTLE_STABLE_FRAMES = 1;
const TIMELINE_SETTLE_CAP_MS = 300;

export const useTimelineReveal = ({
    timelineRootRef,
    scrollRef,
    revealGate,
    showingTranscript,
    endPinningReleased,
    skipSettle = false,
    skipReveal = false,
}: {
    timelineRootRef: React.RefObject<HTMLDivElement | null>;
    scrollRef: React.RefObject<HTMLDivElement | null>;
    revealGate: TimelineRevealGate;
    showingTranscript: boolean;
    endPinningReleased: boolean;
    skipSettle?: boolean;
    skipReveal?: boolean;
}): void => {
    const endPinningReleasedRef = React.useRef(endPinningReleased);
    endPinningReleasedRef.current = endPinningReleased;
    const skipSettleRef = React.useRef(skipSettle);
    skipSettleRef.current = skipSettle;
    const skipRevealRef = React.useRef(skipReveal);
    skipRevealRef.current = skipReveal;
    React.useLayoutEffect(() => {
        const root = timelineRootRef.current;
        if (!showingTranscript) {
            revealGate.reopen();
            return;
        }
        if (!root) return;
        const deferPending = skipRevealRef.current;
        if (!deferPending) {
            root.setAttribute('data-timeline-reveal', 'pending');
        }
        let finished = false;
        let timer: number | null = null;
        let frame: number | null = null;
        const reveal = () => {
            if (finished) return;
            finished = true;
            if (timer !== null) window.clearTimeout(timer);
            const startedAt = performance.now();
            let lastHeight = -1;
            let stableFrames = 0;
            const settle = () => {
                frame = null;
                const node = scrollRef.current;
                let height = -1;
                if (node) {
                    height = node.scrollHeight;
                    if (!endPinningReleasedRef.current) {
                        const end = height - node.clientHeight;
                        if (end - node.scrollTop > 1) node.scrollTop = end;
                    }
                }
                if (skipSettleRef.current) {
                    root.removeAttribute('data-timeline-reveal');
                    return;
                }
                stableFrames = height === lastHeight ? stableFrames + 1 : 0;
                lastHeight = height;
                if (stableFrames < TIMELINE_SETTLE_STABLE_FRAMES && performance.now() - startedAt < TIMELINE_SETTLE_CAP_MS) {
                    frame = window.requestAnimationFrame(settle);
                    return;
                }
                root.removeAttribute('data-timeline-reveal');
            };
            frame = window.requestAnimationFrame(settle);
        };
        queueMicrotask(() => {
            if (finished) return;
            revealGate.close();
            if (revealGate.holds === 0) {
                if (deferPending) {
                    finished = true;
                    root.removeAttribute('data-timeline-reveal');
                    return;
                }
                reveal();
                return;
            }
            if (deferPending) {
                root.setAttribute('data-timeline-reveal', 'pending');
            }
            revealGate.onEmpty = reveal;
            timer = window.setTimeout(reveal, revealGate.capMs);
        });
        return () => {
            finished = true;
            if (timer !== null) window.clearTimeout(timer);
            if (frame !== null) window.cancelAnimationFrame(frame);
            revealGate.onEmpty = null;
        };
    }, [revealGate, scrollRef, showingTranscript, timelineRootRef]);
};
