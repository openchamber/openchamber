import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const { composeProjectStorage } = await load('project-identity/project-storage');
  const { registerProjectContextRoutes } = await load('project-context/routes');
  const root = await mkdtemp(join(tmpdir(), 'routes-'));
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  const trace = [];
  try {
    await once(server, 'listening');
    const storage = composeProjectStorage({ dataDir: root, projectsDirPath: join(root, 'projects'),
      onContextChanged: key => trace.push(key), adoptEnvironment: async () => {} });
    await storage.startProjectIdentities(async () => []);
    await storage.projectConfigRuntime.updateProjectSetup('demo', { projectPath: root });
    registerProjectContextRoutes(app, storage);
    const off = storage.projectContextRuntime.subscribe(hint => trace.push(hint?.origin ?? 'system'));
    const call = async (method, path, body, expected = 200) => {
      const result = await fetch(`http://127.0.0.1:${server.address().port}/api/project-context/demo${path}`, {
        method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await result.json();
      assert.equal(result.status, expected, JSON.stringify(data).slice(0, 180));
      trace.push([method, result.status, data.error]);
      return data;
    };
    const { notesTodosStore: store } = await call('GET', '');
    await call('PUT', '/todos', { store: 'invalid', todos: [] }, 400);
    await call('PUT', '/todos', { store, todos: [] });
    await call('POST', '/todos', { id: 'todo', text: 'edit' }, 201);
    assert.equal((await call('PATCH', '/todos/todo', { completed: true })).todos[0].completed, true);
    await call('DELETE', '/todos/todo');
    await call('POST', '/notes', { body: 'test', source: 'other' }, 400);
    const { note } = await call('POST', '/notes', { body: 'test' }, 201);
    await call('PATCH', `/notes/${note.id}`, { pinned: true });
    await call('DELETE', `/notes/${note.id}`);
    await call('DELETE', `/notes/${note.id}`, undefined, 404);
    const { plan } = await call('POST', '/plans', { title: 'Steps', body: 'first' }, 201);
    const path = `/plans/${plan.id}`;
    const { raw } = await call('GET', path);
    await call('PUT', path, { raw, expectedRaw: 'stale' }, 409);
    await call('PUT', path, { raw: raw.replace('first', 'second'), expectedRaw: raw });
    await call('PATCH', path, { pinned: true });
    await call('PUT', `${path}/session`, { sessionId: 'session' });
    await call('POST', `${path}/share`);
    await call('POST', `${path}/unshare`);
    await call('DELETE', path);
    await call('GET', path, undefined, 404);
    assert(trace.includes('user'));
    off();
    return trace;
  } finally {
    server.close();
    await rm(root, { force: true, recursive: true });
  }
}
assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)), await exercise(file => resolve(reference, file)));
console.log('All 16 project context HTTP routes, user origin, conflicts, validation and missing items match');
