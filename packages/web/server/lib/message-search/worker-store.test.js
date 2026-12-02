import { describe, expect, it, vi } from 'vitest';

import { createIdleClosingStore } from './worker-store.js';

const fakeStores = () => {
  const opened = [];
  const open = async () => {
    let release = () => {};
    const store = {
      closed: false,
      counts: async () => ({ sessions: opened.length }),
      search: () => new Promise((resolve) => { release = () => resolve([]); }),
      close: async () => { store.closed = true; },
      finishSearch: () => release(),
    };
    opened.push(store);
    return store;
  };
  return { opened, open };
};

describe('the message search store that closes when idle', () => {
  it('closes the worker after the idle time and opens it again for the next call', async () => {
    vi.useFakeTimers();
    try {
      const { opened, open } = fakeStores();
      const store = await createIdleClosingStore(open, { idleMs: 1_000 });
      expect(opened).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(opened[0].closed).toBe(true);
      expect(await store.counts()).toEqual({ sessions: 2 });
      expect(opened).toHaveLength(2);
      await store.close();
      expect(opened[1].closed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never closes under a call in flight', async () => {
    vi.useFakeTimers();
    try {
      const { opened, open } = fakeStores();
      const store = await createIdleClosingStore(open, { idleMs: 1_000 });
      const search = store.search({});
      await vi.advanceTimersByTimeAsync(5_000);
      expect(opened[0].closed).toBe(false);
      opened[0].finishSearch();
      await search;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(opened[0].closed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
