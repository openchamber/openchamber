import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs, { createReadStream, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
const [stable, canary, legacy] = process.argv.slice(2);
const tags = { latest: stable, canary };
const packages = new Map();
const archives = new Map();
const platform = `@openchamber/web-linux-${process.arch}`;
for (const name of ['@openchamber/web', platform]) {
  const versions = {};
  for (const version of [stable, canary]) {
    const file = `${name.slice(1).replace('/', '-')}-${version}.tgz`;
    const manifest = JSON.parse(execFileSync('tar', ['xOzf', file, 'package/package.json']));
    assert.equal(manifest.private, true);
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version);
    const hash = createHash('sha512');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    manifest.dist = { integrity: `sha512-${hash.digest('base64')}`, tarball: `https://registry.npmjs.org/${file}` };
    versions[version] = manifest;
    archives.set(`/${file}`, file);
  }
  packages.set(`/${name}`, JSON.stringify({ name, 'dist-tags': tags, versions }));
}

let interrupt = false;
let interrupted = 0;
const registry = createServer({ key: readFileSync('key'), cert: readFileSync('cert') }, (req, res) => {
  const metadata = packages.get(decodeURIComponent(req.url));
  if (metadata) {
    res.setHeader('content-type', 'application/json');
    return res.end(metadata);
  }
  const file = archives.get(req.url);
  if (!file) return res.writeHead(404).end();
  res.setHeader('content-length', statSync(file).size);
  if (interrupt && file.endsWith(`-${canary}.tgz`) && file.includes('linux-')) {
    interrupted++;
    return res.write(Buffer.alloc(1024), () => res.destroy());
  }
  createReadStream(file).pipe(res);
});
await new Promise(resolve => registry.listen(443, '127.0.0.1', resolve));

const home = mkdtempSync(`${process.cwd()}/Мій профіль `);
const root = mkdtempSync(`${home}/Мій проєкт `);
const other = mkdtempSync(`${home}/Другий проєкт `);
const cwd = mkdtempSync(`${home}/Поза проєктами `);
const savedProjects = [{ id: 'existing', path: root, label: 'Existing project' }, { id: 'another', path: other }];
const expectedProjects = savedProjects.map(project => ({
  id: `path_${Buffer.from(project.path).toString('base64url')}`,
  path: project.path, label: project.label || path.basename(project.path),
}));
const profile = `${home}/profile`;
const settings = `${profile}/settings.json`;
const prefix = `${home}/prefix`;
const password = randomBytes(32).toString('hex');
mkdirSync(profile, { mode: 0o700 });
const env = { ...process.env, HOME: home, OPENCHAMBER_DATA_DIR: profile, OPENCHAMBER_UI_PASSWORD: password };
const run = promisify(execFile);
const cli = async (...args) => JSON.parse((await run(`${prefix}/bin/openchamber`, [...args, '--json'],
  { env, cwd, timeout: 45000 })).stdout);
const install = version => run('/usr/bin/npm', ['install', '-g', '--prefix', prefix, '--no-audit', '--no-fund',
  '--allow-scripts=@openchamber/web', ...(version === 'legacy' ? ['--offline', legacy] : [`@openchamber/web@${version}`])],
{ env, cwd: root, timeout: 120000 });
async function installLegacy() {
  await install('legacy');
  const version = JSON.parse(readFileSync(`${legacy}/package.json`)).version;
  assert.equal((await run(`${prefix}/bin/openchamber`, ['--version'], { env, cwd: root })).stdout.trim(), version);
  assert.equal((await cli('status')).state, 'stopped');
  console.log('Global JS CLI:', version);
  return import(`${legacy}/build/server/lib/settings/settings-files.js`);
}
let origin;
let owner;
async function request(path, post, cookie) {
  return fetch(origin + path, {
    headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...(cookie && { cookie }) },
    method: post ? 'POST' : 'GET', body: post && JSON.stringify(post), signal: AbortSignal.timeout(15000),
  });
}
const check = '/api/openchamber/update-check?appType=web';
async function login() {
  assert.equal((await request(check)).status, 401);
  const response = await request('/auth/session', { password });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}
