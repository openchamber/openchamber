import { expect, test } from 'bun:test';

import { anchorAtTop, nearestKeptAnchor } from './transcriptAnchor';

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

test('a removed anchor passes to the next kept row below it, else above it', () => {
    const slots = slotsOf([100, 200, 300, 100]);
    expect(nearestKeptAnchor(slots, new Set(['row-0', 'row-2']), { slot: slots[1], offset: -20 })).toEqual({ slot: slots[2], offset: 180 });
    expect(nearestKeptAnchor(slots, new Set(['row-0']), { slot: slots[1], offset: -20 })).toEqual({ slot: slots[0], offset: -120 });
});
