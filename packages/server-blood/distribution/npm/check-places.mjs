import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = path => require.resolve(`@openchamber/web/server/lib/${path}.js`);
const oracle = path => resolve(reference, 'lib', `${path}.js`);

async function exercise(root, dir) {
  const load = path => import(pathToFileURL(root(path)).href);
  const { createHubProjects } = await load('nodes/hub-projects');
  let now = 0;
  const requests = [];
  let changes = 0;
  const { read, projectsSaved } = createHubProjects({
    now: () => now,
    readProjects: () => new Promise(resolve => requests.push(resolve)),
    readPaths: async () => changes ? ['b', 'a'] : ['a', 'b'],
    onChange: async () => { changes++; },
  });
  const stale = read();
  assert.equal(read(), stale);
  await projectsSaved();
  const current = read();
  requests[0](['stale']);
  await stale;
  await projectsSaved();
  assert.equal(changes, 1);
  assert.equal(read(), current);
  const projects = ['current'];
  requests[1](projects);
  assert.equal(await current, projects);
  now = 59_999;
  assert.equal(await read(), projects);
  now++;
  const refreshed = read();
  requests[2]([]);
  assert.deepEqual(await refreshed, []);
  const { conflictedPaths } = await load('spaces/patch-conflicts');
  const patch = join(dir, 'changes.patch');
  const header = 'diff --git a/name b/name\n+++ "b/\\303\\251"\n@@ -1 +1 @@\n+';
  await writeFile(patch, header.padEnd(65530, 'a') + '\n+<<<<<<< local\n+++ b/ignored\n+<<<<<<< again');
  assert.deepEqual(await conflictedPaths(patch), ['é']);
  const { createPlaceRegistry, REQUIRED_PLACE_METHODS } = await load('spaces/places/registry');
  const place = { id: ' Machine ' };
  for (const method of REQUIRED_PLACE_METHODS) place[method] = () => method;
  const registry = createPlaceRegistry([place]);
  const { register, get, list, seal } = registry;
  assert.equal(get('machine'), place);
  assert.equal(list()[0], place);
  const second = { ...place, id: 'Other' };
  assert.equal(register(second), second);
  assert.throws(() => register(place), /already registered/);
  assert.throws(() => register({ id: 'missing' }), /implement check/);
  seal();
  assert.throws(() => register(second), /sealed/);
  const { createInsideSpaceTaskNaming } = await load('spaces/task-title');
  const events = [];
  const agentFile = join(dir, 'agent');
  const userFile = join(dir, 'user');
  const naming = createInsideSpaceTaskNaming({ agentFile, userFile, announce: event => events.push(event) });
  const path = '/spaces/abcdef012345/work';
  await assert.rejects(naming.name(path, ' \u2068 '), /title is required/);
  const named = await Promise.all([naming.name(path, ' a\nb'), naming.name(path, 'b\u202e🌕')]);
  const title = await naming.read();
  await writeFile(userFile, '{"title":"user"}');
  const retained = await naming.name(path, 'c');
  assert.equal(retained.named, false);
  const { readSpaceSettingFile } = await load('spaces/space-setting-file');
  const { readSpacePermissionDefault } = await load('spaces/space-permission-default');
  const alias = join(dir, 'alias');
  await symlink(userFile, alias);
  assert.equal(await readSpaceSettingFile(alias, { safeParse: () => ({ success: true, data: 'alias' }) }), null);
  await writeFile(userFile, '{"mode":"auto"}');
  const permission = await readSpacePermissionDefault(userFile);
  const { routeCarriesSecrets } = await load('nodes/route-privacy');
  const routes = ['http://localhost:3000', 'https://example.invalid', 'http://example.invalid', 'invalid']
    .map(url => routeCarriesSecrets({ kind: 'direct', url }));
  const { previewHost, previewAppCookies } = await load('nodes/preview-origin');
  const host = previewHost(new URL('https://localhost:9191'), 'local', 3000);
  const cookies = previewAppCookies(['foo=bar; Path=/; Domain=.invalid; HTTPOnly', '__Host-oc-preview=ignored']);
  const { injectGuestDocumentStyles } = await load('guests/html-styles');
  const styled = createHash('sha256').update(injectGuestDocumentStyles(' <!DOCTYPE html><body>Hi</body>')).digest('hex');
  const { callNodeJson, answerCode, answerError } = await load('machine-work/node-call');
  const sent = [];
  const request = async (id, options) => {
    sent.push([id, options]);
    return { status: 201, body: Readable.from([Buffer.from([34, 195]), Buffer.from([169, 34])]) };
  };
  const response = await callNodeJson(request, 'machine', 'POST', '/', { key: 'été' }, { answerLimit: 4 });
  assert.equal(response.body, 'é');
  const { NodeError } = await load('nodes/errors');
  await assert.rejects(callNodeJson(request, 'machine', 'GET', '/', undefined, { answerLimit: 3 }),
    error => error instanceof NodeError && error.code === 'node_answer_too_large');
  return { sent, response, error: answerError(response), code: answerCode(response),
    events, named, title, retained, permission, routes, host, cookies, styled };
}

async function sample(root) {
  const dir = await mkdtemp(join(tmpdir(), 'npm-places-'));
  try { return await exercise(root, dir); } finally { await rm(dir, { force: true, recursive: true }); }
}
assert.deepEqual(await sample(installed), await sample(oracle));
console.log('Place identity, settings, preview, SDK styles and bounded machine streams match');
