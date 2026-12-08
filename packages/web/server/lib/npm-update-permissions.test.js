import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNpmUpdatePermissionError } from './npm-update-permissions.js';

describe.skipIf(process.platform !== 'linux' || process.getuid?.() === 0)('Linux npm update permissions', () => {
  let prefix;
  let binDir;
  let scopeDir;

  beforeEach(() => {
    prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-npm-update-'));
    binDir = path.join(prefix, 'bin');
    scopeDir = path.join(prefix, 'lib', 'node_modules', '@openchamber');
    for (const name of Object.keys(process.env)) {
      if (name.toLowerCase().startsWith('npm_config_')) vi.stubEnv(name, undefined);
    }
    vi.stubEnv('npm_config_prefix', prefix);
    vi.stubEnv('npm_config_userconfig', path.join(prefix, 'user.npmrc'));
    vi.stubEnv('npm_config_globalconfig', path.join(prefix, 'global.npmrc'));
    vi.stubEnv('npm_config_bin_links', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const directory of [binDir, scopeDir]) {
      if (fs.existsSync(directory)) fs.chmodSync(directory, 0o755);
    }
    fs.rmSync(prefix, { recursive: true, force: true });
  });

  it('names the bin folder when npm must replace an existing link', () => {
    fs.mkdirSync(binDir);
    fs.mkdirSync(scopeDir, { recursive: true });
    const entry = path.join(scopeDir, 'cli.js');
    fs.writeFileSync(entry, '');
    fs.symlinkSync(entry, path.join(binDir, 'openchamber'));
    fs.chmodSync(binDir, 0o555);

    expect(getNpmUpdatePermissionError('npm')).toEqual({
      directory: binDir,
      message: `Can't write to ${binDir}.\nRun the update as root: sudo openchamber update`,
    });
  });

  it('names the package parent when bin linking is off and there is no old link', () => {
    fs.mkdirSync(binDir);
    fs.mkdirSync(scopeDir, { recursive: true });
    fs.chmodSync(binDir, 0o555);
    fs.chmodSync(scopeDir, 0o555);

    expect(getNpmUpdatePermissionError('npm')?.directory).toBe(scopeDir);
  });

  it('does not refuse when the install folders do not exist yet', () => {
    expect(getNpmUpdatePermissionError('npm')).toBeNull();
  });
});
