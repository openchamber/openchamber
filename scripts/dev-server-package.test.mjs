import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findServerPackage, pickVersion } from './lib/dev-server-package.mjs';

const mac = { platform: 'darwin', arch: 'arm64' };

function stand(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'oc-dev-server-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const server = (folder) => {
    for (const file of ['bin/openchamber', 'dist/index.html']) {
      mkdirSync(path.dirname(path.join(root, folder, file)), { recursive: true });
      writeFileSync(path.join(root, folder, file), 'x');
    }
    return path.join(root, folder);
  };
  const checkout = path.join(root, 'checkout');
  mkdirSync(checkout);
  writeFileSync(path.join(checkout, 'package.json'), '{"version":"3.0.0"}');
  return { root, server, options: { ...mac, checkout, home: root, env: {}, log: () => {}, apps: [] } };
}

const nothing = async () => new Response('', { status: 404 });

test('the version of the checkout wins, otherwise the newest published one', () => {
  const versions = { '2.9.0': { version: '2.9.0' }, '3.0.0': { version: '3.0.0' }, '2.10.0': { version: '2.10.0' } };
  const time = { '2.9.0': '2027-01-01', '2.10.0': '2027-01-03', '3.0.0': '2027-01-02' };
  assert.equal(pickVersion({ versions, time }, '3.0.0').version, '3.0.0');
  assert.equal(pickVersion({ versions, time }, '3.1.0').version, '2.10.0');
  assert.equal(pickVersion({}, '3.1.0'), undefined);
});

test('downloads the published server once and refuses a changed archive', async (t) => {
  const { root, server, options } = stand(t);
  server('npm/package');
  execFileSync('tar', ['-czf', path.join(root, 'server.tgz'), '-C', path.join(root, 'npm'), 'package']);
  const bytes = readFileSync(path.join(root, 'server.tgz'));
  const manifest = (integrity) => ({ versions: { '3.0.0': { version: '3.0.0', dist: { tarball: 'https://npm.invalid/server.tgz', integrity } } }, time: {} });
  const answer = (integrity) => async (url) => (String(url).endsWith('.tgz') ? new Response(bytes) : Response.json(manifest(integrity)));
  await assert.rejects(findServerPackage({ ...options, fetch: answer('sha512-other') }), /does not match its checksum/);
  const good = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  const found = await findServerPackage({ ...options, fetch: answer(good) });
  assert.equal(readFileSync(path.join(found, 'bin/openchamber'), 'utf8'), 'x');
  assert.equal(await findServerPackage({ ...options, fetch: () => assert.fail('asked npm again') }), found);
});

test('falls back to the installed app, then says what to do', async (t) => {
  const { server, options } = stand(t);
  await assert.rejects(findServerPackage({ ...options, fetch: nothing }), /web-darwin-arm64 is not published on npm yet[\s\S]*OPENCHAMBER_HMR_BLOOD/);
  const resources = path.join(options.home, 'Old.app/Resources');
  mkdirSync(resources, { recursive: true });
  await assert.rejects(findServerPackage({ ...options, fetch: nothing, apps: [path.join(resources, 'openchamber-native')] }), /too old to have one[\s\S]*update the OpenChamber app to a newer build/);
  const app = server('app');
  assert.ok((await findServerPackage({ ...options, fetch: nothing, apps: [app] })).endsWith('/app'));
});

test('a named folder is used as it is, and a wrong one is refused', async (t) => {
  const { root, server, options } = stand(t);
  const given = server('given');
  assert.ok((await findServerPackage({ ...options, env: { OPENCHAMBER_HMR_BLOOD: given } })).endsWith('/given'));
  await assert.rejects(findServerPackage({ ...options, env: { OPENCHAMBER_HMR_BLOOD: root } }), /there is no OpenChamber server/);
});
