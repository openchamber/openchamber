import { afterEach, describe, expect, test } from 'bun:test';
import { jest, setSystemTime } from 'bun:test';
import { readSessionTimeMinute, subscribeSessionTimeMinute } from './useSessionTimeMinute';

afterEach(() => {
  jest.useRealTimers();
});

describe('the session time minute', () => {
  test('tells the rows the new minute once, and stops with its last listener', () => {
    jest.useFakeTimers();
    setSystemTime(new Date('2026-01-01T00:00:10Z'));

    const seen: number[] = [];
    const unsubscribe = subscribeSessionTimeMinute(() => seen.push(readSessionTimeMinute()));
    const firstMinute = readSessionTimeMinute();
    expect(seen).toEqual([firstMinute]);

    jest.advanceTimersByTime(30_000);
    expect(seen).toEqual([firstMinute]);

    jest.advanceTimersByTime(30_000);
    expect(seen).toEqual([firstMinute, firstMinute + 1]);

    unsubscribe();
    jest.advanceTimersByTime(180_000);
    expect(seen).toEqual([firstMinute, firstMinute + 1]);
  });

  test('keeps one counter for rows that subscribe at different moments', () => {
    jest.useFakeTimers();
    setSystemTime(new Date('2026-01-01T00:05:00Z'));

    const first: number[] = [];
    const second: number[] = [];
    const offFirst = subscribeSessionTimeMinute(() => first.push(readSessionTimeMinute()));
    const offSecond = subscribeSessionTimeMinute(() => second.push(readSessionTimeMinute()));
    jest.advanceTimersByTime(60_000);

    expect(first).toHaveLength(2);
    // The second row draws its label from this minute on mount; it hears the
    // counter only when the minute turns.
    expect(second).toHaveLength(1);
    expect(second[0]).toBe(first[1]);

    offFirst();
    offSecond();
  });
});
