import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createAgentToolRuntime } from '../agent-tool/runtime.js';
import { createLimitFailoverRuntime } from '../limit-failover/runtime.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const modified = async (directory) => Object.fromEntries(await Promise.all(['package.json', 'index.js'].map(async (name) => [name, (await fs.stat(path.join(directory, name))).mtimeMs])));

describe('managed plugin files', () => {
  it.each([['agent tool', createAgentToolRuntime], ['limit failover', createLimitFailoverRuntime]])('writes only the changed file of the %s plugin again', async (_name, createRuntime) => {
    const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-plugin-files-'));
    roots.push(instanceDir);
    const runtime = createRuntime({ fsPromises: fs, path, instanceDir, dataDir: instanceDir });
    const directory = await runtime.materializePlugin();
    const source = await fs.readFile(path.join(directory, 'index.js'), 'utf8');
    for (const name of ['package.json', 'index.js']) await fs.utimes(path.join(directory, name), 1, 1);
    await runtime.materializePlugin();
    expect(await modified(directory)).toEqual({ 'package.json': 1000, 'index.js': 1000 });

    await fs.writeFile(path.join(directory, 'index.js'), 'stale');
    await runtime.materializePlugin();
    expect(await fs.readFile(path.join(directory, 'index.js'), 'utf8')).toBe(source);
    expect((await modified(directory))['package.json']).toBe(1000);
  });
});
