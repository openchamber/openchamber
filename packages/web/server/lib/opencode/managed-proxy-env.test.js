import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { dropOverriddenProxyVariables, managedOpenCodeProxyEnv, managedOpenCodeSpawnEnv, nodeHonorsProxyEnv, sameProxyValue } from './managed-proxy-env.js';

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
    const ipv6 = http.createServer((request, response) => {
      direct.push(`[::1]${request.url}`);
      response.end('direct');
    });
    ipv6.listen(0, '::1');
    await once(ipv6, 'listening');
    servers.push(ipv6);
    servers.push(proxy, local, target);
    const program = `(async () => {
      const outbound = await fetch('http://models.proxy-test.invalid/v1/chat').then((r) => r.text(), (error) => 'failed: ' + (error.cause?.code ?? error.message));
      const loopback = await fetch('http://127.0.0.1:${local.address().port}/agent-tool').then((r) => r.text());
      const loopback6 = await fetch('http://[::1]:${ipv6.address().port}/agent-tool').then((r) => r.text(), (error) => 'failed: ' + (error.cause?.code ?? error.message));
      console.log(JSON.stringify({ outbound, loopback, loopback6 }));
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
    const tunnels = Number(process.versions.undici.split('.')[0]) < 8;
    const path = tunnels ? '/v1/chat' : 'http://models.proxy-test.invalid/v1/chat';
    expect(JSON.parse(result.stdout)).toEqual({ outbound: `through the proxy: ${path}`, loopback: 'direct', loopback6: 'direct' });
    expect(stand.proxied).toEqual([tunnels ? 'CONNECT models.proxy-test.invalid:80' : path]);
    expect(stand.direct).toEqual(['/agent-tool', '[::1]/agent-tool']);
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
    expect(managedOpenCodeProxyEnv({ PATH: '/bin' }, { wrapperType: 'bundled-server', nodeVersion: '24.22.1' })).toEqual({ env: {}, proxy: { state: 'none' } });
    const { env, proxy } = managedOpenCodeProxyEnv({ HTTPS_PROXY: 'http://corp:3128', NO_PROXY: 'corp.local' }, { wrapperType: null });
    expect(proxy).toEqual({ state: 'env' });
    expect(env).toEqual({
      NO_PROXY: 'corp.local,localhost,127.0.0.1,::1,[::1]', no_proxy: 'corp.local,localhost,127.0.0.1,::1,[::1]',
      HTTPS_PROXY: 'http://corp:3128', https_proxy: 'http://corp:3128',
    });
    expect(managedOpenCodeProxyEnv({ HTTP_PROXY: 'http://corp:3128', no_proxy: '*' }, { wrapperType: null }).env.NO_PROXY).toBe('*');
  });

  it('hands the child one proxy in both spellings, the Settings value over an inherited one', () => {
    const { env } = managedOpenCodeSpawnEnv({ https_proxy: 'http://inherited:1', HTTPS_PROXY: 'http://from-settings:2', HTTP_PROXY: '' , http_proxy: 'http://lower:3' }, { wrapperType: null });
    expect([env.HTTPS_PROXY, env.https_proxy, env.HTTP_PROXY, env.http_proxy]).toEqual(['http://from-settings:2', 'http://from-settings:2', 'http://lower:3', 'http://lower:3']);
  });

  it('turns the proxy on for every Node launcher, and warns only where OpenCode itself runs on Node', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(managedOpenCodeSpawnEnv({ HTTP_PROXY: 'http://corp:3128' }, { wrapperType: 'node-launcher' }).env.NODE_USE_ENV_PROXY).toBe('1');
    expect(managedOpenCodeSpawnEnv({ HTTP_PROXY: 'http://corp:3128' }, { wrapperType: 'node-shebang' }).env.NODE_USE_ENV_PROXY).toBe('1');
    expect(managedOpenCodeSpawnEnv({ HTTP_PROXY: 'http://corp:3128' }, { wrapperType: 'native-wrapper' }).env.NODE_USE_ENV_PROXY).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('on a Node that cannot use the proxy, says so instead of going direct quietly', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { env, proxy } = managedOpenCodeSpawnEnv({ HTTP_PROXY: 'http://corp:3128' }, { wrapperType: 'bundled-server', nodeVersion: '22.16.0' });
    expect(proxy).toEqual({ state: 'unsupported-node', nodeVersion: '22.16.0' });
    expect(env.NODE_USE_ENV_PROXY).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Node 22.16.0'));
  });

  it('lets a proxy set in Settings win in either spelling over an inherited one', () => {
    const inherited = { HTTPS_PROXY: 'http://shell:1', https_proxy: 'http://shell:1', HTTP_PROXY: 'http://shell:2', PATH: '/bin' };
    const merged = { ...dropOverriddenProxyVariables(inherited, { https_proxy: 'http://settings:3' }), https_proxy: 'http://settings:3' };
    const { env } = managedOpenCodeSpawnEnv(merged, { wrapperType: null });
    expect([env.HTTPS_PROXY, env.https_proxy, env.HTTP_PROXY]).toEqual(['http://settings:3', 'http://settings:3', 'http://shell:2']);
  });

  it('treats an empty proxy variable like an absent one when matching a surviving worker', () => {
    expect(sameProxyValue('', undefined)).toBe(true);
    expect(sameProxyValue(undefined, undefined)).toBe(true);
    expect(sameProxyValue('http://corp:3128', undefined)).toBe(false);
    expect(sameProxyValue('localhost', 'localhost,127.0.0.1')).toBe(false);
  });

  it('does not warn about an old Node when everything bypasses the proxy', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { proxy } = managedOpenCodeSpawnEnv({ HTTP_PROXY: 'http://corp:3128', NO_PROXY: '*' }, { wrapperType: 'bundled-server', nodeVersion: '22.16.0' });
    expect(proxy).toEqual({ state: 'env' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('knows which Node versions read the proxy from the environment', () => {
    expect(['22.16.0', '22.20.9', '23.11.0', '24.4.1', null].map(nodeHonorsProxyEnv)).toEqual([false, false, false, false, false]);
    expect(['22.21.0', 'v24.5.0', '24.22.1', '25.0.0'].map(nodeHonorsProxyEnv)).toEqual([true, true, true, true]);
  });
});
