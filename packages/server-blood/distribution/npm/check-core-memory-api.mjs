import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], `build/server/lib/agent-memory/${name}.js`)));
const { createAgentMemoryActions } = await load('actions');
const { registerAgentMemoryRoutes } = await load('routes');
const { createAgentMemoryRuntime } = await load('runtime');
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const root = await fs.mkdtemp(path.join(tmpdir(), 'memory-api-'));
let id = 0;
const runtime = createAgentMemoryRuntime({
  fsPromises: fs, path, userConfigRoot: root, projectsDirPath: path.join(root, 'projects'), createId: () => String(++id),
});
let enabled = true;
const deps = { agentMemoryRuntime: runtime, isAgentMemoryEnabled: () => enabled };
const changes = [];
const { execute } = createAgentMemoryActions({
  ...deps, onMemoryChanged: change => changes.push(change),
  resolveProjectId: async () => 'repo', createError: (message, status) => Object.assign(new Error(message), { status }),
});
const app = express();
registerAgentMemoryRoutes(app, deps);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/api/agent-memory`;
try {
  const global = { scope: 'global', title: 'User', body: 'global' };
  const project = { scope: 'project', title: 'User', body: 'local' };
  const saved = await execute('memory.save', global);
  assert.ok(Object.hasOwn(saved, 'relatedNote'));
  await assert.rejects(execute('memory.save', project), { status: 400 });
  await execute('memory.save', project, '/repo');
  assert.deepEqual(changes, [{ scope: 'global' }, { scope: 'project', projectId: 'repo' }]);
  const { memories } = await execute('memory.list', {}, '/repo');
  assert.deepEqual(memories.map(m => m.scope), ['global', 'project']);
  assert.equal((await execute('memory.read', { title: 'USER' }, '/repo')).memory.body, 'local');
  await assert.rejects(execute('memory.save', { ...global, title: '💡'.repeat(31) }), { status: 400, message: /62/ });
  const patch = await fetch(`${base}/1?scope=global`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'reference' }),
  });
  assert.equal((await patch.json()).entry.type, 'reference');
  assert.equal((await fetch(`${base}/dream/undo?scope=global`, { method: 'POST' })).status, 409);
  assert.equal((await fetch(`${base}?scope=project`)).status, 400);
  assert.equal((await fetch(`${base}/1?scope=global`, { method: 'DELETE' })).status, 200);
  await fs.writeFile(runtime.resolveTarget({ scope: 'project', projectId: 'repo' }).filePath, 'malformed');
  assert.deepEqual(await execute('memory.list', {}, '/repo'), { memories: [], projectUnavailable: true });
  await assert.rejects(execute('memory.read', { title: 'User' }, '/repo'), { status: 503 });
  enabled = false;
  assert.equal((await fetch(`${base}/all`)).status, 404);
  await assert.rejects(execute('memory.list'), { status: 403 });
  console.log('action scope, project precedence, notifications, HTTP, partial reads, disabled state passed');
} finally {
  server.close();
  await fs.rm(root, { recursive: true, force: true });
}
