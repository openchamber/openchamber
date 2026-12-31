import { describe, expect, test } from 'bun:test';

import { composerTailInsetFor, recordComposerSlotHeight, recordRestedModelLine, resolveComposerTailInset, settleWorkingTailInset, workingTailInset } from './composerTailInset';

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

describe('a phone composer whose closed box hides the model line', () => {
    const closed = 64;
    const closedWithLine = 100;
    const open = 152;

    test('open, it keeps the transcript end as far away as a composer that always shows the line', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        // SAFETY: a WeakMap key too.
        const always = {} as HTMLElement;
        recordRestedModelLine(column);
        expect(recordComposerSlotHeight(column, closed)).toEqual({ tailInset: 144, grown: false });
        recordComposerSlotHeight(always, closedWithLine);
        for (const height of [closedWithLine, open, 188, 260]) {
            const expected = recordComposerSlotHeight(always, height).tailInset;
            expect(recordComposerSlotHeight(column, height).tailInset).toBe(expected);
            expect(recordComposerSlotHeight(column, height, false).tailInset).toBe(expected);
            expect(composerTailInsetFor(column, height)).toBe(expected);
        }
        expect(recordComposerSlotHeight(column, closed).tailInset).toBe(144);
    });

    test('the open and close motion moves the transcript by what the inset changes', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        recordRestedModelLine(column);
        const before = recordComposerSlotHeight(column, closed).tailInset;
        const after = recordComposerSlotHeight(column, open).tailInset;
        expect(composerTailInsetFor(column, open) - composerTailInsetFor(column, closed)).toBe(after - before);
    });
});

describe('workingTailInset', () => {
    test('the morph predicts the end move that closing the composer publishes during a turn', () => {
        // SAFETY: the column is only a WeakMap key here, so any object stands in for it.
        const column = {} as HTMLElement;
        const publish = (height: number) => workingTailInset(column, recordComposerSlotHeight(column, height).tailInset, height, true);
        publish(100);
        settleWorkingTailInset(column);
        const open = publish(148);
        const predicted = composerTailInsetFor(column, 148) - composerTailInsetFor(column, 100);
        expect(predicted).toBe(48);
        expect(open - publish(100)).toBe(predicted);
    });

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
        // With no turn running, the morph's prediction matches the published inset.
        workingTailInset(column, idle.tailInset, 160, false);
        expect(composerTailInsetFor(column, 208) - composerTailInsetFor(column, 160)).toBe(0);
        // Dropping the persistent strip restores the base resting height.
        expect(recordComposerSlotHeight(column, 128, true, 0)).toEqual({ tailInset: 208, grown: false });
    });
});
