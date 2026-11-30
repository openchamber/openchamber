import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

const REST_MS = 150;
const SHIELD_CLASS = 'oc-scroll-shield';

type Press = { x: number; y: number };

export const useScrollHoverPause = (scroller: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scroller) return;
        let cancelRest: (() => void) | null = null;
        let shieldPress: Press | null = null;
        const paused = () => scroller.hasAttribute('data-scroll-paused');
        const fitShield = () => {
            scroller.style.setProperty('--oc-scroll-shield-height', `${scroller.clientHeight}px`);
        };
        const resume = () => {
            cancelRest?.();
            cancelRest = null;
            scroller.removeAttribute('data-scroll-paused');
        };
        const onWheel = () => {
            if (!paused()) {
                fitShield();
                scroller.setAttribute('data-scroll-paused', '');
            }
            cancelRest?.();
            cancelRest = afterDelay(REST_MS, resume);
        };
        const onPointerMove = (event: PointerEvent) => {
            if (paused() && (event.movementX !== 0 || event.movementY !== 0)) resume();
        };
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target;
            shieldPress = target instanceof Element && target.classList.contains(SHIELD_CLASS)
                ? { x: event.clientX, y: event.clientY }
                : null;
            if (paused()) resume();
        };
        const onClick = (event: MouseEvent) => {
            const press = shieldPress;
            shieldPress = null;
            if (!press || event.target !== scroller) return;
            const under = document.elementFromPoint(event.clientX, event.clientY);
            if (!under || under === scroller || !scroller.contains(under)) return;
            event.stopImmediatePropagation();
            under.dispatchEvent(new MouseEvent('click', event));
        };
        const resizeObserver = typeof ResizeObserver === 'undefined'
            ? null
            : new ResizeObserver(() => {
                if (paused()) fitShield();
            });
        resizeObserver?.observe(scroller);
        scroller.addEventListener('wheel', onWheel, { passive: true });
        scroller.addEventListener('pointermove', onPointerMove, { passive: true });
        scroller.addEventListener('pointerdown', onPointerDown, { passive: true });
        scroller.addEventListener('click', onClick, true);
        return () => {
            resume();
            resizeObserver?.disconnect();
            scroller.removeEventListener('wheel', onWheel);
            scroller.removeEventListener('pointermove', onPointerMove);
            scroller.removeEventListener('pointerdown', onPointerDown);
            scroller.removeEventListener('click', onClick, true);
        };
    }, [scroller]);
};
