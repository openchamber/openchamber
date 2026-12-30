import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolveBunExecutable } from '../../../../scripts/lib/bun-executable.mjs';

import { applyOutboundProxyFromEnv, isProxiedByEnv, outboundProxyUrlSchema, resolveOutboundProxyEnv } from './outbound-proxy.js';

describe('outboundProxyUrlSchema', () => {
  it.each([
    ['  https://PROXY.example:8443/  ', 'https://proxy.example:8443'],
    ['http://[::1]:7890', 'http://[::1]:7890'],
    ['', ''],
    ['socks5://proxy.example', undefined],
    ['http://user:password@proxy.example', undefined],
    ['http://proxy.example/path', undefined],
    ['http://proxy.example?query', undefined],
    ['http://proxy.example:65536', undefined],
  ])('parses %s', (input, expected) => {
    expect(outboundProxyUrlSchema.safeParse(input).data).toBe(expected);
  });
});

describe('resolveOutboundProxyEnv', () => {
  it('is null without a proxy', () => {
    expect(resolveOutboundProxyEnv({ NO_PROXY: 'internal.example' })).toBeNull();
  });

  it('lets an empty variable fall back to the other spelling and keeps a bypass-all list', () => {
    expect(resolveOutboundProxyEnv({ HTTPS_PROXY: '', https_proxy: 'http://proxy:7897' })).toEqual({
      HTTPS_PROXY: 'http://proxy:7897',
      NO_PROXY: 'localhost,127.0.0.1,::1',
    });
    expect(resolveOutboundProxyEnv({ HTTP_PROXY: 'http://proxy:3128', NO_PROXY: '*' })).toEqual({ HTTP_PROXY: 'http://proxy:3128', NO_PROXY: '*' });
  });

  it('reads either case and always bypasses loopback', () => {
    expect(resolveOutboundProxyEnv({ https_proxy: 'http://proxy:7897', no_proxy: 'corp.example, 127.0.0.1' })).toEqual({
      HTTPS_PROXY: 'http://proxy:7897',
      NO_PROXY: 'corp.example,127.0.0.1,localhost,::1',
    });
  });

  it.each([
    ['localhost,127.0.0.1,::1', 'localhost,127.0.0.1,::1'],
    ['corp.example,[::1],[fd00::1],.internal:8080', 'corp.example,[fd00::1],.internal:8080,localhost,127.0.0.1,::1'],
    ['[::1],*', '*'],
  ])('keeps the bracketed loopback that httpx rejects out of NO_PROXY=%s', (noProxy, expected) => {
    expect(resolveOutboundProxyEnv({ HTTP_PROXY: 'http://127.0.0.1:2051', NO_PROXY: noProxy }).NO_PROXY).toBe(expected);
  });
});

it('sees an https request go through a proxy named only in HTTP_PROXY, as fetch does', () => {
  const env = { HTTP_PROXY: 'http://proxy:3128', NO_PROXY: 'corp.example' };
  expect(isProxiedByEnv(new URL('https://studio.example/'), env)).toBe(true);
  expect(isProxiedByEnv(new URL('https://git.corp.example/'), env)).toBe(false);
  expect(isProxiedByEnv(new URL('http://studio.example/'), { HTTPS_PROXY: 'http://proxy:3128' })).toBe(false);
});

