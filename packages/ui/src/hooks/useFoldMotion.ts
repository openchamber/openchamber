import React from 'react';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import type { RowsMotionIntent } from '@/components/chat/engine/rowMotion';

import type { RenderRow, ToggleTurnActivity } from '@/components/chat/timeline/types';

const foldLineKey = (key: string): string | undefined => (
    key.startsWith('line:') || key.startsWith('group:') || key.startsWith('earlier:') ? key : undefined
);

const hasRowsInFold = (rows: readonly RenderRow[], key: string): boolean => {
    const index = rows.findIndex((row) => row.key === key);
    const fold = rows[index];
    const next = rows[index + 1];
    if (!fold || fold.kind === 'ungrouped' || !next || next.kind === 'ungrouped') return false;
    return next.depth > fold.depth;
};

const selfClosedGroup = (previous: readonly RenderRow[], next: readonly RenderRow[]): string | undefined => {
    const row = [...previous].reverse().find((candidate) => candidate.kind === 'turn-group');
    if (!row || row.kind !== 'turn-group' || !row.preview || !hasRowsInFold(previous, row.key)) return undefined;
    return next.some((candidate) => candidate.key === row.key) && !hasRowsInFold(next, row.key) ? row.key : undefined;
};

const settledFold = (previous: readonly RenderRow[], next: readonly RenderRow[]): string | undefined => {
    const fold = [...next].reverse().find((candidate) => candidate.kind === 'turn-fold');
    if (!fold || fold.kind !== 'turn-fold' || fold.live) return undefined;
    const before = previous.find((candidate) => candidate.key === fold.key);
    if (!before || before.kind !== 'turn-fold' || !before.live) return undefined;
    const kept = new Set(next.map((row) => row.key));
    const { turnId } = fold.entry.turn;
    return previous.some((row) => row.kind !== 'ungrouped' && row.entry.turn.turnId === turnId && !kept.has(row.key)) ? fold.key : undefined;
};

const foldsAboveReader = (container: HTMLElement, key: string): boolean => {
    const header = container.querySelector(`[data-list-row="${CSS.escape(key)}"]`);
    return header !== null && header.getBoundingClientRect().bottom <= container.getBoundingClientRect().top;
};

export const useFoldMotion = (
    listRef: React.RefObject<TimelineListHandle | null>,
    motionRef: React.RefObject<((intent: RowsMotionIntent) => void) | null>,
    toggle: ToggleTurnActivity,
) => {
    const captureSelfClosing = React.useCallback((previous: readonly RenderRow[], next: readonly RenderRow[]) => {
        const container = listRef.current?.getScrollableNode();
        const key = settledFold(previous, next) ?? selfClosedGroup(previous, next);
        if (container && key) motionRef.current?.({ kind: 'fold', headerKey: key, play: !foldsAboveReader(container, key) });
    }, [listRef, motionRef]);

    const toggleWithMotion = React.useCallback<ToggleTurnActivity>((key, options) => {
        const lineKey = options?.deep ? undefined : foldLineKey(key);
        if (lineKey) motionRef.current?.({ kind: 'fold', headerKey: lineKey, play: true });
        else if (!key.startsWith('all:')) motionRef.current?.({ kind: 'still' });
        toggle(key, options);
    }, [motionRef, toggle]);

    return { toggle: toggleWithMotion, captureSelfClosing };
};
