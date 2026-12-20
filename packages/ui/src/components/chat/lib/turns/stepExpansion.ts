import type { TimelineEntry } from './timelineEntries';
import { deepExpansionKey, type TimelineRow } from './timelineRows';

type ToggleOptions = { open?: boolean; deep?: boolean };

export const withAllStepsOpen = (
    expansion: ReadonlyMap<string, boolean>,
    entries: readonly TimelineEntry[],
    previous: Map<string, boolean> | null,
): Map<string, boolean> => {
    const next = new Map(expansion);
    for (const entry of entries) {
        if (entry.kind !== 'turn' || next.has(entry.turn.turnId)) continue;
        next.set(entry.turn.turnId, true);
        next.set(deepExpansionKey(entry.turn.turnId), true);
    }
    const same = previous !== null && previous.size === next.size && [...next].every(([key, open]) => previous.get(key) === open);
    return same ? previous : next;
};

export const toggleFromShown = (
    rows: readonly TimelineRow[],
    shown: ReadonlyMap<string, boolean>,
    key: string,
    options: ToggleOptions | undefined,
): ToggleOptions | undefined => {
    if (options?.open !== undefined) return options;
    const group = rows.find((row) => row.kind === 'turn-group' && row.key === key);
    const open = group?.kind === 'turn-group'
        ? group.open
        : shown.get(key) === true && (options?.deep !== true || shown.get(deepExpansionKey(key)) === true);
    return open ? { open: false } : options;
};
