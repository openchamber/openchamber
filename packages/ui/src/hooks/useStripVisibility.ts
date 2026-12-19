import React from 'react';

const KEY_ATTRIBUTE = 'data-strip-key';

export type StripVisibility = {
    rootRef: React.RefCallback<HTMLElement>;
    watch: (node: HTMLElement | null) => (() => void) | undefined;
    visible: ReadonlySet<string>;
};

export function useStripVisibility(rootMargin: string): StripVisibility {
    const [visible, setVisible] = React.useState<ReadonlySet<string>>(() => new Set());
    const observerRef = React.useRef<IntersectionObserver | null>(null);
    const pendingRef = React.useRef(new Set<HTMLElement>());

    const rootRef = React.useCallback((root: HTMLElement | null) => {
        if (!root) return undefined;
        const observer = new IntersectionObserver((entries) => {
            setVisible((previous) => {
                let next: Set<string> | null = null;
                for (const entry of entries) {
                    const key = entry.target.getAttribute(KEY_ATTRIBUTE);
                    if (key === null || entry.isIntersecting === previous.has(key)) continue;
                    next ??= new Set(previous);
                    if (entry.isIntersecting) next.add(key);
                    else next.delete(key);
                }
                return next ?? previous;
            });
        }, { root, rootMargin });
        observerRef.current = observer;
        for (const node of pendingRef.current) observer.observe(node);
        pendingRef.current.clear();
        return () => {
            observer.disconnect();
            observerRef.current = null;
        };
    }, [rootMargin]);

    const watch = React.useCallback((node: HTMLElement | null) => {
        if (!node) return undefined;
        const observer = observerRef.current;
        if (observer) observer.observe(node);
        else pendingRef.current.add(node);
        return () => {
            pendingRef.current.delete(node);
            observerRef.current?.unobserve(node);
        };
    }, []);

    return { rootRef, watch, visible };
}

export const stripKeyProps = (key: string) => ({ [KEY_ATTRIBUTE]: key });
