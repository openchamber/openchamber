import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const scenario = process.env.OPENCHAMBER_SSH_LOGIN_TEST;
const PASSWORD = 'invented-ssh-password';

if (!scenario) {
  for (const [name, mode] of [
    ['the right machine gets the saved SSH password and connects', 'right'],
    ['another machine on the remote port gets no saved SSH password', 'taken'],
    ['a reconnect that finds another machine sends nothing, and the right one signs in again', 'reconnect'],
    ['a machine that takes the forwarded port after the remote check gets nothing', 'tunnel-taken'],
    ['a machine that takes the port during sign-in does not get the session cookie', 'cookie-taken'],
    ['a server that names itself late still signs in', 'slow'],
    ['a remote host without curl connects and checks the machine through the tunnel', 'no-curl'],
    ['a disconnect while the server is still nameless sends nothing', 'cancelled'],
    ['a managed instance pinned to a port another machine took does not send its password', 'managed-taken'],
    ['a changed SSH address forgets the machine and its token, and is learned again', 'moved'],
    ['an address changed during a connect does not take over the old machine', 'moved-while-connecting'],
    ['an instance saved without an identity signs in as before', 'old-entry'],
  ]) {
    test(name, { skip: process.platform === 'win32' }, () => {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-ssh-login-'));
      try {
        const result = spawnSync(process.execPath, [
          '--conditions=openchamber-source',
          '--import', fileURLToPath(new URL('../host-shared/register-sources.mjs', import.meta.url)),
          fileURLToPath(import.meta.url),
        ], {
          env: { PATH: process.env.PATH, HOME: directory, TMPDIR: directory, OPENCHAMBER_SSH_LOGIN_TEST: mode, OPENCHAMBER_DATA_DIR: directory },
          encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL',
        });
        assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
} else {
  const { ElectronSshManager } = await import('./ssh-manager.mjs');
  const { createDesktopMachines } = await import('./desktop-machines.mjs');
  const arrived = [];
  const named = { asked: 0, after: Infinity, onAsked: null };
  const issue = { cookieOnly: false, onSignIn: null };

  const machine = async (name, { nameless = false } = {}) => {
    const server = http.createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      if (body.includes(PASSWORD)) arrived.push(`password -> ${name}`);
      if (request.headers.cookie) arrived.push(`cookie -> ${name}`);
      if (request.headers.authorization) arrived.push(`token -> ${name}`);
      response.setHeader('content-type', 'application/json');
      if (request.url === '/health') {
        named.asked += 1;
        response.end(JSON.stringify(nameless && named.asked <= named.after ? { status: 'ok' } : { status: 'ok', serverId: name, runtime: 'web' }));
        named.onAsked?.();
        return;
      }
      if (request.url === '/auth/session') {
        response.setHeader('set-cookie', 'sid=invented; HttpOnly');
        if (body.includes('issueClientToken')) await issue.onSignIn?.();
        response.end(JSON.stringify(issue.cookieOnly ? { authenticated: true } : { authenticated: true, clientToken: `token-of-${name}`, serverId: name }));
        return;
      }
      response.end(JSON.stringify(request.url === '/api/client-auth/clients'
        ? { token: `token-of-${name}`, serverId: name }
        : { openchamberVersion: '1.2.3', runtime: 'web' }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
  };
  const relayTo = async (port, target) => {
    const server = net.createServer((socket) => {
      const upstream = net.connect(target(), '127.0.0.1');
      socket.pipe(upstream).pipe(socket);
      for (const stream of [socket, upstream]) stream.on('error', () => { socket.destroy(); upstream.destroy(); });
    });
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    return server;
  };

  const a = await machine('server-a', { nameless: scenario === 'slow' || scenario === 'cancelled' });
  const b = await machine('server-b');
  let remote = a;
  let behindTunnel = () => remote;
  const front = await relayTo(0, () => remote);
  const remotePort = front.address().port;

  const settingsFilePath = path.join(process.env.OPENCHAMBER_DATA_DIR, 'settings.json');
  const statuses = [];
  let manager = null;
  const machines = createDesktopMachines({ settingsFilePath, sanitizeSshInstance: (instance) => manager.sanitizeInstance(instance) });
  manager = new ElectronSshManager({ settingsFilePath, appVersion: '1.2.3', emit: (_event, status) => statuses.push(status), store: machines.sshStore });
  const shell = promisify(execFile);
  let remotePath = process.env.PATH;
  if (scenario === 'no-curl') {
    remotePath = path.join(process.env.OPENCHAMBER_DATA_DIR, 'bin');
    mkdirSync(remotePath);
    for (const tool of ['cat', 'mktemp', 'rm', 'uname', 'wget']) symlinkSync((await shell('/bin/sh', ['-c', `command -v ${tool}`])).stdout.trim(), path.join(remotePath, tool));
  }
  const forwards = [];
  manager.dumpSshConfig = async () => '';
  manager.spawnMasterProcess = async () => null;
  manager.waitForMasterReady = async () => undefined;
  manager.stopControlMasterBestEffort = async () => { for (const forward of forwards.splice(0)) forward.close(); };
  manager.spawnMonitor = () => undefined;
  manager.spawnMainForward = async (_parsed, _controlPath, _bindHost, localPort) => {
    forwards.push(await relayTo(localPort, () => behindTunnel()));
    return null;
  };
  manager.remoteOpenChamberCandidates = async () => [{ binPath: '/invented/openchamber', version: '1.2.3' }];
  manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
    if (script.endsWith(' status --json')) return JSON.stringify({ instances: [] });
    if (script.includes(' serve --hostname ')) {
      arrived.push('password -> a started process');
      return String(remotePort);
    }
    return (await shell('/bin/sh', ['-c', script], { env: { PATH: remotePath } })).stdout;
  };

  const instance = (sshCommand = 'ssh box', extra = {}) => ({
    id: 'ssh-a', nickname: 'box', sshCommand,
    remoteOpenchamber: { mode: scenario === 'managed-taken' ? 'managed' : 'external', preferredPort: remotePort },
    auth: { openchamberPassword: { enabled: true, store: 'settings', value: PASSWORD } }, ...extra,
  });
  const host = () => machines.readHosts().find((entry) => entry.id === 'ssh-a');
  const saved = () => [host().serverId, host().clientToken];
  const known = scenario === 'old-entry' ? '' : 'server-a';
  await manager.setInstances({ instances: [instance()] });
  await machines.sshStore.updateHostRuntime('ssh-a', 'box', known ? `http://127.0.0.1:${a}` : 'http://127.0.0.1:1', 'token-old', known);
  if (scenario !== 'old-entry') assert.deepEqual(saved(), ['server-a', 'token-old']);
  arrived.length = 0;
  const other = () => arrived.filter((line) => !line.endsWith('server-a'));
  const refusedOver = async (leaks) => {
    const outcome = await manager.connect('ssh-a').then(() => 'connected', (error) => error.message);
    assert.deepEqual(leaks(), []);
    assert.match(outcome, different);
  };
  const different = /A different OpenChamber answers at this address now/;

  if (scenario === 'right') {
    await manager.connect('ssh-a');
    assert.equal(arrived.filter((line) => line === 'password -> server-a').length, 2);
    assert.deepEqual(other(), []);
    assert.equal(statuses.at(-1).phase, 'ready');
    assert.deepEqual(saved(), ['server-a', 'token-of-server-a']);
  } else if (scenario === 'taken' || scenario === 'managed-taken') {
    remote = b;
    await refusedOver(() => arrived);
    assert.match(statuses.findLast((status) => status.phase === 'error').detail, different);
    assert.deepEqual(saved(), ['server-a', 'token-old']);
  } else if (scenario === 'reconnect') {
    await manager.connect('ssh-a');
    remote = b;
    arrived.length = 0;
    const { reconnectAfterDrop } = await import('./ssh-connect-attempts.mjs');
    await reconnectAfterDrop(manager, 'ssh-a', 'the tunnel dropped');
    assert.deepEqual(arrived, []);
    assert.deepEqual(saved(), ['server-a', 'token-of-server-a']);
    remote = a;
    await manager.connect('ssh-a');
    assert.equal(statuses.at(-1).phase, 'ready');
    assert.deepEqual(other(), []);
  } else if (scenario === 'tunnel-taken') {
    behindTunnel = () => b;
    await refusedOver(other);
    assert.deepEqual(saved(), ['server-a', 'token-old']);
  } else if (scenario === 'no-curl') {
    await manager.connect('ssh-a');
    assert.deepEqual(arrived, ['password -> server-a']);
    remote = b;
    arrived.length = 0;
    await refusedOver(() => arrived);
  } else if (scenario === 'cookie-taken') {
    issue.cookieOnly = true;
    issue.onSignIn = () => { remote = b; };
    await refusedOver(other);
    issue.onSignIn = null;
    remote = a;
    await manager.connect('ssh-a');
    assert.deepEqual(saved(), ['server-a', 'token-of-server-a']);
  } else if (scenario === 'slow') {
    named.after = named.asked + 3;
    await manager.connect('ssh-a');
    assert.deepEqual(other(), []);
    assert.deepEqual(saved(), ['server-a', 'token-of-server-a']);
  } else if (scenario === 'cancelled') {
    manager.ensureRemoteServer = async () => ({ remotePort, startedByUs: false, ownsRemoteServer: false, remoteBinPath: null });
    const waiting = Promise.withResolvers();
    const start = named.asked;
    named.onAsked = () => { if (named.asked >= start + 5) waiting.resolve(); };
    const attempt = assert.rejects(manager.connect('ssh-a'), /cancelled/);
    await waiting.promise;
    await manager.disconnect('ssh-a');
    named.after = 0;
    await attempt;
    assert.deepEqual(arrived, []);
  } else if (scenario === 'moved') {
    await manager.setInstances({ instances: [instance('ssh box', { nickname: 'renamed', localForward: { preferredLocalPort: 45_555 } })] });
    assert.deepEqual(saved(), ['server-a', 'token-old']);
    await manager.setInstances({ instances: [instance('ssh elsewhere')] });
    assert.deepEqual(saved(), [undefined, undefined]);
    remote = b;
    await manager.connect('ssh-a');
    assert.ok(!arrived.some((line) => line.startsWith('token')));
    assert.deepEqual(saved(), ['server-b', 'token-of-server-b']);
    remote = a;
    arrived.length = 0;
    await refusedOver(() => arrived);
  } else if (scenario === 'moved-while-connecting') {
    issue.onSignIn = () => machines.sshStore.setInstances([manager.sanitizeInstance(instance('ssh elsewhere'))]);
    await assert.rejects(manager.connect('ssh-a'), /address changed while connecting/);
    assert.deepEqual(saved(), [undefined, undefined]);
  } else {
    remote = b;
    assert.equal(host().serverId, undefined);
    await manager.connect('ssh-a');
    assert.equal(arrived.filter((line) => line === 'password -> server-b').length, 2);
  }
  process.exit(0);
}