async function checkDestinations(chats) {
  const { projects } = await cli('projects');
  assert.deepEqual(projects, [...expectedProjects, { id: 'openchamber:chats', path: chats, label: 'Chats' }]);
  const cookie = await login();
  const locations = await request('/api/fs/home', undefined, cookie);
  assert.equal(locations.status, 200);
  const { chatsRoot, canonicalChatsRoot } = await locations.json();
  assert.equal(chatsRoot, chats);
  assert.equal(canonicalChatsRoot, chats);
  const leaf = `${chatsRoot}/2026-12-30/session-lifecycle`;
  const created = await request('/api/fs/mkdir', { path: leaf }, cookie);
  assert.equal(created.status, 200);
  assert.equal((await created.json()).path, leaf);
  assert.ok(statSync(leaf).isDirectory());
  writeFileSync(`${leaf}/marker`, chats);
  const opened = await request(`/api/fs/read?path=marker&directory=${encodeURIComponent(leaf)}`, undefined, cookie);
  assert.equal(opened.status, 200);
  assert.equal(await opened.text(), chats);
  return cookie;
}
async function change(from, to, failure) {
  const fail = Boolean(failure);
  const saved = JSON.parse(readFileSync(settings));
  assert.equal(saved.migrationSeed, 'preserve');
  saved.serverUpdateChannel = to === stable ? 'stable' : 'canary';
  writeFileSync(settings, JSON.stringify(saved));
  const cookie = await login();
  const profileResponse = await request('/api/config/settings?surface=web', undefined, cookie);
  assert.equal(profileResponse.status, 200);
  const migrated = await profileResponse.json();
  assert.deepEqual(migrated.projects.map(project => project.path), [root, other]);
  if (legacy) assert.equal(migrated.attachmentSaveMode, 'all');
  const info = await (await request(check, undefined, cookie)).json();
  assert.equal(info.currentVersion, from);
  assert.equal(info.version, to, JSON.stringify(info));
  interrupt = failure === 'download';
  if (failure === 'launch') writeFileSync('reject-version', `${to}\n`);
  const started = await (await request('/api/openchamber/update-install', {}, cookie)).json();
  assert.equal(started.autoRestart, true, JSON.stringify(started));
  const deadline = Date.now() + 330000;
  while (Date.now() < deadline) {
    await delay(500);
    const response = await request(`${check}&updateStatus=true`, undefined, cookie).catch(error => {
      if (!fs.existsSync(`/proc/${owner}`)) throw new Error(`npm owner exited during ${from} to ${to}`, { cause: error });
      return null;
    });
    if (!response) continue;
    if (response.status === 401) break;
    const body = await response.json();
    if (response.status === 503 && body.code === 'UPDATE_INSTALL_FAILED') {
      assert.ok(fail);
      assert.equal(body.currentVersion, from);
      break;
    }
    if (!fail && body.currentVersion === to) break;
  }
  assert.ok(Date.now() < deadline, 'update did not settle');
  const expected = fail ? from : to;
  assert.equal((await cli('--version')).version, expected);
  assert.equal((await cli('logs', '--no-follow')).entries.length, 1);
  if (interrupt) assert.ok(interrupted > 0);
  if (failure === 'launch') {
    assert.equal(readFileSync('rejected', 'utf8').trim(), to);
    fs.unlinkSync('reject-version');
  }
  const renewed = await login();
  const actual = await request(`${check}&updateStatus=true`, undefined, renewed);
  assert.equal(actual.status, fail ? 503 : 200);
  const result = await actual.json();
  assert.equal(result.currentVersion, expected);
  if (fail) assert.equal(result.code, 'UPDATE_INSTALL_FAILED');
  const active = await request('/api/config/settings?surface=web', undefined, renewed);
  assert.equal(active.status, 200);
  assert.deepEqual((await active.json()).projects.map(project => project.path), [root, other]);
  assert.equal(JSON.parse(readFileSync(settings)).migrationSeed, 'preserve');
  console.log(from, fail ? `${failure} failed, serving` : 'updated to', expected);
}
try {
  const seed = { migrationSeed: 'preserve', serverUpdateChannel: 'canary', attachmentSaveMode: 'all',
    projects: savedProjects };
  if (legacy) {
    const main = await installLegacy();
    writeFileSync(settings, JSON.stringify(main.instancePartOf(seed)));
    writeFileSync(`${profile}/preferences.json`, main.serializePreferencesDocument(main.seedPreferencesFrom(seed, Date.now())));
  } else writeFileSync(settings, JSON.stringify(seed));
  await install(stable);
  const { port, pid } = await cli('start');
  owner = pid;
  origin = `http://127.0.0.1:${port}`;
  try {
    assert.equal(env.OPENCHAMBER_LOCAL_TOKEN, undefined);
    const cookie = await checkDestinations(`${profile}/chats`);
    const list = { action: 'projects.list' };
    const control = '/api/openchamber/control';
    for (const [route, body, session, status] of [
      [control, list, undefined, 401],
      [control, { ...list, contextDirectory: other }, cookie, 403],
      ['/api/openchamber/agent-tool', list, cookie, 401],
      ['/api/openchamber/node/agent-action', list, cookie, 403],
    ]) {
      const response = await request(route, body, session);
      assert.equal(response.status, status, route);
      const denial = await response.text();
      assert.ok(!denial.includes(root) && !denial.includes(other) && !denial.includes(`${profile}/chats`));
    }
    assert.equal((await cli('stop')).stoppedCount, 1);
    const relocated = `${home}/Мої розмови`;
    env.OPENCHAMBER_CHATS_DIR = `  ${relocated}  `;
    const next = await cli('start');
    owner = next.pid;
    origin = `http://127.0.0.1:${next.port}`;
    await checkDestinations(relocated);
    console.log('Projects CLI: both saved projects, default and relocated Chats opened with UI password only');
    await change(stable, canary, 'download');
    await change(stable, canary);
    await change(canary, stable, 'launch');
    await change(canary, stable);
    await change(stable, canary);
  } catch (error) {
    console.error('Installed version:', (await cli('--version')).version,
      'failed marker:', fs.existsSync(`${profile}/update-install.failed`));
    await cli('stop').catch(() => {});
    throw error;
  }
  assert.equal((await cli('stop')).stoppedCount, 1);
  await install(stable);
  assert.equal((await cli('--version')).version, stable);
  assert.equal(JSON.parse(readFileSync(settings)).migrationSeed, 'preserve');
  console.log('Manual rollback:', stable);
  if (legacy) {
    const main = await installLegacy();
    const restored = main.readMergedSettingsSync({ fs, path, settingsFilePath: settings });
    assert.equal(restored.attachmentSaveMode, seed.attachmentSaveMode);
    assert.deepEqual(restored.projects, seed.projects);
    console.log('JS rollback: saved preferences and projects readable');
  }
} finally {
  registry.close();
}
