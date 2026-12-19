import { afterEach, mock, spyOn, test } from 'bun:test';
import assert from 'node:assert/strict';

import { checkDetachedDesktopUpdate } from './detached-update.mjs';

const STABLE_MIRROR = 'https://downloads.openchamber.dev/desktop/stable/';
const CANARY_MIRROR = 'https://downloads.openchamber.dev/desktop/canary/';
const STABLE_GITHUB = 'https://github.com/openchamber/openchamber/releases/latest/download/';
const CANARY_GITHUB = 'https://github.com/openchamber/openchamber/releases/download/canary/';

afterEach(() => mock.restore());

const serve = (manifests) => {
  const requests = [];
  spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    requests.push({ url, method: init?.method ?? 'GET', body: init?.body });
    const version = manifests[url];
    return version
      ? new Response(`version: ${version}\nfiles: []\nreleaseDate: '2026-12-18T20:17:09.683Z'\n`)
      : new Response('', { status: 404 });
  });
  return requests;
};

const linux = { platform: 'linux', architecture: 'x64' };

test('offers the desktop release without asking npm or reporting usage', async () => {
  const requests = serve({ [`${STABLE_MIRROR}latest-linux.yml`]: '2.10.0' });
  assert.deepEqual(await checkDetachedDesktopUpdate({ ...linux, currentVersion: '2.9.1' }), {
    available: true,
    currentVersion: '2.9.1',
    version: '2.10.0',
    body: null,
    date: '2026-12-18T20:17:09.683Z',
    installBlocked: 'desktop-host',
  });
  assert.equal(requests.some(({ url }) => url.includes('npm') || url.includes('/update/check')), false);
  assert.equal(requests.every(({ method, body }) => method === 'GET' && body === undefined), true);
});

test('follows the saved desktop channel, or the channel of the installed build', async () => {
  serve({
    [`${STABLE_MIRROR}latest-linux.yml`]: '2.10.0',
    [`${CANARY_MIRROR}latest-linux.yml`]: '2.10.1-canary.20261219.64',
  });
  const offered = async (currentVersion, savedChannel) => (await checkDetachedDesktopUpdate({ ...linux, currentVersion, savedChannel })).version;
  assert.equal(await offered('2.10.0', 'canary'), '2.10.1-canary.20261219.64');
  assert.equal(await offered('2.10.0', 'stable'), null);
  assert.equal(await offered('2.10.1-canary.20261218.63'), '2.10.1-canary.20261219.64');
  assert.equal(await offered('2.10.1-canary.20261219.64'), null);
  assert.equal(await offered('2.10.1-canary.20261219.64', 'stable'), '2.10.0');
  assert.equal(await offered('2.11.0', 'stable'), null);
});

test('reads the manifest of the installed platform and architecture', async () => {
  const requests = serve({});
  for (const [platform, architecture, manifest] of [
    ['linux', 'x64', 'latest-linux.yml'],
    ['linux', 'arm64', 'latest-linux-arm64.yml'],
    ['darwin', 'arm64', 'latest-mac.yml'],
    ['win32', 'x64', 'latest.yml'],
    ['win32', 'arm64', 'latest-arm64.yml'],
  ]) {
    requests.length = 0;
    await assert.rejects(checkDetachedDesktopUpdate({ platform, architecture, currentVersion: '2.9.1' }));
    assert.deepEqual(requests.map(({ url }) => url), [`${STABLE_MIRROR}${manifest}`, `${STABLE_GITHUB}${manifest}`]);
  }
});

test('falls back to GitHub, and fails when neither source has a release', async () => {
  serve({ [`${CANARY_GITHUB}latest-linux.yml`]: '2.10.1-canary.20261219.64' });
  const canary = await checkDetachedDesktopUpdate({ ...linux, currentVersion: '2.10.0', savedChannel: 'canary' });
  assert.equal(canary.version, '2.10.1-canary.20261219.64');
  await assert.rejects(
    checkDetachedDesktopUpdate({ ...linux, currentVersion: '2.10.0', savedChannel: 'stable' }),
    /^Error: Unable to check for updates \(HTTP 404\)$/,
  );
});

test('a manifest without a version is a failed check', async () => {
  spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('<html>Sign in</html>'));
  await assert.rejects(checkDetachedDesktopUpdate({ ...linux, currentVersion: '2.10.0' }), /no version/);
});
