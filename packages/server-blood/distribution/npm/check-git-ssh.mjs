import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/git');
const helpers = ['ssh-wrapper', 'ssh-wrapper-runtime'].map(name => join(root, `${name}.js`));
const home = mkdtempSync(join(tmpdir(), 'git-ssh-'));
const executable = join(home, 'capture');
const trace = join(home, 'argv');
const key = join(home, "test ' key");
const env = { HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_SSH_VARIANT: 'ssh',
  OPENCHAMBER_GIT_SSH_EXECUTABLE: executable, TRACE: trace };
const run = (binary, args, extra) => {
  const child = spawnSync(binary, args, { env: { ...env, ...extra }, cwd: home, encoding: 'utf8', timeout: 10000 });
  if (child.error) throw child.error;
  return child;
};
const observed = [];
try {
  writeFileSync(executable, `#!/bin/sh
printf '%s\\n' "$@" > "$TRACE"
exit "\${EXIT_STATUS:-0}"
`, { mode: 0o700 });
  if (!process.argv.includes('--oracle')) {
    for (const files of [[helpers[0]], [helpers[1]], helpers]) {
      const code = files.map(file => `await import(${JSON.stringify(pathToFileURL(file).href)});`).join('');
      for (const value of ['', key]) {
        const result = run(process.execPath, ['--input-type=module', '-e', `${code}console.log("done")`],
          { OPENCHAMBER_GIT_SSH_KEY: value });
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, 'done\n');
        assert.equal(existsSync(trace), false);
      }
    }
  }
  for (const entry of helpers) {
    assert.equal(run(process.execPath, [entry]).status, 1);
    assert.equal(run(process.execPath, [entry], { OPENCHAMBER_GIT_SSH_KEY: 'bad\nkey' }).status, 1);
    for (const status of [0, 29]) {
      const child = run(process.execPath, [entry, 'host', 'argument with spaces'], {
        OPENCHAMBER_GIT_SSH_KEY: key, EXIT_STATUS: String(status), OPENCHAMBER_GIT_SSH_PASSPHRASE: status ? 'fixture' : '',
      });
      assert.equal(child.status, status);
      observed.push(readFileSync(trace, 'utf8').replace(key, '<key>'));
    }
  }
  rmSync(trace);
  const { managedSshCommand } = await import(pathToFileURL(join(root, 'managed-transport.js')));
  const result = run('git', ['ls-remote', 'ssh://git@example.invalid/project'], {
    GIT_SSH_COMMAND: managedSshCommand(key), EXIT_STATUS: '29',
  });
  const args = readFileSync(trace, 'utf8').replace(key, '<key>');
  assert.match(args, /-i\n<key>\n/);
  assert.match(args, /git@example\.invalid/);
  assert.equal(result.status, 128);
  console.log(JSON.stringify([...observed, args, result.status]));
} finally {
  rmSync(home, { recursive: true, force: true });
}
