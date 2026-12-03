import { describe, expect, test } from 'bun:test';

import { resolvePageRevealTarget } from './followScroll';

describe('resolvePageRevealTarget', () => {
    test('ends a page that fits at the visible bottom', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 2800 }, 300, 600, 50)).toBe(2200);
    });

    test('starts a page taller than the screen at the top', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 3600 }, 300, 600, 50)).toBe(2550);
        expect(resolvePageRevealTarget({ top: 2600, bottom: 3600 }, 2550, 600, 50)).toBeNull();
    });

    test('leaves a page already in view where it is', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 2800 }, 2300, 600, 50)).toBeNull();
    });
});
