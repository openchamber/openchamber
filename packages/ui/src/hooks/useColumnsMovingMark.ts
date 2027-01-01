import React from 'react';
import { cancelWhenLayoutSettled, onWidthDragStart, runWhenLayoutSettled } from '@/lib/layoutAnimation';

export const useColumnsMovingMark = (scrollNode: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scrollNode) return;
        const settle = () => scrollNode.removeAttribute('data-columns-moving');
        const release = onWidthDragStart(() => {
            scrollNode.setAttribute('data-columns-moving', '');
            runWhenLayoutSettled(settle);
        });
        return () => {
            release();
            cancelWhenLayoutSettled(settle);
            settle();
        };
    }, [scrollNode]);
};
