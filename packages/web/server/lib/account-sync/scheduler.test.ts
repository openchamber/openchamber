import { describe, expect, it } from 'vitest';

import type { SyncAdapter } from './contracts.js';
import { createSyncScheduler, type ScheduleTimer } from './scheduler.js';
import type { NamespaceStatus, SyncStatusSnapshot } from './status.js';

const adapterOf = (namespace: string, upload: SyncAdapter['upload']): SyncAdapter => ({
  namespace, schemaVersion: 1, upload, keepBase: 'body', compress: false, pad: false,
  available: () => ({ ok: true }), list: async () => ({ scopes: [], items: [] }), read: async () => { throw new Error('unused'); },
  apply: async () => [], watch: () => () => undefined, scopeOf: () => '',
});

const createClock = () => {
  let time = 1_000_000;
  const queue: { at: number; callback: () => void; id: number }[] = [];
  let ids = 0;
  const schedule: ScheduleTimer = (callback, ms) => {
    const id = ++ids;
    queue.push({ at: time + ms, callback, id });
    return () => {
      const index = queue.findIndex((entry) => entry.id === id);
      if (index >= 0) queue.splice(index, 1);
    };
  };
  return {
    schedule,
    now: () => time,
    async advance(ms: number) {
      const until = time + ms;
      for (;;) {
        queue.sort((left, right) => left.at - right.at);
        const next = queue[0];
        if (!next || next.at > until) break;
        queue.shift();
        time = next.at;
        next.callback();
        for (let flush = 0; flush < 20; flush++) await Promise.resolve();
      }
      time = until;
    },
  };
};

const idleStatus = (namespaces: string[], error: NamespaceStatus['error'] = null): SyncStatusSnapshot => ({
  state: 'idle', lastSyncedAt: null,
  namespaces: Object.fromEntries(namespaces.map((namespace) => [namespace, {
    state: 'idle', lastSyncedAt: null, pending: 0, conflicts: [], deferred: [], skipped: [], rejected: [], pendingDeletes: null, error,
  }])),
});

describe('sync scheduler', () => {
  const setup = (idle: () => boolean) => {
    const clock = createClock();
    const calls: string[] = [];
    const pulls: string[] = [];
    let error: NamespaceStatus['error'] = null;
    const scheduler = createSyncScheduler({
      engine: {
        syncNamespace: async (namespace, mode) => { if (mode === 'full') calls.push(namespace); else pulls.push(namespace); },
        status: () => idleStatus(['profile', 'memory'], error),
      },
      adapters: [adapterOf('profile', { mode: 'debounce', ms: 2000 }), adapterOf('memory', { mode: 'idle', maxWaitMs: 6 * 3600_000 })],
      isIdle: idle,
      now: clock.now,
      schedule: clock.schedule,
    });
    return { clock, calls, pulls, scheduler, setError: (next: NamespaceStatus['error']) => { error = next; } };
  };

  it('uploads a debounced kind after its delay and an idle kind only after a quiet minute', async () => {
    let idle = false;
    const { clock, calls, scheduler } = setup(() => idle);
    scheduler.start();
    await clock.advance(1);
    calls.length = 0;
    scheduler.markDirty('profile');
    scheduler.markDirty('memory', { origin: 'agent' });
    await clock.advance(1999);
    expect(calls).toEqual([]);
    await clock.advance(1);
    expect(calls).toEqual(['profile']);
    await clock.advance(5 * 60_000);
    expect(calls).toEqual(['profile']);
    idle = true;
    await clock.advance(90_000);
    expect(calls).toEqual(['profile', 'memory']);
    scheduler.stop();
  });

  it('uploads a user change at once and an idle kind after six hours of activity', async () => {
    const { clock, calls, scheduler } = setup(() => false);
    scheduler.start();
    await clock.advance(1);
    calls.length = 0;
    scheduler.markDirty('memory', { origin: 'user' });
    await clock.advance(0);
    expect(calls).toEqual(['memory']);
    scheduler.markDirty('memory', { origin: 'agent' });
    await clock.advance(6 * 3600_000 - 60_000);
    expect(calls.filter((namespace) => namespace === 'memory')).toHaveLength(1);
    await clock.advance(120_000);
    expect(calls.filter((namespace) => namespace === 'memory').length).toBeGreaterThanOrEqual(2);
    scheduler.stop();
  });

  it('backs off while the service is unreachable', async () => {
    const { clock, calls, scheduler, setError } = setup(() => false);
    scheduler.start();
    await clock.advance(1);
    calls.length = 0;
    setError({ code: 'offline', message: 'down', at: 0 });
    scheduler.requestPull('profile');
    await clock.advance(0);
    expect(calls).toEqual(['profile']);
    await clock.advance(4_999);
    expect(calls).toEqual(['profile']);
    await clock.advance(1);
    expect(calls).toEqual(['profile', 'profile']);
    await clock.advance(9_999);
    expect(calls).toHaveLength(2);
    await clock.advance(1);
    expect(calls).toHaveLength(3);
    scheduler.stop();
  });
});
