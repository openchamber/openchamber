import { expect, test } from 'bun:test';

import { anchorAtBottom, anchorAtTop, nearestKeptAnchor } from './transcriptAnchor';

const slotsOf = (heights: number[]) => heights.map((height, index) => ({ key: `row-${index}`, height, index }));

// Screen tops of rows laid out from `first` at the given heights.
const topsFrom = (heights: number[], first: number) => {
    const tops: number[] = [];
    heights.reduce((top, height) => (tops.push(top), top + height), first);
    return (slot: { index: number }) => tops[slot.index];
};

test('an anchor a scroll moved down the screen steps up to the row at the top, at its live position', () => {
    const heights = [100, 200, 300, 100];
    const slots = slotsOf(heights);
    const topOf = topsFrom(heights, -150);
    expect(anchorAtTop(slots, { slot: slots[3], offset: topOf(slots[3]) }, topOf)).toEqual({ slot: slots[1], offset: -50 });
});

test('the step takes live positions, not the heights last reported for the rows it passes', () => {
    const slots = slotsOf([100, 200, 300, 100]);
    // Row 2 grew to 400 px since it was last reported at 300; summing the
    // reported heights would put row 1 at +50 and step on to row 0.
    const topOf = topsFrom([100, 200, 400, 100], -150);
    expect(anchorAtTop(slots, { slot: slots[3], offset: topOf(slots[3]) }, topOf)).toEqual({ slot: slots[1], offset: -50 });
});

test('an anchor at or above the top stays, and the first row keeps an offset below the top', () => {
    const heights = [100, 200];
    const slots = slotsOf(heights);
    expect(anchorAtTop(slots, { slot: slots[1], offset: -20 }, topsFrom(heights, -120))).toEqual({ slot: slots[1], offset: -20 });
    expect(anchorAtTop(slots, { slot: slots[1], offset: 400 }, topsFrom(heights, 300))).toEqual({ slot: slots[0], offset: 300 });
});

test('a reader scrolling up is anchored to the last row that starts inside the viewport', () => {
    const heights = [100, 200, 300, 100, 400];
    const slots = slotsOf(heights);
    // Rows start at -150, -50, 150, 450 and 550 on a 500 px viewport.
    const topOf = topsFrom(heights, -150);
    expect(anchorAtBottom(slots, { slot: slots[1], offset: topOf(slots[1]) }, topOf, 500)).toEqual({ slot: slots[3], offset: 450 });
    expect(anchorAtBottom(slots, { slot: slots[4], offset: topOf(slots[4]) }, topOf, 500)).toEqual({ slot: slots[3], offset: 450 });
});

test('the last row that starts inside the viewport stays the anchor, also when it is the only row', () => {
    const heights = [100, 900];
    const slots = slotsOf(heights);
    const anchor = { slot: slots[1], offset: 40 };
    expect(anchorAtBottom(slots, anchor, topsFrom(heights, -60), 500)).toBe(anchor);
    const only = slotsOf([900]);
    const below = { slot: only[0], offset: 700 };
    expect(anchorAtBottom(only, below, topsFrom([900], 700), 500)).toBe(below);
});

test('a removed anchor passes to the next kept row below it, else above it', () => {
    const slots = slotsOf([100, 200, 300, 100]);
    expect(nearestKeptAnchor(slots, new Set(['row-0', 'row-2']), { slot: slots[1], offset: -20 })).toEqual({ slot: slots[2], offset: 180 });
    expect(nearestKeptAnchor(slots, new Set(['row-0']), { slot: slots[1], offset: -20 })).toEqual({ slot: slots[0], offset: -120 });
});

test('a removed anchor counts every removed row between it and the kept row', () => {
    const slots = slotsOf([100, 200, 300, 50, 100]);
    expect(nearestKeptAnchor(slots, new Set(['row-0', 'row-4']), { slot: slots[1], offset: -20 })).toEqual({ slot: slots[4], offset: 530 });
    expect(nearestKeptAnchor(slots, new Set(['row-0']), { slot: slots[3], offset: 10 })).toEqual({ slot: slots[0], offset: -590 });
});
