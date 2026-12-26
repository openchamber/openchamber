import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { realpathSync, watch } from 'node:fs';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createShellEnvironmentLoader } from './shell-environment.mjs';

test('concurrent callers await one complete environment and later calls reuse it', async () => {
  let complete;
  let calls = 0;
  const load = createShellEnvironmentLoader({
    platform: 'darwin',
    env: { SHELL: '/bin/zsh' },
    execute: (file, args, options) => {
      calls++;
      assert.equal(file, '/bin/zsh');
      assert.deepEqual(args, ['-il', '-c', 'echo __OPENCHAMBER_ENV__; env -0 && echo __OPENCHAMBER_ENV_END__']);
      assert.equal(options.timeout, 5000);
      assert.equal(options.windowsHide, true);
      assert.equal(options.cwd, os.homedir());
      return new Promise(resolve => { complete = resolve; });
    },
  });
  const first = load();
  const second = load();
  assert.equal(first, second);
  complete({ stdout: Buffer.from('PATH=/shell/bin\0VALUE=a=b\nsecond line\0EMPTY=\0invalid\0=invalid\0') });
  const result = await first;
  assert.deepEqual(result, { PATH: '/shell/bin', VALUE: 'a=b\nsecond line', EMPTY: '' });
  assert.equal(await second, result);
  assert.equal(await load(), result);
  assert.equal(calls, 1);
});

// Stands in for a shell whose interactive rc file prints a banner to stdout
// before it runs the probe command: only the `echo` part of the command and
// `env -0` are emulated.
const shellWithBanner = (banner, environment) => async (_file, args) => {
  const command = args[2];
  const echoed = command.match(/^echo (\S+); /);
  return { stdout: Buffer.from(banner + (echoed ? `${echoed[1]}\n` : '') + environment) };
};

test('keeps shell startup output out of the environment', async () => {
  const load = createShellEnvironmentLoader({
    platform: 'darwin',
    env: { SHELL: '/bin/zsh' },
    execute: shellWithBanner('Welcome to test-host\n', 'HOME=/home/test-user\0PATH=/shell/bin\0'),
  });
  assert.deepEqual(await load(), { HOME: '/home/test-user', PATH: '/shell/bin' });
});

test('keeps startup output that has no trailing newline out of the environment', async () => {
  const load = createShellEnvironmentLoader({
    platform: 'linux',
    env: { SHELL: '/bin/bash' },
    execute: shellWithBanner('mode=banner', 'HOME=/home/test-user\0'),
  });
  assert.deepEqual(await load(), { HOME: '/home/test-user' });
});

for (const failure of ['error', 'empty']) {
  test(`falls back to login-only after ${failure}, keeping callers pending`, async () => {
    const modes = [];
    const load = createShellEnvironmentLoader({
      platform: 'linux', env: { SHELL: '/bin/bash' },
      execute: async (_file, args) => {
        modes.push(args[0]);
        if (args[0] === '-il') {
          if (failure === 'error') throw new Error('Failed shell');
          return { stdout: Buffer.from('') };
        }
        return { stdout: Buffer.from('OPENCHAMBER_SKIP_LOCAL_SERVER=1\0') };
      },
    });
    const [first, second] = await Promise.all([load(), load()]);
    assert.deepEqual(first, { OPENCHAMBER_SKIP_LOCAL_SERVER: '1' });
    assert.equal(first, second);
    assert.deepEqual(modes, ['-il', '-l']);
  });
}

test('caches total failure rather than probing on each startup call', async () => {
  let calls = 0;
  const load = createShellEnvironmentLoader({
    platform: 'linux', env: {},
    execute: async file => {
      assert.equal(file, '/bin/sh');
      calls++;
      throw new Error('Unavailable');
    },
  });
  assert.equal(await load(), null);
  assert.equal(await load(), null);
  assert.equal(calls, 2);
});

test('skips unsupported Nushell without launching a probe', async () => {
  for (const shell of ['/usr/bin/nu', '/usr/bin/nu.exe']) {
    const load = createShellEnvironmentLoader({
      platform: 'linux', env: { SHELL: shell },
      execute: () => assert.fail('Nushell must not receive POSIX shell flags'),
    });
    assert.equal(await load(), null);
  }
});

