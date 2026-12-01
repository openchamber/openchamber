import { describe, expect, test } from 'bun:test';

import {
    getRowBottom,
    lastRowBelowView,
    resolveTimelineIsAtEnd,
    type TimelineListMeasurementState,
} from './timelineScrollAnchoring';

const buildState = ({
    positions,
    sizes,
    scroll = 0,
    scrollLength = 700,
}: {
    readonly positions: readonly number[];
    readonly sizes: readonly number[];
    readonly scroll?: number;
    readonly scrollLength?: number;
}): TimelineListMeasurementState => ({
    data: positions.map((_, index) => index),
    scroll,
    scrollLength,
    positionAtIndex: (index) => positions[index],
    sizeAtIndex: (index) => sizes[index],
});

describe('getRowBottom', () => {
    test('measures row bottoms from list row position and size', () => {
        const state = buildState({ positions: [0, 120], sizes: [80, 40] });

        expect(getRowBottom(state, 1)).toBe(160);
    });

    test('returns null for unmeasured rows', () => {
        const state = buildState({ positions: [0], sizes: [80] });

        expect(getRowBottom(state, 5)).toBeNull();
    });

    test('treats a zero-height row as one pixel tall', () => {
        const state = buildState({ positions: [0, 120], sizes: [120, 0] });

        expect(getRowBottom(state, 1)).toBe(121);
    });
});

describe('resolveTimelineIsAtEnd', () => {
    test('uses a 40px band regardless of viewport height', () => {
        expect(resolveTimelineIsAtEnd({ contentLength: 2000, scroll: 1400, scrollLength: 600 })).toBe(true);
        expect(resolveTimelineIsAtEnd({ contentLength: 2000, scroll: 1360, scrollLength: 600 })).toBe(true);
        expect(resolveTimelineIsAtEnd({ contentLength: 2000, scroll: 1359, scrollLength: 600 })).toBe(false);
        expect(resolveTimelineIsAtEnd({ contentLength: 2000, scroll: 1100, scrollLength: 600 })).toBe(false);
        expect(resolveTimelineIsAtEnd({ contentLength: 2000, scroll: 1900, scrollLength: 60 })).toBe(true);
        expect(resolveTimelineIsAtEnd({ contentLength: 2000, scroll: 1899, scrollLength: 60 })).toBe(false);
    });
});

describe('lastRowBelowView', () => {
    test('reports a last row ending more than 40px below what the composer leaves visible', () => {
        // Rows end at 1500; the viewport shows 600 to 1300, the composer covers its bottom 100.
        const state = buildState({ positions: [0, 900], sizes: [900, 600], scroll: 600, scrollLength: 700 });
        expect(lastRowBelowView(state, 100)).toBe(true);
        expect(lastRowBelowView({ ...state, scroll: 860 }, 100)).toBe(false);
        expect(lastRowBelowView({ ...state, scroll: 859 }, 100)).toBe(true);
        expect(lastRowBelowView(buildState({ positions: [], sizes: [] }), 0)).toBe(false);
    });
});
