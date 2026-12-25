import * as React from 'react';
import { onIdle } from '@/lib/timing/onIdle';

const LAYOUT_TIMEOUT_MS = 1000;

// external: https://react.dev/reference/react/Activity a hidden Activity sets `display: none !important` inline on its own top nodes and on those of every portal inside it, again on later commits. That drops the layout `content-visibility: hidden` keeps.
const keepLayout = (node: Node): boolean => {
    if (!(node instanceof HTMLElement) || node.style.display !== 'none' || node.style.getPropertyPriority('display') !== 'important') return false;
    node.style.removeProperty('display');
    return true;
};

export const useKeptLayout = (boxRef: React.RefObject<HTMLElement | null>, hidden: boolean): void => {
    React.useLayoutEffect(() => {
        const box = boxRef.current;
        if (!hidden || !box) return;
        let cancel: (() => void) | null = null;
        const layOutBeforeReturn = () => {
            cancel ??= onIdle(() => {
                cancel = null;
                void box.firstElementChild?.scrollHeight;
            }, LAYOUT_TIMEOUT_MS, 1);
        };
        for (const node of box.querySelectorAll('[style*="display"]')) keepLayout(node);
        layOutBeforeReturn();
        const observer = new MutationObserver((records) => {
            let kept = false;
            for (const { target } of records) kept = keepLayout(target) || kept;
            if (kept) layOutBeforeReturn();
        });
        observer.observe(box, { subtree: true, attributeFilter: ['style'] });
        return () => {
            cancel?.();
            observer.disconnect();
        };
    }, [boxRef, hidden]);
};
