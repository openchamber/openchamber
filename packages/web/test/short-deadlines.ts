import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';
import { onTestFinished, vi } from 'vitest';

/** The product's `AbortSignal.timeout(from)` fires after `to` milliseconds instead. Every other timeout keeps its length. */
export const shortenAbortTimeout = (from: number, to: number) => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  return vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => timeout(ms === from ? to : ms));
};

/** `Date.now()` runs `factor` times faster, for a loop that polls until a wall-clock deadline. */
export const speedUpClock = (factor: number) => {
  const now = Date.now.bind(Date);
  const started = now();
  return vi.spyOn(Date, 'now').mockImplementation(() => started + (now() - started) * factor);
};

/** A `setTimeout` of exactly `from` milliseconds fires after `to` instead. Every other timer keeps its length. */
export const shortenTimer = (from: number, to: number) => {
  const schedule = globalThis.setTimeout;
  const shortened = (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
    schedule(callback, ms === from ? to : ms, ...args);
  return vi.spyOn(globalThis, 'setTimeout').mockImplementation(Object.assign(shortened, schedule));
};

/** A `setTimeout` from `node:timers/promises` waits `shorten(ms)` instead, in every module, until the test ends. */
export const shortenSleep = (shorten: (ms: number) => number) => {
  const sleep = timers.setTimeout;
  const spy = vi.spyOn(timers, 'setTimeout').mockImplementation((ms, value, options) => sleep(shorten(ms ?? 0), value, options));
  syncBuiltinESMExports();
  onTestFinished(() => {
    spy.mockRestore();
    syncBuiltinESMExports();
  });
};
