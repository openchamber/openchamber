// A machine's extensions as the hub hands them to its window: the list trimmed, every file as a download
// that no browser opens as a page, and only the calls a panel needs.

import { Readable } from 'node:stream';

import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerNodeGuestRoutes } from './guests.js';

const NODE = 'a1b2c3d4e5f6';
const ROUTE = `/api/openchamber/nodes/${NODE}/guests`;
const ROW = {
  id: 'print-queue', name: 'Print queue', icon: 'icon.svg', entry: 'panel/index.html',
  capabilities: { requested: ['sessions'], granted: ['sessions'] },
};

const servers = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0)) server.close();
});

const startHub = async (answer, { isHubCaller = false, machinesAllowed = true } = {}) => {
  const sent = [];
  const wanted = [];
  const app = express();
  registerNodeGuestRoutes(app, {
    express,
    blockedMessage: 'blocked',
    isHubCaller: async () => isHubCaller,
    fail: (res, error) => res.status(502).json({ error: error.message }),
    getHost: () => machinesAllowed ? {
      isKnown: async (id) => id === NODE,
      want: (id) => wanted.push(id),
      request: async (id, request) => {
        sent.push({ id, method: request.method ?? 'GET', path: request.path });
        const { status = 200, headers = {}, body } = answer;
        return { status, headers, body: Readable.from([Buffer.from(body?.raw ?? JSON.stringify(body))]) };
      },
    } : null,
  });
  const server = await new Promise((resolve) => { const started = app.listen(0, '127.0.0.1', () => resolve(started)); });
  servers.push(server);
  const ask = (path, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`, body && {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { ask, sent, wanted };
};

describe('a machine\'s extensions on the hub', () => {
  it('lists what a panel needs and leaves the rest of the machine\'s answer behind', async () => {
    const hub = await startHub({ body: { guests: [{ ...ROW, origins: ['https://example.com'], packagePath: '/home/me/ext' }, { id: '../up' }] } });
    const answer = await hub.ask(ROUTE);
    expect(await answer.json()).toEqual({ guests: [ROW] });
    expect(hub.sent).toEqual([{ id: NODE, method: 'GET', path: '/api/guests' }]);
    expect(hub.wanted).toEqual([NODE]);
  });

  it('lists the rules of links, tool cards and logos, and drops those no extension could declare', async () => {
    const links = {
      action: 'open', keys: ['DEMO'],
      urls: { origin: 'https://tasks.example.com', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/tasks/(\\d{1,16})(?:/|$)' }], itemTemplate: '/tasks/{id}' },
    };
    const rules = {
      links, tools: [{ match: 'demo_*', title: 'Demo {input.id}' }],
      toolLinkSettings: { site: 'demo' }, providerLogos: { openrouter: 'logos/openrouter.svg' },
    };
    const { entry: _entry, ...withoutPanel } = ROW;
    const { links: _links, ...withoutLinks } = rules;
    const hub = await startHub({ body: { guests: [
      { ...withoutPanel, ...rules },
      { ...ROW, ...rules },
      { ...ROW, ...rules, links: { ...links, urls: { ...links.urls, patterns: [{ path: '^/((a+)+)+$' }] } }, tools: [{ match: '(' }], providerLogos: { openrouter: '../up.svg' } },
      { ...ROW, links: { ...links, action: 'attach' } },
    ] } });
    expect((await (await hub.ask(ROUTE)).json()).guests).toEqual([
      { ...withoutPanel, ...withoutLinks }, { ...ROW, ...rules }, { ...ROW, toolLinkSettings: { site: 'demo' } }, ROW,
    ]);
  });

  it('asks for a provider logo in the theme of the window, and for no more than a logo may weigh', async () => {
    const svg = await startHub({ headers: { 'content-type': 'image/svg+xml' }, body: { raw: '<svg/>' } });
    const answer = await svg.ask(`${ROUTE}/print-queue/file`, { path: 'logos/a.svg', logo: 'dark' });
    expect(await answer.text()).toBe('<svg/>');
    expect(answer.headers.get('x-openchamber-file-type')).toBe('image/svg+xml');
    expect(svg.sent).toEqual([{ id: NODE, method: 'GET', path: '/api/guests/print-queue/logos/a.svg?theme=dark' }]);
    expect((await svg.ask(`${ROUTE}/print-queue/file`, { path: 'logos/a.svg', logo: 'dark&x=1' })).status).toBe(400);
    const heavy = await startHub({ body: { raw: 'x'.repeat(1024 * 1024 + 1) } });
    expect((await heavy.ask(`${ROUTE}/print-queue/file`, { path: 'logos/a.png', logo: 'dark' })).status).toBe(502);
  });

  it('lists the blocks an extension adds to chats, and one it cannot read costs only the blocks', async () => {
    const block = { name: 'JobCard', description: 'A job', args: ['id'], entry: 'blocks/job.html', height: 80, answers: true };
    const wrong = [
      { ...block, entry: 'oauth/status' }, { ...block, entry: 'https://example.com/x.html' }, { ...block, name: 'job card' }, { ...block, args: ['a b'] },
    ];
    const guests = [{ ...ROW, entry: undefined, blocks: [{ ...block, label: 'Job' }] }, ...wrong.map((bad, index) => ({ ...ROW, id: `bad-${index}`, blocks: [bad] }))];
    const hub = await startHub({ body: { guests } });
    expect(await (await hub.ask(ROUTE)).json()).toEqual({
      guests: [{ ...ROW, entry: undefined, blocks: [block] }, ...wrong.map((_, index) => ({ ...ROW, id: `bad-${index}` }))].map((row) => JSON.parse(JSON.stringify(row))),
    });
  });

  it('hands a page over as a download, never as a page of the hub', async () => {
    const hub = await startHub({ headers: { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'a=b' }, body: { raw: '<script>1</script>' } });
    const answer = await hub.ask(`${ROUTE}/print-queue/file`, { path: 'panel/index.html' });
    expect(await answer.text()).toBe('<script>1</script>');
    expect(hub.sent).toEqual([{ id: NODE, method: 'GET', path: '/api/guests/print-queue/panel/index.html' }]);
    expect(answer.headers.get('content-type')).toBe('application/octet-stream');
    expect(answer.headers.get('content-disposition')).toBe('attachment');
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    expect(answer.headers.get('content-security-policy')).toContain('sandbox');
    expect(answer.headers.get('set-cookie')).toBeNull();
    expect((await hub.ask(`${ROUTE}/print-queue/file`)).status).toBe(404);
  });

  it.each(['oauth/status', 'service/status', '../other/index.html', 'a/../../oauth/status', '%2e%2e/x.js', '/etc/passwd.txt', 'index.html?x=1', '.env'])(
    'does not ask the machine for %s', async (path) => {
      const hub = await startHub({ body: {} });
      expect((await hub.ask(`${ROUTE}/print-queue/file`, { path })).status).toBe(400);
      expect(hub.sent).toEqual([]);
    });

  it('passes on the three calls a panel makes and no other', async () => {
    const hub = await startHub({ body: { status: 'ready' } });
    for (const call of ['files', 'generate', 'request', 'capabilities', '../service/request']) {
      expect((await hub.ask(`${ROUTE}/print-queue/call`, { call, payload: {} })).status).toBe(400);
    }
    expect(hub.sent).toEqual([]);
    await hub.ask(`${ROUTE}/print-queue/call`, { call: 'service', payload: { method: 'GET', path: '/jobs' } });
    await hub.ask(`${ROUTE}/print-queue/call`, { call: 'service-status' });
    expect(hub.sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /api/guests/print-queue/service/request', 'GET /api/guests/print-queue/service/status',
    ]);
  });

  it('passes the window\'s language on to the machine, and nothing that is not a language tag', async () => {
    const hub = await startHub({ body: { status: 200, body: '{}' } });
    await hub.ask(`${ROUTE}/print-queue/call?locale=pt-BR`, { call: 'service', payload: { method: 'GET', path: '/jobs' } });
    await hub.ask(`${ROUTE}/print-queue/call?locale=${encodeURIComponent('es&x=1')}`, { call: 'service', payload: { method: 'GET', path: '/jobs' } });
    expect(hub.sent.map(({ path }) => path)).toEqual([
      '/api/guests/print-queue/service/request?locale=pt-BR', '/api/guests/print-queue/service/request',
    ]);
  });

  it('does not pass a machine\'s 401 to the window as its own', async () => {
    const hub = await startHub({ status: 401, body: { error: 'Unauthorized' } });
    expect((await hub.ask(`${ROUTE}/print-queue/call`, { call: 'service-status' })).status).toBe(502);
    expect((await hub.ask(ROUTE)).status).toBe(502);
  });

  it('follows the administrator\'s switch for other machines, in enterprise mode too', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    const allowed = await startHub({ body: { guests: [ROW] } });
    expect((await allowed.ask(ROUTE)).status).toBe(200);
    const off = await startHub({ body: { guests: [ROW] } }, { machinesAllowed: false });
    for (const [path, body] of [[ROUTE], [`${ROUTE}/print-queue/file`, { path: 'panel/index.html' }], [`${ROUTE}/print-queue/call`, { call: 'service-status' }]]) {
      const refused = await off.ask(path, body);
      expect([refused.status, await refused.json()]).toEqual([403, { error: 'blocked', code: 'enterprise_mode' }]);
    }
    expect(off.sent).toEqual([]);
  });

  it('answers no other hub and knows no other machine', async () => {
    const asMachine = await startHub({ body: { guests: [] } }, { isHubCaller: true });
    expect((await asMachine.ask(ROUTE)).status).toBe(403);
    const hub = await startHub({ body: { guests: [] } });
    expect((await hub.ask('/api/openchamber/nodes/ffffffffffff/guests')).status).toBe(404);
    expect([...asMachine.sent, ...hub.sent]).toEqual([]);
  });
});
