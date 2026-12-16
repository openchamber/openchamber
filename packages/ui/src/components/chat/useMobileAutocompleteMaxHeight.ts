import React from 'react';

const leadDigestBottom = (el: HTMLElement, mainTop: number): number | undefined => {
    const digest = el.closest('[data-composer-bound]')?.querySelector<HTMLElement>('[data-lead-digest]');
    const rect = digest?.getBoundingClientRect();
    return rect && rect.height > 0 && rect.bottom >= mainTop ? rect.bottom : undefined;
};

export const useMobileAutocompleteMaxHeight = (
    containerRef: React.RefObject<HTMLElement | null>,
    enabled: boolean,
    normalMaxHeight = 256,
    minimumHeight = 120,
    mode: 'default' | 'btw' = 'default',
): number | undefined => {
    const [maxHeight, setMaxHeight] = React.useState<number | undefined>(undefined);
    const isBtw = mode === 'btw';
    const measureRef = React.useRef<() => void>(() => {});
    const bodyBottomOffsetRef = React.useRef(0);
    const resizeObserverRef = React.useRef<ResizeObserver | null>(null);

    React.useLayoutEffect(() => {
        if (!enabled) {
            resizeObserverRef.current?.disconnect();
            resizeObserverRef.current = null;
            return;
        }
        const measure = () => {
            const el = containerRef.current;
            if (!el) return;
            const main = el.closest('main');
            if (!main) return;
            const visualTop = window.visualViewport?.offsetTop ?? 0;
            const mainTop = main.getBoundingClientRect().top;
            const digestBottom = isBtw ? leadDigestBottom(el, mainTop) : undefined;
            const boundaryTop = Math.max(mainTop, visualTop, digestBottom ?? mainTop);
            const rect = el.getBoundingClientRect();
            const panelRoot = isBtw ? el.closest('[data-floating-panel-root]') : null;
            let measuredBottom = rect.bottom;
            if (panelRoot) {
                const rootBottom = panelRoot.getBoundingClientRect().bottom;
                // At zero height the body edge moves with the cap. Keep the
                // last measured offset of the fixed rows below the body.
                if (rect.height > 0) bodyBottomOffsetRef.current = rootBottom - rect.bottom;
                measuredBottom = rootBottom - bodyBottomOffsetRef.current;
            }
            const available = Math.max(0, Math.floor(measuredBottom - boundaryTop - 8));
            const next = available < normalMaxHeight ? Math.max(minimumHeight, available) : undefined;
            setMaxHeight((prev) => (prev === next ? prev : next));
        };
        measureRef.current = measure;
        measure();
        window.addEventListener('resize', measure);
        window.addEventListener('oc:keyboard-settled', measure);
        window.visualViewport?.addEventListener('resize', measure);
        window.visualViewport?.addEventListener('scroll', measure);
        const observed = isBtw
            ? containerRef.current?.closest('[data-composer-bound]')?.querySelectorAll('[data-scrollbar="chat"], [data-composer-slot]')
            : undefined;
        const ResizeObserverCtor = globalThis.ResizeObserver;
        if (observed?.length && ResizeObserverCtor) {
            if (!resizeObserverRef.current) {
                resizeObserverRef.current = new ResizeObserverCtor(() => measureRef.current());
            }
            for (const target of observed) resizeObserverRef.current.observe(target);
        } else {
            resizeObserverRef.current?.disconnect();
            resizeObserverRef.current = null;
        }
        return () => {
            window.removeEventListener('resize', measure);
            window.removeEventListener('oc:keyboard-settled', measure);
            window.visualViewport?.removeEventListener('resize', measure);
            window.visualViewport?.removeEventListener('scroll', measure);
            resizeObserverRef.current?.disconnect();
        };
    });

    return enabled ? maxHeight : undefined;
};
