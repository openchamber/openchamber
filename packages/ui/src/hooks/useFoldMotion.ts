import React from 'react';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';

import { onEachFrame } from '@/lib/timing/onEachFrame';
import { captureFoldMotion, playFoldMotion, stopFoldMotion, type FoldMotionStart } from '@/components/chat/timeline/foldMotion';
import { captureRowShift, playRowShift, type RowShiftStart } from '@/components/chat/timeline/rowShift';
import type { RenderRow, ToggleTurnActivity } from '@/components/chat/timeline/types';

const foldLineKey = (key: string): string | undefined => (
    key.startsWith('line:') || key.startsWith('group:') || key.startsWith('earlier:') ? key : undefined
);

const NO_ROWS: ReadonlySet<string> = new Set();

const rowsInFold = (rows: readonly RenderRow[], key: string): ReadonlySet<string> => {
    const index = rows.findIndex((row) => row.key === key);
    const fold = rows[index];
    const inside = new Set<string>();
    if (!fold || fold.kind === 'ungrouped' || fold.kind === 'quick-push-record') return inside;
    const hidden = fold.kind === 'earlier-lines' ? fold.hiddenTurnIds : [];
    for (const row of rows.slice(index + 1)) {
        if (row.kind === 'ungrouped' || row.kind === 'quick-push-record' || (row.depth <= fold.depth && !hidden.includes(row.entry.turn.turnId))) break;
        inside.add(row.key);
    }
    return inside;
};

const selfClosedGroup = (previous: readonly RenderRow[], next: readonly RenderRow[]): { key: string; inside: ReadonlySet<string> } | undefined => {
    const row = [...previous].reverse().find((candidate) => candidate.kind === 'turn-group');
    if (!row || row.kind !== 'turn-group' || !row.preview) return undefined;
    const inside = rowsInFold(previous, row.key);
    const closed = inside.size > 0 && next.some((candidate) => candidate.key === row.key) && rowsInFold(next, row.key).size === 0;
    return closed ? { key: row.key, inside } : undefined;
};

const settledFold = (previous: readonly RenderRow[], next: readonly RenderRow[]): { key: string; inside: ReadonlySet<string> } | undefined => {
    const fold = [...next].reverse().find((candidate) => candidate.kind === 'turn-fold');
    if (!fold || fold.kind !== 'turn-fold' || fold.live) return undefined;
    const before = previous.find((candidate) => candidate.key === fold.key);
    if (!before || before.kind !== 'turn-fold' || !before.live) return undefined;
    const kept = new Set(next.map((row) => row.key));
    const { turnId } = fold.entry.turn;
    const inside = new Set(previous.flatMap((row) => (row.kind !== 'ungrouped' && row.kind !== 'quick-push-record' && row.entry.turn.turnId === turnId && !kept.has(row.key) ? [row.key] : [])));
    return inside.size > 0 ? { key: fold.key, inside } : undefined;
};

const shiftedGroup = (previous: readonly RenderRow[], next: readonly RenderRow[]): { key: string; inside: ReadonlySet<string> } | undefined => {
    const row = [...previous].reverse().find((candidate) => candidate.kind === 'turn-group');
    if (!row || row.kind !== 'turn-group' || !row.preview) return undefined;
    const before = rowsInFold(previous, row.key);
    const after = rowsInFold(next, row.key);
    if (before.size === 0 || after.size === 0) return undefined;
    const firstOf = (rows: readonly RenderRow[], keys: ReadonlySet<string>) => {
        const first = rows.find((candidate) => keys.has(candidate.key) && candidate.kind === 'turn-message');
        return first?.kind === 'turn-message' ? `${first.key}|${first.slice?.from?.partId ?? ''}` : undefined;
    };
    return firstOf(previous, before) === firstOf(next, after) ? undefined : { key: row.key, inside: before };
};

const foldsAboveReader = (container: HTMLElement, key: string): boolean => {
    const header = container.querySelector(`[data-list-row="${CSS.escape(key)}"]`);
    return header !== null && header.getBoundingClientRect().bottom <= container.getBoundingClientRect().top;
};

export const useFoldMotion = (
    listRef: React.RefObject<TimelineListHandle | null>,
    sessionKey: string,
    rows: readonly RenderRow[],
    expansion: ReadonlyMap<string, boolean>,
    toggle: ToggleTurnActivity,
) => {
    const startRef = React.useRef<FoldMotionStart | null>(null);
    const shiftRef = React.useRef<{ key: string; start: RowShiftStart } | null>(null);
    const movingRef = React.useRef<HTMLElement | null>(null);
    const cancelFrameRef = React.useRef<(() => void) | null>(null);
    const expansionRef = React.useRef(expansion);
    expansionRef.current = expansion;
    const rowsRef = React.useRef(rows);
    rowsRef.current = rows;

    React.useLayoutEffect(() => {
        const start = startRef.current;
        const container = listRef.current?.getScrollableNode();
        startRef.current = null;
        const shift = shiftRef.current;
        shiftRef.current = null;
        if (shift && container && !start) {
            const keys = [...rowsInFold(rows, shift.key)];
            cancelFrameRef.current?.();
            cancelFrameRef.current = onEachFrame(() => {
                if (container.isConnected) playRowShift(container, shift.start, keys);
                return false;
            });
        }
        if (!start || !container) return;
        cancelFrameRef.current?.();
        movingRef.current = container;
        cancelFrameRef.current = onEachFrame(() => {
            if (container.isConnected) playFoldMotion(container, start);
            return false;
        });
    }, [expansion, listRef, rows]);

    React.useLayoutEffect(() => () => {
        startRef.current = null;
        cancelFrameRef.current?.();
        if (movingRef.current) stopFoldMotion(movingRef.current);
    }, [sessionKey]);

    const captureSelfClosing = React.useCallback((previous: readonly RenderRow[], next: readonly RenderRow[]) => {
        const container = listRef.current?.getScrollableNode();
        const closed = container && !startRef.current ? settledFold(previous, next) ?? selfClosedGroup(previous, next) : undefined;
        if (container && closed && !foldsAboveReader(container, closed.key)) startRef.current = captureFoldMotion(container, closed.key, closed.inside);
        const shifted = container && !startRef.current ? shiftedGroup(previous, next) : undefined;
        const shiftStart = container && shifted ? captureRowShift(container, shifted.inside) : null;
        shiftRef.current = shifted && shiftStart ? { key: shifted.key, start: shiftStart } : null;
    }, [listRef]);

    const toggleWithMotion = React.useCallback<ToggleTurnActivity>((key, options) => {
        const container = listRef.current?.getScrollableNode();
        const lineKey = options?.deep ? undefined : foldLineKey(key);
        const shownOpen = expansionRef.current.get(key) === true || rowsRef.current.some((row) => row.kind === 'turn-group' && row.key === key && row.open);
        startRef.current = container && lineKey ? captureFoldMotion(container, lineKey, shownOpen ? rowsInFold(rowsRef.current, lineKey) : NO_ROWS) : null;
        toggle(key, options);
    }, [listRef, toggle]);

    return { toggle: toggleWithMotion, captureSelfClosing };
};
