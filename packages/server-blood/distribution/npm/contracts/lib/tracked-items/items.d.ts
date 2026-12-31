import type { CachedTrackedState, TrackedItem, TrackedItemInput, TrackedThread, TrackedWorkItem } from './contracts.js';
export declare const isPlainRecord: (value: unknown) => value is object;
export declare const isTrackedItemInput: (value: unknown) => value is TrackedItemInput;
export declare const isCachedTrackedState: (value: unknown) => value is CachedTrackedState;
export declare function parseTrackedItem(value: TrackedItemInput & {
    kind: 'pull' | 'issue' | 'discussion';
}): TrackedThread | null;
export declare function parseTrackedItem(value: TrackedItemInput): TrackedItem | null;
export declare const isWorkItem: (item: TrackedItem) => item is TrackedWorkItem;
export declare const threadInstance: (item: TrackedThread) => string;
export declare function trackedItemKey(item: TrackedItem): string;
export declare function parseTrackedItems(value: unknown[] | null | undefined, limit: number): Map<string, TrackedItem> | null;
