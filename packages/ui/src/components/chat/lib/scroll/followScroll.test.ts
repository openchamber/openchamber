import { describe, expect, test } from 'bun:test';

import {
    resolveFollowStop,
    resolvePageRevealTarget,
} from './followScroll';

describe('resolveFollowStop', () => {
    const tallReply = { limit: 900, bottom: 1700 };

    test('follows to the end while the reply start stays on screen', () => {
        expect(resolveFollowStop(800, tallReply, 600)).toEqual({ target: 800, hold: false });
        expect(resolveFollowStop(901, tallReply, 600)).toEqual({ target: 901, hold: false });
    });

    test('stops at the reply start once the end would carry it off screen', () => {
        expect(resolveFollowStop(1500, tallReply, 600)).toEqual({ target: 900, hold: true });
    });

    test('follows to the end when only growth below a reply that fits carries its start off', () => {
        expect(resolveFollowStop(1500, { limit: 900, bottom: 1400 }, 600)).toEqual({ target: 1500, hold: false });
    });
});

describe('resolvePageRevealTarget', () => {
    test('ends a page that fits at the visible bottom', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 2800 }, 300, 600, 50)).toBe(2200);
    });

    test('starts a page taller than the screen at the top', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 3600 }, 300, 600, 50)).toBe(2550);
        expect(resolvePageRevealTarget({ top: 2600, bottom: 3600 }, 2550, 600, 50)).toBeNull();
    });

    test('ends a form taller than the screen at the visible bottom, where its actions are', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 3600 }, 300, 600, 50, 'end')).toBe(3000);
        expect(resolvePageRevealTarget({ top: 2600, bottom: 3600 }, 3000, 600, 50, 'end')).toBeNull();
    });

    test('leaves a page already in view where it is', () => {
        expect(resolvePageRevealTarget({ top: 2600, bottom: 2800 }, 2300, 600, 50)).toBeNull();
    });
});
