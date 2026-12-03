import React from 'react';

export const useRowsWithinScreenShare = (
    listRef: React.RefObject<HTMLElement | null>,
    enabled: boolean,
    share: number,
    moreLinePx: number,
    contentKey: string,
): number => {
    const [hidden, setHidden] = React.useState(0);
    React.useLayoutEffect(() => {
        const list = listRef.current;
        if (!enabled || !list) {
            if (list) {
                for (const row of list.children) {
                    if (row instanceof HTMLElement) row.style.visibility = '';
                }
                list.style.height = '';
            }
            setHidden(0);
            return;
        }
        const measure = () => {
            const rows = [...list.children].filter((row): row is HTMLElement => row instanceof HTMLElement);
            const fitting = (budget: number) => {
                let shown = 0;
                for (const row of rows) {
                    if (row.offsetTop + row.offsetHeight > budget) break;
                    shown += 1;
                }
                return shown;
            };
            const budget = window.innerHeight * share;
            let shown = fitting(budget);
            if (shown < rows.length) shown = Math.max(1, fitting(budget - moreLinePx));
            rows.forEach((row, index) => { row.style.visibility = index < shown ? '' : 'hidden'; });
            const last = rows[shown - 1];
            list.style.height = shown < rows.length && last ? `${last.offsetTop + last.offsetHeight}px` : '';
            setHidden(rows.length - shown);
        };
        measure();
        let width = list.offsetWidth;
        const observer = new ResizeObserver(() => {
            if (list.offsetWidth === width) return;
            width = list.offsetWidth;
            measure();
        });
        observer.observe(list);
        window.addEventListener('resize', measure);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', measure);
            list.style.height = '';
        };
    }, [contentKey, enabled, listRef, moreLinePx, share]);
    return hidden;
};
