import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { proveAdapter } from '../test-support/adapter-proof.js';
import { globalMemory, knowledgePair, projectScope } from '../test-support/knowledge.js';
import { createMemorySyncAdapter } from './memory.js';
import { parseJsonItem } from './support.js';

const factory = (machine: Parameters<typeof createMemorySyncAdapter>[0]) => [createMemorySyncAdapter(machine)];
const idOf = (key: string) => key.split('/').at(-1);
proveAdapter({
  namespace: 'memory', factory,
  async seed({ agentMemoryRuntime }) {
    const { entry } = await agentMemoryRuntime.create(globalMemory, { title: 'Build', body: 'Use the default target.' });
    return `global/${entry.id}`;
  },
  async edit({ agentMemoryRuntime }, key) { await agentMemoryRuntime.update(globalMemory, idOf(key), { title: 'Build command' }); },
  async racingEdit({ agentMemoryRuntime }, key) { await agentMemoryRuntime.update(globalMemory, idOf(key), { body: 'Use the quicker target.' }); },
  checkMerge(item) {
    expect(parseJsonItem(item, z.record(z.string(), z.json()))).toMatchObject({ title: 'Build command', body: 'Use the quicker target.' });
  },
  async remove({ agentMemoryRuntime }, key) { await agentMemoryRuntime.remove(globalMemory, idOf(key)); },
  async corrupt({ homeDir }) { await fs.writeFile(path.join(homeDir, 'memory.json'), '{'); },
});

it('preserves project memory identifiers and distinguishes local user edits', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  const hints: unknown[] = [];
  const stop = a.adapter('memory').watch((hint) => hints.push(hint));
  try {
    const target = { scope: 'project', projectId: a.project } as const;
    const { entry } = await a.agentMemoryRuntime.create(target, { title: 'Build', body: 'Use the default target.' });
    await a.agentMemoryRuntime.update(target, entry.id, { type: 'preference' }, { origin: 'user' });
    expect(hints).toEqual([undefined, { origin: 'user' }]);
    await a.engine.syncNamespace('memory');
    await b.engine.syncNamespace('memory');
    const key = `project/${projectScope}/${entry.id}`;
    expect(await b.adapter('memory').read(key)).toEqual(await a.adapter('memory').read(key));
  } finally {
    stop();
    await pair.stop();
  }
});

it('syncs healthy scopes while holding both incoming and outgoing deletes for a corrupt scope', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    const projectA = { scope: 'project', projectId: a.project } as const;
    const projectB = { scope: 'project', projectId: b.project } as const;
    const { entry } = await a.agentMemoryRuntime.create(projectA, { title: 'Project', body: 'Original project memory.' });
    const { entry: global } = await a.agentMemoryRuntime.create(globalMemory, { title: 'Global', body: 'Original global memory.' });
    await a.engine.syncAll();
    await b.engine.syncAll();
    const localPath = a.agentMemoryRuntime.resolveTarget(projectA).filePath;
    const original = await fs.readFile(localPath);
    await a.agentMemoryRuntime.update(projectA, entry.id, { body: 'An unsent project edit.' });
    await a.engine.syncNamespace('memory', 'pull-only');
    await fs.writeFile(localPath, '{invalid');
    await a.agentMemoryRuntime.update(globalMemory, global.id, { body: 'Global memory still syncs.' });
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect((await b.agentMemoryRuntime.read(globalMemory)).entries[0]?.body).toBe('Global memory still syncs.');
    expect((await b.agentMemoryRuntime.read(projectB)).entries).toEqual([entry]);
    expect(server.rows('memory').every(({ deleted }) => !deleted)).toBe(true);

    await b.agentMemoryRuntime.remove(projectB, entry.id);
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(a.engine.status().namespaces.memory?.deferred.map(({ key }) => key)).toEqual([`project/${projectScope}/${entry.id}`]);
    await fs.writeFile(localPath, original);
    await a.engine.syncAll();
    expect((await a.agentMemoryRuntime.read(projectA)).entries).toEqual([]);
  } finally {
    await pair.stop();
  }
});

it('keeps the original ordering of an unsent edit across an unreadable round', async () => {
  let time = 1;
  const pair = await knowledgePair(factory, true, () => time);
  const { a, b } = pair;
  try {
    const { entry } = await a.agentMemoryRuntime.create(globalMemory, { title: 'Build', body: 'Original.' });
    await a.engine.syncAll();
    await b.engine.syncAll();
    time = 2;
    await a.agentMemoryRuntime.update(globalMemory, entry.id, { body: 'Earlier edit.' });
    await a.engine.syncNamespace('memory', 'pull-only');
    const file = a.agentMemoryRuntime.resolveTarget(globalMemory).filePath;
    const saved = await fs.readFile(file);
    await fs.writeFile(file, '{invalid');
    time = 3;
    await a.engine.syncAll();
    await b.agentMemoryRuntime.update(globalMemory, entry.id, { body: 'Later edit.' });
    await b.engine.syncAll();
    time = 4;
    await fs.writeFile(file, saved);
    await a.engine.syncAll();
    expect((await a.agentMemoryRuntime.read(globalMemory)).entries[0]?.body).toBe('Later edit.');
  } finally {
    await pair.stop();
  }
});
