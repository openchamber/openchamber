import React from 'react';
import { publishActivityCardRoom, withdrawActivityCardRoom } from '@/components/chat/composer/state/composerInsetReaders';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { hasOpenDropdown } from './keyboard-shortcut-dom';

const heightWithMargin = (element: HTMLElement): number => (
    element.getBoundingClientRect().height + (Number.parseFloat(getComputedStyle(element).marginBottom) || 0)
);

export function useActivityCardRoom(anchorRef: React.RefObject<HTMLElement | null>, open: boolean, keepRoom: boolean) {
    const openRef = React.useRef(open);
    openRef.current = open;
    const afterRenderRef = React.useRef<(() => void) | null>(null);
    const reserves = open || keepRoom;
    React.useLayoutEffect(() => {
        const anchor = anchorRef.current;
        const column = anchor?.closest<HTMLElement>('[data-composer-bound]');
        if (!reserves || !anchor || !column) return;
        let form: HTMLElement | null = null;
        const publish = () => {
            if (!openRef.current || !(anchor.offsetParent instanceof HTMLElement)) return;
            if (form !== anchor.offsetParent) {
                if (form) observer?.unobserve(form);
                form = anchor.offsetParent;
                observer?.observe(form, { box: 'border-box' });
            }
            room = Math.ceil(heightWithMargin(anchor) + heightWithMargin(form));
            publishActivityCardRoom(column, publish, room);
        };
        let room = 0;
        let stillFrames = 0;
        let cancelFrame: (() => void) | null = null;
        const publishUntilStill = () => {
            const before = room;
            publish();
            stillFrames = room === before ? stillFrames + 1 : 0;
            cancelFrame = stillFrames < 2 ? onNextFrame(publishUntilStill) : null;
        };
        const followHeight = () => {
            stillFrames = 0;
            cancelFrame ??= onNextFrame(publishUntilStill);
        };
        const observer = globalThis.ResizeObserver && new ResizeObserver(followHeight);
        observer?.observe(anchor, { box: 'border-box' });
        afterRenderRef.current = () => {
            if (!cancelFrame) publish();
            followHeight();
        };
        return () => {
            afterRenderRef.current = null;
            cancelFrame?.();
            observer?.disconnect();
            withdrawActivityCardRoom(column, publish);
        };
    }, [anchorRef, reserves]);
    React.useLayoutEffect(() => afterRenderRef.current?.());
}

export function useActivitySectionInView(card: React.RefObject<HTMLElement | null>, target: string | null, items: readonly object[]) {
    React.useLayoutEffect(() => {
        const scroller = card.current;
        if (!scroller || !target) return;
        const section = scroller.querySelector<HTMLElement>(`[data-section="${target}"]`);
        if (!section) return;
        const show = () => {
            const top = section.offsetTop - 5;
            const bottom = top + section.offsetHeight + 10;
            if (top < scroller.scrollTop || section.offsetHeight > scroller.clientHeight) scroller.scrollTop = top;
            else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight;
        };
        show();
        const observer = globalThis.ResizeObserver && new ResizeObserver(show);
        for (const child of scroller.children) observer?.observe(child);
        return () => observer?.disconnect();
    }, [card, target, items]);
}

export function useActivityCardDismiss(anchor: React.RefObject<HTMLElement | null>, { open, onEscape, onOutside }: {
    open: boolean;
    onEscape: () => void;
    onOutside: () => void;
}) {
    React.useEffect(() => {
        const column = anchor.current?.closest<HTMLElement>('[data-composer-bound]') ?? anchor.current;
        if (!open || !column) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || hasOpenDropdown()) return;
            event.preventDefault();
            event.stopPropagation();
            onEscape();
        };
        const outside = (event: MouseEvent) => {
            if (!(event.target instanceof Element) || anchor.current?.contains(event.target)) return;
            if (column.contains(event.target) && event.target.closest('[data-activity-toggle]')) return;
            onOutside();
        };
        column.addEventListener('keydown', escape);
        document.addEventListener('click', outside, true);
        return () => {
            column.removeEventListener('keydown', escape);
            document.removeEventListener('click', outside, true);
        };
    }, [anchor, open, onEscape, onOutside]);
}
