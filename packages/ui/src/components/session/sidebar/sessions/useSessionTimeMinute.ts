import React from 'react';

const MINUTE_MS = 60_000;

export const minuteOf = (nowMs: number): number => Math.floor(nowMs / MINUTE_MS);

const readMinute = (): number => minuteOf(Date.now());

/**
 * One shared minute counter for the rows that print a relative time.
 *
 * The rows are memoized and an idle sidebar re-renders for nothing, so a row
 * that said `10m` when it was shown would still say `10m` an hour later. The
 * counter invalidates exactly those rows once a minute, and only while one of
 * them is mounted: the interval starts with its first listener and stops with
 * its last. A label is at most a minute behind, which is the granularity it
 * prints at.
 */
let currentMinute = readMinute();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

export const readSessionTimeMinute = (): number => currentMinute;

const notify = (): void => {
  const next = readMinute();
  if (next === currentMinute) return;
  currentMinute = next;
  for (const listener of listeners) listener();
};

export const subscribeSessionTimeMinute = (listener: () => void): (() => void) => {
  listeners.add(listener);
  if (timer === null) timer = setInterval(notify, MINUTE_MS);
  // A row mounted long after the last listener left would otherwise draw the
  // minute this module was loaded in.
  notify();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
};

export const useSessionTimeMinute = (enabled: boolean): void => {
  const subscribe = React.useCallback(
    (listener: () => void) => (enabled ? subscribeSessionTimeMinute(listener) : () => {}),
    [enabled],
  );
  // The rows read the clock while rendering, so only the change matters here.
  React.useSyncExternalStore(subscribe, readSessionTimeMinute, readSessionTimeMinute);
};
