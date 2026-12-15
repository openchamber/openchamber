import { describe, expect, test } from 'bun:test';
import { createFrameLoop, springAtRest, springOmega, stepCriticalSpring, type SpringState } from './springLoop';

const run = (state: SpringState, target: number, omega: number, frames: number, dt: number): SpringState => {
    let current = state;
    for (let frame = 0; frame < frames; frame += 1) current = stepCriticalSpring(current, target, omega, dt);
    return current;
};

describe('stepCriticalSpring', () => {
    const omega = springOmega(0.32);

    test('lands the same at any frame rate', () => {
        const at60 = run({ value: 0, velocity: 0 }, 100, omega, 12, 1 / 60);
        const at120 = run({ value: 0, velocity: 0 }, 100, omega, 24, 1 / 120);
        expect(Math.abs(at60.value - at120.value)).toBeLessThan(1e-9);
        expect(Math.abs(at60.velocity - at120.velocity)).toBeLessThan(1e-9);
    });

    test('never overshoots and rests within about its duration', () => {
        let state: SpringState = { value: 0, velocity: 0 };
        let rested = -1;
        for (let frame = 1; frame <= 120; frame += 1) {
            state = stepCriticalSpring(state, 100, omega, 1 / 60);
            expect(state.value).toBeLessThanOrEqual(100);
            if (rested < 0 && springAtRest(state, 100)) rested = frame;
        }
        expect(rested).toBeGreaterThan(10);
        expect(rested / 60).toBeLessThan(0.32 * 2);
    });

    test('a new target keeps the speed it had', () => {
        const moving = run({ value: 0, velocity: 0 }, 100, omega, 6, 1 / 60);
        const reversed = stepCriticalSpring(moving, 0, omega, 1 / 1000);
        expect(Math.abs(reversed.value - moving.value)).toBeLessThan(1);
        expect(reversed.velocity).toBeGreaterThan(moving.velocity * 0.9);
    });

    test('a long frame is clamped instead of jumping to the target', () => {
        const stalled = stepCriticalSpring({ value: 0, velocity: 0 }, 100, omega, 2);
        expect(stalled.value).toBeLessThan(100 - 1);
    });
});

describe('createFrameLoop', () => {
    const manualFrames = () => {
        let pending: ((time: number) => void) | null = null;
        let requests = 0;
        const loop = createFrameLoop((callback) => {
            requests += 1;
            pending = callback;
            return () => { pending = null; };
        });
        const tick = (time: number) => {
            const callback = pending;
            pending = null;
            callback?.(time);
        };
        return { loop, tick, requests: () => requests, pending: () => pending !== null };
    };

    test('runs every read of a frame before any write', () => {
        const { loop, tick, requests } = manualFrames();
        const order: string[] = [];
        loop.request({ read: () => order.push('read a'), write: () => order.push('write a') });
        loop.request({ read: () => order.push('read b'), write: () => order.push('write b') });
        expect(requests()).toBe(1);
        tick(16);
        expect(order).toEqual(['read a', 'read b', 'write a', 'write b']);
    });

    test('a task asked again while its frame runs waits for the next frame', () => {
        const { loop, tick, pending } = manualFrames();
        const seen: number[] = [];
        const task = { write: (time: number) => {
            seen.push(time);
            if (seen.length < 3) loop.request(task);
        } };
        loop.request(task);
        loop.request(task);
        tick(1);
        tick(2);
        tick(3);
        expect(seen).toEqual([1, 2, 3]);
        expect(pending()).toBe(false);
    });

    test('a cancelled task does not run, and the frame goes when nothing waits', () => {
        const { loop, tick, pending } = manualFrames();
        let ran = false;
        const cancel = loop.request({ write: () => { ran = true; } });
        cancel();
        expect(pending()).toBe(false);
        tick(1);
        expect(ran).toBe(false);
    });
});
