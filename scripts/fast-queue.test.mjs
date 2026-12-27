import assert from 'node:assert/strict';
import cp, { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { acquireMacFastJob, acquireMacHeavyJob, competingJob, macJob, tryMacLock } from './lib/mac-check-coordination.mjs';
import { resolveBunExecutable } from './lib/bun-executable.mjs';

test('only actual competing commands block a fast check', () => {
  const tree = `1 0 S launchd
    2 1 S bun run test
    3 2 S node --test scripts/fast-gate.test.mjs
    4 3 S bun run check:changed -- --fast
    5 4 R node scripts/check-changed.mjs --fast
    6 1 S node /repo/node_modules/.bin/vite
    7 1 S bun run dev
    8 1 R bun x oxlint scripts/verify/run.mjs scripts/profile-idle.mjs
    9 1 R node /repo/node_modules/oxlint/bin/oxlint tools/react-lab/lab.mjs app`;
  assert.equal(competingJob(tree, 5), undefined);
  for (const command of ['bun run verify -- --keep', 'node /other/scripts/verify/run.mjs --attach stand.json',
    'node tools/react-lab/lab.mjs app --keep', 'node scripts/profile-session.mjs',
    'node /repo/node_modules/.bin/vite build', 'bun run --cwd packages/web build', 'bun run test']) {
    assert.ok(macJob(command, 'S'), command);
  }
  assert.match(competingJob(`${tree}\n 10 1 R node /repo/node_modules/.bin/vite`, 5), /PID 10/);
});

// Redirect Darwin's user temp directory for these real concurrent invocations.
// The app runs its usual git discovery, launchers and process inspection.
function fixture(t, sharedDirectory) {
  const root = fs.mkdtempSync('/private/tmp/oc-queue-');
  const dir = sharedDirectory ?? path.join(root, 'oc-checks');
  const children = new Set();
  t.after(async () => {
    fs.rmSync(path.join(root, 'pause'), { force: true });
    for (const child of children) child.kill();
    await Promise.all([...children].map((child) => once(child, 'close')));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const put = (name, text) => fs.writeFileSync(path.join(root, name), text);
  for (const file of ['check-changed.mjs', 'lib/fast-gate.mjs', 'lib/gate-lint.mjs', 'lib/bun-executable.mjs',
    'lib/fast-queue.mjs', 'lib/mac-check-coordination.mjs']) {
    fs.cpSync(path.join(import.meta.dirname, file), path.join(root, 'scripts', file));
  }
  put('preload.mjs', `
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const run = cp.execFileSync;
    // Whatever else this Mac is doing must not decide the result.
    const answers = { '/usr/bin/getconf': ${JSON.stringify(path.dirname(dir))}, '/usr/sbin/sysctl': '1', '/bin/ps': '' };
    cp.execFileSync = (file, ...args) => answers[file] ?? run(file, ...args);
    syncBuiltinESMExports();
  `);
  put('scripts/check-i18n-keys.mjs', `
    import { appendFileSync, existsSync, readFileSync, watch } from 'node:fs';
    const input = readFileSync('input', 'utf8');
    appendFileSync('runs', input + '\\n');
    const done = Promise.withResolvers();
    const watcher = watch('.', () => { if (!existsSync('pause')) done.resolve(); });
    console.log('checking ' + input);
    if (existsSync('pause')) await done.promise;
    watcher.close();
    if (input === 'bad') { console.error('fixture error'); process.exitCode = 1; }
  `);
  put('package.json', JSON.stringify({ scripts: { 'type-check': 'echo types', lint: 'echo lint' } }));
  put('.gitignore', 'runs\npause\noc-checks/\n');
  put('input', 'original');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  const base = git('write-tree');
  const bun = execFileSync(resolveBunExecutable(), ['-p', 'process.execPath'], { encoding: 'utf8' }).trim();
  const launch = () => {
    const child = spawn(process.execPath, ['--import', './preload.mjs', 'scripts/check-changed.mjs', '--fast', '--base', base], {
      cwd: root, env: { ...process.env, CI: '', GITHUB_ACTIONS: '', npm_execpath: bun, TMPDIR: root },
    });
    children.add(child);
    let output = '';
    const completed = once(child, 'close').then(([code, signal]) => {
      children.delete(child);
      return { code, signal, output };
    });
    const waiters = new Map();
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => {
      output += data;
      for (const [marker, resolve] of waiters) if (output.includes(marker)) resolve();
    });
    return {
      child, completed,
      until: (marker) => output.includes(marker) ? Promise.resolve() : Promise.race([
        new Promise((resolve) => waiters.set(marker, resolve)),
        completed.then(() => assert.fail(`Missing ${marker}: ${output}`)),
      ]),
    };
  };
  return {
    dir, launch, put, resume: () => fs.rmSync(path.join(root, 'pause')),
    runs: () => fs.readFileSync(path.join(root, 'runs'), 'utf8').trim().split('\n'),
  };
}

const local = { skip: process.platform !== 'darwin' || !!process.env.CI || !!process.env.GITHUB_ACTIONS, timeout: 20_000 };
test('separate checkouts with different TMPDIRs serialize without sharing a result', local, async (t) => {
  const a = fixture(t);
  const b = fixture(t, a.dir);
  a.put('pause', '');
  const first = a.launch();
  await first.until('checking original');
  const second = b.launch();
  await second.until('Waiting for another fast check');
  b.put('input', 'bad');
  a.resume();
  assert.equal((await first.completed).code, 0);
  assert.equal((await second.completed).code, 1);
  assert.deepEqual(a.runs(), ['original']);
  assert.deepEqual(b.runs(), ['bad']);
});

test('stand leases coexist, a cancelled waiter leaves, and the next check resumes', local, async (t) => {
  const f = fixture(t);
  const register = (kind) => acquireMacHeavyJob(kind, undefined, { directory: f.dir });
  const release = await register('react-lab');
  t.after(release);
  const first = f.launch();
  await first.until('Waiting for react-lab');
  const nested = await register('profile');
  t.after(nested);
  const waiter = f.launch();
  await waiter.until('Joined the pending check');
  waiter.child.kill('SIGTERM');
  assert.equal((await waiter.completed).signal, 'SIGTERM');
  release();
  await first.until('Waiting for profile');
  nested();
  assert.equal((await first.completed).code, 0);
  assert.deepEqual(f.runs(), ['original']);
});

test('builds, tests and swap only delay a fast check, while profiling and critical memory hold it', local, async (t) => {
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'oc-queue-'));
  fs.chmodSync(directory, 0o700);
  const run = cp.execFileSync;
  const mac = { '/usr/sbin/sysctl': '1', '/bin/ps': '' };
  cp.execFileSync = (file, ...args) => mac[file] ?? run(file, ...args);
  syncBuiltinESMExports();
  t.after(() => {
    cp.execFileSync = run;
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  /** What a check does after `patience`, and what it told the caller. */
  const attempt = async () => {
    const log = [];
    const signal = AbortSignal.timeout(2500);
    try {
      const gate = await acquireMacFastJob((line) => log.push(line), { directory, patience: 400, signal });
      gate.release();
      return { started: gate.yielding ? 'yielding' : 'normally', log: log.join('\n') };
    } catch (error) {
      assert.ok(signal.aborted, error);
      return { started: false, log: log.join('\n') };
    }
  };
  assert.deepEqual(await attempt(), { started: 'normally', log: '' });
  const build = '10 1 S bun run build';
  for (const [pressure, processes, reason] of [['2', '', 'normal memory pressure'], ['1', build, 'build or tests']]) {
    Object.assign(mac, { '/usr/sbin/sysctl': pressure, '/bin/ps': processes });
    const result = await attempt();
    assert.equal(result.started, 'yielding');
    assert.match(result.log, new RegExp(`Waiting for ${reason}`));
    assert.match(result.log, /Starting at low priority/);
  }
  for (const [pressure, processes] of [['4', ''], ['1', `${build}\n11 1 S node scripts/profile-session.mjs`]]) {
    Object.assign(mac, { '/usr/sbin/sysctl': pressure, '/bin/ps': processes });
    assert.equal((await attempt()).started, false);
  }
  Object.assign(mac, { '/usr/sbin/sysctl': '1', '/bin/ps': '' });
  const stand = await acquireMacHeavyJob('verify', undefined, { directory });
  assert.equal((await attempt()).started, 'yielding');
  const profile = await acquireMacHeavyJob('profile', undefined, { directory });
  assert.equal((await attempt()).started, false);
  profile();
  stand();
  assert.equal((await attempt()).started, 'normally');
});

test('a symlink cannot substitute for a lock', local, (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.dir, { mode: 0o700 });
  fs.symlinkSync('../input', path.join(f.dir, 'gate'));
  assert.throws(() => tryMacLock(f.dir, 'gate'), { code: 'ELOOP' });
});

test('pending callers share diagnostics and failures, including after a caller cancels', local, async (t) => {
  const f = fixture(t);
  const release = await acquireMacHeavyJob('verify', undefined, { directory: f.dir });
  t.after(release);
  const first = f.launch();
  await first.until('Waiting for verify');
  const second = f.launch();
  const third = f.launch();
  await Promise.all([second.until('Joined the pending check'), third.until('Joined the pending check')]);
  first.child.kill('SIGTERM');
  f.put('input', 'bad');
  release();
  for (const { code, output } of await Promise.all([second.completed, third.completed])) {
    assert.equal(code, 1, output);
    assert.match(output, /fixture error/);
    assert.match(output, /Failed: i18n key parity/);
    assert.doesNotMatch(output, /All checks passed/);
  }
  assert.equal((await first.completed).code, 143);
  assert.deepEqual(f.runs(), ['bad']);
});

test('late callers recheck edited inputs even if the coordinator dies', local, async (t) => {
  const f = fixture(t);
  f.put('pause', '');
  const first = f.launch();
  await first.until('checking original');
  const next = f.launch();
  await next.until('Waiting for another fast check');
  first.child.kill('SIGKILL');
  await first.completed;
  assert.equal(tryMacLock(f.dir, 'gate'), null);
  f.put('input', 'bad');
  f.resume();
  const result = await next.completed;
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /fixture error/);
  assert.deepEqual(f.runs(), ['original', 'bad']);
});

test('cancelling the last caller stops its group and releases admission', local, async (t) => {
  const f = fixture(t);
  f.put('pause', '');
  const first = f.launch();
  await first.until('checking original');
  first.child.kill('SIGTERM');
  assert.equal((await first.completed).code, 143);
  const lock = tryMacLock(f.dir, 'gate');
  assert.ok(lock);
  lock.release();
  f.resume();
  assert.equal((await f.launch().completed).code, 0);
});
