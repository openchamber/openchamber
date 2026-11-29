import React from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';

const OPEN_DELAY_MS = 300;

const anchorOf = (target: EventTarget | null): HTMLElement | null => (
    target instanceof Element ? target.closest<HTMLElement>('[data-row-tooltip]') : null
);

export function useDelegatedTooltipAnchor(containerRef: React.RefObject<HTMLElement | null>) {
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);

    React.useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        let current: HTMLElement | null = null;
        let open = false;
        let cancelDelay: (() => void) | undefined;

        const close = () => {
            cancelDelay?.();
            open = false;
            setAnchor(null);
        };
        const show = (target: HTMLElement) => {
            open = true;
            setAnchor(target);
        };
        const moveTo = (target: HTMLElement | null) => {
            if (target === current) return;
            current = target;
            cancelDelay?.();
            if (!target) close();
            else if (open) show(target);
            else cancelDelay = afterDelay(OPEN_DELAY_MS, () => show(target));
        };

        const handlePointerOver = (event: PointerEvent) => {
            if (event.pointerType === 'mouse' && event.buttons === 0) moveTo(anchorOf(event.target));
        };
        const handleLeave = () => moveTo(null);
        const handleFocusIn = (event: FocusEvent) => {
            if (event.target instanceof Element && event.target.matches(':focus-visible')) moveTo(anchorOf(event.target));
        };

        container.addEventListener('pointerover', handlePointerOver);
        container.addEventListener('pointerleave', handleLeave);
        container.addEventListener('pointerdown', close);
        container.addEventListener('keydown', close);
        container.addEventListener('focusin', handleFocusIn);
        container.addEventListener('focusout', handleLeave);
        container.addEventListener('click', close, true);
        container.addEventListener('scroll', close, true);
        return () => {
            cancelDelay?.();
            container.removeEventListener('pointerover', handlePointerOver);
            container.removeEventListener('pointerleave', handleLeave);
            container.removeEventListener('pointerdown', close);
            container.removeEventListener('keydown', close);
            container.removeEventListener('focusin', handleFocusIn);
            container.removeEventListener('focusout', handleLeave);
            container.removeEventListener('click', close, true);
            container.removeEventListener('scroll', close, true);
        };
    }, [containerRef]);

    return { anchor, close: () => setAnchor(null) };
}

export function useHoverTooltipAnchor() {
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
    const cancelDelay = React.useRef<(() => void) | undefined>(undefined);
    const clearDelay = React.useCallback(() => {
        cancelDelay.current?.();
        cancelDelay.current = undefined;
    }, []);
    React.useEffect(() => clearDelay, [clearDelay]);
    return {
        anchor,
        focus: (target: HTMLElement) => setAnchor(target),
        enter: (target: HTMLElement) => {
            clearDelay();
            cancelDelay.current = afterDelay(OPEN_DELAY_MS, () => setAnchor(target));
        },
        close: () => {
            clearDelay();
            setAnchor(null);
        },
    };
}
