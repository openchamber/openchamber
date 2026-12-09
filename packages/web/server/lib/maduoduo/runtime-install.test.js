import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import {
  installBundledMaduoduoRuntime,
  resolveMaduoduoRuntimePaths,
} from './runtime-install.js';

const roots = [];
const quietLogger = { warn: () => {} };

const versions = new Map([
  ['bundled-cli', '2.4.3'],
  ['legacy-cli', '1.17.20'],
]);

const getBinaryVersion = (binaryPath) => {
  try {
    return versions.get(fs.readFileSync(binaryPath, 'utf8').trim()) ?? null;
  } catch {
    return null;
  }
};

const makeWorkspace = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-runtime-install-'));
  roots.push(root);
  const home = path.join(root, 'home');
  const dataHome = path.join(root, 'data');
  const resourcesPath = path.join(root, 'resources');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(resourcesPath, 'opencode-cli'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'opencode'), 'bundled-cli', 'utf8');
  fs.mkdirSync(path.join(resourcesPath, 'maduoduo-runtime', 'skills', 'sample-skill'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'maduoduo-runtime', 'skills', 'sample-skill', 'SKILL.md'), '# sample\n', 'utf8');
  return { root, home, dataHome, resourcesPath, env: { XDG_DATA_HOME: dataHome } };
};

