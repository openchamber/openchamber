import * as React from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

import { shownRowsOf } from '@/lib/measure-shown-row';

type VirtualRowsOptions = {
    count: number;
    rowHeight: number;
    itemKey?: (index: number) => string | number;
    overscan?: number;
    initialOffset?: number;
};

export function useVirtualRows({ count, rowHeight, itemKey, overscan = 6, initialOffset }: VirtualRowsOptions) {
    const listRef = React.useRef<HTMLDivElement | null>(null);
    const [scrollElement, setScrollElement] = React.useState<HTMLDivElement | null>(null);
    React.useLayoutEffect(() => { setScrollElement(listRef.current); }, []);
    const getScrollElement = React.useCallback(() => scrollElement, [scrollElement]);
    const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
        count,
        enabled: scrollElement !== null,
        getScrollElement,
        ...shownRowsOf(rowHeight),
        getItemKey: itemKey,
        initialRect: { width: 0, height: rowHeight * 6 },
        overscan,
        initialOffset,
    });
    const measureElement = React.useCallback((element: HTMLDivElement | null) => {
        if (element) virtualizer.measureElement(element);
    }, [virtualizer]);
    const scrollToIndex = React.useCallback((index: number) => {
        if (!scrollElement) return;
        virtualizer.scrollToIndex(index, { align: 'auto' });
    }, [scrollElement, virtualizer]);
    return {
        listRef,
        virtualItems: virtualizer.getVirtualItems(),
        totalSize: virtualizer.getTotalSize(),
        measureElement,
        scrollToIndex,
    };
}
