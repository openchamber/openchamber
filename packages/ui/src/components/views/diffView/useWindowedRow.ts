import React from 'react';
import type { useIntersectionRows } from '@/hooks/useIntersectionRows';

export type ObserveRow = ReturnType<typeof useIntersectionRows>;

export type RowWindow = {
    observe: (key: string, node: Element, update: (near: boolean) => void) => () => void;
    hold: (key: string, held: boolean) => void;
};

export const RowWindowContext = React.createContext<RowWindow | null>(null);

export function useWindowedRow(key: string, held: boolean, observeRow: ObserveRow): ObserveRow {
    const rowWindow = React.useContext(RowWindowContext);
    React.useLayoutEffect(() => {
        if (!held || !rowWindow) return undefined;
        rowWindow.hold(key, true);
        return () => rowWindow.hold(key, false);
    }, [held, key, rowWindow]);
    return React.useCallback<ObserveRow>(
        (node, update) => (rowWindow ? rowWindow.observe(key, node, update) : observeRow(node, update)),
        [key, observeRow, rowWindow],
    );
}
