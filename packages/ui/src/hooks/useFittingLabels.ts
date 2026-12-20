import React from 'react';

const NONE: ReadonlySet<string> = new Set();
const OUT_OF_FLOW = new Set(['absolute', 'fixed']);

export const FIT_LABEL_CLASS = 'max-w-[16rem] truncate';
export const FOLDED_LABEL_CLASS = 'sr-only max-w-[16rem]';

export function useFittingLabels(rowRef: React.RefObject<HTMLElement | null>, order: readonly string[]): ReadonlySet<string> {
    const [folded, setFolded] = React.useState<ReadonlySet<string>>(NONE);
    const foldedRef = React.useRef(folded);
    foldedRef.current = folded;
    const orderKey = order.join('\u0000');

    React.useLayoutEffect(() => {
        const row = rowRef.current;
        if (!row || !('ResizeObserver' in globalThis)) return;
        const keys = orderKey.split('\u0000');

        const fit = () => {
            if (row.querySelector('[data-width-morphing]')) return;
            const widths = Array.from(row.children)
                .filter((child) => !OUT_OF_FLOW.has(getComputedStyle(child).position))
                .map((child) => child.getBoundingClientRect().width);
            const style = getComputedStyle(row);
            const gap = Number.parseFloat(style.columnGap) || 0;
            const available = row.clientWidth - (Number.parseFloat(style.paddingInlineStart) || 0) - (Number.parseFloat(style.paddingInlineEnd) || 0);
            const used = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1);
            const free = available - used;
            const current = foldedRef.current;
            if (free < -0.5) {
                const next = keys.find((key) => !current.has(key) && row.querySelector(`[data-fit-label="${key}"]`));
                if (next) setFolded(new Set([...current, next]));
                return;
            }
            const restore = [...current].pop();
            if (!restore) return;
            const label = row.querySelector<HTMLElement>(`[data-fit-label="${restore}"]`);
            if (!label) {
                setFolded(new Set([...current].filter((key) => key !== restore)));
                return;
            }
            const labelGap = label.parentElement ? Number.parseFloat(getComputedStyle(label.parentElement).columnGap) || 0 : 0;
            const cap = Number.parseFloat(getComputedStyle(label).maxWidth);
            const width = Number.isFinite(cap) ? Math.min(label.scrollWidth, cap) : label.scrollWidth;
            const stand = row.querySelector(`[data-fit-folded="${restore}"]`);
            const freed = stand ? stand.getBoundingClientRect().width + labelGap : 0;
            if (free + freed >= width + labelGap) setFolded(new Set([...current].filter((key) => key !== restore)));
        };

        const sizes = new ResizeObserver(fit);
        const observeChildren = () => {
            sizes.disconnect();
            sizes.observe(row);
            for (const child of Array.from(row.children)) sizes.observe(child);
        };
        observeChildren();
        const mutations = new MutationObserver(() => {
            observeChildren();
            fit();
        });
        mutations.observe(row, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-width-morphing'] });
        return () => {
            sizes.disconnect();
            mutations.disconnect();
        };
    }, [rowRef, orderKey]);

    return folded;
}
