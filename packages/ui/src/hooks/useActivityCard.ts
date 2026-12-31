import React from 'react';
import { hasOpenDropdown } from './keyboard-shortcut-dom';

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
