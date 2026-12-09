import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import { stopLegacyMaduoduoServices } from './legacy-services.js';

const roots = [];
const quietLogger = { warn: () => {} };

const makeHome = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-legacy-services-'));
  roots.push(root);
  return root;
};

const makeLaunchAgent = (home, label) => {
  const launchDir = path.join(home, 'Library', 'LaunchAgents');
  fs.mkdirSync(launchDir, { recursive: true });
  const plistPath = path.join(launchDir, `${label}.plist`);
  fs.writeFileSync(plistPath, '<plist/>', 'utf8');
  return plistPath;
};

const makeRunner = (statuses) => {
  const calls = [];
  const runCommand = (command, args, options) => {
    calls.push({ command, args, options });
    const key = args.join(' ');
    for (const [pattern, status] of statuses) {
      if (pattern instanceof RegExp ? pattern.test(key) : pattern === key) return { status };
    }
    return { status: 1 };
  };
  return { calls, runCommand };
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('legacy Maduoduo service migration', () => {
  test('boots out and renames both macOS LaunchAgents', () => {
    const home = makeHome();
    const serverPlist = makeLaunchAgent(home, 'com.maduoduo.opencode-server');
    const controllerPlist = makeLaunchAgent(home, 'com.maduoduo.dd-controller');
    const { calls, runCommand } = makeRunner([[/^print /, 1]]);

    const result = stopLegacyMaduoduoServices({ platform: 'darwin', home, uid: 501, runCommand, logger: quietLogger });

    expect(result.migrated).toBe(true);
    expect(result.entries).toEqual([
      { id: 'com.maduoduo.opencode-server', migrated: true, migratedPath: `${serverPlist}.migrated-to-2.0` },
      { id: 'com.maduoduo.dd-controller', migrated: true, migratedPath: `${controllerPlist}.migrated-to-2.0` },
    ]);
    expect(calls.filter((call) => call.args[0] === 'bootout')).toHaveLength(2);
    expect(calls.map((call) => call.args.join(' '))).toContain('print gui/501/com.maduoduo.opencode-server');
    expect(fs.existsSync(serverPlist)).toBe(false);
    expect(fs.existsSync(`${serverPlist}.migrated-to-2.0`)).toBe(true);
    expect(fs.existsSync(controllerPlist)).toBe(false);
    expect(fs.existsSync(`${controllerPlist}.migrated-to-2.0`)).toBe(true);
  });

  test('fails when a legacy LaunchAgent is still loaded', () => {
    const home = makeHome();
    const plistPath = makeLaunchAgent(home, 'com.maduoduo.opencode-server');
    const { runCommand } = makeRunner([[/^print .*com.maduoduo.opencode-server$/, 0], [/^print /, 1]]);

    expect(() => stopLegacyMaduoduoServices({ platform: 'darwin', home, uid: 501, runCommand, logger: quietLogger }))
      .toThrow('Legacy Maduoduo LaunchAgent is still loaded: com.maduoduo.opencode-server');
    expect(fs.existsSync(plistPath)).toBe(true);
  });

  test('is a no-op on macOS without legacy plists', () => {
    const home = makeHome();
    const { calls, runCommand } = makeRunner([]);

    const result = stopLegacyMaduoduoServices({ platform: 'darwin', home, uid: 501, runCommand, logger: quietLogger });

    expect(result.migrated).toBe(false);
    expect(result.entries).toEqual([
      { id: 'com.maduoduo.opencode-server', migrated: false, reason: 'not-installed' },
      { id: 'com.maduoduo.dd-controller', migrated: false, reason: 'not-installed' },
    ]);
    expect(calls).toHaveLength(0);
  });

  test('ends and deletes existing Windows scheduled tasks only', () => {
    const { calls, runCommand } = makeRunner([
      ['/Query /TN MaduoduoOpenCodeServer', 0],
      ['/End /TN MaduoduoOpenCodeServer', 0],
      ['/Delete /TN MaduoduoOpenCodeServer /F', 0],
    ]);

    const result = stopLegacyMaduoduoServices({ platform: 'win32', runCommand, logger: quietLogger });

    expect(result.migrated).toBe(true);
    expect(result.entries).toEqual([
      { id: 'MaduoduoOpenCodeServer', migrated: true },
      { id: 'MaduoduoDDController', migrated: false, reason: 'not-installed' },
    ]);
    expect(calls.map((call) => call.args.join(' '))).toEqual([
      '/Query /TN MaduoduoOpenCodeServer',
      '/End /TN MaduoduoOpenCodeServer',
      '/Delete /TN MaduoduoOpenCodeServer /F',
      '/Query /TN MaduoduoDDController',
    ]);
  });

  test('fails when a Windows task cannot be deleted', () => {
    const { runCommand } = makeRunner([
      ['/Query /TN MaduoduoOpenCodeServer', 0],
      ['/End /TN MaduoduoOpenCodeServer', 0],
      ['/Delete /TN MaduoduoOpenCodeServer /F', 5],
    ]);

    expect(() => stopLegacyMaduoduoServices({ platform: 'win32', runCommand, logger: quietLogger }))
      .toThrow('Unable to remove legacy Windows runtime task: MaduoduoOpenCodeServer');
  });

  test('does nothing on unsupported platforms', () => {
    const result = stopLegacyMaduoduoServices({ platform: 'linux', logger: quietLogger });
    expect(result).toEqual({ platform: 'linux', migrated: false, entries: [] });
  });
});
