import React from 'react';

const wrapsPastOneLine = (element: HTMLElement): boolean => {
    const style = getComputedStyle(element);
    const lineHeight = Number.parseFloat(style.lineHeight);
    if (!Number.isFinite(lineHeight) || lineHeight <= 0) return false;
    const content = element.getBoundingClientRect().height - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
    return content > lineHeight * 1.5;
};

export const commentSendRow = (dictating: boolean, stacked: boolean): string => {
    if (stacked) return dictating ? 'row-start-3' : 'row-start-2';
    return dictating ? 'row-start-2' : 'row-start-1';
};

export const useStackedCommentField = (fieldRef: React.RefObject<HTMLElement | null>, hasText: boolean): boolean => {
    const [stacked, setStacked] = React.useState(false);
    if (stacked && !hasText) setStacked(false);

    React.useLayoutEffect(() => {
        const element = fieldRef.current;
        if (!element || stacked || !hasText) return;
        if (wrapsPastOneLine(element)) {
            setStacked(true);
            return;
        }
        const observer = new ResizeObserver(() => {
            if (wrapsPastOneLine(element)) setStacked(true);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [fieldRef, hasText, stacked]);

    return stacked && hasText;
};
