import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { launchDetachedOpenCodeKiller } from './opencode-killer.mjs';
import { stopEmbeddedServer } from './server-shutdown.mjs';

test('waits for backend-owned children before allowing Electron to exit', async () => {
  let release;
  let stopped = false;
  let options;
  const cleanup = new Promise((resolve) => { release = resolve; });
  const stopping = stopEmbeddedServer({ stop(input) { options = input; return cleanup; } }, {
    launchFallback() { assert.fail('normal shutdown must not launch another process'); },
    warn() { assert.fail('normal shutdown must succeed'); },
  }).then(() => { stopped = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false);
  assert.deepEqual(options, { exitProcess: false });
  release();
  await stopping;
  assert.equal(stopped, true);
});

for (const failure of ['error', 'deadline']) {
  test(`uses the current managed process for fallback on ${failure}`, async () => {
    const warnings = [];
    const kills = [];
    const info = { managed: true, pid: 123, port: 45678 };
    await stopEmbeddedServer({
      stop: () => failure === 'error' ? Promise.reject(new Error('fixture')) : new Promise(() => {}),
      getOpenCodeProcessInfo: () => info,
    }, { timeoutMs: 10, launchFallback: (value) => kills.push(value), warn: (error) => warnings.push(error) });
    assert.equal(warnings.length, 1);
    assert.deepEqual(kills, [info]);
  });
}

test('the fallback killer stops the managed process group and leaves a client of its port running', { skip: process.platform === 'win32', timeout: 30_000 }, async () => {
  const within = () => ({ signal: AbortSignal.timeout(5_000) });
  // OpenCode and a child in its process group, both ignoring SIGTERM. The child
  // shares OpenCode's stdout, so the pipe closes only when both have exited.
  const opencode = spawn(process.execPath, ['-e', `
    process.on('SIGTERM', () => {});
    const child = require('node:child_process').spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'inherit', 'ignore'] });
    console.log('child', child.pid);
    require('node:net').createServer().listen(0, '127.0.0.1', function () { console.log('port', this.address().port); });
  `], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let opencodeGone = false;
  const opencodeClosed = new Promise((resolve) => opencode.once('close', (code, signal) => {
    opencodeGone = true;
    resolve([code, signal]);
  }));
  let childPid;
  let client;
  try {
    let output = '';
    for await (const [chunk] of on(opencode.stdout, 'data', within())) {
      output += chunk;
      childPid = Number(/^child (\d+)$/m.exec(output)?.[1]) || undefined;
      if (/^ready$/m.test(output) && /^port \d+$/m.test(output)) break;
    }
    const port = Number(/^port (\d+)$/m.exec(output)[1]);
    client = spawn(process.execPath, ['-e', `
      require('node:net').connect({ port: ${port}, host: '127.0.0.1', allowHalfOpen: true }, () => console.log('connected'));
      process.stdin.on('data', () => console.log('alive'));
    `], { stdio: ['pipe', 'pipe', 'ignore'] });
    client.stdin.on('error', () => {});
    const clientExit = once(client, 'exit').then(([code, signal]) => signal ?? `exit ${code}`, () => 'not started');
    await once(client.stdout, 'data', within());

    let closeDeadline;
    await stopEmbeddedServer({
      stop: () => Promise.reject(new Error('fixture')),
      // Even given the port, the killer stops only the process group.
      getOpenCodeProcessInfo: () => ({ managed: true, pid: opencode.pid, port }),
    }, {
      launchFallback: (info) => {
        closeDeadline = once(AbortSignal.timeout(5_000), 'abort').then(() => 'still open');
        launchDetachedOpenCodeKiller(info);
      },
      warn() {},
    });

    assert.deepEqual(await Promise.race([opencodeClosed, closeDeadline]), [null, 'SIGKILL']);
    // The killer is a detached shell this test does not own, so its exit shows only in the process table.
    for (const deadline = Date.now() + 5_000; execFileSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).includes(`openchamber-opencode-killer ${opencode.pid} `);) {
      assert.ok(Date.now() < deadline, 'the killer is still running');
      await delay(25);
    }
    client.stdin.write('\n');
    assert.equal(await Promise.race([clientExit, once(client.stdout, 'data', within()).then(([chunk]) => String(chunk).trim(), () => 'no answer')]), 'alive');
  } finally {
    client?.kill('SIGKILL');
    // Signal only what is still the fixture's: the group while its leader has not exited, and the
    // child while it holds the shared stdout. After that their pids may belong to other processes.
    const leaderRunning = opencode.exitCode === null && opencode.signalCode === null;
    for (const target of [leaderRunning && -opencode.pid, !opencodeGone && childPid]) {
      try {
        if (target) process.kill(target, 'SIGKILL');
      } catch {}
    }
  }
});

test('remote-only Desktop has no local backend to stop', async () => {
  await stopEmbeddedServer(null, {
    launchFallback() { assert.fail('external OpenCode is not owned by Desktop'); },
    warn() { assert.fail('missing local backend is normal'); },
  });
});

test('the default deadline leaves room for terminal grace and subsequent cleanup', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let release;
  let stopped = false;
  const cleanup = new Promise(resolve => { release = resolve; });
  const stopping = stopEmbeddedServer({ stop: () => cleanup }, {
    launchFallback() { assert.fail('a 20-second terminal shutdown is within the desktop deadline'); },
    warn() { assert.fail('normal shutdown must succeed'); },
  }).then(() => { stopped = true; });
  t.mock.timers.tick(25_000);
  await Promise.resolve();
  assert.equal(stopped, false);
  release();
  await stopping;
});
