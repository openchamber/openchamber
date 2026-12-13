import { describe, expect, it } from 'vitest';

import { createNodeStatusReader, defaultSlotCount } from './status.js';

const GIB = 1024 ** 3;

const dependencies = ({ machine, readSlotSetting = async () => null } = {}) => ({
  readServerId: async () => 'machine-server-id',
  readName: () => 'island',
  version: '1.0.0',
  platform: 'linux',
  readSlotSetting,
  machine,
  readSessionStates: () => ({}),
  readSessionParent: async () => null,
  readModels: async () => [],
});

describe('the machine behind the default agent slots', () => {
  it('is read once, no matter how often the status is read', async () => {
    let reads = 0;
    const status = createNodeStatusReader(dependencies({ machine: () => { reads += 1; return { cores: 8, totalMemoryBytes: 16 * GIB }; } }));

    for (let ask = 0; ask < 3; ask += 1) expect((await status.read()).slots.total).toBe(defaultSlotCount({ cores: 8, totalMemoryBytes: 16 * GIB }));

    expect(reads).toBe(1);
  });

  it('is not read while the owner set the agent slots', async () => {
    let reads = 0;
    const status = createNodeStatusReader(dependencies({ readSlotSetting: async () => 4, machine: () => { reads += 1; return { cores: 8, totalMemoryBytes: 16 * GIB }; } }));

    for (let ask = 0; ask < 3; ask += 1) expect((await status.read()).slots.total).toBe(4);

    expect(reads).toBe(0);
  });
});