test('retains the Windows environment loader and caches its result', async () => {
  let calls = 0;
  const load = createShellEnvironmentLoader({
    platform: 'win32',
    loadWindowsEnv: () => { calls++; return { PATH: 'C:\\tools' }; },
    execute: () => assert.fail('Windows must not launch a login shell'),
  });
  assert.deepEqual(await load(), { PATH: 'C:\\tools' });
  await load();
  assert.equal(calls, 1);
});

test('a quit during the Windows environment read ends startup', async () => {
  const controller = new AbortController();
  const load = createShellEnvironmentLoader({
    platform: 'win32',
    loadWindowsEnv: async () => { controller.abort(); return { PATH: 'C:\\tools' }; },
    signal: controller.signal,
  });
  await assert.rejects(load(), { name: 'AbortError' });
});

// A script lists each process it leaves behind in `$0.jobs`.
const readJobs = async shell => (await readFile(shell + '.jobs', 'utf8').catch(() => '')).split('\n').filter(Boolean).map(Number);

const withShell = async (t, script) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'oc-shell-env-'));
  const shell = path.join(directory, 'shell');
  t.after(async () => {
    // SIGKILL: a job started under `trap "" TERM` ignores SIGTERM.
    for (const pid of await readJobs(shell)) try { process.kill(pid, 'SIGKILL'); } catch {}
    await rm(directory, { recursive: true, force: true });
  });
  await writeFile(shell, '#!/bin/sh\n' + script, { mode: 0o700 });
  return shell;
};

// macOS validates a freshly written executable on its first exec, which costs
// hundreds of milliseconds. A probe deadline in that range then expires on
// process startup instead of on the behavior under test, so run a cheap branch
// of the script once to pay the validation before the probe is timed.
const warmExec = (shell, args) => new Promise(resolve => {
  // Best effort: a warm-up that cannot spawn must not take the file down with
  // an unhandled error, because the probe below still reports the failure.
  spawn(shell, args, { stdio: 'ignore' }).once('close', resolve).once('error', resolve);
});

test('real probe starts in the home directory', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, 'printf "PROBE_CWD=%s\\0" "$(pwd -P)"\n');
  const load = createShellEnvironmentLoader({ env: { SHELL: shell } });
  assert.equal((await load())?.PROBE_CWD, realpathSync(os.homedir()));
});

test('falls back to the process cwd when the probe cwd is unavailable', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, 'printf "PROBE_OK=yes\\0"\n');
  const load = createShellEnvironmentLoader({ env: { SHELL: shell }, cwd: path.join(path.dirname(shell), 'missing') });
  assert.deepEqual(await load(), { PROBE_OK: 'yes' });
});

test('real slow shell leaves the event loop responsive and stdin closed', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, 'read ignored && exit 1\n/bin/sleep 0.2\nprintf "READY=yes\\0"\n');
  const load = createShellEnvironmentLoader({ env: { SHELL: shell } });
  let finished = false;
  const pending = load().then(result => { finished = true; return result; });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(finished, false, 'a timer must run while the shell is still working');
  assert.deepEqual(await pending, { READY: 'yes' });
});

// The `-il` attempt ignores SIGTERM the way an interactive shell does.
test('real probe timeout kills the attempt and falls back', { skip: process.platform === 'win32', timeout: 4_000 }, async t => {
  const shell = await withShell(t, 'if [ "$1" = "-il" ]; then trap "" TERM; printf "%s" "$$" > "$0.pid"; /bin/sleep 6 & echo "$!" >> "$0.jobs"; wait; fi\nprintf "FALLBACK=yes\\0"\n');
  await warmExec(shell, ['-l', '-c', 'env -0']);
  const load = createShellEnvironmentLoader({ env: { SHELL: shell }, timeoutMs: 100 });
  assert.deepEqual(await load(), { FALLBACK: 'yes' });
  const pid = Number(await readFile(shell + '.pid', 'utf8').catch(() => ''));
  assert.ok(pid, 'the timed-out probe must have started');
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});

