import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function checkCli(root, version, env) {
  const cwd = env.OPENCHAMBER_LOCAL_DIRECTORY;
  const profile = env.OPENCHAMBER_LOCAL_PROFILE ?? env.OPENCHAMBER_DATA_DIR;
  const windows = process.platform === 'win32';
  const exe = join(root, windows ? 'bin/openchamber.exe' : 'bin/openchamber');
  const { OPENCHAMBER_LOCAL_UI_PASSWORD: _, ...local } = env;
  function cli(...args) {
    const output = execFileSync(exe, [...args, '--json'],
      { cwd, env: { ...local, PATH: '' }, encoding: 'utf8', timeout: windows ? 90000 : 45000 });
    assert.ok(!output.includes(env.OPENCHAMBER_LOCAL_TOKEN));
    return JSON.parse(output);
  }
  if (!windows) assert.ok(readFileSync(exe).equals(readFileSync(join(root, 'bin/openchamber-native'))));
  const info = (...args) => execFileSync(exe, args, {
    cwd, env: { PATH: '' }, encoding: 'utf8',
  }).trim();
  assert.equal(info('--version'), version);
  assert.deepEqual(JSON.parse(info('-v', '--json')), { status: 'ok', version });
  assert.match(info('--help'), /--ui-password/);
  const { pid, port } = cli('serve');
  try {
    if (process.platform === 'darwin') {
      const images = execFileSync('/usr/sbin/lsof', ['-anP', '-p', String(pid), '-d', 'txt', '-Fn'], { encoding: 'utf8' });
      assert.ok(images.split('\n').includes(`n${join(root, 'libexec/server')}`));
    } else if (windows) {
      const path = execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).Path`],
        { encoding: 'utf8', timeout: 15000 }).trim();
      assert.equal(realpathSync(path), join(realpathSync(join(root, 'bin')), '../libexec/server.exe'));
    } else assert.equal(realpathSync(`/proc/${pid}/exe`), join(root, 'libexec/server'));
    assert.deepEqual(cli('status').instances.map(item => [item.port, item.pid]), [[port, pid]]);
    assert.equal(cli('logs', '--no-follow').entries.length, 1);
    assert.ok(Array.isArray(cli('projects').projects));
    assert.equal(cli('restart').restartedCount, 1);
    const [next] = cli('status').instances;
    assert.ok(next.port === port && next.pid !== pid);
  } finally {
    assert.equal(cli('stop').stoppedCount, 1);
  }
  assert.equal(cli('status').state, 'stopped');
  console.log('Native CLI: start, status, logs, projects, restart and stop with an empty caller PATH');
  const passwordFile = join(cwd, 'ui-password');
  for (const fromFile of [false, true]) {
    let password = randomBytes(32).toString('hex');
    if (fromFile) {
      writeFileSync(passwordFile, password, { mode: 0o600 });
      local.OPENCHAMBER_UI_PASSWORD_FILE = 'ui-password';
    }
    const started = fromFile ? cli('serve') : cli('serve', '--ui-password', password);
    delete local.OPENCHAMBER_UI_PASSWORD_FILE;
    try {
      const state = readFileSync(windows
        ? join(env.LOCALAPPDATA, 'OpenChamber/cli', createHash('sha256').update(profile.toLowerCase()).digest('hex'))
        : join(profile, `.cli-${started.port}.state`));
      assert.equal(state.includes(password), false);
      if (fromFile) {
        if (!windows) assert.ok(state.includes(passwordFile));
        unlinkSync(passwordFile);
        const failed = spawnSync(exe, ['restart', '--json'], { cwd, env: local, encoding: 'utf8', timeout: 45000 });
        assert.equal(failed.status, 1);
        assert.equal(cli('status').instances[0].pid, started.pid);
        password = randomBytes(32).toString('hex');
        writeFileSync(passwordFile, password, { mode: 0o600 });
      }
      assert.equal(cli('restart').restartedCount, 1);
      const [next] = cli('status').instances;
      assert.ok(next.passwordProtected && next.pid !== started.pid && next.port === started.port);
      const origin = `http://127.0.0.1:${next.port}`;
      const login = await fetch(`${origin}/auth/session`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      await login.body?.cancel();
      assert.equal(login.status, 200);
      assert.ok(login.headers.get('set-cookie')?.startsWith(`oc_ui_session_${next.port}=`));
    } finally {
      assert.equal(cli('stop').stoppedCount, 1);
    }
  }
  console.log('Protected CLI restart: password retained, missing file refused before stop, replacement file accepted');
  if (!windows) await checkAddresses(exe, cwd);
}

// People put the address into their shell profile or a service, and the server must start with all of them.
// A disposable profile never listens on the network, so this starts the command in a home of its own.
async function checkAddresses(exe, cwd) {
  const password = randomBytes(16).toString('hex');
  const home = mkdtempSync(join(realpathSync(join(cwd, '..')), 'addresses-'));
  const project = join(home, 'project');
  const logs = join(home, '.config/openchamber/logs');
  mkdirSync(project);
  const open = { HOME: home, PATH: '/usr/bin:/bin' };
  const run = (env, ...args) => {
    const result = spawnSync(exe, [...args, '--json'], { cwd: project, env, encoding: 'utf8', timeout: 45000 });
    return { ...result, seen: `${args.join(' ')}: exit ${result.status}\n${result.stdout}${result.stderr}` };
  };
  const journal = () => {
    try {
      return readdirSync(logs).map(name => `${name}:\n${readFileSync(join(logs, name), 'utf8').slice(-4000)}`).join('\n');
    } catch (error) { return `no server log: ${error.message}`; }
  };
  try {
    for (const [host, args, env, dial] of [
      ['0.0.0.0', [], { OPENCHAMBER_HOST: '0.0.0.0', OPENCHAMBER_UI_PASSWORD: password }, '127.0.0.1'],
      ['localhost', [], { OPENCHAMBER_HOST: ' localhost ' }, 'localhost'],
      ['0.0.0.0', ['--host', '0.0.0.0'], { OPENCHAMBER_UI_PASSWORD: password }, '127.0.0.1'],
      ['::', ['--host=::'], { OPENCHAMBER_UI_PASSWORD: password }, '127.0.0.1'],
      ['0.0.0.0', ['--lan'], { OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN: 'true' }, '127.0.0.1'],
    ]) {
      const caller = { ...open, ...env };
      const started = run(caller, 'serve', ...args);
      assert.equal(started.status, 0, `${host}: ${started.seen}`);
      const { port } = JSON.parse(started.stdout);
      try {
        const reach = async () => {
          const health = await fetch(`http://${dial}:${port}/health`, { signal: AbortSignal.timeout(5000) });
          await health.body?.cancel();
          assert.equal(health.status, 200, host);
          assert.equal(JSON.parse(run(open, 'status').stdout).instances[0].bindHost, host);
        };
        await reach();
        // The address belongs to the launch, not to the shell that restarts it.
        const again = run({ ...caller, OPENCHAMBER_HOST: '' }, 'restart');
        assert.equal(again.status, 0, `${host}: ${again.seen}`);
        await reach();
      } finally {
        const stopped = run(open, 'stop');
        assert.equal(stopped.status, 0, stopped.seen);
      }
    }
    for (const env of [{}, { OPENCHAMBER_UI_PASSWORD: '  ' }]) {
      const refused = run({ ...open, ...env }, 'serve', '--host', '0.0.0.0');
      assert.equal(refused.status, 4, refused.seen);
    }
  } catch (error) {
    console.error(journal());
    throw error;
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  console.log('Native CLI: every form of the listening address starts, answers and survives a restart');
}
