import React from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';
import { isSurfaceAttended } from '@/lib/surfaceAttention';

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
            if (event.pointerType === 'mouse' && event.buttons === 0 && isSurfaceAttended()) moveTo(anchorOf(event.target));
        };
        const handleWindowBlur = () => {
            endPress();
            close();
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
        window.addEventListener('blur', handleWindowBlur);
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
            window.removeEventListener('blur', handleWindowBlur);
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

export function useHoverTooltipAnchor() {
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
    const cancelDelay = React.useRef<(() => void) | undefined>(undefined);
    const clearDelay = React.useCallback(() => {
        cancelDelay.current?.();
        cancelDelay.current = undefined;
    }, []);
    const close = React.useCallback(() => {
        clearDelay();
        setAnchor(null);
    }, [clearDelay]);
    React.useEffect(() => clearDelay, [clearDelay]);
    React.useEffect(() => {
        window.addEventListener('blur', close);
        return () => window.removeEventListener('blur', close);
    }, [close]);
    return {
        anchor,
        focus: (target: HTMLElement) => setAnchor(target),
        enter: (target: HTMLElement) => {
            if (!isSurfaceAttended()) return;
            clearDelay();
            cancelDelay.current = afterDelay(OPEN_DELAY_MS, () => setAnchor(target));
        },
        close,
    };
}

export const LINKED_EVENTS = [
    'onPointerEnter', 'onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel',
    'onMouseOver', 'onMouseMove', 'onMouseLeave',
    'onClickCapture', 'onClick', 'onContextMenu', 'onKeyDown', 'onFocus', 'onBlur',
] as const;

export type LinkedProps = Pick<React.HTMLAttributes<HTMLElement>, (typeof LINKED_EVENTS)[number]>;

export function useLinkedTrigger(
    target: HTMLElement,
    linked: React.RefObject<LinkedProps | null>,
    props: LinkedProps,
    ref: React.Ref<HTMLElement> | undefined,
) {
    React.useImperativeHandle(ref, () => target, [target]);
    React.useLayoutEffect(() => {
        linked.current = props;
        const attributes = Object.entries(props).filter(([name, value]) => name.startsWith('data-') && value !== undefined);
        for (const [name, value] of attributes) target.setAttribute(name, String(value));
        return () => {
            linked.current = null;
            for (const [name] of attributes) target.removeAttribute(name);
        };
    });
}
