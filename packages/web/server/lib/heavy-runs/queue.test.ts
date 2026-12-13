import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openHeavyRuns } from './queue.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oc-heavy-runs-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('heavy run queue admission', () => {
  it.each([
    ['reserved', true],
    ['running', false],
  ] as const)('counts a %s holder in the pressure check', async (state: 'reserved' | 'running', reserve: boolean) => {
    const counts: number[] = [];
    const queue = openHeavyRuns({
      dir,
      pressure: holders => {
        counts.push(holders ?? -1);
        return (holders ?? 0) > 0 ? 'macOS memory pressure' : null;
      },
    });
    try {
      queue.setCapacity(2);

      const first = await queue.acquire('first', reserve, () => {});
      const second = queue.acquire('second', false, () => {});
      // An early assertion closes the queue while the waiter is still asleep.
      second.catch(() => {});
      const waiting = { counts: [...counts], rows: queue.list() };
      queue.release(first);

      expect(waiting.counts).toEqual([0, 1]);
      expect(waiting.rows).toEqual([
        expect.objectContaining({ label: 'first', state }),
        expect.objectContaining({ label: 'second', state: 'waiting' }),
      ]);

      const secondTicket = await second;
      expect(counts).toEqual([0, 1, 0]);
      expect(queue.list()).toEqual([expect.objectContaining({ label: 'second', state: 'running' })]);
      queue.release(secondTicket);
    } finally {
      queue.close();
    }
  });
});
