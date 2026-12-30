import React from 'react';

import { isSurfaceAttended, onSurfaceAttentionChange } from '@/lib/surfaceAttention';

let desktopWindowFocused = true;
globalThis.window?.addEventListener('openchamber:window-focus', (event) => {
    if (event instanceof CustomEvent) desktopWindowFocused = event.detail === true;
});

const isWindowAttended = (): boolean => (
    isSurfaceAttended() || (desktopWindowFocused && document.activeElement?.localName === 'webview')
);

export const useUnattendedTitles = (scroller: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scroller) return;
        let hovered: Element | null = null;
        let held: { element: Element; title: string } | null = null;
        let observing = false;

        const release = () => {
            if (held?.element.getAttribute('title') === '') held.element.setAttribute('title', held.title);
            held = null;
        };
        const sync = () => {
            const unattended = hovered !== null && !isWindowAttended();
            if (unattended !== observing) {
                observing = unattended;
                if (unattended) observer.observe(scroller, { subtree: true, attributes: true, attributeFilter: ['title'] });
                else observer.disconnect();
            }
            const titled = unattended ? hovered?.closest('[title]') : null;
            const element = titled && scroller.contains(titled) ? titled : null;
            if (held && held.element !== element) release();
            const title = element?.getAttribute('title');
            if (!element || !title) return;
            held = { element, title };
            element.setAttribute('title', '');
        };
        const observer = new MutationObserver(sync);
        const onPointer = (event: PointerEvent) => {
            hovered = event.target instanceof Element ? event.target : null;
            sync();
        };
        const onLeave = () => {
            hovered = null;
            sync();
        };

        const stopAttention = onSurfaceAttentionChange(sync);
        window.addEventListener('openchamber:window-focus', sync);
        scroller.addEventListener('pointerover', onPointer, { capture: true, passive: true });
        scroller.addEventListener('pointermove', onPointer, { capture: true, passive: true });
        scroller.addEventListener('pointerleave', onLeave);
        return () => {
            stopAttention();
            window.removeEventListener('openchamber:window-focus', sync);
            onLeave();
            scroller.removeEventListener('pointerover', onPointer, { capture: true });
            scroller.removeEventListener('pointermove', onPointer, { capture: true });
            scroller.removeEventListener('pointerleave', onLeave);
        };
    }, [scroller]);
};