it('scopes the saved proxy to eligible Bun requests and keeps the launch proxy', () => {
  const moduleUrl = new URL('./outbound-proxy.js', import.meta.url).href;
  const runtimeUrl = new URL('./outbound-proxy-runtime.js', import.meta.url).href;
  const timeoutUrl = new URL('./shared/request-timeout.js', import.meta.url).href;
  const result = spawnSync(resolveBunExecutable(), ['--eval', `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { spawnSync } from 'node:child_process';
    import { networkInterfaces } from 'node:os';
    import { fetchWithOutboundProxy } from ${JSON.stringify(moduleUrl)};
    import { applyOutboundProxyAtStartup, applyOutboundProxySetting } from ${JSON.stringify(runtimeUrl)};
    import { fetchWithRequestTimeout } from ${JSON.stringify(timeoutUrl)};
    const seen = [];
    const listen = async (name) => {
      const proxy = http.createServer((req, res) => { seen.push(name); res.end('proxy'); });
      proxy.on('connect', (req, socket) => {
        seen.push(name);
        socket.end('HTTP/1.1 502 Bad Gateway\\r\\nContent-Length: 0\\r\\nConnection: close\\r\\n\\r\\n');
      });
      await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      return { proxy, url: 'http://127.0.0.1:' + proxy.address().port };
    };
    const inherited = await listen('environment');
    const configured = await listen('settings');
    const dead = await listen('dead');
    await new Promise((resolve) => dead.proxy.close(resolve));
    const local = http.createServer((req, res) => { seen.push('direct'); res.end('direct'); });
    await new Promise((resolve) => local.listen(0, '0.0.0.0', resolve));
    for (const key of Object.keys(process.env)) if (/^(https?|all|no)_proxy$/i.test(key)) delete process.env[key];
    process.env.HTTPS_PROXY = inherited.url;
    const probe = (fetchImpl = fetchWithOutboundProxy) =>
      fetchImpl('https://upstream.invalid/', { signal: AbortSignal.timeout(2000) }).catch(() => {});
    await applyOutboundProxyAtStartup(async () => { throw new Error('settings unavailable'); });
    await probe();

    const readChildProxyEnv = () => {
      const child = spawnSync(process.execPath, ['--eval', "console.log(JSON.stringify([process.env.HTTP_PROXY, process.env.HTTPS_PROXY, process.env.NO_PROXY]))"], { encoding: 'utf8', windowsHide: true });
      assert.equal(child.status, 0, child.stderr);
      return JSON.parse(child.stdout);
    };
    const launchProxyEnv = readChildProxyEnv();
    await applyOutboundProxyAtStartup(async () => ({ outboundProxyUrl: configured.url }));
    await probe();
    assert.deepEqual(readChildProxyEnv(), launchProxyEnv);
    await probe(fetch);
    const auditFetch = (input, init) => fetchWithRequestTimeout(fetch, input, init, 360_000);
    await probe(auditFetch);
    process.env.HTTP_PROXY = inherited.url;
    process.env.NO_PROXY = '127.0.0.1';
    assert.equal(await (await auditFetch('http://127.0.0.1:' + local.address().port, { signal: AbortSignal.timeout(2000) })).text(), 'direct');
    delete process.env.HTTP_PROXY;
    delete process.env.NO_PROXY;

    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    await probe();
    await probe(auditFetch);
    delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    await probe();

    delete process.env.NO_PROXY;
    delete process.env.no_proxy;
    applyOutboundProxySetting(dead.url);
    const address = Object.values(networkInterfaces()).flat().find((entry) => entry?.family === 'IPv4' && !entry.internal)?.address ?? '127.0.0.2';
    const localUrl = 'http://' + address + ':' + local.address().port;
    await assert.rejects(() => fetchWithOutboundProxy(localUrl, { signal: AbortSignal.timeout(2000) }));
    assert.equal(await (await fetch(localUrl, { signal: AbortSignal.timeout(2000) })).text(), 'direct');
    assert.equal(await (await fetchWithOutboundProxy('http://127.0.0.1:' + local.address().port)).text(), 'direct');
    applyOutboundProxySetting('');
    await probe();
    assert.deepEqual(seen, ['environment', 'settings', 'environment', 'environment', 'direct', 'environment', 'environment', 'settings', 'direct', 'direct', 'environment']);
    process.exit(0);
  `], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  expect(result.status, result.error?.message ?? result.stderr).toBe(0);
  expect(result.stderr).toContain('Could not read the saved outbound proxy');
});

it('scopes the saved proxy to eligible Node requests and keeps the launch proxy for the rest', () => {
  const moduleUrl = new URL('./outbound-proxy.js', import.meta.url).href;
  const timeoutUrl = new URL('./shared/request-timeout.js', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--import', new URL('../../scripts/register-server-sources.mjs', import.meta.url).href, '--input-type=module', '--eval', `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { applyOutboundProxyFromEnv, fetchWithOutboundProxy, setOutboundProxyUrl } from ${JSON.stringify(moduleUrl)};
    import { fetchWithRequestTimeout } from ${JSON.stringify(timeoutUrl)};
    const seen = [];
    let held = null;
    const listen = async (name) => {
      const proxy = http.createServer((req, res) => { seen.push(name); res.end(); });
      proxy.on('connect', (req, socket) => {
        seen.push(name);
        const refuse = () => socket.end('HTTP/1.1 502 Bad Gateway\\r\\nContent-Length: 0\\r\\nConnection: close\\r\\n\\r\\n');
        if (name === 'settings' && held) {
          const hold = held;
          held = null;
          hold.connected(refuse);
        } else refuse();
      });
      await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      return { proxy, url: 'http://127.0.0.1:' + proxy.address().port };
    };
    const inherited = await listen('environment');
    const configured = await listen('settings');
    const dead = await listen('dead');
    await new Promise((resolve) => dead.proxy.close(resolve));
    const local = http.createServer((req, res) => { seen.push('direct'); res.end('direct'); });
    await new Promise((resolve) => local.listen(0, '127.0.0.1', resolve));
    const auditFetch = (input, init) => fetchWithRequestTimeout(fetch, input, init, 360_000);
    const directAudit = () => auditFetch('http://127.0.0.1:' + local.address().port, { signal: AbortSignal.timeout(10_000) });
    for (const key of Object.keys(process.env)) if (/^(https?|all|no)_proxy$/i.test(key)) delete process.env[key];
    assert.equal(await (await directAudit()).text(), 'direct');
    process.env.HTTP_PROXY = inherited.url;
    process.env.HTTPS_PROXY = inherited.url;
    applyOutboundProxyFromEnv();
    const probe = (fetchImpl = fetchWithOutboundProxy) =>
      fetchImpl('https://upstream.invalid/', { signal: AbortSignal.timeout(10_000) }).catch(() => {});
    await probe();
    setOutboundProxyUrl(configured.url);
    await probe();
    // A plain request that starts while a proxied one is still open keeps the launch proxy.
    const release = new Promise((connected) => { held = { connected }; });
    const proxied = probe();
    // The limit on a probe only bounds a hang: on a starved machine a short one fired before
    // the request reached the proxy, and the wait below then never ended.
    const refuseHeld = await Promise.race([release, proxied.then(() => assert.fail('the proxied request ended before it reached the settings proxy'))]);
    await probe(fetch);
    await probe(auditFetch);
    assert.equal(await (await directAudit()).text(), 'direct');
    refuseHeld();
    await proxied;
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    await probe();
    await probe(auditFetch);
    delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    setOutboundProxyUrl(dead.url);
    await assert.rejects(() => fetchWithOutboundProxy('https://upstream.invalid/', { signal: AbortSignal.timeout(10_000) }));
    setOutboundProxyUrl('');
    await probe();
    assert.deepEqual(seen, ['direct', 'environment', 'settings', 'settings', 'environment', 'environment', 'direct', 'environment', 'environment', 'environment']);
    process.exit(0);
  `], { encoding: 'utf8', timeout: 25_000, windowsHide: true });
  expect(result.status, result.error?.message ?? result.stderr).toBe(0);
});

it('lets a Node request on the previous proxy finish its redirect after the proxy changes', () => {
  const moduleUrl = new URL('./outbound-proxy.js', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--import', new URL('../../scripts/register-server-sources.mjs', import.meta.url).href, '--input-type=module', '--eval', `
    import http from 'node:http';
    import net from 'node:net';
    import assert from 'node:assert/strict';
    import { networkInterfaces } from 'node:os';
    import { fetchWithOutboundProxy, setOutboundProxyUrl } from ${JSON.stringify(moduleUrl)};
    const seen = [];
    const tunnel = async (name) => {
      // Node 26 sends plain HTTP to a proxy as a forward request and HTTPS as CONNECT.
      const proxy = http.createServer((req, res) => {
        seen.push(name + ' ' + new URL(req.url).pathname);
        const upstream = http.request(req.url, { method: req.method, headers: req.headers }, (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        });
        upstream.on('error', () => res.destroy());
        req.pipe(upstream);
      });
      proxy.on('connect', (req, socket, head) => {
        seen.push(name);
        const [host, port] = req.url.split(':');
        const upstream = net.connect(Number(port), host, () => {
          socket.write('HTTP/1.1 200 OK\\r\\n\\r\\n');
          upstream.write(head);
          upstream.pipe(socket);
          socket.pipe(upstream);
        });
        upstream.on('error', () => socket.destroy());
      });
      await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      return 'http://127.0.0.1:' + proxy.address().port;
    };
    const loopback = http.createServer((req, res) => res.end('loopback'));
    await new Promise((resolve) => loopback.listen(0, '::1', resolve));
    let redirectSent;
    const redirected = new Promise((resolve) => { redirectSent = resolve; });
    const target = http.createServer((req, res) => {
      if (req.url === '/loopback') {
        res.writeHead(302, { Location: 'http://[::1]:' + loopback.address().port + '/', Connection: 'close' });
        res.end();
        return;
      }
      if (req.url === '/start') {
        res.writeHead(302, { Location: '/end', Connection: 'close' });
        res.end();
        redirectSent();
        return;
      }
      res.end('done');
    });
    await new Promise((resolve) => target.listen(0, '0.0.0.0', resolve));
    for (const key of Object.keys(process.env)) if (/^(https?|all|no)_proxy$/i.test(key)) delete process.env[key];
    const address = Object.values(networkInterfaces()).flat().find((entry) => entry?.family === 'IPv4' && !entry.internal)?.address ?? '127.0.0.2';
    const base = 'http://' + address + ':' + target.address().port;
    setOutboundProxyUrl(await tunnel('previous'));
    const first = fetchWithOutboundProxy(base + '/start', { signal: AbortSignal.timeout(5000) });
    await redirected;
    setOutboundProxyUrl(await tunnel('next'));
    const second = await fetchWithOutboundProxy(base + '/end', { signal: AbortSignal.timeout(5000) });
    assert.equal(await second.text(), 'done');
    assert.equal(await (await first).text(), 'done');
    // Undici 7 tunnels plain HTTP too, so the proxy sees no path there.
    assert.ok([['next /end', 'previous /end', 'previous /start'], ['next', 'previous', 'previous']]
      .some((expected) => JSON.stringify(seen.sort()) === JSON.stringify(expected)), JSON.stringify(seen));
    // Node 24 would send this redirect to the proxy, which cannot reach it.
    assert.equal(await (await fetchWithOutboundProxy(base + '/loopback', { signal: AbortSignal.timeout(5000) })).text(), 'loopback');
    process.exit(0);
  `], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  expect(result.status, result.error?.message ?? result.stderr).toBe(0);
});

describe('applyOutboundProxyFromEnv', () => {
  it('leaves the process alone without a proxy', () => {
    const setGlobalProxyFromEnv = vi.fn();
    expect(applyOutboundProxyFromEnv({ env: {}, httpModule: { setGlobalProxyFromEnv } })).toBe(false);
    expect(setGlobalProxyFromEnv).not.toHaveBeenCalled();
  });

  it('writes the bare loopback bypass to the environment and the bracket alias to Node global proxy', () => {
    const env = { HTTP_PROXY: 'http://proxy:3128' };
    const setGlobalProxyFromEnv = vi.fn();
    expect(applyOutboundProxyFromEnv({ env, httpModule: { setGlobalProxyFromEnv } })).toBe(true);
    expect(env.NO_PROXY).toBe('localhost,127.0.0.1,::1');
    expect(env.no_proxy).toBe('localhost,127.0.0.1,::1');
    expect(setGlobalProxyFromEnv).toHaveBeenCalledWith({ HTTP_PROXY: 'http://proxy:3128', NO_PROXY: 'localhost,127.0.0.1,::1,[::1]' });
  });

  it('sends fetch through the proxy and keeps loopback direct in a real Node process', () => {
    const moduleUrl = new URL('./outbound-proxy.js', import.meta.url).href;
    const result = spawnSync('node', ['--import', new URL('../../scripts/register-server-sources.mjs', import.meta.url).href, '--input-type=module', '--eval', `
      import http from 'node:http';
      import assert from 'node:assert/strict';
      const seen = [];
      const proxy = http.createServer((req, res) => { seen.push(req.method + ' ' + req.url); res.end(); });
      proxy.on('connect', (req, socket) => { seen.push('proxy ' + req.url); socket.end('HTTP/1.1 502 Bad Gateway\\r\\n\\r\\n'); });
      const local = http.createServer((req, res) => { seen.push('direct'); res.end('ok'); });
      await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      await new Promise((resolve) => local.listen(0, '127.0.0.1', resolve));
      const local6 = http.createServer((req, res) => { seen.push('direct6'); res.end('ok'); });
      await new Promise((resolve) => local6.listen(0, '::1', resolve));
      const { applyOutboundProxyFromEnv } = await import(${JSON.stringify(moduleUrl)});
      assert.equal(applyOutboundProxyFromEnv({ env: { HTTPS_PROXY: 'http://127.0.0.1:' + proxy.address().port, HTTP_PROXY: 'http://127.0.0.1:' + proxy.address().port } }), true);
      // HTTPS tunnels through CONNECT on every Node version; plain HTTP became a
      // forward-proxy request in Node 26.
      await fetch('https://upstream.invalid/usage').catch(() => {});
      await fetch('http://upstream.invalid/usage').catch(() => {});
      assert.equal(await (await fetch('http://127.0.0.1:' + local.address().port + '/')).text(), 'ok');
      assert.equal(await (await fetch('http://[::1]:' + local6.address().port + '/')).text(), 'ok');
      assert.equal(seen.length, 4);
      assert.equal(seen[0], 'proxy upstream.invalid:443');
      assert.ok(seen[1] === 'proxy upstream.invalid:80' || seen[1] === 'GET http://upstream.invalid/usage');
      assert.deepEqual(seen.slice(2), ['direct', 'direct6']);
      process.exit(0);
    `], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
    expect(result.status, result.stderr).toBe(0);
  });
});
