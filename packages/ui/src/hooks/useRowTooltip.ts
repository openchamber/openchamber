import React from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';

const OPEN_DELAY_MS = 300;

const anchorOf = (target: EventTarget | null): HTMLElement | null => (
    target instanceof Element ? target.closest<HTMLElement>('[data-row-tooltip]') : null
);

const LONG_PRESS_MS = 600;
const LONG_PRESS_CLOSE_MS = 1600;
const LONG_PRESS_MOVE_TOLERANCE = 10;

type DelegatedTooltip = { anchor: HTMLElement; label: string };

export function useDelegatedTooltipAnchor(containerRef: React.RefObject<HTMLElement | null>) {
    const [shown, setShown] = React.useState<DelegatedTooltip | null>(null);

    React.useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        let current: HTMLElement | null = null;
        let open = false;
        let cancelDelay: (() => void) | undefined;
        let cancelPress: (() => void) | undefined;
        let cancelPressClose: (() => void) | undefined;
        let pressStart: { x: number; y: number } | null = null;
        let suppressClick = false;
        let watched: MutationObserver | undefined;

        const watch = (target: HTMLElement | null) => {
            watched?.disconnect();
            watched = undefined;
            if (!target) return;
            watched = new MutationObserver(() => {
                const label = target.dataset.rowTooltip;
                if (label === undefined) close();
                else setShown((previous) => (previous?.anchor === target && previous.label !== label ? { anchor: target, label } : previous));
            });
            watched.observe(target, { attributes: true, attributeFilter: ['data-row-tooltip'] });
        };
        const close = () => {
            cancelDelay?.();
            open = false;
            watch(null);
            setShown(null);
        };
        const show = (target: HTMLElement) => {
            const label = target.dataset.rowTooltip;
            if (label === undefined) return;
            open = true;
            watch(target);
            setShown({ anchor: target, label });
        };
        const moveTo = (target: HTMLElement | null) => {
            if (target === current) return;
            current = target;
            cancelDelay?.();
            if (!target) close();
            else if (open) show(target);
            else cancelDelay = afterDelay(OPEN_DELAY_MS, () => show(target));
        };
        const endPress = () => {
            cancelPress?.();
            cancelPress = undefined;
            pressStart = null;
        };

        const handlePointerOver = (event: PointerEvent) => {
            if (event.pointerType === 'mouse' && event.buttons === 0) moveTo(anchorOf(event.target));
        };
        const handleLeave = () => moveTo(null);
        const handleFocusIn = (event: FocusEvent) => {
            if (event.target instanceof Element && event.target.matches(':focus-visible')) moveTo(anchorOf(event.target));
        };
        const handlePointerDown = (event: PointerEvent) => {
            if (event.pointerType !== 'touch' && event.pointerType !== 'pen') {
                close();
                return;
            }
            endPress();
            cancelPressClose?.();
            suppressClick = false;
            const target = anchorOf(event.target);
            if (!target) return;
            pressStart = { x: event.clientX, y: event.clientY };
            cancelPress = afterDelay(LONG_PRESS_MS, () => {
                cancelPress = undefined;
                suppressClick = true;
                current = target;
                show(target);
            });
        };
        const handlePointerMove = (event: PointerEvent) => {
            if (!pressStart) return;
            if (Math.abs(event.clientX - pressStart.x) > LONG_PRESS_MOVE_TOLERANCE
                || Math.abs(event.clientY - pressStart.y) > LONG_PRESS_MOVE_TOLERANCE) endPress();
        };
        const handlePointerEnd = () => {
            endPress();
            if (!suppressClick) return;
            cancelPressClose?.();
            cancelPressClose = afterDelay(LONG_PRESS_CLOSE_MS, () => {
                suppressClick = false;
                current = null;
                close();
            });
        };
        const handleClick = (event: MouseEvent) => {
            if (suppressClick) {
                suppressClick = false;
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            close();
        };
        const handleContextMenu = (event: MouseEvent) => {
            if (suppressClick) event.preventDefault();
        };

        container.addEventListener('pointerover', handlePointerOver);
        container.addEventListener('pointerleave', handleLeave);
        container.addEventListener('pointerdown', handlePointerDown, true);
        container.addEventListener('pointermove', handlePointerMove, true);
        container.addEventListener('pointerup', handlePointerEnd, true);
        container.addEventListener('pointercancel', handlePointerEnd, true);
        container.addEventListener('contextmenu', handleContextMenu, true);
        container.addEventListener('keydown', close);
        container.addEventListener('focusin', handleFocusIn);
        container.addEventListener('focusout', handleLeave);
        container.addEventListener('click', handleClick, true);
        container.addEventListener('scroll', close, true);
        return () => {
            cancelDelay?.();
            endPress();
            cancelPressClose?.();
            watched?.disconnect();
            container.removeEventListener('pointerover', handlePointerOver);
            container.removeEventListener('pointerleave', handleLeave);
            container.removeEventListener('pointerdown', handlePointerDown, true);
            container.removeEventListener('pointermove', handlePointerMove, true);
            container.removeEventListener('pointerup', handlePointerEnd, true);
            container.removeEventListener('pointercancel', handlePointerEnd, true);
            container.removeEventListener('contextmenu', handleContextMenu, true);
            container.removeEventListener('keydown', close);
            container.removeEventListener('focusin', handleFocusIn);
            container.removeEventListener('focusout', handleLeave);
            container.removeEventListener('click', handleClick, true);
            container.removeEventListener('scroll', close, true);
        };
    }, [containerRef]);

    return { anchor: shown?.anchor ?? null, label: shown?.label ?? null, close: () => setShown(null) };
}

export function useNativeTooltipOpen(target: HTMLElement) {
    const [open, setOpen] = React.useState(false);

    React.useEffect(() => {
        let cancelDelay: (() => void) | undefined;
        const close = () => {
            cancelDelay?.();
            setOpen(false);
        };
        const enter = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            cancelDelay?.();
            cancelDelay = afterDelay(OPEN_DELAY_MS, () => setOpen(true));
        };
        const focus = () => {
            if (target.matches(':focus-visible')) setOpen(true);
        };
        target.addEventListener('pointerenter', enter);
        target.addEventListener('pointerleave', close);
        target.addEventListener('pointerdown', close);
        target.addEventListener('focus', focus);
        target.addEventListener('blur', close);
        return () => {
            cancelDelay?.();
            target.removeEventListener('pointerenter', enter);
            target.removeEventListener('pointerleave', close);
            target.removeEventListener('pointerdown', close);
            target.removeEventListener('focus', focus);
            target.removeEventListener('blur', close);
        };
    }, [target]);

    return { open, setOpen };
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
