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

const listen = async (app) => {
  const server = await new Promise((resolve) => { const started = app.listen(0, '127.0.0.1', () => resolve(started)); });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
};

const startHub = async (answer, { isHubCaller = false, machinesAllowed = true, respond = () => answer } = {}) => {
  const sent = [];
  const wanted = [];
  const permissions = new Map();
  const app = express();
  registerNodeGuestRoutes(app, {
    express,
    blockedMessage: 'blocked',
    isHubCaller: async () => isHubCaller,
    fail: (res, error) => res.status(502).json({ error: error.message }),
    getHost: () => machinesAllowed ? {
      isKnown: async (id) => id === NODE,
      want: (id) => wanted.push(id),
      extensionChatPermissions: async () => Object.fromEntries(permissions),
      setExtensionChatPermission: async (_nodeId, guestId, allowed) => {
        if (allowed === null) permissions.delete(guestId);
        else permissions.set(guestId, allowed);
        return {};
      },
      request: async (id, request) => {
        sent.push({ id, method: request.method ?? 'GET', path: request.path });
        const { status = 200, headers = {}, body } = await respond(request);
        return { status, headers, body: Readable.from([Buffer.from(body?.raw ?? JSON.stringify(body))]) };
      },
    } : null,
  });
  const origin = await listen(app);
  const ask = (path, body, method = 'POST') => fetch(`${origin}${path}`, body && {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { ask, sent, wanted };
};

describe('a machine\'s extensions on the hub', () => {
  it('keeps the created session when its first message fails and links before sending', async () => {
    const bodies = [];
    const hub = await startHub(null, { respond: ({ path, body }) => {
      if (path === '/api/guests') return { body: { guests: [{ ...ROW, storageId: 'printer-install', capabilities: { requested: ['sessions', 'prompt'], granted: ['sessions', 'prompt'] } }] } };
      if (path === '/api/openchamber/node/projects') return { body: { projects: [{ directory: '/shop', worktrees: [] }] } };
      bodies.push(JSON.parse(body.toString()));
      if (path === '/api/openchamber/sessions') return { body: { sessionId: 'ses_1', directory: '/shop', promptDispatched: false } };
      if (path.endsWith('/links')) return { body: {} };
      if (path.endsWith('/send')) return { status: 503, body: {} };
      throw new Error(`Unexpected request: ${path}`);
    } });
    await hub.ask(`${ROUTE}/${ROW.id}/chat-permission`, { allowed: true, storageId: 'printer-install' }, 'PUT');
    const response = await hub.ask(`${ROUTE}/${ROW.id}/start-session`, {
      directory: '/shop', message: {
        channel: 'openchamber.sdk', v: 1, type: 'start-session', id: 'request-2',
        payload: { providerId: ROW.id, id: 'T1', title: 'Ticket', url: 'https://example.org/T1', text: 'Review T1' },
      },
    });
    expect(await response.json()).toEqual({ sessionId: 'ses_1', directory: '/shop', linked: true, sent: 'failed' });
    expect(bodies).toEqual([
      { directory: '/shop', title: 'T1 Ticket' },
      expect.objectContaining({ operation: 'link', extension: { id: ROW.id, storageId: 'printer-install' } }),
      { directory: '/shop', prompt: 'Review T1' },
    ]);
    expect(bodies[1].entry).toMatchObject({
      id: `guest:node:${NODE}:${ROW.id}:T1`,
      providerId: `node:${NODE}:${ROW.id}`,
      identifier: 'T1',
    });
  });
  it('refuses an unknown project or checkout before creating a machine session', async () => {
    const hub = await startHub(null, { respond: ({ path }) => {
      if (path === '/api/guests') return { body: { guests: [{ ...ROW, storageId: 'printer-install' }] } };
      if (path === '/api/openchamber/node/projects') return { body: { projects: [{ directory: '/shop', projectId: 'shop', worktrees: [] }] } };
      throw new Error(`Unexpected request: ${path}`);
    } });
    await hub.ask(`${ROUTE}/${ROW.id}/chat-permission`, { allowed: true, storageId: 'printer-install' }, 'PUT');
    const start = (directory, target) => hub.ask(`${ROUTE}/${ROW.id}/start-session`, {
      directory, message: {
        channel: 'openchamber.sdk', v: 1, type: 'start-session', id: 'request-1',
        payload: { providerId: ROW.id, id: 'T1', title: 'Ticket', url: 'https://example.org/T1', ...target },
      },
    });
    expect(await (await start('/elsewhere', {})).json()).toMatchObject({ error: 'NO_DIRECTORY' });
    expect(await (await start('/shop', { projectId: 'another' })).json()).toMatchObject({ error: 'NO_DIRECTORY' });
    expect(await (await start('/shop', { worktree: { kind: 'existing', directory: '/elsewhere' } })).json()).toMatchObject({ error: 'NOT_FOUND' });
    expect(hub.sent.every(({ method }) => method === 'GET')).toBe(true);
  });
  it('does not transfer a pending start to a newly approved installation with the same id', async () => {
    const approve = (storageId) => hub.ask(`${ROUTE}/${ROW.id}/chat-permission`, { allowed: true, storageId }, 'PUT');
    const hub = await startHub(null, { respond: async ({ path }) => {
      if (path === '/api/guests') {
        await approve('replacement');
        return { body: { guests: [{ ...ROW, storageId: 'replacement' }] } };
      }
      if (path === '/api/openchamber/node/projects') return { body: { projects: [{ directory: '/shop', worktrees: [] }] } };
      return { body: { sessionId: 'ses_wrong', directory: '/shop', promptDispatched: false } };
    } });
    await approve('original');
    const result = await hub.ask(`${ROUTE}/${ROW.id}/start-session`, {
      directory: '/shop', message: {
        channel: 'openchamber.sdk', v: 1, type: 'start-session', id: 'request-1',
        payload: { providerId: ROW.id, id: 'T1', title: 'Ticket', url: 'https://example.org/T1' },
      },
    });
    expect(await result.json()).toMatchObject({ error: 'UNSUPPORTED' });
    expect(hub.sent.filter(({ method }) => method !== 'GET')).toEqual([]);
  });
  it('covers every worktree with one saved chat permission', async () => {
    const starts = [];
    const hub = await startHub(null, { respond: ({ path, body }) => {
      if (path === '/api/guests') return { body: { guests: [{ ...ROW, storageId: 'printer-install', capabilities: { requested: ['sessions'], granted: ['sessions'] } }] } };
      if (path === '/api/openchamber/node/projects') return { body: { projects: [{ directory: '/shop', projectId: 'shop', worktrees: [{ directory: '/shop/worktree', branch: 'fix' }] }] } };
      if (path === '/api/openchamber/sessions') {
        const parsed = JSON.parse(body.toString());
        starts.push(parsed.directory);
        return { body: { sessionId: `ses_${starts.length}`, directory: parsed.directory, promptDispatched: false } };
      }
      if (path.endsWith('/links')) return { body: {} };
      throw new Error(`Unexpected request: ${path}`);
    } });
    await hub.ask(`${ROUTE}/${ROW.id}/chat-permission`, { allowed: true, storageId: 'printer-install' }, 'PUT');
    const start = (directory) => hub.ask(`${ROUTE}/${ROW.id}/start-session`, {
      directory, message: {
        channel: 'openchamber.sdk', v: 1, type: 'start-session', id: 'request-1',
        payload: { providerId: ROW.id, id: 'T1', title: 'Ticket', url: 'https://example.org/T1' },
      },
    });
    expect((await start('/shop/worktree')).status).toBe(200);
    expect((await start('/shop')).status).toBe(200);
    expect(starts).toEqual(['/shop/worktree', '/shop']);
  });
  it('only forwards generation to the approved extension and stops after revocation', async () => {
    let storageId = 'printer-install';
    const hub = await startHub(null, { respond: ({ path }) => path === '/api/guests'
      ? { body: { guests: [{ ...ROW, id: 'printer', storageId }] } } : { body: { ok: true, result: { text: 'Ready' } } } });
    const generate = (id) => hub.ask(`${ROUTE}/${id}/generate`, { prompt: 'Status?' });
    const grant = (allowed) => hub.ask(`${ROUTE}/printer/chat-permission`, { allowed, storageId }, 'PUT');
    expect((await generate('printer')).status).toBe(403);
    await grant(true);
    expect((await generate('printer')).status).toBe(200);
    expect((await generate('other')).status).toBe(403);
    storageId = 'new-install';
    expect((await generate('printer')).status).toBe(403);
    storageId = 'printer-install';
    await grant(null);
    expect((await generate('printer')).status).toBe(403);
    expect(hub.sent.filter(({ method }) => method === 'POST')).toEqual([{ id: NODE, method: 'POST', path: '/api/guests/printer/generate' }]);
  });
  it('lists what a panel needs and leaves the rest of the machine\'s answer behind', async () => {
    const hub = await startHub({ body: { guests: [{ ...ROW, origins: ['https://example.com'], packagePath: '/home/me/ext' }, { id: '../up' }] } });
    const answer = await hub.ask(ROUTE);
    expect(await answer.json()).toEqual({ guests: [ROW] });
    expect(hub.sent).toEqual([{ id: NODE, method: 'GET', path: '/api/guests' }]);
    expect(hub.wanted).toEqual([NODE]);
  });

  it('says which of the machine\'s extensions put marks on rows', async () => {
    const hub = await startHub({ body: { guests: [{ ...ROW, marks: true }, { ...ROW, id: 'older' }, { ...ROW, id: 'odd', marks: 'yes' }] } });
    expect((await (await hub.ask(ROUTE)).json()).guests.map(({ id, marks }) => [id, marks])).toEqual([['print-queue', true], ['older', undefined], ['odd', undefined]]);
  });

  it('hands on the machine\'s marks, leaves out one that does not fit, and keeps a relay tunnel no longer than before', async () => {
    const mark = { icon: 'printer', tone: 'warning', text: 'Out of paper' };
    const marks = [
      { guestId: 'print-queue', target: { sessionId: 'ses_1' }, mark: { ...mark, url: 'https://print.example.com/1' } },
      { guestId: 'print-queue', target: { directory: '/shop', branch: 'main' }, mark },
      { guestId: 'print-queue', target: { directory: '/shop' }, mark },
    ];
    const hub = await startHub({ body: { marks: [
      { ...marks[0], token: 'left behind' }, marks[1], marks[2],
      { ...marks[2], guestId: 'node:ffffffffffff:print-queue' },
      { ...marks[2], target: {} },
      { ...marks[2], mark: { ...mark, tone: 'loud' } },
      null,
    ] } });
    const answer = await hub.ask(`${ROUTE}/marks`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ marks });
    expect(hub.sent).toEqual([{ id: NODE, method: 'GET', path: '/api/guests/marks' }]);
    expect(hub.wanted).toEqual([]);
  });

  it('answers a failed read of the marks as a failure, never as no marks', async () => {
    for (const answer of [{ status: 404, body: { error: 'Not found' } }, { status: 500, body: {} }, { body: { raw: '<!doctype html>' } }, { body: {} }]) {
      const hub = await startHub(answer);
      const response = await hub.ask(`${ROUTE}/marks`);
      expect(response.status).toBe(502);
      expect(await response.json()).not.toHaveProperty('marks');
    }
    const empty = await startHub({ body: { marks: [] } });
    expect(await (await empty.ask(`${ROUTE}/marks`)).json()).toEqual({ marks: [] });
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

  it('keeps valid icon packs and serves their PNG through the file proxy', async () => {
    const path = 'pack/drawings/cat.png';
    const pack = { id: 'painted', name: 'Painted', icons: { cat: path } };
    const guests = [{ ...ROW, iconPacks: [pack] }, { ...ROW, id: 'bad-packs', iconPacks: [pack, pack] }];
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
    const hub = await startHub(null, {
      respond: (request) => request.path === '/api/guests'
        ? { body: { guests } }
        : { headers: { 'content-type': 'image/png' }, body: { raw: png } },
    });

    expect(await (await hub.ask(ROUTE)).json()).toEqual({ guests: [guests[0], { ...ROW, id: 'bad-packs' }] });
    const image = await hub.ask(`${ROUTE}/print-queue/file`, { path });
    expect(image.status).toBe(200);
    expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
    expect(image.headers.get('x-openchamber-file-type')).toBe('image/png');
    expect(image.headers.get('content-disposition')).toBe('attachment');
    expect((await hub.ask(`${ROUTE}/print-queue/file`, { path: 'pack/../cat.png' })).status).toBe(400);
    expect((await hub.ask(`${ROUTE}/print-queue/file`, { path: 'pack/.drawings/cat.png' })).status).toBe(400);
    expect((await hub.ask(`${ROUTE}/print-queue/file`, { path: 'dir/'.repeat(17) + 'cat.png' })).status).toBe(400);
    expect((await hub.ask(`${ROUTE}/print-queue/file`, { path: 'x'.repeat(497) + '.png' })).status).toBe(400);
    expect(hub.sent).toEqual([
      { id: NODE, method: 'GET', path: '/api/guests' },
      { id: NODE, method: 'GET', path: `/api/guests/print-queue/${path}` },
    ]);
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

  it('forwards only valid JSON argument declarations in the machine catalog', async () => {
    const block = { name: 'DeskDiagram', description: 'A diagram', args: ['spec', 'title'], entry: 'diagram.html' };
    const declarations = [['spec'], ['missing'], ['spec', 'spec'], 'spec'];
    const guests = declarations.map((jsonArgs, index) => ({ ...ROW, id: `desk-${index}`, blocks: [{ ...block, jsonArgs }] }));
    const hub = await startHub({ body: { guests } });
    const answer = await hub.ask(ROUTE);
    expect(answer.status).toBe(200);
    expect((await answer.json()).guests).toEqual(guests.map((guest, index) => ({
      ...guest, blocks: [index === 0 ? { ...block, jsonArgs: ['spec'] } : block],
    })));
  });

  it('lists commands and actions independently of an invalid background entry', async () => {
    const commands = [{ name: 'print-status', description: 'Check the queue' }];
    const actions = [{ id: 'print', label: 'Print', where: 'message', mode: 'background' }];
    const hub = await startHub({ body: { guests: [
      { ...ROW, commands, actions, backgroundEntry: 'background/main.html' },
      { ...ROW, id: 'other', commands, actions: [{ where: 'unknown' }], backgroundEntry: '../index.html' },
    ] } });
    expect(await (await hub.ask(ROUTE)).json()).toEqual({ guests: [
      { ...ROW, commands, actions, backgroundEntry: 'background/main.html' },
      { ...ROW, id: 'other', commands },
    ] });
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
