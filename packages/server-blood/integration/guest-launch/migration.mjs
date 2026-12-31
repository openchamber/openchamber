import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const profile = `/tmp/opencode/oc-profile-${randomUUID()}`;
const project = '/tmp/opencode/project';
const state = '/tmp/opencode/state';
for (const path of [project, state, `${profile}/home/.config/opencode`, `${profile}/guest-data/quiet-panel`, `${profile}/guest-storage`]) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
}
const token = randomUUID();
const serverId = randomUUID();
const id = 'quiet-panel';
const path = `${project}/${id}`;
const zip = `${profile}/extensions/archive-panel`;
const git = `${profile}/extensions/git-panel`;
const checkout = `${profile}/extensions/checkout-panel`;
const mismatch = `${project}/wrong-owner`;
const old = `${project}/unclaimed`;
const duplicates = [`${project}/copy1`, `${project}/copy2`];
const url = 'https://extensions.test/org/panel.git';
const storage = randomUUID();
const note = `${profile}/guest-data/${id}/note`;
writeFileSync(note, 'service data');
writeFileSync(`${profile}/guest-storage/${id}.json`, '{"note":"web"}');
for (const [dir, name] of [[path, id], [zip, 'archive-panel'], [git, 'git-panel'], [mismatch, 'unexpected'],
  [old, 'early-panel'], [checkout, 'checkout-panel'], ...duplicates.map(dir => [dir, 'ambiguous'])]) {
  cpSync('../../../server-blood-checks/contracts/quiet-panel/first', dir, { recursive: true });
  const file = `${dir}/package.json`;
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll(id, name));
}
mkdirSync(`${checkout}/.git/refs/heads`, { recursive: true });
writeFileSync(`${checkout}/.git/HEAD`, 'ref: refs/heads/main\n');
writeFileSync(`${checkout}/.git/refs/heads/main`, `${'b'.repeat(40)}\n`);
// Sparse fields written by web's writeExtensionStoreUnlocked. No web
// grant, folder or notification setting authorizes the new snapshot.
const legacy = {
  paths: [`${project}/missing`, mismatch, path, zip, git, old, ...duplicates, checkout],
  installedIds: { [path]: id, [zip]: 'archive-panel', [git]: 'git-panel', [mismatch]: 'other', [`${project}/missing`]: 'missing' },
  storageIds: { [id]: storage, 'archive-panel': randomUUID(), 'git-panel': randomUUID(), other: randomUUID(), 'openchamber-builtin-shelf': randomUUID() },
  disabledGuests: { 'archive-panel': true },
  sources: { [zip]: 'zip', [git]: 'git', [checkout]: 'git' },
  gitOrigins: { [git]: { url, ref: 'main' }, [checkout]: { url: 'https://extensions.test/org/checkout.git' } },
  portableSources: { [git]: { id: 'git-panel', source: { type: 'git', url, ref: 'main', commit: 'a'.repeat(40) } } },
  capabilityGrants: { [id]: ['service'] },
  capabilityScopes: { [id]: { service: { exec: [], sockets: [] } } },
  guestFolders: { [id]: [state] },
};
const store = `${profile}/extensions.json`;
const text = `${JSON.stringify(legacy, null, 2)}\n`;
writeFileSync(store, text, { mode: 0o600 });
const releases = () => readdirSync(profile).filter(x => x.startsWith('guest-release-')).sort();
async function run(check, enterprise = false) {
  const child = spawn(process.argv[2], [], { env: {
    HOME: `${profile}/home`, PATH: '/nonexistent', XDG_STATE_HOME: state,
    OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_SERVER_ID: serverId, OPENCHAMBER_LOCAL_OPENCODE_HOME: `${profile}/home`,
    OPENCHAMBER_ENTERPRISE_MODE: enterprise ? '1' : undefined,
  } });
  const exit = once(child, 'exit');
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base, value);
    await check(async (suffix = '', method = 'GET', body, status = 200) => {
      const response = await fetch(`${base}/api/guests${suffix}`, {
        method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      });
      const raw = await response.text();
      assert.equal(response.status, status, `${method} ${suffix}: ${response.status} ${raw}`);
      return raw && JSON.parse(raw);
    });
  } finally {
    child.kill('SIGTERM');
    await exit;
  }
}
await run(async () => {}, true);
assert.deepEqual(releases(), []);
assert.equal(existsSync(`${profile}/mixed-native.json`), false);
const readNote = (api, status) => api(`/${id}/storage`, 'POST', { op: 'get', key: 'note' }, status);
const service = (api, status) => api(`/${id}/service/request`, 'POST', { method: 'GET', path: '/version' }, status);
await run(async api => {
  const { guests } = await api();
  const rows = guests.filter(g => !g.id.startsWith('openchamber-builtin-'));
  assert.deepEqual(rows.map(g => [g.id, g.source, g.enabled]), [
    [id, 'path', true], ['archive-panel', 'zip', false], ['git-panel', 'git', true], ['early-panel', 'path', true],
    ['checkout-panel', 'git', true],
  ]);
  assert.equal(rows[0].path, path);
  assert.deepEqual(rows[2].origin, { url, ref: 'main' });
  assert.deepEqual(rows[0].capabilities.granted, []);
  assert.equal(rows[0].service.granted, false);
  assert.equal(rows[0].storageId, undefined);
  assert.equal(rows[0].folders, undefined);
  await readNote(api, 400);
  await service(api, 400);
  const { guest } = await api(`/${id}/capabilities`, 'PUT', { granted: ['service'] });
  assert.equal(guest.storageId, storage);
  assert.equal((await readNote(api)).value, 'web');
  await api(`/${id}/storage`, 'POST', { op: 'set', key: 'note', value: 'native' });
});
const first = releases();
assert.equal(first.length, 5);
rmSync(path, { recursive: true });
await run(async api => {
  const { guests } = await api();
  assert.deepEqual(releases(), first);
  assert.equal(guests.find(g => g.id === id).storageId, storage);
  assert.equal(guests.find(g => g.id === 'archive-panel').enabled, false);
  assert.equal(JSON.parse((await service(api)).body).version, '1.0.0');
  assert.equal((await readNote(api)).value, 'native');
  assert.equal(readFileSync(note, 'utf8'), 'service data');
  await api(`/${id}/capabilities`, 'PUT', { granted: [] });
  await readNote(api, 400);
});
await run(async api => {
  await readNote(api, 400);
  await service(api, 400);
  await api(`/${id}`, 'DELETE', undefined, 204);
});
await run(async api => {
  assert.equal((await api()).guests.some(g => g.id === id), false);
  assert.equal(existsSync(note), false);
  assert.equal(existsSync(`${profile}/guest-storage/${id}.json`), false);
  assert.equal(readFileSync(store, 'utf8'), text);
});
console.log('Web path, ZIP and Git imports, enterprise isolation, approval, storage, restart, revocation and removal passed');
