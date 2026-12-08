import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_MADUODUO_BUILD_PROFILE_ID,
  isMaduoduoBuildProfileId,
  readMaduoduoBuildProfileId,
  resolveMaduoduoBuildProfileId,
} from './maduoduo-build-profile.mjs';

test('build profile defaults to internal', () => {
  assert.equal(DEFAULT_MADUODUO_BUILD_PROFILE_ID, 'internal');
  assert.equal(resolveMaduoduoBuildProfileId(undefined), 'internal');
  assert.equal(resolveMaduoduoBuildProfileId('unknown'), 'internal');
});

test('build profile accepts the three published ids', () => {
  for (const id of ['internal', 'customer', 'channel']) {
    assert.equal(isMaduoduoBuildProfileId(id), true);
    assert.equal(resolveMaduoduoBuildProfileId(id), id);
  }
});

test('environment profile wins over the bundled file', () => {
  const readFile = () => JSON.stringify({ id: 'customer' });
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: { MADUODUO_BUILD_PROFILE: 'channel' },
    readFile,
  }), 'channel');
});

test('bundled profile is used when the environment has no valid value', () => {
  const readFile = () => JSON.stringify({ id: 'customer' });
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: {},
    readFile,
  }), 'customer');
});

test('development ignores a stale bundled profile', () => {
  const readFile = () => JSON.stringify({ id: 'customer' });
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    isPackaged: false,
    env: {},
    readFile,
  }), 'internal');
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    isPackaged: false,
    env: { MADUODUO_BUILD_PROFILE: 'channel' },
    readFile,
  }), 'channel');
});

test('missing or malformed bundled profile falls back to internal', () => {
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: {},
    readFile: () => { throw new Error('ENOENT'); },
  }), 'internal');
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: {},
    readFile: () => '{not json',
  }), 'internal');
});
