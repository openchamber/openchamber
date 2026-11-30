
export type TimelineScrollMode = 'following-end' | 'free-scrolling';

export interface TimelineListMeasurementState {
    readonly data: readonly unknown[];
    readonly scroll: number;
    readonly scrollLength: number;
    readonly positionAtIndex: (index: number) => number | undefined;
    readonly sizeAtIndex: (index: number) => number | undefined;
}

export const getRowBottom = (
    state: TimelineListMeasurementState,
    index: number,
): number | null => {
    const top = state.positionAtIndex(index);
    const height = state.sizeAtIndex(index);
    if (
        top === undefined
        || height === undefined
        || !Number.isFinite(top)
        || !Number.isFinite(height)
    ) {
        return null;
    }
    return top + Math.max(1, height);
};

export const TIMELINE_FOLLOW_REARM_THRESHOLD_PX = 40;

export const resolveTimelineIsAtEnd = (state: {
    readonly contentLength: number;
    readonly scroll: number;
    readonly scrollLength: number;
}): boolean => state.contentLength - (state.scroll + state.scrollLength) <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX;
