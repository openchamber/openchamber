import React from 'react';
import { activityPreviewAnchor, glideActivityRows, observeLiveRowsFloor, type ActivityPreviewAnchor } from '@/components/chat/lib/activityPreviewMotion';

export const useActivityRowGlide = (
    rowsRef: React.RefObject<HTMLElement | null>,
    hiddenRows: number,
    active: boolean,
): void => {
    const previousRef = React.useRef<{ anchor: ActivityPreviewAnchor; hiddenRows: number } | null>(null);

    React.useLayoutEffect(() => {
        const rows = rowsRef.current;
        const anchor = activityPreviewAnchor(rows);
        if (!rows || !anchor) {
            previousRef.current = null;
            return;
        }
        const previous = previousRef.current;
        previousRef.current = { anchor, hiddenRows };
        if (!active || !previous || hiddenRows <= previous.hiddenRows) return;
        glideActivityRows(rows, previous.anchor);
    });
};

export const useLiveRowsFloor = (
    floorRef: React.RefObject<HTMLElement | null>,
    contentRef: React.RefObject<HTMLElement | null>,
    active: boolean,
): void => {
    React.useLayoutEffect(() => {
        const floor = floorRef.current;
        const rows = contentRef.current;
        if (!floor || !rows) return;
        if (!active) {
            floor.style.minHeight = '';
            return;
        }
        return observeLiveRowsFloor(floor, rows);
    }, [active, floorRef, contentRef]);
};
