import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createDispatchResultStore } from './store.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const makeEntry = (id, dispatchedAt, extra = {}) => ({
  id,
  sessionId: 'ses_child',
  parentSessionId: 'ses_parent',
  dispatchedAt,
  ...extra,
});

describe('createDispatchResultStore', () => {
  it('persists duplicate ids from one reconcile batch without self-conflict', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-dispatch-store-'));
    temporaryDirectories.push(dir);
    const filePath = path.join(dir, 'pending.json');

    const entryA = makeEntry('ent_a', 1000);
    const entryB = makeEntry('ent_b', 2000, { asked: [{ id: 'msg_q1' }] });
    await fs.writeFile(filePath, JSON.stringify({ version: 1, entries: [entryA, entryB] }));

    const entries = new Map();
    const store = createDispatchResultStore({
      filePath,
      entries,
      readFile: async () => JSON.parse(await fs.readFile(filePath, 'utf8')).entries,
      version: 1,
      maxEntries: 100,
      readRunning: async () => ({}),
      busyHere: () => false,
    });

    await store.load();
    const promoted = entries.get('ent_a');
    promoted.follow = true;
    promoted.asked = [{ id: 'msg_q1' }];
    entries.delete('ent_b');

    await store.persist(['ent_a', 'ent_a', 'ent_b']);

    const stored = JSON.parse(await fs.readFile(filePath, 'utf8'));
    expect(stored.entries).toEqual([
      {
        id: 'ent_a',
        sessionId: 'ses_child',
        parentSessionId: 'ses_parent',
        dispatchedAt: 1000,
        follow: true,
        asked: [{ id: 'msg_q1' }],
      },
    ]);
  });
});