const writeDatabase = (dataHome) => {
  const dataDir = path.join(dataHome, 'opencode');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'opencode.db'), 'db', 'utf8');
  fs.writeFileSync(path.join(dataDir, 'opencode.db-wal'), 'wal', 'utf8');
  fs.writeFileSync(path.join(dataDir, 'opencode.db-shm'), 'shm', 'utf8');
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('Maduoduo runtime install', () => {
  test('resolves canonical install and state paths', () => {
    const paths = resolveMaduoduoRuntimePaths({ platform: 'darwin', home: '/tmp/home', env: {} });
    expect(paths.installDir).toBe('/tmp/home/.local/bin');
    expect(paths.opencodeBinary).toBe('/tmp/home/.local/bin/opencode');
    expect(paths.maduoduoBinary).toBe('/tmp/home/.local/bin/maduoduo');
    expect(paths.opencodeDataPath).toBe('/tmp/home/.local/share/opencode/opencode.db');
    expect(paths.runtimeState).toBe('/tmp/home/.config/openchamber/maduoduo-runtime-state.json');

    const overridden = resolveMaduoduoRuntimePaths({
      platform: 'win32',
      home: '/tmp/home',
      env: { LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local', OPENCHAMBER_DATA_DIR: '/tmp/oc-data' },
    });
    expect(overridden.opencodeBinary).toBe(path.join('C:\\Users\\test\\AppData\\Local', 'Programs', 'opencode', 'opencode.exe'));
    expect(overridden.runtimeState).toBe(path.join('/tmp/oc-data', 'maduoduo-runtime-state.json'));
  });

  test('installs a fresh runtime without a database backup', () => {
    const { home, resourcesPath, env } = makeWorkspace();

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, getBinaryVersion, logger: quietLogger });

    expect(result).toMatchObject({ alreadyCurrent: false, bundledVersion: '2.4.3', previousVersion: null, databaseBackupDir: null });
    expect(fs.readFileSync(result.opencodeBinary, 'utf8')).toBe('bundled-cli');
    expect(fs.statSync(result.opencodeBinary).mode & 0o111).not.toBe(0);
    expect(fs.readFileSync(path.join(home, '.local', 'bin', 'maduoduo'), 'utf8'))
      .toBe('#!/usr/bin/env bash\nexec "$(dirname "$0")/opencode" "$@"\n');
    const state = JSON.parse(fs.readFileSync(path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json'), 'utf8'));
    expect(state.opencodeRuntimeVersion).toBe('2.4.3');
    expect(result.skills).toMatchObject({ status: 'installed', installed: ['sample-skill'], complete: true });
    expect(state.installedSkillsSignature).toBe(result.skills.signature);
    expect(fs.existsSync(path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md'))).toBe(true);
  });

  test('backs up the database before replacing an older runtime', () => {
    const { home, dataHome, resourcesPath, env } = makeWorkspace();
    writeDatabase(dataHome);
    const installTarget = path.join(home, '.local', 'bin', 'opencode');
    fs.mkdirSync(path.dirname(installTarget), { recursive: true });
    fs.writeFileSync(installTarget, 'legacy-cli', 'utf8');
    const statePath = path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ legacyMarker: 'keep-me' }), 'utf8');

    const result = installBundledMaduoduoRuntime({
      resourcesPath,
      platform: 'darwin',
      home,
      env,
      getBinaryVersion,
      now: () => Date.UTC(2026, 11, 9, 12, 0, 0),
      logger: quietLogger,
    });

    expect(result).toMatchObject({ alreadyCurrent: false, previousVersion: '1.17.20', bundledVersion: '2.4.3' });
    expect(result.databaseBackupDir).toBe(path.join(dataHome, 'opencode', 'backups', 'maduoduo-before-2.4.3-2026-12-09T12-00-00-000Z'));
    expect(fs.readdirSync(result.databaseBackupDir).sort()).toEqual(['opencode.db', 'opencode.db-shm', 'opencode.db-wal']);
    expect(fs.readFileSync(installTarget, 'utf8')).toBe('bundled-cli');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(state).toMatchObject({ legacyMarker: 'keep-me', opencodeRuntimeVersion: '2.4.3' });
    expect(state.installedSkillsSignature).toBe(result.skills.signature);
  });

  test('keeps the previous skills signature when a bundled skill conflicts', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const targetSkill = path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md');
    fs.mkdirSync(path.dirname(targetSkill), { recursive: true });
    fs.writeFileSync(targetSkill, '# user-modified\n', 'utf8');
    const statePath = path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ installedSkillsSignature: 'previous-signature' }), 'utf8');

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, getBinaryVersion, logger: quietLogger });

    expect(result.skills).toMatchObject({ status: 'partial', installed: [], conflicts: ['sample-skill'], complete: false });
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(state).toMatchObject({ installedSkillsSignature: 'previous-signature', opencodeRuntimeVersion: '2.4.3' });
    expect(fs.readFileSync(targetSkill, 'utf8')).toBe('# user-modified\n');
  });

  test('skips the copy and backup when the target already matches', () => {
    const { home, dataHome, resourcesPath, env } = makeWorkspace();
    writeDatabase(dataHome);
    const installTarget = path.join(home, '.local', 'bin', 'opencode');
    fs.mkdirSync(path.dirname(installTarget), { recursive: true });
    fs.writeFileSync(installTarget, 'bundled-cli', 'utf8');
    const oldTime = new Date(2020, 0, 1);
    fs.utimesSync(installTarget, oldTime, oldTime);

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, getBinaryVersion, logger: quietLogger });

    expect(result).toMatchObject({ alreadyCurrent: true, previousVersion: '2.4.3', databaseBackupDir: null });
    expect(fs.statSync(installTarget).mtime.getFullYear()).toBe(2020);
    expect(fs.existsSync(path.join(dataHome, 'opencode', 'backups'))).toBe(false);
  });

  test('aborts before copying when a legacy service cannot be stopped', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const launchDir = path.join(home, 'Library', 'LaunchAgents');
    fs.mkdirSync(launchDir, { recursive: true });
    fs.writeFileSync(path.join(launchDir, 'com.maduoduo.opencode-server.plist'), '<plist/>', 'utf8');
    const runCommand = (command, args) => ({ status: args[0] === 'print' ? 0 : 1 });

    expect(() => installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, getBinaryVersion, runCommand, logger: quietLogger }))
      .toThrow('Legacy Maduoduo LaunchAgent is still loaded: com.maduoduo.opencode-server');
    expect(fs.existsSync(path.join(home, '.local', 'bin', 'opencode'))).toBe(false);
  });

  test('skips Windows service cleanup once the marker is recorded', () => {
    const { home, resourcesPath } = makeWorkspace();
    fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'opencode.exe'), 'bundled-cli', 'utf8');
    const statePath = path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ windowsServiceMigrationVersion: 1 }), 'utf8');
    const runCommand = () => {
      throw new Error('schtasks must not run after the Windows migration marker is written');
    };

    const result = installBundledMaduoduoRuntime({
      resourcesPath,
      platform: 'win32',
      home,
      env: { LOCALAPPDATA: path.join(home, 'AppData', 'Local'), XDG_DATA_HOME: path.join(home, 'data') },
      getBinaryVersion,
      runCommand,
      logger: quietLogger,
    });

    expect(result.legacyServices).toEqual({ platform: 'win32', migrated: false, entries: [] });
    expect(fs.readFileSync(result.opencodeBinary, 'utf8')).toBe('bundled-cli');
    expect(fs.readFileSync(result.paths.maduoduoBinary, 'utf8')).toBe('@echo off\r\n"%~dp0opencode.exe" %*\r\n');
  });
});
