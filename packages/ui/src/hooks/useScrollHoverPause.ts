import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

const REST_MS = 150;

export const useScrollHoverPause = (scroller: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scroller) return;
        let pressed = false;
        let touch = false;
        let cancelRest: (() => void) | null = null;
        const resume = () => {
            cancelRest = null;
            scroller.removeAttribute('data-scroll-paused');
        };
        const onPointerDown = (event: PointerEvent) => {
            pressed = true;
            touch = event.pointerType === 'touch' || event.pointerType === 'pen';
            if (cancelRest) {
                cancelRest();
                resume();
            }
        };
        const onPointerUp = () => {
            pressed = false;
        };
        const onScroll = () => {
            if (pressed || touch) return;
            if (!scroller.hasAttribute('data-scroll-paused')) {
                scroller.style.setProperty('--oc-scroll-shield-height', `${scroller.clientHeight}px`);
                scroller.setAttribute('data-scroll-paused', '');
            }
            cancelRest?.();
            cancelRest = afterDelay(REST_MS, resume);
        };
        const onPointerMove = (event: PointerEvent) => {
            if (event.pointerType === 'mouse') touch = false;
        };
        scroller.addEventListener('scroll', onScroll, { passive: true });
        scroller.addEventListener('pointerdown', onPointerDown, { passive: true });
        scroller.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerup', onPointerUp, { passive: true });
        window.addEventListener('pointercancel', onPointerUp, { passive: true });
        return () => {
            cancelRest?.();
            resume();
            scroller.removeEventListener('scroll', onScroll);
            scroller.removeEventListener('pointerdown', onPointerDown);
            scroller.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerUp);
        };
    }, [scroller]);
};
