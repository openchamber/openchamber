import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const server = resolve(process.argv[2], 'build/server');
const api = await import(pathToFileURL(resolve(server, 'lib/agent-tool/external-plugin-fragment.js')));
const fragment = api.createDynamicAgentToolPluginFragment();
const dir = await mkdtemp(resolve(tmpdir(), 'tool-client-'));
try {
  const file = resolve(dir, 'client.mjs');
  await writeFile(file, `import assert from 'node:assert/strict';
    const enabled = { secret: true, render: true, share: true, control: true, workflow: true };
    const registered = new Map();
    const namespaces = new Set();
    const tools = { list: () => [], remove: id => registered.delete(id),
      namespace: ns => namespaces.add(ns), add: tool => registered.set(tool.name, tool) };
    const resolveConnection = () => ({ url: 'http://127.0.0.1:1', token: 'fixture', tools: enabled });
    const refused = new Error('denied');
    let checks = 0;
    const ctx = { permission: { assert: async () => { checks++; throw refused; } } };
    const fetch = () => { throw new Error('Unexpected request'); };
    ${fragment.helpers}
    ${fragment.transformBody}
    const secret = registered.get('openchamber_secret');
    assert.ok(registered.get('openchamber_render').input.properties.parameters.properties.share);
    const run = parameters => secret.execute({ action: 'secret.run', parameters }, { progress: async () => {} });
    const result = await run({ program: 'test', invalid: true });
    assert.match(JSON.parse(result.content).error.message, /invalid/);
    assert.equal(checks, 0);
    await assert.rejects(run({ program: 'test', args: ['one'] }), err => err === refused);
    assert.equal(checks, 1);
    assert.equal(isAgentPrompt({ schedule: { id: 'a' } }), true);
    assert.equal(isAgentPrompt({}), false);
  `);
  await new Promise((ok, fail) => {
    const worker = new Worker(pathToFileURL(file), { env: { HOME: dir, TMPDIR: dir }, execArgv: [] });
    worker.on('error', fail);
    worker.on('exit', code => code ? fail(new Error(`Client exit ${code}`)) : ok());
  });
  console.log(createHash('sha256').update(JSON.stringify(fragment)).digest('hex'));
} finally { await rm(dir, { recursive: true, force: true }); }
