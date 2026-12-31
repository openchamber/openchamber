import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const express = createRequire(resolve(reference, 'server.js'))('express');
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const { registerSessionProjectRoutes } = await load('projects/session-directory');
  const { holdSessionLocation } = await load('openchamber-sessions/session-location-gate');
  const app = express();
  app.use(express.json());
  const calls = [];
  const matched = { id: 'existing', path: '/repository' };
  let recorded = '/alias';
  let trusted = false;
  let conflict = false;
  let secondRead = Promise.withResolvers();
  registerSessionProjectRoutes(app, {
    validateDirectoryPath: async () => ({ ok: true, directory: '/branch' }),
    resolveSessionDirectory: async () => {
      if (calls.at(-1) === 'registered') secondRead.resolve();
      return recorded;
    },
    openCodeTrust: { assess: async (directory, options) => {
      calls.push([directory, options]);
      return { trusted, assessment: { directory, repositoryKey: '/repository' } };
    } },
    linkedWorktreeRoot: async directory => directory,
    registerSessionProject: async choose => {
      const selected = await choose([matched]);
      assert.equal(selected, matched);
      if (conflict) recorded = '/changed';
      calls.push('registered');
      return selected;
    },
    moveSession: async (...args) => calls.push(args),
    emitWorktreeChanged: event => calls.push(event.directories),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const send = () => fetch(`http://127.0.0.1:${server.address().port}/api/projects/session-directory`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: 's', directory: '/branch' }),
  });
  try {
    assert.equal((await send()).status, 403);
    trusted = conflict = true;
    assert.equal((await send()).status, 409);
    calls.push('retry');
    recorded = '/alias';
    conflict = false;
    secondRead = Promise.withResolvers();
    const release = await holdSessionLocation('s');
    const response = send();
    try {
      await Promise.race([secondRead.promise, response.then(() => assert.fail('Unexpected response'))]);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(calls.at(-1), 'registered');
    } finally { release(); }
    assert.deepEqual(await (await response).json(), { project: matched, directory: '/branch' });
    assert.deepEqual(calls.slice(-2), [['s', '/branch'], ['/repository', '/branch']]);
    return calls;
  } finally { server.close(); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Session project trust, stale directory, shared location lock and linked project identity match');
