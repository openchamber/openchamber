import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { managedOpenCodeProxyEnv, managedOpenCodeSpawnEnv, nodeHonorsProxyEnv } from './managed-proxy-env.js';

const listen = async (handler) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
};

const runChild = async (env, program) => {
  const child = spawn(process.execPath, ['-e', program], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const [code] = await once(child, 'close');
  return { code, stdout: stdout.trim(), stderr };
};

describe('the managed OpenCode child behind a proxy', () => {
  const servers = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });

  const startStand = async () => {
    const proxied = [];
    const target = http.createServer((request, response) => response.end(`through the proxy: ${request.url}`));
    const proxy = await listen((request, response) => {
      proxied.push(request.url);
      response.end(`through the proxy: ${request.url}`);
    });
    proxy.on('connect', (request, socket) => {
      proxied.push(`CONNECT ${request.url}`);
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      target.emit('connection', socket);
    });
    const direct = [];
    const local = await listen((request, response) => {
      direct.push(request.url);
      response.end('direct');
    });
    servers.push(proxy, local, target);
    const program = `(async () => {
      const outbound = await fetch('http://models.proxy-test.invalid/v1/chat').then((r) => r.text(), (error) => 'failed: ' + (error.cause?.code ?? error.message));
      const loopback = await fetch('http://127.0.0.1:${local.address().port}/agent-tool').then((r) => r.text());
      console.log(JSON.stringify({ outbound, loopback }));
    })()`;
    return { proxied, direct, proxyUrl: `http://127.0.0.1:${proxy.address().port}`, program };
  };

  it.skipIf(!nodeHonorsProxyEnv(process.versions.node))('sends its outbound requests through the proxy and keeps loopback direct', async () => {
    const stand = await startStand();
    const { env } = managedOpenCodeSpawnEnv({ PATH: process.env.PATH, http_proxy: stand.proxyUrl }, {
      wrapperType: 'bundled-server',
      nodeVersion: process.versions.node,
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    const result = await runChild(env, stand.program);
    expect(result.code, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ outbound: 'through the proxy: /v1/chat', loopback: 'direct' });
    expect(stand.proxied).toEqual(['CONNECT models.proxy-test.invalid:80']);
    expect(stand.direct).toEqual(['/agent-tool']);
  });

  it('the same child without the flag would bypass the proxy', async () => {
    const stand = await startStand();
    const { env } = managedOpenCodeSpawnEnv({ PATH: process.env.PATH, http_proxy: stand.proxyUrl }, { wrapperType: 'bundled-server', nodeVersion: process.versions.node });
    expect(env.NODE_USE_ENV_PROXY).toBe('1');
    const unflagged = { ...env };
    delete unflagged.NODE_USE_ENV_PROXY;
    const result = await runChild(unflagged, stand.program);
    expect(JSON.parse(result.stdout).outbound).toMatch(/^failed/);
    expect(stand.proxied).toEqual([]);
  });

  it('keeps loopback in NO_PROXY and adds nothing when no proxy is set', () => {
    expect(managedOpenCodeProxyEnv({ PATH: '/bin' }, { usesNode: true, nodeVersion: '24.22.1' })).toEqual({ env: {}, proxy: { state: 'none' } });
    const { env, proxy } = managedOpenCodeProxyEnv({ HTTPS_PROXY: 'http://corp:3128', NO_PROXY: 'corp.local' }, { usesNode: false, nodeVersion: null });
    expect(proxy).toEqual({ state: 'env' });
    expect(env).toEqual({ NO_PROXY: 'corp.local,localhost,127.0.0.1,::1', no_proxy: 'corp.local,localhost,127.0.0.1,::1' });
  });

  it('on a Node that cannot use the proxy, says so instead of going direct quietly', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { env, proxy } = managedOpenCodeSpawnEnv({ HTTP_PROXY: 'http://corp:3128' }, { wrapperType: 'bundled-server', nodeVersion: '22.16.0' });
    expect(proxy).toEqual({ state: 'unsupported-node', nodeVersion: '22.16.0' });
    expect(env.NODE_USE_ENV_PROXY).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Node 22.16.0'));
  });

  it('knows which Node versions read the proxy from the environment', () => {
    expect(['22.16.0', '22.20.9', '23.11.0', '24.4.1', null].map(nodeHonorsProxyEnv)).toEqual([false, false, false, false, false]);
    expect(['22.21.0', 'v24.5.0', '24.22.1', '25.0.0'].map(nodeHonorsProxyEnv)).toEqual([true, true, true, true]);
  });
});
