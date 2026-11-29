import { expect, test } from 'bun:test';
import path from 'node:path';
import { configureDevDataDir } from './dev-data-dir.mjs';

test('unpackaged desktop defaults to separate Vexon data and OpenCode directories', () => {
  const env = {};
  configureDevDataDir(env, false, '/home/test');
  const expectedRoot = path.join('/home/test', '.config', 'vexon-dev');
  expect(env.OPENCHAMBER_DATA_DIR).toBe(expectedRoot);
  expect(env.OPENCODE_CONFIG_DIR).toBe(path.join(expectedRoot, 'opencode'));
  expect(env.XDG_DATA_HOME).toBe(path.join(expectedRoot, 'xdg-data'));
  expect(env.OPENCHAMBER_INJECTED_ENV).toBe('OPENCHAMBER_DATA_DIR,OPENCODE_CONFIG_DIR,XDG_DATA_HOME');
});

test('explicit paths are preserved and packaged desktop uses isolated Vexon directory', () => {
  const explicit = { OPENCHAMBER_DATA_DIR: '/custom', OPENCODE_CONFIG_DIR: '/custom/oc', XDG_DATA_HOME: '/custom/data' };
  configureDevDataDir(explicit, false, '/home/test');
  expect(explicit).toEqual({ OPENCHAMBER_DATA_DIR: '/custom', OPENCODE_CONFIG_DIR: '/custom/oc', XDG_DATA_HOME: '/custom/data' });
  const packaged = {};
  configureDevDataDir(packaged, true, '/home/test');
  const expectedPackagedRoot = path.join('/home/test', '.config', 'vexon');
  expect(packaged.OPENCHAMBER_DATA_DIR).toBe(expectedPackagedRoot);
  expect(packaged.OPENCODE_CONFIG_DIR).toBe(path.join(expectedPackagedRoot, 'opencode'));
  expect(packaged.XDG_DATA_HOME).toBe(path.join(expectedPackagedRoot, 'xdg-data'));
});
