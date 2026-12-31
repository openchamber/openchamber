import { beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { policyFilePaths } from '../../host-shared/lib/enterprise-mode.js';

const LOCAL_PATH = '/home/client/.opencode/bin/opencode';
const SERVER_PATH = '/home/server/opencode';

let remoteName;
let levels;
let effective;

mock.module('vscode', () => ({
  env: {
    get remoteName() {
      return remoteName;
    },
  },
  workspace: {
    getConfiguration: () => ({
      get: () => effective,
      inspect: () => levels,
    }),
  },
}));

const { readMachineSetting } = await import('./machine-settings.ts');
const { resolveOpencodeCliPath, validateConfiguredOpencodeBinaryForManagedStart } = await import('./opencodeCliSettings');

test('a policy pin resolves files and folders under the extension host home and never falls back', () => {
  const dir = fs.mkdtempSync(path.join(os.homedir(), '.CLI tools-'));
  const folder = path.basename(dir);
  const name = process.platform === 'win32' ? 'opencode.exe' : 'opencode';
  const binary = path.join(dir, name);
  const paths = policyFilePaths();
  const read = fs.readFileSync;
  let opencodeBinary;
  const policy = spyOn(fs, 'readFileSync').mockImplementation((file, ...args) =>
    paths.includes(file) ? JSON.stringify({ opencodeBinary }) : read(file, ...args));
  try {
    fs.writeFileSync(binary, '', { mode: 0o755 });
    for (opencodeBinary of [binary, `"~/${folder}/${name}"`, `~\\${folder}`, `~/${folder}`]) {
      expect(validateConfiguredOpencodeBinaryForManagedStart()).toBe(binary);
      expect(resolveOpencodeCliPath()).toBe(binary);
    }
    fs.unlinkSync(binary);
    expect(resolveOpencodeCliPath()).toBeNull();
    expect(validateConfiguredOpencodeBinaryForManagedStart).toThrow('pinned by your administrator');
  } finally {
    policy.mockRestore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('readMachineSetting', () => {
  beforeEach(() => {
    remoteName = 'ssh-remote';
    levels = undefined;
    effective = undefined;
  });

  test('ignores a value set only in local User settings in a remote window', () => {
    levels = { globalLocalValue: LOCAL_PATH, globalValue: LOCAL_PATH };
    effective = LOCAL_PATH;
    expect(readMachineSetting('opencodeBinary')).toBe('');
  });

  test('keeps the local User value in a local window', () => {
    remoteName = undefined;
    levels = { globalLocalValue: LOCAL_PATH, globalValue: LOCAL_PATH };
    effective = LOCAL_PATH;
    expect(readMachineSetting('opencodeBinary')).toBe(LOCAL_PATH);
  });

  for (const level of ['globalRemoteValue', 'workspaceValue']) {
    test(`uses the effective value when ${level} is set in a remote window`, () => {
      levels = { globalLocalValue: LOCAL_PATH, [level]: SERVER_PATH };
      effective = SERVER_PATH;
      expect(readMachineSetting('opencodeBinary')).toBe(SERVER_PATH);
    });
  }

  test('uses the effective value when VS Code does not report the local level', () => {
    levels = { globalValue: LOCAL_PATH };
    effective = LOCAL_PATH;
    expect(readMachineSetting('opencodeBinary')).toBe(LOCAL_PATH);
  });

  test('returns an empty string when nothing is set', () => {
    expect(readMachineSetting('apiUrl')).toBe('');
  });
});
