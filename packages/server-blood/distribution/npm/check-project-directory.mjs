import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
const express = createRequire(path.resolve(reference, 'server.js'))('express');
const root = await fs.mkdtemp(path.join(tmpdir(), 'project-directory-'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/projects/${name}.js`)));
  const { createProjectDirectoryRuntime } = await load('project-directory-runtime');
  const { registerProjectDirectoryRoutes, registerProjectSetupRoutes } = await load('routes');
  const name = path.join(root, 'відкритий каталог');
  let settings = { projects: [] };
  const dirs = createProjectDirectoryRuntime({ path, fsPromises: fs, normalizeDirectoryPath: input => input,
    sanitizeProjects: items => items, getReadSettingsFromDiskMigrated: () => async () => settings,
    refuseDirectory: input => input.endsWith('blocked') ? 'refused' : null,
    checkDirectory: async () => 'available', noProjectDirectory: root });
  const app = express();
  app.use(express.json());
  registerProjectDirectoryRoutes(app, {
    fsPromises: fs, validateDirectoryPath: dirs.validateDirectoryPath, readSettingsFromDisk: async () => settings,
    sanitizeProjects: items => items, persistSettings: async data => {
      if (settings.projects.length) assert.equal(settings.projects, data.projects);
      settings = data;
      return { activeProjectId: data.activeProjectId };
    },
  });
  registerProjectSetupRoutes(app, { projectConfigRuntime: {
    readProjectSetup: async id => ({ id }),
    updateProjectSetup: async (_id, data) => data,
    updateSharedProjectSetup: async () => { throw new Error('plansDir must be relative'); },
  } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const request = async (route, method, data) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${route}`, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      return [response.status, await response.json()];
    };
    const fallback = await dirs.resolveProjectDirectory({}, { orNoProjectDirectory: true });
    assert.equal(fallback.directory, root);
    const create = () => request('openchamber/directory', 'POST', { path: name, create: true });
    const first = await create();
    assert.equal(first[0], 200);
    assert.deepEqual(await create(), first);
    const fromHeaders = await dirs.resolveProjectDirectory({
      get: key => key.endsWith('encoding') ? 'uri' : encodeURIComponent(name), query: { directory: root },
    });
    assert.equal(fromHeaders.directory, name);
    const selected = await dirs.resolveProjectDirectory({ get: () => '/blocked', query: { directory: [root] } });
    assert.equal(selected.directory, root);
    const config = await request('projects/a/config', 'GET');
    assert.equal(config[1].platform, 'linux');
    const invalid = await request('projects/a/config/shared', 'PUT', {});
    assert.equal(invalid[0], 400);
    return { first, selected, fromHeaders, config, invalid, active: await dirs.resolveProjectDirectory({}),
      machine: await dirs.resolveOptionalProjectDirectory({ query: { machineOnly: '1', directory: name } }) };
  } finally { server.close(); await fs.rm(name, { recursive: true, force: true }); }
}
try {
  assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)), await exercise(file => path.resolve(reference, file)));
  console.log('Directory creation, active project, URI headers, query fallback and setup routes match');
} finally { await fs.rm(root, { recursive: true, force: true }); }
