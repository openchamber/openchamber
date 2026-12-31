import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const web = path.resolve(process.argv[2]);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const api = await import(pathToFileURL(path.join(web, 'build/server/lib/agent-tool/runtime.js')));
const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-check-'));
const app = express();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const data = { copied: false };
  const abort = new AbortController();
  const releases = [];
  const started = Promise.withResolvers();
  const runtime = api.createAgentToolRuntime({
    crypto, fsPromises: fs, path, instanceDir, getActivePort: () => server.address().port,
    resolveSessionDirectory: async id => '/' + id, releaseAnswerWaits: id => releases.push(id),
    async executeAction(action, input, directory, context) {
      if (context.contextSessionId === 'pending') {
        started.resolve();
        await once(context.signal, 'abort');
        throw new Error('stopped');
      }
      if (action === 'session.stop') throw Object.assign(new Error('blocked'), { statusCode: 403, partial: true, sessionId: 'target' });
      assert.equal(action, 'session.list');
      assert.equal(directory, '/owner');
      assert.equal(input.mine, true);
      assert.equal(context.signal, abort.signal);
      return data;
    },
  });
  runtime.registerRoutes(app, express);
  const config = runtime.ensureBridgeCredentials();
  assert.equal(config.token, runtime.ensureBridgeCredentials().token);
  const env = runtime.createChildEnv();
  assert.notEqual(env.OPENCHAMBER_AGENT_TOOL_TOKEN, config.token);
  const request = token => fetch(config.url, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sessionID: 'pending', input: { action: 'session.list' } }),
  });
  assert.equal((await request(config.token)).status, 401);
  const result = await runtime.execute({ sessionID: 'owner', input: { action: 'session.list', own: true } }, { signal: abort.signal });
  assert.equal(result.data, data);
  const rejected = await runtime.execute({ input: { action: 'session.stop', sessionId: 'target' } });
  assert.equal(rejected.error.kind, 'usage');
  assert.equal(rejected.data.sessionId, 'target');
  const automatic = await runtime.execute({ input: { action: 'session.create', target: { kind: 'auto' } } });
  assert.match(automatic.error.message, /Automatic machine/);
  const pending = request(env.OPENCHAMBER_AGENT_TOOL_TOKEN);
  await started.promise;
  runtime.processSessionEvent({ type: 'session.idle', properties: { sessionID: 'pending', aborted: true } });
  assert.equal((await (await pending).json()).error.message, 'stopped');
  assert.deepEqual(releases, ['pending']);
  assert.equal(runtime.abortSession('pending'), 0);
  await assert.rejects(runtime.materializePlugin({ includeControl: false, includeWeb: false, includeMemory: false }), /At least one/);
  const hashes = [];
  for (const flags of [{}, { includeRender: true, includeSecret: true, includeKnowledge: true, includeShare: true }]) {
    const root = await runtime.materializePlugin(flags);
    assert.equal(root, runtime.pluginDirectory);
    const file = path.join(root, 'index.js');
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    const source = await fs.readFile(file, 'utf8');
    assert.ok(!source.includes('openchamber_interim'));
    assert.match(source, /isLeadSession/);
    const client = await import(`${pathToFileURL(file)}?case=${hashes.length}`);
    assert.equal(client.default.id, 'openchamber-agent-tool');
    hashes.push(crypto.createHash('sha256').update(source).digest('hex'));
  }
  console.log(...hashes);
} finally {
  server.closeAllConnections();
  server.close();
  await fs.rm(instanceDir, { recursive: true, force: true });
}
