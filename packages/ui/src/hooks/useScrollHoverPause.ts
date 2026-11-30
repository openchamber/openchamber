import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

const REST_MS = 150;

export const useScrollHoverPause = (scroller: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scroller) return;
        let cancelRest: (() => void) | null = null;
        let pressed = false;
        const paused = () => scroller.hasAttribute('data-scroll-paused');
        const resume = () => {
            cancelRest?.();
            cancelRest = null;
            scroller.removeAttribute('data-scroll-paused');
        };
        const onWheel = (event: WheelEvent) => {
            if (pressed || event.buttons !== 0) return;
            if (!paused()) scroller.setAttribute('data-scroll-paused', '');
            cancelRest?.();
            cancelRest = afterDelay(REST_MS, resume);
        };
        const onPointerMove = (event: PointerEvent) => {
            if (paused() && (event.movementX !== 0 || event.movementY !== 0)) resume();
        };
        const onPointerDown = () => {
            pressed = true;
            if (paused()) resume();
        };
        const onPointerUp = () => {
            pressed = false;
        };
        scroller.addEventListener('wheel', onWheel, { passive: true });
        scroller.addEventListener('pointermove', onPointerMove, { passive: true });
        scroller.addEventListener('pointerdown', onPointerDown, { passive: true });
        window.addEventListener('pointerup', onPointerUp, { passive: true });
        window.addEventListener('pointercancel', onPointerUp, { passive: true });
        return () => {
            resume();
            scroller.removeEventListener('wheel', onWheel);
            scroller.removeEventListener('pointermove', onPointerMove);
            scroller.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerUp);
        };
    }, [scroller]);
};
