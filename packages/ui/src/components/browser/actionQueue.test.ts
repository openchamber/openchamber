import { describe, expect, spyOn, test } from 'bun:test';

import { createActionQueue } from './actionQueue';

const held = () => {
  let release: () => void = () => {};
  const done = new Promise<void>((resolve) => { release = resolve; });
  return { done, release };
};

describe('browser action queue', () => {
  test('an action the agent stopped waiting for while it was queued never starts, and the next one does', async () => {
    const queue = createActionQueue();
    const ran: string[] = [];
    const hold = held();
    let now = 1_000;
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const first = queue.run(null, async () => { ran.push('first'); await hold.done; return 'first'; });
      const stale = queue.run(2_000, async () => { ran.push('stale'); return 'stale'; });
      const live = queue.run(9_000, async () => { ran.push('live'); return 'live'; });

      now = 3_000;
      hold.release();

      expect(await first).toBe('first');
      await expect(stale).rejects.toThrow('did not start in time');
      expect(await live).toBe('live');
      expect(ran).toEqual(['first', 'live']);
    } finally {
      clock.mockRestore();
    }
  });

  test('the deadline is the running action\'s, and nothing limits the actions after it', async () => {
    const queue = createActionQueue();
    const seen: number[] = [];
    const later = Date.now() + 60_000;

    await queue.run(later, async () => { seen.push(queue.deadline()); });
    await queue.run(null, async () => { seen.push(queue.deadline()); });
    seen.push(queue.deadline());

    expect(seen).toEqual([later, Infinity, Infinity]);
  });

  test('a failed action does not stop the next one', async () => {
    const queue = createActionQueue();
    const failed = queue.run(null, async () => { throw new Error('page gone'); });
    const next = queue.run(null, async () => 'ran');

    await expect(failed).rejects.toThrow('page gone');
    expect(await next).toBe('ran');
    expect(queue.deadline()).toBe(Infinity);
  });

  test('a wait that ends after the agent stopped waiting refuses the action it was for', async () => {
    const queue = createActionQueue();
    let now = 1_000;
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const slowWait = async () => { now = 2_500; return 'view'; };
      await expect(queue.run(2_000, () => queue.afterWait(slowWait()))).rejects.toThrow('did not start in time');
      expect(await queue.run(3_000, () => queue.afterWait(Promise.resolve('view')))).toBe('view');
      expect(await queue.afterWait(Promise.resolve('between actions'))).toBe('between actions');
    } finally {
      clock.mockRestore();
    }
  });
});
