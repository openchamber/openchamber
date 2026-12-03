import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { compareAndSetMetadata, createSessionMetadataStore } from '../openchamber-sessions/session-metadata-store.js';
import { announcingGoalPatches } from './interruption.js';

const dataDirs = [];

afterEach(() => {
  while (dataDirs.length > 0) fs.rmSync(dataDirs.pop(), { recursive: true, force: true });
});

const conditionalWrite = (current) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-goal-announce-'));
  dataDirs.push(dataDir);
  const sessions = new Map([['ses_a', current]]);
  const store = createSessionMetadataStore({
    dataDir,
    openCode: {
      read: async (id) => structuredClone(sessions.get(id) ?? null),
      write: async (id, metadata) => { sessions.set(id, structuredClone(metadata)); },
    },
  });
  const notify = vi.fn(async () => undefined);
  const update = announcingGoalPatches(store.updateSessionMetadata, notify);
  return {
    notify,
    write: (expected, patch) => compareAndSetMetadata(expected, patch, (decide) => update('ses_a', decide, { directory: '/repo' })),
  };
};

describe('conditional metadata writes and the goal loop', () => {
  const current = { openchamber: { goal: { id: 'goal-1', status: 'paused' }, context_obligatory_messages: [] } };

  it('tells the goal loop about a goal edit that lands', async () => {
    const { notify, write } = conditionalWrite(current);

    await write(current, { openchamber: { goal: { status: 'active', statusReason: 'resumed' } } });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('ses_a', '/repo', {
      openchamber: { goal: { id: 'goal-1', status: 'active', statusReason: 'resumed' }, context_obligatory_messages: [] },
    });
  });

  it('leaves the goal loop alone for a pin edit', async () => {
    const { notify, write } = conditionalWrite(current);

    await write(current, { openchamber: { context_obligatory_messages: [{ id: 'msg_1' }] } });

    expect(notify).not.toHaveBeenCalled();
  });
});
