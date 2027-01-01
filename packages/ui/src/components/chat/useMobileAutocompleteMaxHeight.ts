import React from 'react';

const STRIPS_ABOVE_TRANSCRIPT = '[data-lead-digest], [data-pinned-row]';

const ACTIVITY_CARD_INSETS_AND_BORDERS_PX = 2 * 5 + 2 * 1;

const lowestStripBottom = (el: HTMLElement, mainTop: number): number | undefined => {
    let lowest: number | undefined;
    for (const strip of el.closest('[data-composer-bound]')?.querySelectorAll<HTMLElement>(STRIPS_ABOVE_TRANSCRIPT) ?? []) {
        const rect = strip.getBoundingClientRect();
        if (rect.height > 0 && rect.bottom >= mainTop && (lowest === undefined || rect.bottom > lowest)) lowest = rect.bottom;
    }
    return lowest;
};

export const useMobileAutocompleteMaxHeight = (
    containerRef: React.RefObject<HTMLElement | null>,
    enabled: boolean,
    normalMaxHeight = 256,
    minimumHeight = 120,
    mode: 'default' | 'btw' | 'activity' = 'default',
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
            if (!main && mode !== 'activity') return;
            const visualTop = window.visualViewport?.offsetTop ?? 0;
            const mainTop = main?.getBoundingClientRect().top ?? 0;
            const stripBottom = mode !== 'default' ? lowestStripBottom(el, mainTop) : undefined;
            const boundaryTop = Math.max(mainTop, visualTop, stripBottom ?? mainTop);
            const rect = el.getBoundingClientRect();
            const panelRoot = isBtw ? el.closest('[data-floating-panel-root]') : null;
            let measuredBottom = rect.bottom;
            if (panelRoot) {
                const rootBottom = panelRoot.getBoundingClientRect().bottom;
                if (rect.height > 0) bodyBottomOffsetRef.current = rootBottom - rect.bottom;
                measuredBottom = rootBottom - bodyBottomOffsetRef.current;
            }
            const section = mode === 'default' ? el.closest('[data-section]') : null;
            const card = section?.closest('.oc-activity-card');
            if (section && card) {
                measuredBottom = card.getBoundingClientRect().bottom - (section.getBoundingClientRect().bottom - rect.bottom);
            }
            const available = Math.max(0, Math.floor(measuredBottom - boundaryTop - 8));
            if (mode === 'activity') {
                const noSpace = available < ACTIVITY_CARD_INSETS_AND_BORDERS_PX;
                el.toggleAttribute('data-no-space', noSpace);
                el.style.setProperty('--oc-activity-space', `${noSpace ? 0 : available}px`);
                return;
            }
            const next = available < normalMaxHeight ? Math.max(minimumHeight, available) : undefined;
            setMaxHeight((prev) => (prev === next ? prev : next));
        };
        measureRef.current = measure;
        measure();
        window.addEventListener('resize', measure);
        window.addEventListener('oc:keyboard-settled', measure);
        window.visualViewport?.addEventListener('resize', measure);
        window.visualViewport?.addEventListener('scroll', measure);
        const observed = mode !== 'default'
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
