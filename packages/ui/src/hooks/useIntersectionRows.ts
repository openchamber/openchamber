import React from 'react';
import { flushSync } from 'react-dom';
import { reportScrollBeforePaint } from '@/lib/reportScrollBeforePaint';

export function useIntersectionRows(scrollRef: React.RefObject<HTMLElement | null>, enabled: boolean, overscan: number) {
    const observerRef = React.useRef<IntersectionObserver | null>(null);
    const rowsRef = React.useRef(new Map<Element, (visible: boolean) => void>());
    const gapsRef = React.useRef(new Map<Element, () => void>());
    const observeRow = React.useCallback((node: Element, update: (visible: boolean) => void, fillGap?: () => void) => {
        rowsRef.current.set(node, update);
        if (fillGap) gapsRef.current.set(node, fillGap);
        observerRef.current?.observe(node);
        return () => {
            rowsRef.current.delete(node);
            gapsRef.current.delete(node);
            observerRef.current?.unobserve(node);
        };
    }, []);

    React.useEffect(() => {
        const root = scrollRef.current;
        if (!enabled || !root) return;
        let rootHidden = false;
        const observer = new IntersectionObserver((changes) => {
            const shown = changes.filter((change) => change.rootBounds && change.rootBounds.height > 0);
            if (shown.length === 0) {
                rootHidden = true;
                return;
            }
            if (rootHidden) {
                rootHidden = false;
                for (const row of rowsRef.current.keys()) {
                    observer.unobserve(row);
                    observer.observe(row);
                }
                return;
            }
            for (const change of shown) rowsRef.current.get(change.target)?.(change.isIntersecting);
        }, { root, rootMargin: `${overscan}px 0px` });
        observerRef.current = observer;
        for (const row of rowsRef.current.keys()) observer.observe(row);
        const fillGaps = () => {
            if (gapsRef.current.size === 0 || root.clientHeight === 0) return;
            const { top, bottom } = root.getBoundingClientRect();
            const shown = [...gapsRef.current].filter(([gap]) => {
                const rect = gap.getBoundingClientRect();
                return rect.bottom > top && rect.top < bottom;
            });
            if (shown.length > 0) flushSync(() => shown.forEach(([, fillGap]) => fillGap()));
        };
        root.addEventListener('scroll', fillGaps, { passive: true });
        const stopReporting = reportScrollBeforePaint(root);
        return () => {
            stopReporting();
            root.removeEventListener('scroll', fillGaps);
            observer.disconnect();
            observerRef.current = null;
        };
    }, [enabled, overscan, scrollRef]);

    return observeRow;
}
