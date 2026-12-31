import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { bundledOpenCodeSourceFingerprint, devOpenCodeEnv, ensureBundledOpenCodeServer, isBundledOpenCodeServerCurrent } from './bundled-opencode-server.mjs';

test('a CLI the caller names wins and nothing is prepared', () => {
  let prepared = 0;
  const env = devOpenCodeEnv({ OPENCODE_BINARY: '/opt/opencode' }, () => { prepared += 1; return {}; });
  assert.deepEqual(env, { OPENCODE_BINARY: '/opt/opencode' });
  assert.equal(prepared, 0);
});

test('without one, the bundled server is prepared and used', () => {
  const env = devOpenCodeEnv({}, () => ({ OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: '/checkout/opencode-server' }));
  assert.deepEqual(env, { OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: '/checkout/opencode-server' });
});

test('a failed preparation stops at once and says what to run', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-bundled-opencode-'));
  try {
    const electron = path.join(root, 'packages', 'electron');
    fs.mkdirSync(path.join(electron, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(electron, 'package.json'), JSON.stringify({ devDependencies: { '@opencode/server': '2.3.0' } }));
    fs.writeFileSync(path.join(electron, 'scripts', 'prepare-opencode-server.mjs'), 'console.error("getaddrinfo ENOTFOUND registry.npmjs.org"); process.exit(1)\n');
    assert.throws(
      () => ensureBundledOpenCodeServer(root),
      /Could not prepare the bundled OpenCode server 2\.3\.0 \(.*ENOTFOUND registry\.npmjs\.org.*\).*prepare:opencode-server.*OPENCODE_BINARY/s,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a same-version bundle is stale when its OpenChamber build recipe changed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-bundle-revision-'));
  try {
    const electron = path.join(root, 'packages', 'electron');
    const artifact = path.join(electron, 'resources', 'opencode-server');
    fs.mkdirSync(path.join(artifact, 'assets'), { recursive: true });
    const inputs = [
      'scripts/prepare-opencode-server.mjs', 'scripts/bundle-opencode-server.mjs',
      'scripts/opencode-session-plugins.mjs', '../host-shared/lib/session-lead/lead-policy.ts',
      '../host-shared/lib/opencode/model-request-hooks.ts',
      'scripts/pacote-git-fallback-plugin.mjs', 'scripts/retry-kind-plugin.mjs', 'scripts/wildcard-match-plugin.mjs',
      '../host-shared/lib/network-defaults.ts', '../host-shared/lib/system-ca.ts', '../host-shared/lib/inotify.ts',
      '../host-shared/lib/guests/plugin-secret-vault.ts', '../host-shared/lib/opencode/atomic-write.ts',
      'opencode-server/serve.mjs',
    ];
    for (const name of inputs) {
      const file = path.join(electron, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '// original recipe');
    }
    fs.writeFileSync(path.join(electron, 'package.json'), JSON.stringify({ devDependencies: { '@opencode/server': '2.5.1' } }));
    fs.writeFileSync(path.join(artifact, 'serve.mjs'), '');
    const manifestPath = path.join(artifact, 'assets', 'manifest.json');
    const manifest = { version: '2.5.1', platform: process.platform, arch: process.arch };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(isBundledOpenCodeServerCurrent(root), false);
    fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, sourceFingerprint: bundledOpenCodeSourceFingerprint(root) }));
    assert.equal(ensureBundledOpenCodeServer(root), artifact);
    for (const name of inputs) {
      const file = path.join(electron, name);
      fs.writeFileSync(file, '// patched recipe');
      assert.equal(isBundledOpenCodeServerCurrent(root), false, name);
      fs.writeFileSync(file, '// original recipe');
    }
    assert.equal(isBundledOpenCodeServerCurrent(root), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
