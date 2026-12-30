import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from './cli-args.js';
import { createTunnelCommand } from './commands-tunnel.js';
import { requestJson } from './cli-http.js';
import { getInstanceFilePath, getPidFilePath } from './cli-process.js';
import { hashUiPassword, verifyUiPasswordHash } from '../../server/lib/ui-auth/ui-password-hash.js';

async function withTempOpenChamberDataDir(fn) {
  const previous = process.env.OPENCHAMBER_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-cli-hash-test-'));
  process.env.OPENCHAMBER_DATA_DIR = dir;
  try {
    return await fn(dir);
  } finally {
    if (typeof previous === 'string') process.env.OPENCHAMBER_DATA_DIR = previous;
    else delete process.env.OPENCHAMBER_DATA_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function captureStdout(fn) {
  const originalWrite = process.stdout.write;
  let output = '';
  process.stdout.write = (chunk, encoding, callback) => {
    output += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (typeof encoding === 'function') encoding();
    if (typeof callback === 'function') callback();
    return true;
  };
  try {
    await fn();
    return output;
  } finally {
    process.stdout.write = originalWrite;
  }
}

function spawnOpenChamberLikeProcess() {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'openchamber-idle'], { stdio: 'ignore' });
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

async function startHashAuthMockServer(hash, ownerPid) {
  const requests = [];
  const server = createServer(async (req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.method === 'GET' && req.url === '/api/system/info') {
      sendJson(res, 200, { runtime: 'web', pid: ownerPid });
      return;
    }
    if (req.method === 'GET' && req.url === '/health') {
      res.end('OK');
      return;
    }
    if (req.method === 'POST' && req.url === '/auth/session') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let password = '';
      try {
        password = JSON.parse(raw).password;
      } catch {
        password = '';
      }
      requests.push(`auth:${typeof password === 'string' ? password : ''}`);
      if (typeof password !== 'string' || !verifyUiPasswordHash(password, hash)) {
        sendJson(res, 401, { error: 'Invalid credentials' });
        return;
      }
      sendJson(res, 200, { authenticated: true }, { 'set-cookie': 'oc_ui_session=valid-cookie; Path=/; HttpOnly' });
      return;
    }
    if (req.url?.startsWith('/api/openchamber/tunnel/')) {
      if (req.headers.cookie !== 'oc_ui_session=valid-cookie') {
        sendJson(res, 401, { error: 'UI authentication required', locked: true });
        return;
      }
      if (req.url.startsWith('/api/openchamber/tunnel/check')) {
        sendJson(res, 200, { ok: true, provider: 'ngrok', available: true, version: '1' });
        return;
      }
      if (req.url.startsWith('/api/openchamber/tunnel/status')) {
        sendJson(res, 200, { ok: true, active: false, provider: 'ngrok', mode: 'quick', url: 'https://example.test' });
        return;
      }
      if (req.url.startsWith('/api/openchamber/tunnel/doctor')) {
        sendJson(res, 200, { ok: true, provider: 'ngrok', providerChecks: [], modes: [] });
        return;
      }
      if (req.url.startsWith('/api/openchamber/tunnel/managed-remote-token')) {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (req.url.startsWith('/api/openchamber/tunnel/start')) {
        sendJson(res, 200, { ok: true, provider: 'ngrok', mode: 'quick', url: 'https://example.test' });
        return;
      }
      if (req.url.startsWith('/api/openchamber/tunnel/stop')) {
        sendJson(res, 200, { ok: true });
        return;
      }
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    requests,
    close: async () => {
      if (!server.listening) return;
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

describe('CLI UI password hash handling', () => {
  it('does not replay a stored hash as the sign-in password', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45690;
      const hash = hashUiPassword('secret', { N: 1024 });
      fs.writeFileSync(await getInstanceFilePath(port), JSON.stringify({ port, uiPassword: hash }, null, 2));
      const originalFetch = globalThis.fetch;
      const paths = [];
      globalThis.fetch = async (url) => {
        paths.push(new URL(String(url)).pathname);
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'UI authentication required', locked: true }),
        };
      };
      try {
        const { response } = await requestJson(port, '/api/openchamber/tunnel/status');
        expect(response.status).toBe(401);
        expect(paths).toEqual(['/api/openchamber/tunnel/status']);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it('forwards a plaintext sign-in password through tunnel status, ready, doctor, start and stop', async () => {
    await withTempOpenChamberDataDir(async () => {
      const hash = hashUiPassword('secret', { N: 1024 });
      const owner = spawnOpenChamberLikeProcess();
      const mock = await startHashAuthMockServer(hash, owner.pid);
      fs.writeFileSync(await getPidFilePath(mock.port), String(owner.pid));
      fs.writeFileSync(await getInstanceFilePath(mock.port), JSON.stringify({
        port: mock.port,
        host: '127.0.0.1',
        launchMode: 'daemon',
        uiPassword: hash,
      }, null, 2));
      const runTunnel = (args) => {
        const { options, subcommand, tunnelAction } = parseArgs(['tunnel', ...args]);
        return captureStdout(() => createTunnelCommand({
          serveCommand: async () => { throw new Error('serve should not be called'); },
          stopCommand: async () => true,
          setCancelCleanup: () => {},
          boldText: (text) => text,
          ensureTunnelProfilesMigrated: () => ({ version: 1, profiles: [] }),
        })(options, subcommand, tunnelAction));
      };
      try {
        const common = ['--port', String(mock.port), '--ui-password', 'secret', '--json'];
        const status = JSON.parse(await runTunnel(['status', ...common]));
        expect(status).toMatchObject({
          status: 'ok',
          instances: [{ port: mock.port, status: { active: false, provider: 'ngrok', mode: 'quick' } }],
        });
        const ready = JSON.parse(await runTunnel(['ready', '--provider', 'ngrok', ...common]));
        expect(ready).toMatchObject({ status: 'ok', instances: [{ port: mock.port, result: { available: true } }] });
        const doctor = JSON.parse(await runTunnel(['doctor', '--provider', 'ngrok', ...common]));
        expect(doctor).toMatchObject({ status: 'ok', provider: { id: 'ngrok' } });
        const start = JSON.parse(await runTunnel(['start', '--provider', 'ngrok', '--mode', 'quick', ...common]));
        expect(start).toMatchObject({ status: 'ok', ok: true, url: 'https://example.test' });
        const stop = JSON.parse(await runTunnel(['stop', ...common]));
        expect(stop).toMatchObject({ status: 'ok', instances: [{ port: mock.port, result: { ok: true } }] });
        expect(mock.requests).toContain('auth:secret');
        expect(mock.requests).not.toContain(`auth:${hash}`);
      } finally {
        owner.kill('SIGKILL');
        await mock.close();
      }
    });
  });
});
