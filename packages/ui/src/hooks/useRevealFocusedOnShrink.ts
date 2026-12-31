import React from 'react';

export function useRevealFocusedOnShrink(scrollerRef: React.RefObject<HTMLElement | null>, shown: boolean) {
    React.useLayoutEffect(() => {
        const scroller = scrollerRef.current;
        if (!shown || !scroller || !globalThis.ResizeObserver) return;
        const request = scroller.closest<HTMLElement>('[role=dialog]') ?? scroller;
        let textHeight = scroller.clientHeight;
        let requestHeight = request.clientHeight;
        const observer = new ResizeObserver(() => {
            const lower = scroller.clientHeight < textHeight || request.clientHeight < requestHeight;
            const focused = document.activeElement;
            if (lower && focused && scroller.contains(focused)) {
                const box = focused.getBoundingClientRect();
                const text = scroller.getBoundingClientRect();
                const top = request.getBoundingClientRect().top;
                const wasInView = box.bottom > Math.max(text.top, top)
                    && box.top < Math.min(text.top + textHeight, top + requestHeight);
                if (wasInView) focused.scrollIntoView({ block: 'nearest' });
            }
            textHeight = scroller.clientHeight;
            requestHeight = request.clientHeight;
        });
        observer.observe(scroller);
        observer.observe(request);
        return () => observer.disconnect();
    }, [scrollerRef, shown]);
}
