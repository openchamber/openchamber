import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const root = await fs.mkdtemp(path.join(tmpdir(), 'bridge-'));
Object.assign(process.env, { HOME: root, XDG_CONFIG_HOME: root, OPENCHAMBER_DATA_DIR: root });
const load = name => import(pathToFileURL(path.resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const api = await load('external-plugin-bridge');
const { reviewSetup } = await load('review-plugin');
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const app = express();
const server = createServer(app);
const token = randomUUID();
const credentials = { token, url: 'http://127.0.0.1:1/api/openchamber/agent-tool' };
const settings = { agentRenderToolEnabled: false, agentTerminalToolEnabled: true };
let syncs = 0;
const bridge = api.createExternalPluginBridgeRuntime({
  fsPromises: fs, path, dataDir: root, readSettings: () => settings,
  ensureCredentials: () => credentials, isExternalLocal: () => true,
  collectSkillsAndCommands: async () => {
    syncs++;
    return { skills: [], commands: [{ name: 'one', template: 'use $ARGUMENTS', description: 'test' }] };
  },
});
let worker;
try {
  const child = path.join(root, 'skill');
  await fs.mkdir(child);
  await fs.writeFile(path.join(child, 'SKILL.md'), '---\nname: Fixture\ndescription: Check\n---\nBody');
  const skills = await api.collectSkillEntriesFromRoots(fs, path, [root, child]);
  assert.deepEqual(skills, [{ id: 'skill', name: 'Fixture', description: 'Check', path: path.join(child, 'SKILL.md'), content: 'Body' }]);
  const first = bridge.syncBridge();
  assert.equal(bridge.syncBridge(), first);
  assert.equal((await first).active, true);
  assert.equal(syncs, 2);
  assert.equal(bridge.readActiveToken(), token);
  const payload = JSON.parse(await fs.readFile(bridge.bridgeFilePath, 'utf8'));
  assert.equal(payload.tools.render, false);
  assert.equal(payload.tools.share, false);
  assert.equal(payload.tools.terminal, true);
  assert.equal((await fs.stat(bridge.bridgeFilePath)).mode & 0o777, 0o600);
  const modulePath = path.join(bridge.pluginDirectory, 'index.js');
  assert.equal(await fs.readFile(modulePath, 'utf8'), api.createExternalBridgePluginSource(bridge.bridgeFilePath));
  const client = path.join(root, 'client.mjs');
  await fs.writeFile(client, `import { parentPort, workerData } from 'node:worker_threads';
    const { default: plugin } = await import(workerData);
    const hooks = [];
    const tools = new Map();
    const commands = [];
    const agents = new Map([['title', { name: 'title', system: 'test' }]]);
    let prove;
    const stop = await plugin.setup({
      session: { hook: async name => hooks.push(name) },
      permission: { hook: async name => hooks.push(name) },
      rpc: { register: async (_, api) => { prove = api.prove; } },
      tool: { transform: async transform => transform({
        list: () => [], get: id => tools.get(id), add: tool => tools.set(tool.name, tool), remove: id => tools.delete(id),
        namespace: name => tools.set(name, null), update: name => tools.get(name),
      }) },
      command: { transform: async transform => transform({ add: cmd => commands.push(cmd.name) }) },
      agent: { transform: async transform => transform({
        get: name => agents.get(name),
        update(name, edit) {
          const agent = agents.get(name) ?? { name };
          edit(agent);
          agents.set(name, agent);
        },
      }) },
    });
    parentPort.on('message', async nonce => parentPort.postMessage(await prove({ nonce })));
    parentPort.postMessage({ hooks, commands, names: [...tools.keys()] });
    parentPort.on('close', stop);
  `);
  worker = new Worker(pathToFileURL(client), {
    workerData: pathToFileURL(modulePath).href, env: { HOME: root, TMPDIR: root }, execArgv: [],
  });
  const [registered] = await once(worker, 'message');
  assert.deepEqual(registered.commands, ['one']);
  assert.ok(registered.names.includes('openchamber_terminal'));
  const sdk = {
    plugin: { list: async () => ({ data: [{ id: 'openchamber' }] }) },
    rpc: { call: async ({ input }) => {
      worker.postMessage(input.nonce);
      return { output: (await once(worker, 'message'))[0] };
    } },
  };
  assert.equal(await api.isBridgePluginLoaded(sdk, token), true);
  assert.equal(await api.isBridgePluginLoaded(sdk, randomUUID()), false);
  const calls = [];
  api.registerExternalPluginBridgeRoutes(app, {
    getBridge: () => bridge, getDelivery: () => 'none',
    waitForRemoval: async dir => calls.push(dir), isLoadedIn: async dir => calls.includes(dir),
    readGlobalEntries: () => ({ targets: [], path: 'fixture' }),
    addGlobalEntry: () => { throw Object.assign(new Error('locked'), { code: 'CONFIG_READ_ONLY', path: 'fixture' }); },
    removeGlobalEntry: () => ({ removed: true, path: 'fixture' }),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/config/external-opencode-plugin`;
  assert.equal((await (await fetch(url + '?directory=repo')).json()).loadedInDirectory, true);
  const rejected = await fetch(url + '/global-config', { method: 'POST' });
  assert.equal(rejected.status, 409);
  assert.deepEqual(await rejected.json(), { error: 'config-read-only', path: 'fixture' });
  assert.equal((await (await fetch(url + '/global-config', { method: 'DELETE' })).json()).removed, true);
  const foreign = JSON.stringify({ pid: process.ppid, instance: null });
  await fs.writeFile(bridge.bridgeFilePath, foreign);
  assert.equal((await bridge.syncBridge()).active, false);
  await bridge.cleanupBridge();
  assert.equal(await fs.readFile(bridge.bridgeFilePath, 'utf8'), foreign);
  const hash = value => createHash('sha256').update(value).digest('hex');
  console.log(hash(reviewSetup('resolveConnection()', 'Boolean(resolveConnection())')));
  console.log(hash(api.createExternalBridgePluginSource('/tmp/test.json')));
} finally {
  await worker?.terminate();
  server.close();
  await bridge.cleanupBridge();
  await fs.rm(root, { recursive: true, force: true });
}
