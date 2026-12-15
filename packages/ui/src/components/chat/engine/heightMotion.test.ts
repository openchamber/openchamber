import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { installDom, type TestDom } from './native/testing/dom';

let dom: TestDom;
let motionModule: typeof import('./heightMotion');
let loopModule: typeof import('@/lib/motion/springLoop');

beforeAll(async () => {
    dom = installDom();
    motionModule = await import('./heightMotion');
    loopModule = await import('@/lib/motion/springLoop');
});

afterAll(async () => {
    await dom.restore();
});

const stand = (options: { open: boolean; from: number; natural: number | (() => number); fold?: boolean; top?: number }) => {
    let pending: ((time: number) => void) | null = null;
    const loop = loopModule.createFrameLoop((callback) => {
        pending = callback;
        return () => { pending = null; };
    });
    let time = 0;
    const frame = () => {
        time += 1000 / 60;
        const callback = pending;
        pending = null;
        callback?.(time);
    };
    const element = document.createElement('div');
    document.body.append(element);
    const top = options.top ?? 100;
    element.getBoundingClientRect = () => new DOMRect(0, top, 100, 10);
    const rests: boolean[] = [];
    const read = options.natural;
    const motion = new motionModule.HeightMotion({
        element, from: options.from, open: options.open, durationS: motionModule.GROW_DURATION_S, fold: options.fold ?? false, loop,
        natural: typeof read === 'function' ? read : () => read, viewport: () => ({ top: 0, bottom: 800 }), onRest: (open) => rests.push(open),
    });
    const height = () => Number.parseFloat(element.style.height);
    return { element, motion, frame, rests, height, moving: () => pending !== null };
};

describe('HeightMotion', () => {
    test('opens from zero to the content height, feathered while it moves, and lets go of its height at rest', () => {
        const { element, frame, rests, height, moving } = stand({ open: true, from: 0, natural: 120 });
        expect(height()).toBe(0);
        expect(element.style.getPropertyValue('mask-image')).toContain('linear-gradient');
        const heights: number[] = [];
        for (let index = 0; index < 60 && moving(); index += 1) {
            frame();
            if (element.style.height) heights.push(height());
        }
        expect(heights.length).toBeGreaterThan(5);
        expect(heights.every((value, index) => index === 0 || value >= heights[index - 1])).toBe(true);
        expect(Math.max(...heights)).toBeLessThanOrEqual(120);
        expect(element.style.height).toBe('');
        expect(element.style.overflow).toBe('');
        expect(element.style.getPropertyValue('mask-image')).toBe('');
        expect(rests).toEqual([true]);
    });

    test('a second toggle reverses from where the box is, without a jump', () => {
        const { motion, frame, rests, height, moving } = stand({ open: true, from: 0, natural: 200 });
        for (let index = 0; index < 6; index += 1) frame();
        const before = height();
        motion.hide();
        frame();
        expect(Math.abs(height() - before)).toBeLessThan(40);
        expect(height()).toBeGreaterThanOrEqual(before - 1);
        for (let index = 0; index < 120 && moving(); index += 1) frame();
        expect(rests).toEqual([false]);
        expect(height()).toBe(0);
    });

    test('a box whose content keeps growing keeps moving past the hold and lands once it settles', () => {
        const content = { natural: 100 };
        const { frame, moving, rests } = stand({ open: true, from: 0, natural: () => content.natural });
        for (let index = 0; index < 90; index += 1) {
            content.natural += 4;
            frame();
        }
        expect(moving()).toBe(true);
        expect(rests).toEqual([]);
        for (let index = 0; index < 120 && moving(); index += 1) frame();
        expect(rests).toEqual([true]);
    });

    test('a box taller than the viewport still moves when it grows by less than one', () => {
        const small = stand({ open: true, from: 1200, natural: 1260, top: 0 });
        small.frame();
        expect(small.moving()).toBe(true);
        const large = stand({ open: true, from: 0, natural: 1200, top: 0 });
        large.frame();
        expect(large.moving()).toBe(false);
    });

    test('a fold taller than the travel it may show lands at once', () => {
        const { frame, rests, moving } = stand({ open: true, from: 0, natural: 1600, fold: true, top: -400 });
        frame();
        expect(moving()).toBe(false);
        expect(rests).toEqual([true]);
    });

    test('a fold moves only the part above the viewport bottom', () => {
        const { frame, height, moving } = stand({ open: true, from: 0, natural: 900, fold: true, top: 600 });
        let highest = 0;
        for (let index = 0; index < 120 && moving(); index += 1) {
            frame();
            if (moving()) highest = Math.max(highest, height());
        }
        expect(highest).toBeLessThanOrEqual(200);
        expect(highest).toBeGreaterThan(150);
    });
});
