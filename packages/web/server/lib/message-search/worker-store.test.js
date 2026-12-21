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
      close: async (options) => { store.closed = true; store.closeOptions = options; },
      finishSearch: () => release(),
    };
    opened.push(store);
    return store;
  };
  return { opened, open };
};

describe('the message search store that closes when idle', () => {
  it('closes the worker after the idle time, reclaiming space only then, and opens it again for the next call', async () => {
    vi.useFakeTimers();
    try {
      const { opened, open } = fakeStores();
      const store = await createIdleClosingStore(open, { idleMs: 1_000 });
      expect(opened).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(opened[0].closed).toBe(true);
      expect(opened[0].closeOptions).toEqual({ reclaimSpace: true });
      expect(await store.counts()).toEqual({ sessions: 2 });
      expect(opened).toHaveLength(2);
      await store.close();
      expect(opened[1].closed).toBe(true);
      expect(opened[1].closeOptions).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes cleanly while a reopen is failing, so a rebuild can replace the index', async () => {
    vi.useFakeTimers();
    try {
      let opens = 0;
      let failReopen = () => {};
      const store = await createIdleClosingStore(() => {
        opens += 1;
        if (opens === 1) return Promise.resolve({ counts: async () => ({}), close: async () => undefined });
        return new Promise((_, reject) => { failReopen = () => reject(new Error('database disk image is malformed')); });
      }, { idleMs: 1_000 });
      await vi.advanceTimersByTimeAsync(1_000);
      const read = store.counts();
      await vi.advanceTimersByTimeAsync(0);
      const closed = store.close();
      failReopen();
      await expect(read).rejects.toThrow('malformed');
      await expect(closed).resolves.toBeUndefined();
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

  it('forwards optimizeFts and close options through the idle-closing wrapper', async () => {
    const closeCalls = [];
    let optimizeCalls = 0;
    const store = await createIdleClosingStore(async () => ({
      optimizeFts: async () => { optimizeCalls += 1; },
      close: async (options) => { closeCalls.push(options); },
    }), { idleMs: 1_000 });
    await store.optimizeFts();
    await store.close({ skipMaintenance: true });
    expect(optimizeCalls).toBe(1);
    expect(closeCalls).toEqual([{ skipMaintenance: true }]);
  });
});
