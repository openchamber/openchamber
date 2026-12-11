import React from 'react';
import { onNextFrame } from '@/lib/timing/onNextFrame';

export type ViewportSize = { width: number; height: number };

const FOCUSABLE_SELECTOR = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

const getWindowViewport = (): ViewportSize => ({
    width: globalThis.window ? globalThis.window.innerWidth : 0,
    height: globalThis.window ? globalThis.window.innerHeight : 0,
});

export function useWindowViewport(open: boolean): ViewportSize {
    const [viewport, setViewport] = React.useState<ViewportSize>(getWindowViewport);

    React.useEffect(() => {
        if (!open || !globalThis.window) {
            return;
        }
        const onResize = () => setViewport(getWindowViewport());
        onResize();
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [open]);

    return viewport;
}

export function useObservedElementSize(element: HTMLElement | null): ViewportSize | null {
    const [size, setSize] = React.useState<ViewportSize | null>(null);

    React.useEffect(() => {
        if (!element) {
            setSize(null);
            return;
        }
        const readSize = () => {
            if (element.clientWidth > 0 && element.clientHeight > 0) {
                setSize({ width: element.clientWidth, height: element.clientHeight });
            }
        };
        readSize();
        const Observer = globalThis.ResizeObserver;
        if (!Observer) return;
        const observer = new Observer(readSize);
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);

    return size;
}

const visibleFocusables = (root: HTMLElement): HTMLElement[] => (
    [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((node) => (
        !node.closest('[inert], [hidden]')
        && node.getAttribute('aria-hidden') !== 'true'
        && node.tabIndex >= 0
    ))
);

export function useOverlayAutoFocus(active: boolean, rootRef: React.RefObject<HTMLElement | null>): void {
    React.useEffect(() => {
        if (!active) return;
        const focusRoot = () => {
            const root = rootRef.current;
            if (!root) return;
            const doc = root.ownerDocument;
            if (!root.contains(doc.activeElement)) {
                doc.defaultView?.focus();
                root.focus({ preventScroll: true });
            }
        };
        focusRoot();
        const cancelFrame = onNextFrame(focusRoot);
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Tab') return;
            const root = rootRef.current;
            if (!root) return;
            const focusables = visibleFocusables(root);
            event.preventDefault();
            event.stopPropagation();
            if (focusables.length === 0) {
                root.focus({ preventScroll: true });
                return;
            }
            const activeElement = root.ownerDocument.activeElement;
            const currentIndex = activeElement instanceof HTMLElement ? focusables.indexOf(activeElement) : -1;
            const nextIndex = currentIndex < 0
                ? (event.shiftKey ? focusables.length - 1 : 0)
                : (currentIndex + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
            focusables[nextIndex]?.focus({ preventScroll: true });
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            cancelFrame();
            window.removeEventListener('keydown', onKeyDown, true);
        };
    }, [active, rootRef]);
}

export function useGalleryArrowNavigation({
    enabled,
    direction,
    onPrevious,
    onNext,
}: {
    enabled: boolean;
    direction: 'ltr' | 'rtl';
    onPrevious: () => void;
    onNext: () => void;
}): void {
    React.useEffect(() => {
        if (!enabled) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const previousKey = direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
            const nextKey = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
            if (event.key === previousKey) {
                event.preventDefault();
                event.stopPropagation();
                onPrevious();
                return;
            }
            if (event.key === nextKey) {
                event.preventDefault();
                event.stopPropagation();
                onNext();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [direction, enabled, onNext, onPrevious]);
}
