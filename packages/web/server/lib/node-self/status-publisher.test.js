import { describe, expect, it } from 'vitest';

import { STATUS_PUBLISH_INTERVAL_MS, createNodeStatusPublisher } from './status-publisher.js';

const statusWith = (busy) => ({ v: 1, serverId: 's', name: 'n', version: '1', platform: 'linux', capabilities: [], running: busy, slots: { total: 2, busy: 1, free: 1 }, models: ['p/m'], satellite: [], agentsOff: [] });

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

describe('createNodeStatusPublisher', () => {
  it('publishes a change in running agents with unchanged placement load at most once per two seconds, and nothing that did not change', async () => {
    let now = 0;
    let busy = 0;
    const timers = [];
    const published = [];
    const publisher = createNodeStatusPublisher({
      readStatus: async () => statusWith(busy),
      publish: (event) => published.push(event),
      now: () => now,
      setTimer: (callback, ms) => {
        const timer = { callback, ms, unref: () => undefined };
        timers.push(timer);
        return timer;
      },
      clearTimer: () => undefined,
    });

    publisher.notify();
    await settle();
    expect(published.map((event) => event.properties.running)).toEqual([0]);
    expect(published[0].type).toBe('openchamber:node.status');

    busy = 1;
    now = 500;
    publisher.notify();
    publisher.notify();
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(STATUS_PUBLISH_INTERVAL_MS - 500);
    now = STATUS_PUBLISH_INTERVAL_MS;
    timers[0].callback();
    await settle();
    expect(published.map((event) => event.properties.running)).toEqual([0, 1]);

    now = 10_000;
    publisher.notify();
    await settle();
    expect(published).toHaveLength(2);
    publisher.close();
  });
});
