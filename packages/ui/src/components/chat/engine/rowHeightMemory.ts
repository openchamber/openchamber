const MAX_ENTRIES = 4000;

type Remembered = { estimate: number; height: number };

const heights = new Map<string, Remembered>();

const keyOf = (scope: string, rowKey: string, columnWidth: number): string => `${scope}\u0000${columnWidth}\u0000${rowKey}`;

export const readRememberedRowHeight = (scope: string, rowKey: string, columnWidth: number, estimate: number): number | null => {
    const remembered = heights.get(keyOf(scope, rowKey, columnWidth));
    return remembered && remembered.estimate === estimate ? remembered.height : null;
};

export const rememberRowHeight = (scope: string, rowKey: string, columnWidth: number, estimate: number, height: number): void => {
    const key = keyOf(scope, rowKey, columnWidth);
    heights.delete(key);
    heights.set(key, { estimate, height: Math.round(height) });
    if (heights.size > MAX_ENTRIES) {
        const oldest = heights.keys().next().value;
        if (oldest !== undefined) heights.delete(oldest);
    }
};
