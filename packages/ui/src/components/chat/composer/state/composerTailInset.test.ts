import { describe, expect, test } from 'bun:test';

import { composerTailInsetFor, recordComposerSlotHeight, resolveComposerTailInset, settleWorkingTailInset, workingTailInset } from './composerTailInset';

describe('resolveComposerTailInset', () => {
    test('a resting composer reserves its height plus the gap', () => {
        expect(resolveComposerTailInset(120, 120)).toBe(200);
    });

    test('growth within the allowance keeps the transcript end in place', () => {
        expect(resolveComposerTailInset(120, 160)).toBe(200);
        expect(resolveComposerTailInset(120, 208)).toBe(200);
    });

    test('growth past the allowance pushes the end by the excess only', () => {
        expect(resolveComposerTailInset(120, 248)).toBe(240);
    });

    test('a pill-to-composer swap moves the end by the inset change, not the slot change', () => {
        const pill = 64;
        const expanded = 260;
        const endShift = resolveComposerTailInset(pill, expanded) - resolveComposerTailInset(pill, pill);
        expect(endShift).toBe(expanded - pill - 88);
    });
});

describe('recordComposerSlotHeight', () => {
    test('a read-only banner in the slot never becomes the resting height', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        expect(recordComposerSlotHeight(column, 128).grown).toBe(false);
        expect(recordComposerSlotHeight(column, 70, false)).toEqual({ tailInset: 208, grown: false });
        // Back in a session with a composer: it is at rest, not grown.
        expect(recordComposerSlotHeight(column, 128)).toEqual({ tailInset: 208, grown: false });
        expect(recordComposerSlotHeight(column, 180).grown).toBe(true);
    });

    test('a read-only banner taller than the default composer, with no composer measured yet, still clears the transcript end', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        expect(recordComposerSlotHeight(column, 74, false)).toEqual({ tailInset: 208, grown: false });
        expect(recordComposerSlotHeight(column, 300, false)).toEqual({ tailInset: 292, grown: false });
    });

    test('a pinned slot taller than the resting composer is grown, without moving the floor', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        recordComposerSlotHeight(column, 114);
        expect(recordComposerSlotHeight(column, 162, false)).toEqual({ tailInset: 194, grown: true });
        expect(recordComposerSlotHeight(column, 110, false).grown).toBe(false);
        expect(recordComposerSlotHeight(column, 114)).toEqual({ tailInset: 194, grown: false });
    });
});

describe('workingTailInset', () => {
    test('a send from a grown composer does not raise the end before the composer shrinks', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        expect(workingTailInset(column, 200, 260, false)).toBe(200);
        expect(workingTailInset(column, 200, 260, true)).toBe(200);
        expect(workingTailInset(column, 200, 120, true)).toBe(200);
        expect(workingTailInset(column, 200, 160, true)).toBe(240);
    });

    test('after it settles, a composer still grown while working gets the whole gap', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        expect(workingTailInset(column, 200, 260, true)).toBe(200);
        settleWorkingTailInset(column);
        expect(workingTailInset(column, 200, 260, true)).toBe(340);
    });

    test('a persistent composer strip raises the resting tail inset so sending does not jump after settle', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        recordComposerSlotHeight(column, 128);
        const idle = recordComposerSlotHeight(column, 160, true, 32);
        expect(idle).toEqual({ tailInset: 240, grown: false });
        expect(workingTailInset(column, idle.tailInset, 160, false)).toBe(240);
        expect(workingTailInset(column, idle.tailInset, 160, true)).toBe(240);
        settleWorkingTailInset(column);
        expect(workingTailInset(column, idle.tailInset, 160, true)).toBe(240);
        // Typing while the persistent strip is visible still uses the growth allowance.
        expect(recordComposerSlotHeight(column, 208, true, 32)).toEqual({ tailInset: 240, grown: true });
        // Mobile morph prediction matches the published tail inset with the persistent strip.
        expect(composerTailInsetFor(column, 208) - composerTailInsetFor(column, 160)).toBe(0);
        // Dropping the persistent strip restores the base resting height.
        expect(recordComposerSlotHeight(column, 128, true, 0)).toEqual({ tailInset: 208, grown: false });
    });
});
