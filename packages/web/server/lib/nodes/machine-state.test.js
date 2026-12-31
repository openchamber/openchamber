import { expect, it } from 'vitest';
import { createNodeStatusReader } from '../node-self/status.js';
import { activityOf, createResourceReader } from '../node-self/resources.js';
import { autoCandidates } from './auto.js';
import * as host from './live-status.js';

const gb = 1024 ** 3;
const resources = (cpuLoad, memory, disk) => ({ cpuLoad, memoryAvailable: memory * gb, diskFree: disk * gb });
const report = (metrics, running = 0) => createNodeStatusReader({
  readServerId: async () => 'studio', readName: () => 'Studio', version: '1', platform: 'linux',
  readResources: async () => metrics, readModels: async () => ['p/m'], readSessionParent: async () => null,
  readSessionStates: () => Object.fromEntries(Array.from({ length: running }, (_, i) => [i, { status: 'busy' }])),
}).read();

it('reports resource numbers without paths and accepts both versions', async () => {
  const metrics = resources(.5, 6, 20);
  const status = await report(metrics, 2);
  expect(status.resources).toEqual(metrics);
  expect(host.statusSchema.parse(status)).toMatchObject({ running: 2, resources: metrics });
  const { running, resources: omitted, ...legacy } = status;
  expect(host.statusSchema.parse(legacy).resources).toBeUndefined();
  expect(activityOf(host.statusSchema.parse(legacy))).toEqual({ kind: 'running', count: 2 });
  expect(activityOf({ slots: { busy: 0 } })).toEqual({ kind: 'unknown' });
  expect(activityOf(null)).toEqual({ kind: 'unknown' });
  expect(legacy.slots).toEqual({ busy: 2, free: 1, total: 3 });
});

it('shares the real volume sample and reports only three resource numbers', async () => {
  const read = createResourceReader(async () => process.cwd());
  const [first, second] = await Promise.all([read(), read()]);
  expect(second).toBe(first);
  expect(await read(true)).not.toBe(first);
  expect(first).toEqual({
    cpuLoad: process.platform === 'win32' ? null : expect.any(Number),
    memoryAvailable: expect.any(Number), diskFree: expect.any(Number),
  });
});

it('bypasses both cached readings when a draft confirms its destination', async () => {
  const reader = createNodeStatusReader({
    readServerId: async () => 'desk', readName: () => 'Desk', version: '1', platform: 'linux',
    readSessionStates: () => ({}), readSessionParent: async () => null,
    readResources: async confirm => resources(.1, 16, confirm ? 2 : 20),
    readModels: async confirm => confirm ? ['p/new'] : ['p/old'],
  });
  expect(await reader.read()).toMatchObject({ models: ['p/old'], resources: { diskFree: 20 * gb } });
  expect(await reader.read(true)).toMatchObject({ models: ['p/new'], resources: { diskFree: 2 * gb } });
});

it('uses inclusive CPU and exclusive RAM and disk thresholds', () => {
  const state = (...values) => activityOf({ running: 0, resources: resources(...values) }).kind;
  expect(state(.89, 4, 8)).toBe('idle');
  expect(state(.9, 4, 8)).toBe('busy');
  expect(state(.1, 3.9, 8)).toBe('busy');
  expect(state(1, 3, 7.9)).toBe('disk');
});

async function pick(local, remote, running = 0) {
  const status = await report(remote, running);
  return autoCandidates({
    nodes: async () => [{ id: 'studio', auto: true, name: 'Studio' }],
    local: async () => ({ included: true, running: 0, resources: local, models: null }),
    liveOf: () => ({ reach: 'online', route: 'direct', projects: [{ identity: 'repo' }], status, checkedAt: Date.now() }),
    askStatus: async () => status,
  }, { identity: 'repo', model: 'p/m', localName: 'Laptop', caller: 'person' });
}

it.each([
  [resources(.8, 5, 15), resources(.1, 16, 50), 'headroom'],
  [resources(.1, 20, 2), resources(.85, 6, 12), 'headroom'],
  [resources(.01, 1, 100), resources(.85, 6, 12), 'headroom'],
  [resources(.1, 20, 2), resources(.9, 6, 12), 'pressure'],
  [resources(.1, 1, .5), resources(.85, 3, 6), 'pressure'],
])('prefers headroom and explains the least bad choice %j', async (local, remote, reason) => {
  const result = await pick(local, remote, 2);
  expect(result.candidates[0].kind).toBe('node');
  expect(result.reason).toBe(reason);
});
