import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { checkWindowsFiles } from './blood-resources.mjs';

const require = createRequire(import.meta.url);
const { loadWindowsPty } = require('../../host-shared/lib/terminal/conpty/loader.cjs');

test('ConPTY refuses to replace a previously loaded Windows PTY agent', {
  skip: !['x64', 'arm64'].includes(process.arch),
}, () => {
  const fromLoader = createRequire(require.resolve('../../host-shared/lib/terminal/conpty/loader.cjs'));
  fromLoader('node-pty/lib/windowsPtyAgent.js');
  assert.throws(loadWindowsPty, /node-pty was loaded before the OpenChamber ConPTY binding/);
});

test('Windows native resources reject unlisted or wrong-architecture bindings', async () => {
  const root = path.resolve(import.meta.dirname, '../../host-shared/lib/terminal/conpty');
  const hashes = require('../../host-shared/lib/terminal/conpty/sha256.json');
  const sums = `${hashes.arm64}  win32-arm64/conpty.node\n`;
  await checkWindowsFiles(root, 'arm64', sums, ['win32-arm64']);
  await assert.rejects(checkWindowsFiles(root, 'x64', sums, ['win32-arm64']), /Expected Windows x64/);
  await assert.rejects(checkWindowsFiles(root, 'arm64', '', ['win32-arm64']), /differs from its manifest/);
});
