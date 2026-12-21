import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { createConversationRewindProbe } from './conversation-rewind-probe.js';
import { CONVERSATION_ONLY_REWIND_CAPABILITY, openCodeServerCapabilityState } from './server-capabilities.js';

const supported = { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY], pendingCapabilities: [] };
const unsupported = { capabilities: [], pendingCapabilities: [] };
const pending = { capabilities: [], pendingCapabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] };
const stockPaths = { '/api/session/{sessionID}/revert/stage': { post: {} } };
const capablePaths = { ...stockPaths, '/api/session/{sessionID}/revert/conversation-only': { post: {} } };

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); })));
});

const startUpstream = async (paths) => {
  const upstream = { paths, pid: 1, status: 200, gate: null, requests: [] };
  const server = http.createServer(async (req, res) => {
    upstream.requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    if (req.url === '/openapi.json') await upstream.gate;
    const body = req.url === '/api/info' ? { version: '2.6.4', pid: upstream.pid } : { paths: upstream.paths };
    res.writeHead(req.url === '/openapi.json' ? upstream.status : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  return Object.assign(upstream, {
    probe: createConversationRewindProbe(() => ({ baseUrl, headers: { Authorization: 'Basic test' } }), { answerWaitMs: 500 }),
  });
};

const external = { openCodeRunning: true, opencodeBinarySource: 'external', opencodeLaunchWrapperType: null };

describe('active OpenCode server capabilities', () => {
  it.each([
    ['external', external],
    ['shared service', { ...external, opencodeBinarySource: 'shared-service' }],
    ['managed CLI', { ...external, opencodeBinarySource: 'settings', opencodeLaunchWrapperType: 'node-launcher' }],
  ])('asks a running %s upstream with reads only', async (_label, snapshot) => {
    const stock = await startUpstream(stockPaths);
    const capable = await startUpstream(capablePaths);
    expect(await openCodeServerCapabilityState(snapshot, stock.probe)).toEqual(unsupported);
    expect(await openCodeServerCapabilityState(snapshot, capable.probe)).toEqual(supported);
    expect([...stock.requests, ...capable.requests].every(({ method, authorization }) => method === 'GET' && authorization === 'Basic test')).toBe(true);
  });

  it('knows its own bundled process without asking, and nothing before a process is ready', async () => {
    const stock = await startUpstream(stockPaths);
    const bundled = { openCodeRunning: true, opencodeBinarySource: 'bundled', opencodeLaunchWrapperType: 'bundled-server' };
    expect(await openCodeServerCapabilityState(bundled, stock.probe)).toEqual(supported);
    expect(await openCodeServerCapabilityState({ ...bundled, openCodeRunning: false }, stock.probe)).toEqual(pending);
    expect(await openCodeServerCapabilityState(external)).toEqual(pending);
    expect(stock.requests).toEqual([]);
  });

  it('asks again when another process answers at the same address', async () => {
    const upstream = await startUpstream(capablePaths);
    expect(await upstream.probe()).toBe(true);
    expect(await upstream.probe()).toBe(true);
    expect(upstream.requests.filter(({ url }) => url === '/openapi.json')).toHaveLength(1);
    Object.assign(upstream, { paths: stockPaths, pid: 2 });
    expect(await upstream.probe()).toBe(false);
  });

  it('stays pending while the upstream is slow or failing, then settles', async () => {
    const upstream = await startUpstream(capablePaths);
    upstream.status = 503;
    expect(await openCodeServerCapabilityState(external, upstream.probe)).toEqual(pending);
    let open;
    Object.assign(upstream, { status: 200, gate: new Promise((resolve) => { open = resolve; }) });
    expect(await openCodeServerCapabilityState(external, upstream.probe)).toEqual(pending);
    open();
    expect(await openCodeServerCapabilityState(external, upstream.probe)).toEqual(supported);
  });

  it('settles as unsupported when the server publishes no readable route list', async () => {
    const upstream = await startUpstream(capablePaths);
    upstream.status = 404;
    expect(await upstream.probe()).toBe(false);
  });
});
