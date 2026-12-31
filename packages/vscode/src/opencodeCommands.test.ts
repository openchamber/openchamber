import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkOpenCodeBinary, installOpenCode, readInstalledOpenCodeVersion, runOpenCodeServiceCommand, upgradeOpenCode } from './opencodeCommands';

const skip = process.platform === 'win32';
const names = ['OPENCHAMBER_UI_PASSWORD', 'OPENCHAMBER_UI_PASSWORD_FILE', 'STAND_IN_DIR'];
const previous = names.map((name) => [name, process.env[name]] as const);
let directory: string;
let binary: string;
// Records variable names only. Running through env proves that PATH still reaches the child.
const standIn = `#!/usr/bin/env bash
echo "$1 $(compgen -e | tr '\\n' ' ')" >> "$STAND_IN_DIR/calls.log"
if [ "$1" = --version ]; then echo 2.7.0; else echo stand-in; fi
`;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'oc-vscode-commands-'));
  binary = path.join(directory, 'opencode');
  writeFileSync(binary, standIn, { mode: 0o755 });
  process.env.OPENCHAMBER_UI_PASSWORD = 'stand-in';
  process.env.OPENCHAMBER_UI_PASSWORD_FILE = '/stand-in';
  process.env.STAND_IN_DIR = directory;
});
afterEach(() => {
  for (const [name, value] of previous) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(directory, { recursive: true, force: true });
});

const assertCalls = (expected: string[]) => {
  const calls = readFileSync(path.join(directory, 'calls.log'), 'utf8').trim().split('\n').map((line) => line.split(' '));
  assert.deepEqual(calls.map(([command]) => command), expected);
  for (const variables of calls) {
    assert.deepEqual(variables.filter((name) => name.startsWith('OPENCHAMBER_UI_PASSWORD')), []);
    assert.ok(variables.includes('PATH'));
  }
};

test('version checks return the version without passing on the UI password', { skip }, async () => {
  assert.equal(await readInstalledOpenCodeVersion(binary), '2.7.0');
  assert.deepEqual(checkOpenCodeBinary(binary), { supported: true, version: '2.7.0' });
  assertCalls(['--version', '--version']);
  assert.equal(process.env.OPENCHAMBER_UI_PASSWORD, 'stand-in');
});

test('service and upgrade commands do not pass on the UI password', { skip }, async () => {
  assert.equal(await runOpenCodeServiceCommand(binary, ['status'], new AbortController().signal), 'stand-in');
  await upgradeOpenCode(binary, directory);
  assertCalls(['service', 'upgrade']);
});

test('the installer and its version check do not pass on the UI password', { skip }, async () => {
  const installer = `#!/usr/bin/env bash
echo "install $(compgen -e | tr '\\n' ' ')" >> "$STAND_IN_DIR/calls.log"
cp "$STAND_IN_DIR/opencode" "$STAND_IN_DIR/.opencode/bin/opencode"
`;
  const fetchImpl = async (input: Parameters<typeof fetch>[0]) => String(input).includes('registry')
    ? Response.json({ version: '2.7.0' })
    : new Response(installer);
  assert.equal(await installOpenCode({ homeDirectory: directory, fetchImpl }), path.join(directory, '.opencode', 'bin', 'opencode'));
  assertCalls(['install', '--version']);
});
