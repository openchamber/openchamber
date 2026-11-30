import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

const REST_MS = 150;
const WHEEL_SCROLL_MS = 100;

const takenByNested = (scroller: HTMLElement, event: WheelEvent): boolean => {
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return true;
    for (let node = event.target instanceof Element ? event.target : null; node && node !== scroller; node = node.parentElement) {
        if (node.scrollHeight <= node.clientHeight) continue;
        const { overflowY } = getComputedStyle(node);
        if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
        if (event.deltaY > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) return true;
    }
    return false;
};

export const useScrollHoverPause = (scroller: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scroller) return;
        let cancelRest: (() => void) | null = null;
        let pressed = false;
        let wheelAt = Number.NEGATIVE_INFINITY;
        const paused = () => scroller.hasAttribute('data-scroll-paused');
        const resume = () => {
            cancelRest?.();
            cancelRest = null;
            scroller.removeAttribute('data-scroll-paused');
        };
        const onWheel = (event: WheelEvent) => {
            wheelAt = pressed || event.buttons !== 0 || takenByNested(scroller, event) ? Number.NEGATIVE_INFINITY : event.timeStamp;
        };
        const onScroll = (event: Event) => {
            if (pressed || event.target !== scroller || event.timeStamp - wheelAt > WHEEL_SCROLL_MS) return;
            if (!paused()) scroller.setAttribute('data-scroll-paused', '');
            cancelRest?.();
            cancelRest = afterDelay(REST_MS, resume);
        };
        const onPointerMove = (event: PointerEvent) => {
            if (event.movementX === 0 && event.movementY === 0) return;
            wheelAt = Number.NEGATIVE_INFINITY;
            if (paused()) resume();
        };
        const onPointerDown = () => {
            pressed = true;
            wheelAt = Number.NEGATIVE_INFINITY;
            if (paused()) resume();
        };
        const onPointerUp = () => {
            pressed = false;
        };
        scroller.addEventListener('wheel', onWheel, { passive: true });
        scroller.addEventListener('scroll', onScroll, { passive: true });
        scroller.addEventListener('pointermove', onPointerMove, { passive: true });
        scroller.addEventListener('pointerdown', onPointerDown, { passive: true });
        window.addEventListener('pointerup', onPointerUp, { passive: true });
        window.addEventListener('pointercancel', onPointerUp, { passive: true });
        return () => {
            resume();
            scroller.removeEventListener('wheel', onWheel);
            scroller.removeEventListener('scroll', onScroll);
            scroller.removeEventListener('pointermove', onPointerMove);
            scroller.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerUp);
        };
    }, [scroller]);
};
