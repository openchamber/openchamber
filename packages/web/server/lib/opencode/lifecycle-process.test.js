import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOpenCodeLifecycleRuntime } from './lifecycle.js';
import { createManagedProcessRegistry, createWebManagedProcessRegistry } from './managed-process-registry.js';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { darwinProcessLeaseCommand, spawnDarwinLeasedProcess } from './darwin-process-lease.js';
import { linuxManagedProcessRecovery } from './linux-managed-process.js';

beforeEach(() => { vi.stubEnv('OPENCHAMBER_RUNTIME', undefined); });
afterEach(() => { vi.unstubAllEnvs(); });

const alive = (pid) => {
  if (process.platform === 'linux' && linuxManagedProcessRecovery.readIdentity(pid)?.exited) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};

it.skipIf(process.platform !== 'darwin')('a killed macOS owner stops its own group and leaves detached or foreign groups alone', async () => {
  const worker = `
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ['-e',
      "process.on('SIGTERM', () => {}); console.log(process.pid); setInterval(() => {}, 1000)"],
      { stdio: ['ignore', 'inherit', 'inherit'] });
    child.unref();
    setInterval(() => {}, 1000);
  `;
  const escapedWorker = `
    const detached = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'],
      { detached: true, stdio: 'ignore' });
    console.log('escaped:' + detached.pid);
    detached.unref();
    ${worker}
  `;
  const launch = darwinProcessLeaseCommand(process.execPath, ['-e', escapedWorker]);
  const owner = spawn(process.execPath, ['-e', `
    const launch = ${JSON.stringify(launch)};
    require('node:child_process').spawn(launch.binary, launch.args, {
      detached: true, stdio: ['pipe', 'inherit', 'inherit'],
    });
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ownerExited = once(owner, 'exit');
  const lines = createInterface({ input: owner.stdout });
  const second = spawnDarwinLeasedProcess(process.execPath, ['-e', worker], {});
  const secondClosed = once(second, 'close');
  let escaped;
  const pids = (async () => {
    let descendant;
    for await (const line of lines) {
      if (line.startsWith('escaped:')) escaped = Number(line.slice(8));
      else descendant = Number(line);
      if (escaped && descendant) return descendant;
    }
    throw new Error('Fixture did not start both descendants');
  })();
  try {
    const [descendant, [unrelated]] = await Promise.all([pids, once(second.stdout, 'data')]);
    owner.kill('SIGKILL');
    expect((await ownerExited)[1]).toBe('SIGKILL');
    await expect.poll(() => alive(descendant), { timeout: 3000 }).toBe(false);
    expect(alive(escaped)).toBe(true);
    expect(alive(Number(unrelated))).toBe(true);
  } finally {
    owner.kill('SIGKILL');
    lines.close();
    if (escaped && alive(escaped)) process.kill(escaped, 'SIGKILL');
    second.stdin.destroy();
    await Promise.all([ownerExited, secondClosed]);
  }
}, 10_000);

it.skipIf(process.platform !== 'darwin')('tears down the launch group when waitid fails after spawn', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-waitid-failure-'));
  // Make only the process observation fail. The supervisor still forks and
  // receives a real SIGCHLD from the fixture worker.
  await fs.writeFile(path.join(root, 'fiddle.rb'), `
module Fiddle
  TYPE_INT = TYPE_VOIDP = 0
  Handle = Struct.new(:unused)
  Handle::DEFAULT = Hash.new(0)
  Function = Class.new do
    def initialize(*args); end
    def call(*args); -1; end
  end
  def self.last_error; Errno::EINVAL::Errno; end
end
`);
  const leased = spawnDarwinLeasedProcess(process.execPath, ['-e', `
    require('node:child_process').spawn(process.execPath, ['-e',
      "console.log(process.pid); setInterval(() => {}, 1000)"],
      { stdio: ['ignore', 'pipe', 'ignore'] }).stdout.once('data', (pid) => {
        process.stdout.write(pid, () => process.exit(0));
      });
  `], { env: { ...process.env, RUBYLIB: root } });
  const closed = once(leased, 'close');
  let descendant;
  try {
    descendant = Number((await once(leased.stdout, 'data'))[0]);
    expect((await closed)[0]).toBe(125);
    await expect.poll(() => alive(descendant), { timeout: 3000 }).toBe(false);
  } finally {
    leased.stdin.destroy();
    if (descendant && alive(descendant)) process.kill(descendant, 'SIGKILL');
    await closed;
    await fs.rm(root, { recursive: true, force: true });
  }
}, 10_000);

const createRuntime = (waitForReady, state, overrides = {}) => createOpenCodeLifecycleRuntime({
  state,
  managedProcessRegistry: createManagedProcessRegistry({ directory: path.join(state.openCodeWorkingDirectory, 'registry') }),
  env: { ENV_CONFIGURED_OPENCODE_PORT: 45678, ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1' },
  syncToHmrState() {}, syncFromHmrState() {},
  checkOpenCodeBinary: async () => '2.0.14',
  ensureOpencodeCliEnv: () => process.execPath,
  applyOpencodeBinaryFromSettings: async () => {},
  ensureLocalOpenCodeServerPassword: async () => 'fixture-only',
  resolveManagedOpenCodeLaunchSpec: (binary) => ({ binary, args: [] }),
  topUpV1SessionMigration: async () => ({ status: 'skipped', missing: 0, imported: 0, reason: 'no-database' }),
  normalizeApiPrefix: (value) => value,
  setOpenCodePort() {}, setDetectedOpenCodeApiPrefix() {},
  waitForReady,
  managedStartupTimeoutMs: 1500,
  ...overrides,
});

it.skipIf(process.platform !== 'darwin')('starts OpenCode directly when Fiddle is unavailable and retains its registry record', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-without-fiddle-'));
  const state = { openCodeWorkingDirectory: root };
  try {
    await fs.writeFile(path.join(root, 'fiddle.rb'), 'raise LoadError, "fixture: Fiddle missing"\n');
    const runtime = createRuntime(async () => true, state, {
      getUserEnvironment: () => ({ RUBYLIB: root }),
      resolveManagedOpenCodeLaunchSpec: (binary) => ({
        binary, args: ['-e', 'console.log("server listening on http://127.0.0.1:45678"); setInterval(() => {}, 1000)', '--'],
      }),
    });
    const server = await runtime.startOpenCode();
    const registry = path.join(root, 'registry');
    const [record] = await fs.readdir(registry);
    expect(record).toMatch(new RegExp(`^${server.pid}-[0-9a-f-]+\\.json$`));
    const recordPath = path.join(registry, record);
    expect(JSON.parse(await fs.readFile(recordPath, 'utf8'))).toMatchObject({ darwinDirect: true });
    await server.close();
    expect(alive(server.pid)).toBe(false);
    expect(JSON.parse(await fs.readFile(recordPath, 'utf8'))).toMatchObject({ darwinDirect: true });
  } finally {
    state.isShuttingDown = true;
    await state.openCodeProcess?.close();
    await fs.rm(root, { recursive: true, force: true });
  }
}, 10_000);

describe('managed process lifecycle with real children', () => {
  for (const failure of ['invalid-readiness', 'health-error', 'startup-timeout', 'shutdown-during-startup', 'none', 'stdio-readiness']) {
    it(`reaps the server and its child after ${failure}`, async () => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-process-'));
      const marker = path.join(root, 'pids');
      const childScript = `process.on('SIGTERM', () => {}); require('node:fs').appendFileSync(${JSON.stringify(marker)}, process.pid + '\\n'); process.stdout.write('ready\\n'); setInterval(() => {}, 1000);`;
      let readinessMessage = 'server listening on http://127.0.0.1:45678\n';
      // A line that looks like the readiness line but carries no URL is noise,
      // not readiness: the start must time out rather than connect to nothing.
      if (failure === 'invalid-readiness') readinessMessage = 'server listening without a URL\n';
      // What `serve --stdio`, the Windows launch, prints instead.
      if (failure === 'stdio-readiness') readinessMessage = '{"url":"http://127.0.0.1:45678"}\n';
      if (failure === 'startup-timeout' || failure === 'shutdown-during-startup') readinessMessage = '';
      // Node is an isolated stand-in for the native OpenCode binary. Lifecycle
      // still launches its real `serve --hostname ... --port ...` command.
      await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'commonjs' }));
      await fs.writeFile(path.join(root, 'serve'), `
        const fs = require('node:fs');
        fs.appendFileSync(${JSON.stringify(marker)}, process.pid + '\\n');
        const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(childScript)}], { stdio: ['ignore', 'pipe', 'ignore'] });
        child.stdout.once('data', () => {
          process.stdout.write(${JSON.stringify(readinessMessage)});
        });
        setInterval(() => {}, 1000);
      `);
      try {
        const state = { openCodeWorkingDirectory: root, useWslForOpencode: false };
        const runtime = createRuntime(async () => {
          if (failure === 'health-error') throw new Error('fixture health failure');
          return true;
        }, state, failure === 'shutdown-during-startup' ? { managedStartupTimeoutMs: 5000 } : {});
        if (failure === 'none' || failure === 'stdio-readiness') {
          const server = await runtime.startOpenCode();
          expect(server.url).toBe('http://127.0.0.1:45678');
          await Promise.all([server.close(), server.close()]);
        } else if (failure === 'shutdown-during-startup') {
          const starting = runtime.startOpenCode();
          const rejected = expect(starting).rejects.toThrow('exited before serving');
          await expect.poll(async () => (await fs.readFile(marker, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).length).toBe(2);
          state.isShuttingDown = true;
          await state.openCodeProcess.close();
          await rejected;
        } else if (failure === 'startup-timeout' || failure === 'invalid-readiness') {
          await expect(runtime.startOpenCode()).rejects.toThrow('Timeout waiting for OpenCode');
        } else {
          await expect(runtime.startOpenCode()).rejects.toThrow('fixture health failure');
        }
        const pids = (await fs.readFile(marker, 'utf8')).trim().split('\n').map(Number);
        expect(pids).toHaveLength(['none', 'stdio-readiness', 'shutdown-during-startup'].includes(failure) ? 2 : 4);
        await expect.poll(() => pids.filter(alive), { timeout: 3000 }).toEqual([]);
        const records = await fs.readdir(path.join(root, 'registry')).catch(() => []);
        if (process.platform === 'darwin') expect(records).toHaveLength(pids.length / 2);
        else expect(records).toEqual([]);
      } finally {
        const pids = (await fs.readFile(marker, 'utf8').catch(() => '')).trim().split('\n').map(Number).filter((pid) => pid > 0);
        for (const pid of pids.reverse()) {
          if (!alive(pid)) continue;
          try { process.kill(pid, 'SIGKILL'); } catch { /* already exited */ }
        }
        await fs.rm(root, { recursive: true, force: true });
      }
    }, 15_000);
  }
});

describe.skipIf(process.platform === 'win32')('managed OpenCode restart', () => {
  it.each(['connected client', 'replacement listener'])('leaves a %s on the fixed port running', async (peerKind) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-port-'));
    const worker = path.join(root, 'opencode-fixture.cjs');
    await fs.writeFile(worker, `
      const port = Number(process.argv.at(-1));
      require('node:net').createServer().listen(port, '127.0.0.1', () => console.log('server listening on http://127.0.0.1:' + port));
    `);
    const within = () => ({ signal: AbortSignal.timeout(5_000) });
    const state = { openCodeWorkingDirectory: root, openCodePort: null };
    const reservation = createServer();
    let peer;
    let peerExit;
    let peerLines;
    try {
      reservation.listen(0, '127.0.0.1');
      await once(reservation, 'listening', within());
      const port = reservation.address().port;
      await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
      const runtime = createRuntime(async () => true, state, {
        env: { ENV_CONFIGURED_OPENCODE_PORT: port, ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1' },
        resolveManagedOpenCodeLaunchSpec: () => ({ binary: process.execPath, args: [worker] }),
        setOpenCodePort: (value) => { state.openCodePort = value; },
      });
      const managed = await runtime.startOpenCode();
      const listener = peerKind === 'replacement listener';
      const startPeer = async () => {
        peer = spawn(process.execPath, ['-e', `
          const net = require('node:net');
          const options = { port: ${port}, host: '127.0.0.1' };
          const splitWrite = (stream, message, finish) => {
            stream.write(message.slice(0, 1));
            setTimeout(() => finish.call(stream, message.slice(1)), 20);
          };
          const ready = () => {
            process.stdin.on('data', () => splitWrite(process.stdout, process.pid + '\\n', process.stdout.write));
            splitWrite(process.stdout, 'ready\\n', process.stdout.write);
          };
          if (${listener}) net.createServer((socket) => splitWrite(socket, String(process.pid), socket.end)).listen(options, ready);
          else net.connect({ ...options, allowHalfOpen: true }, ready);
        `], { stdio: ['pipe', 'pipe', 'inherit'] });
        peer.stdin.on('error', () => {});
        peerExit = new Promise((resolve) => peer.once('close', resolve));
        peerLines = createInterface({ input: peer.stdout });
        expect((await once(peerLines, 'line', within()))[0]).toBe('ready');
        await checkPeer();
      };
      const checkPeer = async () => {
        expect(alive(peer.pid)).toBe(true);
        const response = once(peerLines, 'line', within());
        peer.stdin.write('\n');
        expect((await response)[0]).toBe(String(peer.pid));
        if (listener) {
          const socket = connect({ port, host: '127.0.0.1', ...within() });
          try {
            socket.setEncoding('utf8');
            let reply = '';
            for await (const chunk of socket) reply += chunk;
            expect(reply).toBe(String(peer.pid));
          } finally {
            socket.destroy();
          }
        }
      };

      if (listener) {
        await expect(runtime.restartOpenCode('test-port-conflict', { whileStopped: startPeer })).rejects.toThrow('EADDRINUSE');
      } else {
        // Keep the socket half-open so the old by-port sweep would find this client.
        await startPeer();
        await runtime.restartOpenCode();
        expect(state.openCodeProcess.pid).not.toBe(managed.pid);
      }
      expect(alive(managed.pid)).toBe(false);
      await checkPeer();
      // Keep the additional evidence where lsof is installed. All other errors are test failures.
      try {
        const matches = execFileSync('lsof', ['-ti', `:${port}`], { encoding: 'utf8' });
        expect(matches.split('\n')).toContain(String(peer.pid));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    } finally {
      state.isShuttingDown = true;
      reservation.close();
      peerLines?.close();
      peer?.kill('SIGKILL');
      try {
        await peerExit;
        await state.openCodeProcess?.close();
      } finally {
        await fs.rm(root, { recursive: true, force: true });
      }
    }
  }, 30_000);
});

describe.skipIf(process.platform !== 'linux')('surviving managed OpenCode server', () => {
  const linux = ['busy', 'old app', 'old OpenCode version', 'different binary', 'changed config', 'removed variable', 'dies during probe', 'dies after recovery', 'unavailable during probe', 'concurrent startup', 'different listener', 'moved desktop listener', 'reused PID', 'legacy record', 'binary wrapper', 'IPv6 localhost'];
  const darwin = ['busy', 'titled process', 'old OpenCode version', 'different binary', 'changed config', 'reused PID', 'legacy record', 'redacted environment', 'wrong credential', 'unverified listener', 'unreadable birth after probe', 'unreadable birth during restart', 'binary wrapper', 'IPv6 localhost'];
  for (const [platform, scenarios] of [['linux', linux], ['darwin', darwin]]) for (const scenario of scenarios) {
    it(`recovers safely on ${platform} with ${scenario}`, async () => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-adopt-'));
      const worker = path.join(root, 'opencode-fixture.cjs');
      const bindAddress = scenario === 'IPv6 localhost' ? '::1' : '127.0.0.1';
      const authority = scenario === 'IPv6 localhost' ? '[::1]' : '127.0.0.1';
      const deadOwner = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
      const ownerExit = once(deadOwner, 'exit');
      const states = [];
      let original;
      try {
        const desktopRegistryId = scenario === 'different listener' ? undefined : 'd'.repeat(64);
        const desktopEnv = { OPENCHAMBER_RUNTIME: 'desktop', OPENCHAMBER_DESKTOP_REGISTRY_ID: desktopRegistryId };
        let redactEnvironment = scenario === 'redacted environment';
        let omitListener = scenario === 'unverified listener';
        let unreadableBirth = false;
        let failAfterProbe = scenario === 'unreadable birth after probe';
        if (platform === 'darwin') {
          const helperDirectory = path.join(root, 'opencode-server');
          await fs.mkdir(helperDirectory);
          await fs.writeFile(path.join(helperDirectory, 'opencode-process-probe'), '#!/bin/sh\nprintf "locked\\n"\n/bin/cat >/dev/null\n', { mode: 0o700 });
        }
        const readDarwinProcess = async (_helper, [mode, targetPid]) => {
          const pid = Number(targetPid);
          if (mode === 'identity') {
            if (unreadableBirth && pid === original?.pid) {
              unreadableBirth = false;
              throw new Error('transient process reader failure');
            }
            const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8');
            const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
            // `X` shows for a moment while this process reaps the worker. Read
            // as alive, it made a stopped worker look like it survived.
            const state = fields[0] === 'Z' || fields[0] === 'X' ? 'Z' : 'L';
            return { stdout: Buffer.from(`${state}12345678-1234-1234-1234-123456789abc:${fields[19]}:123456\n`) };
          }
          const rawEnvironment = await fs.readFile(`/proc/${pid}/environ`, 'utf8');
          const execPath = await fs.readlink(`/proc/${pid}/exe`);
          const workDirectory = await fs.readlink(`/proc/${pid}/cwd`);
          const families = omitListener ? 0 : bindAddress === '::1' ? 2 : 1;
          const args = Buffer.from([3, 0, 0, 0]);
          const workerEnv = scenario === 'wrong credential' ? rawEnvironment.replaceAll('PASSWORD=fixture-only\0', 'PASSWORD=wrong\0') : rawEnvironment;
          if (failAfterProbe) {
            failAfterProbe = false;
            unreadableBirth = true;
          }
          return { stdout: Buffer.concat([
            Buffer.from(`${execPath}\0${workDirectory}\0${families}\0`),
            args,
            Buffer.from(`${execPath}\0\0${scenario === 'titled process' ? `OpenCode${'\0'.repeat(290)}` : 'opencode\0serve\0OPENCODE_PASSWORD=argv-is-not-env\0'}${redactEnvironment ? '\0' : `${workerEnv}\0`}`),
          ]) };
        };
        const createRegistry = () => {
          const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
          Object.defineProperty(process, 'platform', { value: platform, configurable: true });
          try {
            return createWebManagedProcessRegistry(root, desktopEnv, { resourcesPath: root, readDarwinProcess });
          } finally {
            Object.defineProperty(process, 'platform', originalPlatform);
          }
        };
        await fs.writeFile(worker, `
          const http = require('node:http');
          const fs = require('node:fs');
          const port = Number(process.argv.at(-1));
          const credential = 'Basic ' + Buffer.from('opencode:' + process.env.OPENCODE_PASSWORD).toString('base64');
          const server = http.createServer((req, res) => {
            if (req.headers.authorization !== credential) { res.writeHead(401).end(); return; }
            const control = fs.readFileSync('probe-control', 'utf8');
            if (control === process.pid + ':die') process.kill(process.pid, 'SIGKILL');
            if (control === process.pid + ':unavailable') { res.writeHead(503).end(); return; }
            const version = control === process.pid + ':old' ? '2.4.2' : '2.4.3';
            const data = req.url === '/api/session/active' ? [{ id: 'working-turn' }] : { version };
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
          });
          server.listen(port, ${JSON.stringify(bindAddress)}, () => console.log('server listening on http://${authority}:' + port));
        `);
        const probeControl = path.join(root, 'probe-control');
        await fs.writeFile(probeControl, '');
        await fs.symlink(process.execPath, path.join(root, 'other-node'));
        const wrapper = path.join(root, 'wrapper');
        await fs.writeFile(wrapper, `#!/bin/sh\nexport OPENCODE_DISABLE_AUTOUPDATE=1\nexec '${process.execPath}' "$@"\n`, { mode: 0o700 });
        const makeRuntime = ({ beforeCrash = false, listener = 3000, fixedPort = null } = {}) => {
          const state = { openCodeWorkingDirectory: root, openCodePort: null };
          states.push(state);
          let password = 'different-in-the-new-host';
          const endpoint = () => state.openCodeBaseUrl ?? `http://${authority}:${state.openCodePort}`;
          const auth = () => ({ Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` });
          const version = beforeCrash && scenario === 'old OpenCode version' ? '2.4.2' : '2.4.3';
          const callbackUrl = `http://127.0.0.1:${listener}/api/openchamber/agent-tool`;
          const runtime = createRuntime(async () => true, state, {
            managedProcessRegistry: createRegistry(),
            env: { ENV_CONFIGURED_OPENCODE_PORT: fixedPort, ENV_CONFIGURED_OPENCODE_HOSTNAME: scenario === 'IPv6 localhost' ? 'localhost' : '127.0.0.1' },
            resolveManagedOpenCodeLaunchSpec: () => ({
              binary: scenario === 'binary wrapper' ? wrapper : !beforeCrash && scenario === 'different binary' ? path.join(root, 'other-node') : process.execPath,
              args: [worker],
            }),
            checkOpenCodeBinary: async () => version,
            getManagedOpenCodeEnv: async () => ({ OPENCHAMBER_AGENT_TOOL_URL: callbackUrl, OPENCHAMBER_AGENT_TOOL_TOKEN: 'a'.repeat(43) }),
            getUserEnvironment: () => ({
              ...(beforeCrash && scenario === 'removed variable' && { FIXTURE_PROVIDER_ENDPOINT: 'removed' }),
              ...(platform === 'darwin' && { FIXTURE_ENV_VALUE: 'a value with spaces\nX=Y' }),
            }),
            ensureLocalOpenCodeServerPassword: async () => (password = 'fixture-only'),
            managedAdoption: {
              appVersion: beforeCrash && scenario === 'old app' ? '2.7.0' : '2.8.1',
              configuredPassword: null,
              callbackUrl: () => callbackUrl,
              instanceId: String(process.pid),
              instanceDirectory: () => root,
              matchesConfig: async () => scenario !== 'changed config',
              restore: ({ password: originalPassword, callbackToken }) => {
                password = originalPassword;
                expect(callbackToken).toBe('a'.repeat(43));
              },
            },
            setOpenCodePort: (port) => { state.openCodePort = port; },
            buildOpenCodeUrl: (route) => `${endpoint()}${route}`,
            getOpenCodeAuthHeaders: auth,
          });
          return { runtime, state, active: () => fetch(`${endpoint()}/api/session/active`, { headers: auth() }) };
        };
        const first = makeRuntime({ beforeCrash: true });
        original = await first.runtime.startOpenCode();
        const port = first.state.openCodePort;
        const entryPath = path.join(root, 'managed-opencode', desktopRegistryId ? `desktop-${desktopRegistryId}` : 'desktop', `${original.pid}.json`);
        const rawEntry = await fs.readFile(entryPath, 'utf8');
        expect(rawEntry).not.toContain('fixture-only');
        expect(rawEntry).not.toContain('a'.repeat(43));
        const entry = JSON.parse(rawEntry);
        await ownerExit;
        await fs.writeFile(entryPath, JSON.stringify({
          ...entry, ownerPid: deadOwner.pid,
          ...(scenario === 'reused PID' && { identity: 'stale-birth-identity' }),
          ...(scenario === 'legacy record' && { identity: undefined }),
        }));
        if (scenario === 'dies during probe') await fs.writeFile(probeControl, `${original.pid}:die`);
        if (scenario === 'unavailable during probe') await fs.writeFile(probeControl, `${original.pid}:unavailable`);
        if (scenario === 'old OpenCode version') await fs.writeFile(probeControl, `${original.pid}:old`);
        if (scenario === 'reused PID') {
          const recovery = await createRegistry().recoverOrphanedProcess(async () => null, {
            requestedPort: port, callbackUrl: 'http://127.0.0.1:3001/api/openchamber/agent-tool',
          });
          expect(recovery.portOwnedByAnotherListener).toBe(false);
          expect(alive(original.pid)).toBe(true);
        }

        const next = makeRuntime(scenario === 'moved desktop listener' ? { listener: 3001, fixedPort: port } : {});
        if (scenario === 'concurrent startup' || scenario === 'different listener') {
          const differentListener = scenario === 'different listener';
          const contender = makeRuntime({ listener: differentListener ? 3001 : 3000, fixedPort: differentListener ? port : null });
          if (differentListener) {
            await contender.runtime.bootstrapOpenCodeAtStartup();
            expect(contender.state.lastOpenCodeError).toContain(`port ${port} is reserved`);
          }
          await Promise.all([next.runtime.bootstrapOpenCodeAtStartup(), contender.runtime.bootstrapOpenCodeAtStartup()]);
          expect([next.state.openCodeProcess?.pid, contender.state.openCodeProcess?.pid].filter(pid => pid === original.pid)).toHaveLength(1);
          expect(JSON.parse(await fs.readFile(entryPath, 'utf8')).ownerPid).toBe(process.pid);
        } else {
          await next.runtime.bootstrapOpenCodeAtStartup();
          const retried = ['unavailable during probe', 'redacted environment', 'unverified listener', 'unreadable birth after probe'].includes(scenario);
          if (retried) {
            expect(next.state.openCodeProcess).toBeUndefined();
            expect(alive(original.pid)).toBe(true);
            expect(JSON.parse(await fs.readFile(entryPath, 'utf8')).ownerPid).toBe(deadOwner.pid);
            redactEnvironment = false;
            omitListener = false;
            await fs.writeFile(probeControl, '');
            await next.runtime.bootstrapOpenCodeAtStartup();
          }
          if (scenario === 'dies during probe' && !next.state.isOpenCodeReady) {
            await expect.poll(() => alive(original.pid)).toBe(false);
            await next.runtime.bootstrapOpenCodeAtStartup();
          }
          expect(next.state.isOpenCodeReady).toBe(true);
          if (scenario === 'unreadable birth during restart') {
            expect(next.state.openCodeProcess.pid).toBe(original.pid);
            unreadableBirth = true;
            let stoppedTaskRan = false;
            const whileStopped = async () => { stoppedTaskRan = true; };
            await expect(next.runtime.restartOpenCode('fixture-restart', { whileStopped })).rejects.toThrow('process identity');
            expect(stoppedTaskRan).toBe(false);
            expect(next.state.openCodeProcess.pid).toBe(original.pid);
            expect(next.state.isOpenCodeReady).toBe(true);
            expect(await (await next.active()).json()).toEqual([{ id: 'working-turn' }]);
            await next.runtime.restartOpenCode('fixture-retry', { whileStopped });
            expect(stoppedTaskRan).toBe(true);
            expect(next.state.openCodeProcess.pid).not.toBe(original.pid);
            expect(alive(original.pid)).toBe(false);
          } else if (scenario === 'dies after recovery') {
            expect(next.state.openCodeProcess.pid).toBe(original.pid);
            process.kill(original.pid, 'SIGKILL');
            await expect.poll(() => alive(original.pid)).toBe(false);
            await next.runtime.triggerHealthCheck();
            expect(next.state.openCodeProcess.pid).not.toBe(original.pid);
            expect(next.state.isOpenCodeReady).toBe(true);
          } else if (retried || ['busy', 'titled process', 'binary wrapper', 'IPv6 localhost'].includes(scenario)) {
            expect(next.state.openCodeProcess.pid).toBe(original.pid);
            expect(next.state.openCodePort).toBe(port);
            expect(await (await next.active()).json()).toEqual([{ id: 'working-turn' }]);
            await next.runtime.triggerHealthCheck();
            expect(next.state.openCodeProcess.pid).toBe(original.pid);
            await next.state.openCodeProcess.close();
            await expect.poll(() => alive(original.pid)).toBe(false);
            expect((await fs.readdir(path.dirname(entryPath))).filter(file => file.endsWith('.json'))).toEqual([]);
          } else {
            expect(next.state.openCodeProcess.pid).not.toBe(original.pid);
            await expect.poll(() => alive(original.pid)).toBe(scenario === 'reused PID' || scenario === 'legacy record');
          }
        }
      } finally {
        await Promise.all(states.slice(1).map(state => state.openCodeProcess?.close()));
        await original?.close();
        await fs.rm(root, { recursive: true, force: true });
      }
    }, 15_000);
  }
});