// Stands in for a watcher started from a login profile: the job inherits stdout
// and keeps it open after the shell exits. Once `$0.go` exists it prints five
// lines, the way a chatty watcher does, and then creates `$0.done`; a job
// killed by a closed pipe never gets there. The wait for `go` ends on its own
// after about 30 s. The script runs the probe's real command, so the end
// marker comes from the code under test.
const withBackgroundJob = (t, beforeCommand) => withShell(t, `(n=0; while [ ! -e "$0.go" ] && [ $n -lt 600 ]; do n=$((n+1)); /bin/sleep 0.05; done; [ -e "$0.go" ] || exit; i=0; while [ $i -lt 5 ]; do i=$((i+1)); echo tick; /bin/sleep 0.05; done; : > "$0.done") &\necho "$!" >> "$0.jobs"\n${beforeCommand}\nexport PROBE_READY=yes\nexec /bin/sh -c "$3"\n`);

test('a background job from the profile does not hold the probe open and keeps writing', { skip: process.platform === 'win32', timeout: 4_000 }, async t => {
  const shell = await withBackgroundJob(t, '');
  const load = createShellEnvironmentLoader({ env: { SHELL: shell } });
  assert.equal((await load())?.PROBE_READY, 'yes');
  const finished = new Promise(resolve => {
    const watcher = watch(path.dirname(shell), (_event, name) => {
      if (name === path.basename(shell) + '.done') resolve();
    });
    t.after(() => watcher.close());
  });
  await writeFile(shell + '.go', '');
  await finished;
});

test('a slow profile with a background job still ends at the deadline', { skip: process.platform === 'win32', timeout: 4_000 }, async t => {
  const shell = await withBackgroundJob(t, 'if [ "$1" = "-il" ]; then exec /bin/sleep 10; fi');
  await warmExec(shell, ['-l', '-c', 'true']);
  const load = createShellEnvironmentLoader({ env: { SHELL: shell }, timeoutMs: 300 });
  assert.equal((await load())?.PROBE_READY, 'yes');
});

test('real probe failure falls back without accepting partial output', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, 'if [ "$1" = "-il" ]; then printf "PARTIAL=no\\0"; exit 1; fi\nprintf "COMPLETE=yes\\0"\n');
  const load = createShellEnvironmentLoader({ env: { SHELL: shell } });
  assert.deepEqual(await load(), { COMPLETE: 'yes' });
});

test('ignores verbose shell stderr without losing the environment', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, `exec "${process.execPath}" -e 'process.stderr.write("x".repeat(2 * 1024 * 1024)); process.stdout.write("READY=yes\\0")'\n`);
  const load = createShellEnvironmentLoader({ env: { SHELL: shell } });
  assert.deepEqual(await load(), { READY: 'yes' });
});

test('bounds stdout and falls back instead of accepting truncated environment', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, `if [ "$1" = "-il" ]; then exec "${process.execPath}" -e 'process.stdout.write("KEY=" + "x".repeat(2 * 1024 * 1024))'; fi\nprintf "FALLBACK=yes\\0"\n`);
  const load = createShellEnvironmentLoader({ env: { SHELL: shell } });
  assert.deepEqual(await load(), { FALLBACK: 'yes' });
});

test('cancellation before startup launches no shell', async () => {
  const controller = new AbortController();
  controller.abort();
  const load = createShellEnvironmentLoader({
    platform: 'linux', signal: controller.signal,
    execute: () => assert.fail('Canceled startup must not spawn'),
  });
  await assert.rejects(load(), { name: 'AbortError' });
});

test('quit cancels a real in-flight shell, waits for exit and skips fallback', { skip: process.platform === 'win32' }, async t => {
  const shell = await withShell(t, 'printf "%s" "$$" > "$0.pid"\nexec /bin/sleep 10\n');
  const controller = new AbortController();
  const load = createShellEnvironmentLoader({ env: { SHELL: shell }, signal: controller.signal });
  const pending = load();
  let pid;
  for (let attempt = 0; attempt < 100; attempt++) {
    const text = await readFile(shell + '.pid', 'utf8').catch(() => '');
    if (text) { pid = Number(text); break; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(pid, 'probe process must have started');
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  await assert.rejects(load(), { name: 'AbortError' });
});
