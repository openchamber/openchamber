import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/opencode/claude-cli-auth.js');
const { getClaudeCliAuthStatus: status } = await import(pathToFileURL(file));
const root = await mkdtemp(resolve(tmpdir(), 'auth-cli-'));
try {
  const env = { PATH: root, SHELL: '/bin/false', ANTHROPIC_API_KEY: 'test', ANTHROPIC_AUTH_TOKEN: 'test', CLAUDE_CODE_OAUTH_TOKEN: 'test' };
  const run = () => status({ env, platform: 'linux' });
  assert.deepEqual(run(), { connected: false, reason: 'not-installed' });
  await writeFile(resolve(root, 'claude'), `#!/bin/sh
test "$*" = "auth status --json" || exit 1
test -z "$ANTHROPIC_API_KEY$ANTHROPIC_AUTH_TOKEN$CLAUDE_CODE_OAUTH_TOKEN" || exit 2
echo '{"loggedIn":true,"email":"TEST@Example.Invalid"}'
`, { mode: 0o700 });
  assert.deepEqual(run(), { connected: true, reason: 'logged-in', account: 'test@example.invalid' });
  assert.equal(env.ANTHROPIC_API_KEY, 'test');
  await writeFile(resolve(root, 'claude'), '#!/bin/sh\necho invalid\n');
  assert.equal(run().reason, 'invalid-status');
  const commands = [];
  const result = status({ env, platform: 'win32', spawnSyncFn(command) {
    commands.push(command);
    if (command === 'claude') return { error: { code: 'ENOENT' } };
    if (command === 'where') return { stdout: '\r\n C:\\program files\\cli.exe \r\nsecond' };
    return { stdout: '{"loggedIn":false}' };
  } });
  assert.deepEqual(commands, ['claude', 'where', 'C:\\program files\\cli.exe']);
  assert.deepEqual(result, { connected: false, reason: 'logged-out' });
  console.log('Isolated CLI status, clean child environment, invalid output and Windows path selection passed.');
} finally { await rm(root, { recursive: true, force: true }); }
