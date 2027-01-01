// The hub's dispatcher in front of a stand-in machine: a plain HTTP server that records what arrived,
// reached through a request function the way a route connection is.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { registerFsRoutes } from '../fs/routes.js';
import { registerMarkdownImageGrantRoutes } from '../markdown-image-grants/routes.js';
import { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import { MAX_TRANSLATED_BODY_BYTES, createNodeDispatcher } from './dispatcher.js';
import { BODY_PATH_FIELDS } from './path-fields.js';
import { createProjectIdFromKey, nodeKeyOf, refuseNodeDirectory } from './paths.js';
import { sendToNode } from './transport.js';
import { projectDelegatedParent } from './projection.js';
import { createNodeSessions } from './sessions.js';

const NODE = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';
const TOKEN = `oc_client_${'b'.repeat(40)}`;

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1', () => resolve(server));
});
const close = (server) => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); });

const machine = { seen: [], answer: null };

const machineHandler = (req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    machine.seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    const answer = machine.answer?.(req, body);
    if (answer) {
      res.writeHead(answer.status, answer.headers);
      res.end(answer.body);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'machine=1' });
    res.end(JSON.stringify({ ok: true }));
  });
};

let machineServer;
let hubServer;
let hubUrl;
let reach = 'online';
let live = true;
let capabilities = ['node.hub.v1', 'node.update.v1'];
const foundLater = new Map();
const holders = new Map();
const conflicts = new Set();
const onHub = new Set();
const confirmed = new Map();
const sessionIndex = createNodeSessions({ host: {}, readHubProjects: async () => [] }).index;

const bounded = [];
const requester = {
  request: (_nodeId, { method, path, headers, body, signal }) => new Promise((resolve, reject) => {
    if (signal) bounded.push(path);
    const request = http.request({ host: '127.0.0.1', port: machineServer.address().port, method, path, headers }, (response) => {
      resolve({ status: response.statusCode, headers: response.headers, body: response });
    });
    request.on('error', reject);
    if (body instanceof Readable) body.pipe(request);
    else request.end(body ?? undefined);
  }),
  hostFor: () => 'machine.test',
  close: () => undefined,
};

beforeAll(async () => {
  machineServer = await listen(machineHandler);
  const dispatcher = createNodeDispatcher({
    project: (_nodeId, record) => projectDelegatedParent(record, (id) => id === 'ses_delegated' ? 'ses_parent' : null),
    nodes: {
      isKnown: async (nodeId) => nodeId === NODE,
      reachOf: () => reach,
      checkReach: async () => live,
      capabilitiesOf: async () => capabilities,
      tokenOf: async () => TOKEN,
      want: () => undefined,
      requester,
    },
    sessions: {
      index: sessionIndex,
      holderOf: (id) => holders.get(id) ?? null,
      confirmHolder: async (id) => (onHub.has(id) ? null : confirmed.get(id) ?? holders.get(id) ?? null),
      findHolder: async (id) => {
        const found = foundLater.get(id) ?? null;
        if (found !== null) holders.set(id, found);
        return found;
      },
      isConflicting: (id) => conflicts.has(id),
    },
    logger: { warn: () => undefined },
  });
  const app = express();
  app.use(dispatcher.middleware);
  app.use((req, res) => res.status(299).json({ host: true, url: req.url }));
  hubServer = await listen(app);
  hubUrl = `http://127.0.0.1:${hubServer.address().port}`;
});

afterAll(async () => {
  await close(hubServer);
  await close(machineServer);
});

const send = async (path, { method = 'GET', headers = {}, body } = {}) => {
  machine.seen.length = 0;
  const response = await fetch(`${hubUrl}${path}`, { method, headers, body });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: () => JSON.parse(text) };
};

const key = (machinePath, nodeId = NODE) => nodeKeyOf(nodeId, machinePath);

describe('routing', () => {
  it('bounds open pages and wait requests without limiting file reads', async () => {
    bounded.length = 0;
    const directory = encodeURIComponent(key('/Users/me/project'));
    await send(`/api/openchamber/render/later?directory=${directory}&sessionId=ses_1`);
    await send(`/api/extension-waits?directory=${directory}`);
    await send(`/api/extension-waits/sessions/ses_remote?directory=${directory}`, { method: 'DELETE' });
    await send(`/api/file/list?directory=${directory}`);
    expect(bounded.map((path) => path.split('?')[0])).toEqual([
      '/api/openchamber/render/later', '/api/extension-waits', '/api/extension-waits/sessions/ses_remote',
    ]);
  });

  it('leaves a request that names no machine to the host', async () => {
    const answer = await send('/api/session?directory=/Users/me/project');
    expect(answer.status).toBe(299);
    expect(machine.seen).toHaveLength(0);
  });

  it('refuses a draft before creation when a cached online machine fails its live check', async () => {
    live = false;
    try {
      const answer = await send(`/api/session?directory=${encodeURIComponent(key('/repo'))}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      });
      expect(answer.status).toBe(503);
      expect(answer.json().code).toBe('node_unreachable');
      expect(machine.seen).toHaveLength(0);
    } finally {
      live = true;
    }
  });

  it('sends a request whose directory is a machine key to that machine, with the machine path', async () => {
    const answer = await send(`/api/file/list?directory=${encodeURIComponent(key('/Users/me/project'))}&path=${encodeURIComponent(key('/Users/me/project/src'))}`);
    expect(answer.status).toBe(200);
    const [seen] = machine.seen;
    const url = new URL(seen.url, 'http://machine');
    expect(url.searchParams.get('directory')).toBe('/Users/me/project');
    expect(url.searchParams.get('path')).toBe('/Users/me/project/src');
  });

  it('names the machine that answered a status read, over whatever the machine itself says', async () => {
    const snapshot = { sessions: {}, pending: {}, complete: true, serverTime: 0 };
    machine.answer = () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...snapshot, machine: OTHER }) });
    try {
      const answer = await send('/api/sessions/status', { headers: { 'x-opencode-directory': key('/srv/repo') } });
      expect(answer.json()).toEqual({ ...snapshot, machine: NODE });
    } finally {
      machine.answer = null;
    }
  });

  it('keys wait directories and excludes waits from nested machines', async () => {
    const wait = { waitId: 'wait_12345678', sessionID: 'ses_remote', directory: '/srv/repo', source: 'timer', extension: 'OpenChamber', title: 'Timer', label: null, args: { minutes: 5 }, startedAt: 1, status: 'waiting' };
    const waits = [wait, { ...wait, directory: null }, { ...wait, directory: key('/nested', OTHER) }];
    machine.answer = () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision: 2, waits }) });
    try {
      const answer = await send('/api/extension-waits', { headers: { 'x-opencode-directory': key('/') } });
      expect(answer.json()).toEqual({ revision: 2, waits: [{ ...wait, directory: key('/srv/repo') }, { ...wait, directory: null }] });
      sessionIndex.observeHostId(wait.sessionID);
      const corrected = await send('/api/extension-waits', { headers: { 'x-opencode-directory': key('/') } });
      expect(corrected.json()).toEqual({ revision: 2, waits: [] });
      const stop = await send(`/api/extension-waits/sessions/${wait.sessionID}`, { method: 'DELETE', headers: { 'x-opencode-directory': key('/') } });
      expect(stop.status).toBe(409);
    } finally {
      machine.answer = null;
    }
  });

  it('translates the directory header and sends it URI-encoded', async () => {
    await send('/api/config', { headers: { 'x-opencode-directory': encodeURIComponent(key('/srv/a b')), 'x-opencode-directory-encoding': 'uri' } });
    const [seen] = machine.seen;
    expect(seen.headers['x-opencode-directory']).toBe(encodeURIComponent('/srv/a b'));
    expect(seen.headers['x-opencode-directory-encoding']).toBe('uri');
  });

  it('refuses a request that names two machines or a machine and the host', async () => {
    const two = await send(`/api/config?directory=${encodeURIComponent(key('/a'))}&path=x`, { headers: { 'x-opencode-directory': key('/b', OTHER) } });
    expect(two.status).toBe(400);
    expect(two.json().code).toBe('directory_outside_node');
    const mixed = await send(`/api/config?directory=${encodeURIComponent(key('/a'))}`, { headers: { 'x-opencode-directory': '/Users/me/project' } });
    expect(mixed.json().code).toBe('directory_outside_node');
    expect(machine.seen).toHaveLength(0);
  });

  it('refuses another machine\'s or a space\'s key in a declared path parameter', async () => {
    for (const foreign of [key('/x', OTHER), '/spaces/a1b2c3d4e5f6/repo']) {
      const answer = await send(`/api/file/content?directory=${encodeURIComponent(key('/a'))}&path=${encodeURIComponent(foreign)}`);
      expect(answer.status).toBe(400);
      expect(answer.json().code).toBe('directory_outside_node');
    }
    expect(machine.seen).toHaveLength(0);
  });

  it('routes a request by session id alone to the machine that holds it', async () => {
    holders.set('ses_remote', NODE);
    const answer = await send('/api/session/ses_remote/message');
    expect(answer.status).toBe(200);
    expect(machine.seen[0].url).toBe('/api/session/ses_remote/message');
    const local = await send('/api/session/ses_local/message');
    expect(local.status).toBe(299);
  });

  it('finds the machine of a session id the hub has not listed yet before it answers on the hub', async () => {
    foundLater.set('ses_brandNew01', NODE);
    const answer = await send('/api/session/ses_brandNew01/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) });
    expect(answer.status).toBe(200);
    expect(machine.seen[0].url).toBe('/api/session/ses_brandNew01/prompt');
    const nowhere = await send('/api/session/ses_nowhere01/message');
    expect(nowhere.status).toBe(299);
    foundLater.set('active', NODE);
    const collection = await send('/api/session/active');
    expect(collection.status).toBe(299);
  });

  it('routes OpenChamber\'s own per-session routes by the same owner', async () => {
    holders.set('ses_remote', NODE);
    const answer = await send('/api/openchamber/sessions/ses_remote/metadata');
    expect(answer.status).toBe(200);
    expect(machine.seen[0].url).toBe('/api/openchamber/sessions/ses_remote/metadata');
    expect((await send('/api/openchamber/sessions/ses_local/metadata')).status).toBe(299);
  });

  it('returns the projected parent on a single session read and raw metadata to compare and set', async () => {
    const id = 'ses_delegated';
    const rawMetadata = { openchamber: { kind: 'operator-child', remoteOwner: { hub: 'hub-id', hubLabel: 'Hub', sessionId: 'ses_untrusted' } } };
    const viewMetadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    holders.set(id, NODE);
    machine.answer = (req) => ({
      status: 200, headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req.url.includes('/metadata') ? { metadata: rawMetadata } : { id, metadata: rawMetadata }),
    });
    try {
      expect((await send(`/api/session/${id}`)).json()).toMatchObject({ metadata: viewMetadata });
      const metadataPath = `/api/openchamber/sessions/${id}/metadata`;
      expect((await send(metadataPath)).json()).toEqual({ metadata: rawMetadata });
      const written = await send(`${metadataPath}/compare-and-set`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expected: rawMetadata, patch: {} }),
      });
      expect(written.json()).toEqual({ metadata: rawMetadata, viewMetadata });
      expect(JSON.parse(machine.seen[0].body.toString()).expected).toEqual(rawMetadata);
    } finally {
      machine.answer = null;
    }
  });

  it('sends a request by id to the owner confirmed after the wait, not the one first guessed', async () => {
    holders.set('ses_moved', OTHER);
    confirmed.set('ses_moved', NODE);
    const answer = await send('/api/session/ses_moved/message');
    expect(answer.status).toBe(200);
    expect(machine.seen[0].url).toBe('/api/session/ses_moved/message');
  });

  it('leaves an id the hub holds to the hub, whatever the index of machines says', async () => {
    holders.set('ses_hub', NODE);
    onHub.add('ses_hub');
    const answer = await send('/api/session/ses_hub', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 't' }) });
    expect(answer.status).toBe(299);
    expect(machine.seen).toHaveLength(0);
  });

  it('answers 409 for a session id two places hold', async () => {
    holders.set('ses_both', NODE);
    conflicts.add('ses_both');
    const answer = await send('/api/session/ses_both');
    expect(answer.status).toBe(409);
    expect(answer.json().code).toBe('session_id_conflict');
  });

  it('answers 404 for an unknown machine and forwards a read after an unreachable mark', async () => {
    expect((await send(`/api/config?directory=${encodeURIComponent(key('/a', OTHER))}`)).json().code).toBe('node_not_found');
    reach = 'unreachable';
    try {
      const answer = await send(`/api/openchamber/node/version?directory=${encodeURIComponent(key('/'))}`);
      expect(answer.status).toBe(200);
      expect(machine.seen.map((request) => request.url.split('?')[0])).toEqual(['/api/version']);
    } finally {
      reach = 'online';
    }
  });
});

describe('policy', () => {
  it.each([
    ['POST', '/api/openchamber/node/workflow-agent', {}],
    ['GET', '/api/openchamber/node/outbox'],
    ['POST', '/api/openchamber/node/outbox/ack', {}],
    ['PUT', '/api/openchamber/node/slots', { total: 2 }],
    ['PUT', '/api/openchamber/node/satellite/projects', { projects: [] }],
    ['PUT', '/api/openchamber/node/satellite/files', { files: [] }],
    ['POST', '/api/openchamber/node/projects/files', { files: [] }],
    ['POST', '/api/openchamber/node/secret/answer', { sessionId: 'ses_1', callId: 'call_1', sealed: 'x' }],
    ['GET', '/api/openchamber/node/secret/fields'],
    ['POST', '/api/openchamber/control', { action: 'session.create', input: { remoteOwner: { sessionId: 'ses_parent' } } }],
    ['POST', '/api/OpenChamber/Control/', { action: 'session.create', input: { requireSlot: false } }],
  ])('reserves %s %s for the internal port', async (method, pathname, payload) => {
    const body = payload === undefined ? undefined : JSON.stringify(payload);
    const headers = { 'content-type': 'application/json' };
    const answer = await send(`${pathname}?directory=${encodeURIComponent(key('/repo'))}`, { method, headers, body });
    expect(answer.status).toBe(403);
    expect(answer.json().code).toBe('hub_internal_only');
    expect(machine.seen).toHaveLength(0);

    const internal = await sendToNode({ request: (call) => requester.request(NODE, call) }, { method, path: pathname, headers: { authorization: `Bearer ${TOKEN}` }, body });
    expect(internal.status).toBe(200);
    expect(machine.seen[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('still forwards a regular control request', async () => {
    const body = { action: 'session.status', input: { sessionId: 'ses_machine' } };
    const answer = await send(`/api/openchamber/control?directory=${encodeURIComponent(key('/repo'))}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(answer.status).toBe(200);
    expect(JSON.parse(machine.seen[0].body.toString('utf8'))).toEqual(body);
  });
  const directory = `directory=${encodeURIComponent(key('/a'))}`;

  it('checks file policy before asking another machine for a squad attachment', async () => {
    const open = artifactId => send(`/api/openchamber/control?${directory}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'lead.poolDetails', input: { sessionId: 'lead', poolId: 'pool_1', key: 'build', artifactId } }),
    });
    const id = '33e28702-9fb6-4786-b195-e8de67d8b489';
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINES', '1');
    try {
      expect((await open(id)).status).toBe(403);
      expect(machine.seen).toHaveLength(0);
      expect((await open()).status).toBe(200);
      vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINE_FILES', '1');
      expect((await open(id)).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('opens exactly the machine\'s update check and update start, without usage reporting', async () => {
    const check = await send(`/api/openchamber/node/update-check?appType=web&reportUsage=true&installId=abc&${directory}`);
    expect(check.status).toBe(200);
    expect(machine.seen.map((request) => `${request.method} ${request.url}`)).toEqual(['GET /api/openchamber/update-check?appType=web&reportUsage=false']);
    const install = await send(`/api/openchamber/node/update-install?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(install.status).toBe(200);
    expect(machine.seen.map((request) => `${request.method} ${request.url}`)).toEqual(['POST /api/openchamber/update-install']);
    expect(machine.seen[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    for (const [method, route] of [
      ['POST', '/api/openchamber/node/update-check'],
      ['GET', '/api/openchamber/node/update-install'],
      ['PUT', '/api/openchamber/node/update-install'],
      ['POST', '/api/openchamber/node/update-install/now'],
      ['GET', '/api/openchamber/update-check'],
      ['POST', '/api/openchamber/update-install'],
    ]) {
      const answer = await send(`${route}?${directory}`, { method });
      expect([route, answer.status, answer.json().code]).toEqual([route, 403, 'host_only_route']);
      expect(machine.seen).toHaveLength(0);
    }
  });

  it('refuses to update a machine that does not refuse a hub in enterprise mode itself', async () => {
    capabilities = ['node.hub.v1'];
    try {
      for (const [method, route] of [['GET', '/api/openchamber/node/update-check'], ['POST', '/api/openchamber/node/update-install']]) {
        const answer = await send(`${route}?${directory}`, { method });
        expect([route, answer.status, answer.json().code]).toEqual([route, 409, 'needs_update']);
        expect(machine.seen).toHaveLength(0);
      }
    } finally {
      capabilities = ['node.hub.v1', 'node.update.v1'];
    }
  });

  const machineOnly = `directory=${encodeURIComponent(`/nodes/${NODE}@settings`)}`;

  it('opens exactly the machine\'s usage reads and its gift reset, never its usage credentials', async () => {
    capabilities = ['node.hub.v1', 'node.quota.v1'];
    try {
      for (const [method, route] of [
        ['GET', '/api/quota/providers'],
        ['GET', '/api/quota/extensions'],
        ['GET', '/api/quota/zai-coding-plan'],
        ['GET', '/api/quota/ext-teapot-usage'],
        ['POST', '/api/quota/zai-coding-plan/gift-reset/use'],
      ]) {
        const answer = await send(`${route}?${machineOnly}`, { method, headers: method === 'POST' ? { 'content-type': 'application/json' } : {}, body: method === 'POST' ? '{}' : undefined });
        expect([route, answer.status]).toEqual([route, 200]);
        expect(machine.seen.map((request) => `${request.method} ${request.url}`)).toEqual([`${method} ${route}`]);
      }
      for (const [method, route] of [
        ['GET', '/api/quota/credentials'],
        ['GET', '/api/quota/credentials/cursor'],
        ['PUT', '/api/quota/credentials/cursor'],
        ['DELETE', '/api/quota/credentials/zenmux'],
        ['POST', '/api/quota/credentials/cursor/import'],
        ['POST', '/api/quota/credentials%2Fcursor/import'],
        ['POST', '/api/quota/codex'],
        ['GET', '/api/quota/zai-coding-plan/gift-reset/use'],
        ['POST', '/api/quota/credentials/gift-reset/use'],
      ]) {
        const answer = await send(`${route}?${machineOnly}`, { method });
        expect([route, answer.status, answer.json().code]).toEqual([route, 403, 'host_only_route']);
        expect(machine.seen).toHaveLength(0);
      }
      expect((await send(`/api/quota/providers?${machineOnly}`, { method: 'HEAD' })).status).toBe(403);
      expect(machine.seen).toHaveLength(0);
    } finally {
      capabilities = ['node.hub.v1', 'node.update.v1'];
    }
  });

  it('asks an older machine to be updated before its usage is read, and refuses its gift reset in enterprise mode', async () => {
    const before = await send(`/api/quota/providers?${machineOnly}`);
    expect([before.status, before.json().code]).toEqual([409, 'needs_update']);
    expect(machine.seen).toHaveLength(0);
    capabilities = ['node.hub.v1', 'node.quota.v1'];
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    try {
      const reset = await send(`/api/quota/zai-coding-plan/gift-reset/use?${machineOnly}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect([reset.status, reset.json().code]).toEqual([403, 'enterprise_mode']);
      expect(machine.seen).toHaveLength(0);
      expect((await send(`/api/quota/providers?${machineOnly}`)).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
      capabilities = ['node.hub.v1', 'node.update.v1'];
    }
  });

  it('forwards a machine\'s limit reset list and claim, refuses them in enterprise mode, and asks an older machine to be updated', async () => {
    const routes = [['GET', '/api/quota/claude/limit-resets'], ['POST', '/api/quota/codex/limit-reset/use']];
    const sendRoute = (method, route) => send(`${route}?${machineOnly}`, { method, headers: method === 'POST' ? { 'content-type': 'application/json' } : {}, body: method === 'POST' ? '{}' : undefined });
    capabilities = ['node.hub.v1', 'node.quota.v1'];
    try {
      for (const [method, route] of routes) {
        const answer = await sendRoute(method, route);
        expect([route, answer.status, answer.json().code]).toEqual([route, 409, 'needs_update']);
        expect(machine.seen).toHaveLength(0);
      }
      capabilities = ['node.hub.v1', 'node.quota.v1', 'node.quota-limit-resets.v1'];
      for (const [method, route] of routes) {
        const answer = await sendRoute(method, route);
        expect([route, answer.status]).toEqual([route, 200]);
        expect(machine.seen.map((request) => `${request.method} ${request.url}`)).toEqual([`${method} ${route}`]);
      }
      for (const [method, route] of [['POST', '/api/quota/claude/limit-resets'], ['GET', '/api/quota/claude/limit-reset/use'], ['POST', '/api/quota/credentials/limit-reset/use']]) {
        const answer = await send(`${route}?${machineOnly}`, { method });
        expect([route, answer.status, answer.json().code]).toEqual([route, 403, 'host_only_route']);
        expect(machine.seen).toHaveLength(0);
      }
      vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
      for (const [method, route] of routes) {
        const answer = await sendRoute(method, route);
        expect([route, answer.status, answer.json().code]).toEqual([route, 403, 'enterprise_mode']);
        expect(machine.seen).toHaveLength(0);
      }
    } finally {
      vi.unstubAllEnvs();
      capabilities = ['node.hub.v1', 'node.update.v1'];
    }
  });

  it('refuses a machine\'s update in enterprise mode', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    try {
      for (const [method, route] of [['GET', '/api/openchamber/node/update-check'], ['POST', '/api/openchamber/node/update-install']]) {
        const answer = await send(`${route}?${directory}`, { method });
        expect([route, answer.status, answer.json().code]).toEqual([route, 403, 'enterprise_mode']);
        expect(machine.seen).toHaveLength(0);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps hub-only routes on the hub', async () => {
    for (const route of ['/api/config/settings', '/api/client-auth/clients', '/api/openchamber/nodes', '/api/push/subscribe']) {
      const answer = await send(`${route}?${directory}`);
      expect(answer.status).toBe(403);
      expect(answer.json().code).toBe('host_only_route');
    }
  });

  it('keeps environment variables and saved secrets on the hub, whatever directory a request names', async () => {
    for (const [method, route] of [['GET', '/api/environment'], ['PUT', '/api/environment'], ['PUT', '/api/environment/projects/path_repo'], ['GET', '/api/environment/claude-sign-in']]) {
      const answer = await send(`${route}?${directory}`, { method });
      expect([route, answer.status, answer.json().code]).toEqual([route, 403, 'host_only_route']);
    }
    expect(machine.seen).toHaveLength(0);
  });

  it('sends sign-in operations to the paired machine without exposing the credential collection', async () => {
    for (const [method, route] of [
      ['GET', '/api/integration'],
      ['POST', '/api/integration/example/connect/key'],
      ['POST', '/api/integration/example/connect/oauth'],
      ['GET', '/api/integration/example/connect/oauth/con_123'],
      ['POST', '/api/integration/example/connect/oauth/con_123/complete'],
      ['DELETE', '/api/integration/example/connect/oauth/con_123'],
      ['PATCH', '/api/credential/cred_123'],
      ['POST', '/api/credential/cred_123/activate'],
      ['DELETE', '/api/credential/cred_123'],
      ['POST', '/api/provider/accounts/cred_123/renew'],
    ]) {
      const answer = await send(`${route}?${directory}`, { method });
      expect(answer.status).toBe(200);
      expect(machine.seen.at(-1).headers.authorization).toBe(`Bearer ${TOKEN}`);
    }
    for (const [method, route] of [
      ['GET', '/api/credential'], ['HEAD', '/api/credential'], ['POST', '/api/credential'],
      ['GET', '/api/credential/cred_123'], ['POST', '/api/integration/example/connect/command'],
      ['POST', '/api/integration/example/connect/oauth/con_123/export'],
    ]) {
      expect((await send(`${route}?${directory}`, { method })).status).toBe(403);
      expect(machine.seen).toHaveLength(0);
    }
  });

  it('refuses to renew a machine\'s sign-in in enterprise mode', async () => {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    try {
      const answer = await send(`/api/provider/accounts/cred_123/renew?${directory}`, { method: 'POST' });
      expect([answer.status, answer.json().code]).toEqual([403, 'enterprise_mode']);
      expect(machine.seen).toHaveLength(0);
    } finally {
      delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    }
  });

  it('lets a machine\'s providers and projects be read and not changed', async () => {
    expect((await send(`/api/provider?${directory}`)).status).toBe(200);
    const write = await send(`/api/provider/auth?${directory}`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    expect(write.status).toBe(403);
    expect(write.json().code).toBe('node_read_only_route');
  });

  it('refuses to serve a machine\'s file as a page', async () => {
    for (const route of ['/api/fs/preview', '/api/fs/serve/index.html', '/api/preview/proxy/3000/']) {
      const answer = await send(`${route}?${directory}`);
      expect(answer.status).toBe(403);
      expect(answer.json().code).toBe('refused_across_boundary');
    }
  });

  it('refuses to reveal a machine\'s file in the hub\'s file manager', async () => {
    const answer = await send(`/api/fs/reveal?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: key('/Users/me/project/a.ts') }) });
    expect(answer.status).toBe(403);
    expect(answer.json().code).toBe('refused_across_boundary');
    expect(machine.seen).toHaveLength(0);
  });
});

describe('credentials and answers', () => {
  it('preserves a provider refusal and reports a revoked hub credential separately', async () => {
    const refusal = { status: 401, headers: { 'content-type': 'application/json' }, body: '{"error":"GitHub account is unavailable"}' };
    const path = `/api/source-control/github/pr/status?directory=${key('/repo')}`;
    try {
      machine.answer = (req) => req.url === '/api/openchamber/node/status' ? null : refusal;
      const provider = await send(path);
      expect(provider.status).toBe(401);
      expect(provider.json().error).toBe('GitHub account is unavailable');
      machine.answer = () => refusal;
      const revoked = await send(path);
      expect(revoked.json().code).toBe('node_refused');
    } finally {
      machine.answer = null;
    }
  });
  const directory = `directory=${encodeURIComponent(key('/a'))}`;

  it('sends the hub\'s bearer and never the user\'s credentials', async () => {
    await send(`/api/config?${directory}&oc_url_token=secret-url&oc_client_token=secret-client`, { headers: { cookie: 'oc_ui=user', authorization: 'Bearer user-token' } });
    const [seen] = machine.seen;
    expect(seen.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen.headers.cookie).toBeUndefined();
    expect(seen.url).not.toContain('secret');
  });

  it('keeps the answer rules: no Set-Cookie, nosniff, a page served as text, a redirect refused', async () => {
    machine.answer = (req) => (req.url.startsWith('/api/page')
      ? { status: 200, headers: { 'content-type': 'text/html' }, body: '<script>1</script>' }
      : req.url.startsWith('/api/moved') ? { status: 302, headers: { location: 'http://elsewhere' }, body: '' } : null);
    try {
      const plain = await send(`/api/config?${directory}`);
      expect(plain.headers.get('set-cookie')).toBeNull();
      expect(plain.headers.get('x-content-type-options')).toBe('nosniff');
      const page = await send(`/api/page?${directory}`);
      expect(page.headers.get('content-type')).toContain('text/plain');
      const moved = await send(`/api/moved?${directory}`);
      expect(moved.status).toBe(502);
      expect(moved.json().code).toBe('node_redirected');
    } finally {
      machine.answer = null;
    }
  });

  it('turns the directories of session records into keys on the way out', async () => {
    const record = (id) => ({ id, location: { directory: '/Users/me/project', project: { id: 'p', directory: '/Users/me/project' } } });
    machine.answer = (req) => (req.url.startsWith('/api/session')
      ? { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.url.startsWith('/api/session?')
        ? { data: [record(req.url.includes('cursor=older') ? 'older' : 'a')], cursor: { next: 'older' } } : { data: record('b') }) }
      : null);
    holders.set('ses_out', NODE);
    try {
      const list = (await send(`/api/session?${directory}`)).json();
      expect(list.data[0].location.directory).toBe(key('/Users/me/project'));
      expect(list.data[0].location.project).toEqual({ id: createProjectIdFromKey(key('/Users/me/project')), directory: key('/Users/me/project') });
      const next = (await send(`/api/session?${directory}&cursor=${list.cursor.next}`)).json();
      expect(next.data[0]).toMatchObject({ id: 'older', location: { directory: key('/Users/me/project') } });
      const one = (await send('/api/session/ses_out')).json();
      expect(one.data.location.directory).toBe(key('/Users/me/project'));
    } finally {
      machine.answer = null;
    }
  });
});

describe('queue answers', () => {
  it('turns the directories of a machine\'s queue into keys on the way out', async () => {
    const directory = `directory=${encodeURIComponent(key('/Users/me/project'))}`;
    const session = { sessionId: 'ses_q', directory: '/Users/me/project', items: [{ id: 'q1', text: `see ${key('/x')}` }], sendingId: null };
    machine.answer = (req) => (req.url.startsWith('/api/message-queue')
      ? { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.method === 'GET' ? { revision: 3, sessions: [session] } : { revision: 4, session, itemId: 'q1' }) }
      : null);
    try {
      const snapshot = (await send(`/api/message-queue?${directory}`)).json();
      expect(snapshot.sessions[0].directory).toBe(key('/Users/me/project'));
      expect(snapshot.sessions[0].items).toEqual(session.items);
      const enqueued = (await send(`/api/message-queue/sessions/ses_q/items?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directory: key('/Users/me/project'), item: { text: 'hi' } }) })).json();
      expect(enqueued).toMatchObject({ revision: 4, itemId: 'q1', session: { directory: key('/Users/me/project') } });
      expect(JSON.parse(machine.seen[0].body.toString('utf8')).directory).toBe('/Users/me/project');
    } finally {
      machine.answer = null;
    }
  });

  it('gives back a take answer larger than the hub would hold, so the taken items are not lost', async () => {
    const directory = `directory=${encodeURIComponent(key('/Users/me/project'))}`;
    const attachment = 'a'.repeat(12 * 1024 * 1024);
    machine.answer = () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision: 5, session: { sessionId: 'ses_q', directory: '/Users/me/project', items: [] }, item: { id: 'q1', attachments: [{ data: attachment }] } }) });
    try {
      const answer = await send(`/api/message-queue/sessions/ses_q/items/q1/take?${directory}`, { method: 'POST' });
      expect(answer.status).toBe(200);
      const taken = answer.json();
      expect(taken.session.directory).toBe(key('/Users/me/project'));
      expect(taken.item.attachments[0].data).toHaveLength(attachment.length);
    } finally {
      machine.answer = null;
    }
  });
});

describe('git batch answers', () => {
  const directory = `directory=${encodeURIComponent(key('/Users/me'))}`;

  it('asks for a machine\'s statuses by machine path and gives each line back under the key it was asked by', async () => {
    machine.answer = (req, body) => {
      const { directories } = JSON.parse(body.toString('utf8'));
      return { status: 200, headers: { 'content-type': 'application/x-ndjson' }, body: directories.map((entry) => `${JSON.stringify({ directory: entry, isGitRepository: true, status: { files: [{ path: 'a.ts' }] } })}\n`).join('') };
    };
    try {
      const asked = [key('/Users/me/a'), key('/Users/me/b')];
      const answer = await send(`/api/git/status/batch?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directories: asked }) });
      expect(JSON.parse(machine.seen[0].body.toString('utf8')).directories).toEqual(['/Users/me/a', '/Users/me/b']);
      const lines = answer.text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
      expect(lines.map((line) => line.directory)).toEqual(asked);
      expect(lines[0].status.files[0].path).toBe('a.ts');
    } finally {
      machine.answer = null;
    }
  });

  it('keeps discovered repository folders on their machine when listing references across them', async () => {
    machine.answer = () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        repositories: [{ directory: '/Users/me/a', status: 'included', repository: 'acme/app', total: 1 }],
        items: [{ number: 1, title: 'Fix', url: 'https://github.com/acme/app/pull/1', directory: '/Users/me/a', provider: 'github' }],
      }),
    });
    try {
      const machineFolder = '/Users/me/a';
      const context = { provider: 'github', directory: machineFolder };
      const answer = await send(`/api/source-control/github/references/across?directory=${encodeURIComponent(key('/Users/me'))}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contexts: [context], kind: 'pull', page: 1 }),
      });
      expect(JSON.parse(machine.seen[0].body.toString('utf8')).contexts[0].directory).toBe(machineFolder);
      expect(answer.json()).toEqual({
        repositories: [{ directory: key(machineFolder), status: 'included', repository: 'acme/app', total: 1 }],
        items: [{ number: 1, title: 'Fix', url: 'https://github.com/acme/app/pull/1', directory: key(machineFolder), provider: 'github' }],
      });
    } finally {
      machine.answer = null;
    }
  });

  it('keeps a discovered nested repository on its machine when the Git panel reads its status', async () => {
    const root = '/Users/me/project';
    const nested = `${root}/src/code`;
    machine.answer = (req) => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req.url.startsWith('/api/fs/git-dirs')
        ? { path: root, repositories: [{ path: nested, name: 'code' }], complete: true }
        : { current: 'feature', files: [] }),
    });
    try {
      const query = new URLSearchParams({ directory: key(root), path: key(root) });
      const listing = (await send(`/api/fs/git-dirs?${query}`)).json();
      const status = await send(`/api/git/status?directory=${encodeURIComponent(listing.repositories[0].path)}`);
      expect(status.json().current).toBe('feature');
      expect(new URL(machine.seen[0].url, 'http://machine').searchParams.get('directory')).toBe(nested);
      expect(listing).toEqual({ path: key(root), repositories: [{ path: key(nested), name: 'code' }], complete: true });
    } finally {
      machine.answer = null;
    }
  });

  it('keys the projects and worktrees of a project batch', async () => {
    machine.answer = (req) => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req.url.startsWith('/api/git/projects')
        ? { projects: [{ directory: '/Users/me/a', isGitRepository: true, root: '/Users/me/a' }] }
        : { projects: [{ directory: '/Users/me/a', worktrees: [{ path: '/Users/me/a-wt', branch: 'b' }] }] }),
    });
    try {
      for (const route of ['projects', 'project-worktrees']) {
        const answer = await send(`/api/git/${route}?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directories: [key('/Users/me/a')] }) });
        expect(JSON.parse(machine.seen[0].body.toString('utf8')).directories).toEqual(['/Users/me/a']);
        const [project] = answer.json().projects;
        expect(project.directory).toBe(key('/Users/me/a'));
        if (route === 'projects') expect(project.root).toBe(key('/Users/me/a'));
        else expect(project.worktrees[0].path).toBe(key('/Users/me/a-wt'));
      }
    } finally {
      machine.answer = null;
    }
  });

  it('runs a machine\'s integrate on the machine and keys the checkouts it answers', async () => {
    const state = { repoRoot: '/Users/me/a', tempWorktreePath: '/Users/me/.config/openchamber/tmp/oc-integrate-1', revision: 1 };
    machine.answer = (req) => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req.url.startsWith('/api/git/integrate/conflicts')
        ? [{ kind: 'conflict', state, details: { unmergedFiles: ['a.ts'] } }]
        : { kind: 'aborted', state, sessionsDirectory: '/Users/me/a' }),
    });
    try {
      const conflicts = await send(`/api/git/integrate/conflicts?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directory: key('/Users/me/a') }) });
      expect(JSON.parse(machine.seen[0].body.toString('utf8')).directory).toBe('/Users/me/a');
      expect(conflicts.json()[0].state).toMatchObject({ repoRoot: key('/Users/me/a'), tempWorktreePath: key(state.tempWorktreePath) });
      expect(conflicts.json()[0].details.unmergedFiles).toEqual(['a.ts']);
      const aborted = await send(`/api/git/integrate/abort?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: { ...state, repoRoot: key(state.repoRoot), tempWorktreePath: key(state.tempWorktreePath) } }) });
      expect(aborted.json()).toMatchObject({ state: { repoRoot: key('/Users/me/a') }, sessionsDirectory: key('/Users/me/a') });
    } finally {
      machine.answer = null;
    }
  });
});

describe('dev server answers', () => {
  it('lists a machine\'s dev servers with each process folder as a key of that machine', async () => {
    machine.answer = () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ servers: [
        { port: 5173, url: 'http://localhost:5173/', command: 'node', pid: 7, directory: '/Users/me/app', page: { title: 'App', icon: null } },
        { port: 8080, url: 'http://localhost:8080/', command: 'java', pid: 8 },
      ] }),
    });
    try {
      const answer = await send(`/api/dev-servers?directory=${encodeURIComponent(key('/Users/me/app'))}`);
      expect(new URL(machine.seen[0].url, 'http://machine').searchParams.get('directory')).toBe('/Users/me/app');
      const { servers } = answer.json();
      expect(servers[0]).toEqual({ port: 5173, url: 'http://localhost:5173/', command: 'node', pid: 7, directory: key('/Users/me/app'), page: { title: 'App', icon: null } });
      expect(servers[1]).toEqual({ port: 8080, url: 'http://localhost:8080/', command: 'java', pid: 8 });
    } finally {
      machine.answer = null;
    }
  });
});

describe('bodies', () => {
  const directory = `directory=${encodeURIComponent(key('/a'))}`;

  const ARRAY_FIELDS = new Set(['paths', 'directories', 'files', 'stageFiles']);
  const PATHNAMES = [
    'POST /api/session-knowledge/pin', 'POST /api/session-knowledge/sync',
    'POST /api/session', 'POST /api/session/ses_1/fork', 'POST /api/session/ses_1/prompt', 'POST /api/session/ses_1/command', 'POST /api/session/ses_1/move', 'POST /api/terminal/create', 'POST /api/terminal/force-kill', 'POST /api/terminal/term_1/restart',
    'POST /api/message-queue/sessions/ses_1/items', 'POST /api/openchamber/sessions/ses_1/send', 'POST /api/openchamber/sessions/ses_1/fork',
    'POST /api/openchamber/sessions/ses_1/markdown-image-grants',
    'POST /api/fs/write', 'POST /api/fs/create', 'POST /api/fs/mkdir', 'POST /api/fs/delete',
    'POST /api/fs/rename', 'POST /api/fs/clone', 'POST /api/fs/directory-stats', 'POST /api/fs/exec',
    'POST /api/git/revert', 'POST /api/git/apply-hunk', 'POST /api/git/stage', 'POST /api/git/unstage', 'POST /api/git/diffs',
    'POST /api/git/commit', 'POST /api/git/worktrees', 'POST /api/git/worktrees/validate', 'POST /api/git/worktrees/preview',
    'DELETE /api/git/worktrees', 'POST /api/git/worktrees/teardown', 'POST /api/git/worktrees/archives',
    'POST /api/git/validate-directory', 'POST /api/git/canonicalize-worktree-state', 'POST /api/git/status/batch',
    'POST /api/git/integrate/plan', 'POST /api/git/integrate/abort', 'POST /api/git/projects', 'POST /api/git/project-worktrees',
    'POST /api/walkthrough/generate', 'POST /api/walkthrough/cancel',
    'POST /api/source-control/github/references/across',
  ].map((entry) => {
    const [method, pathname] = entry.split(' ');
    return { method, pathname, route: BODY_PATH_FIELDS.find((route) => route.method === method && route.pattern.test(pathname)) };
  });

  const bodyWith = (field, value) => {
    const body = {};
    const segments = field.split('.');
    const leaf = segments.pop();
    let holder = body;
    for (const segment of segments) {
      holder[segment] = {};
      holder = holder[segment];
    }
    holder[leaf] = ARRAY_FIELDS.has(leaf) ? ['relative/file.ts', value] : value;
    return body;
  };
  const arrivedValue = (field, arrived) => {
    const value = field.split('.').reduce((holder, segment) => holder[segment], arrived);
    return Array.isArray(value) ? value[1] : value;
  };

  it('names an example for every declared body route', () => {
    for (const route of BODY_PATH_FIELDS) expect(PATHNAMES.some((example) => example.route === route), route.pattern.source).toBe(true);
    for (const example of PATHNAMES) expect(example.route, example.pathname).toBeDefined();
  });

  for (const { method, pathname, route } of PATHNAMES) {
    for (const field of route?.fields ?? []) {
      it(`translates ${field} of ${method} ${pathname}`, async () => {
        const body = bodyWith(field, key('/Users/me/project'));
        const answer = await send(`${pathname}?${directory}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        expect(answer.status).toBe(200);
        const arrived = JSON.parse(machine.seen[0].body.toString('utf8'));
        expect(arrivedValue(field, arrived)).toBe('/Users/me/project');
        if (ARRAY_FIELDS.has(field)) expect(arrived[field][0]).toBe('relative/file.ts');
        expect(Number(machine.seen[0].headers['content-length'])).toBe(machine.seen[0].body.length);
      });
    }
    if ((route?.fields.length ?? 0) === 0) continue;
    it(`refuses a foreign key in a declared field of ${method} ${pathname}`, async () => {
      const [field] = route?.fields ?? [];
      const answer = await send(`${pathname}?${directory}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyWith(field, key('/x', OTHER))) });
      expect(answer.status).toBe(400);
      expect(answer.json().code).toBe('directory_outside_node');
      expect(machine.seen).toHaveLength(0);
    });
  }

  it('names the message a hub prompt carries in a header the machine records', async () => {
    holders.set('ses_prompted', NODE);
    const body = JSON.stringify({ id: 'msg_1', text: `look at ${key('/x')}` });
    const answer = await send('/api/session/ses_prompted/prompt', { method: 'POST', headers: { 'content-type': 'application/json', 'x-openchamber-via-message': 'forged' }, body });
    expect(answer.status).toBe(200);
    expect(machine.seen[0].headers['x-openchamber-via-message']).toBe('msg_1');
    expect(machine.seen[0].body.toString('utf8')).toBe(body);
    await send(`/api/config?${directory}`, { headers: { 'x-openchamber-via-message': 'forged' } });
    expect(machine.seen[0].headers['x-openchamber-via-message']).toBeUndefined();
  });

  it('translates the path of a file write and leaves its content as it is', async () => {
    const content = `const here = "${key('/Users/me/project')}";\n`;
    const answer = await send(`/api/fs/write?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: key('/Users/me/project/a.ts'), content }) });
    expect(answer.status).toBe(200);
    expect(JSON.parse(machine.seen[0].body.toString('utf8'))).toEqual({ path: '/Users/me/project/a.ts', content });
  });

  it('sends a file body that holds its own key byte for byte', async () => {
    const text = `const here = "${key('/Users/me/project')}";\n`;
    const answer = await send(`/api/fs/write?${directory}&path=${encodeURIComponent(key('/Users/me/project/a.ts'))}`, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: text });
    expect(answer.status).toBe(200);
    expect(machine.seen[0].body.toString('utf8')).toBe(text);
  });

  it('keeps the body limit a route has on the hub: 50 MiB, 413 beyond', async () => {
    const hunk = await send(`/api/git/apply-hunk?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: 'a.ts', patch: 'x'.repeat(2 * 1024 * 1024), action: 'stage' }) });
    expect(hunk.status).toBe(200);
    const answer = await send(`/api/session?${directory}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directory: key('/a'), pad: 'x'.repeat(MAX_TRANSLATED_BODY_BYTES) }) });
    expect(answer.status).toBe(413);
    expect(machine.seen).toHaveLength(0);
  });

  it('prepares and loads remote rendered-page and markdown local images through the hub', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
      'base64',
    );
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-node-images-'));
    const workspace = path.join(root, 'workspace');
    const outside = path.join(root, 'outside');
    const configRoot = path.join(root, 'config');
    const insidePng = path.join(workspace, 'docs', 'diagram.png');
    const outsidePng = path.join(outside, 'preview.png');
    let opencodeServer;
    let remoteServer;
    let pairedHubServer;
    try {
      await Promise.all([
        fs.mkdir(path.dirname(insidePng), { recursive: true }),
        fs.mkdir(outside, { recursive: true }),
        fs.mkdir(configRoot, { recursive: true }),
      ]);
      await Promise.all([
        fs.writeFile(insidePng, png),
        fs.writeFile(outsidePng, png),
      ]);
      const realWorkspace = await fs.realpath(workspace);
      const realOutsidePng = await fs.realpath(outsidePng);
      const html = `<!doctype html><img id="p"><script>const images = { a: '${outsidePng}' }; p.src = images.a;</script>`;
      opencodeServer = await listen((req, res) => {
        if (req.url?.startsWith('/api/session/ses_remote_img/message/msg_1')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            id: 'msg_1',
            type: 'assistant',
            content: [
              { type: 'tool', id: 'call_render_1', name: 'openchamber_render', state: { input: { action: 'render.page', parameters: { html } } } },
              { type: 'text', text: '![diagram](docs/diagram.png)\n![missing](docs/missing.png)' },
            ],
          }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
      const opencodeBase = `http://127.0.0.1:${opencodeServer.address().port}`;
      const directories = createProjectDirectoryRuntime({
        fsPromises: fs,
        path,
        normalizeDirectoryPath: (value) => value,
        readSettingsFromDiskMigrated: async () => ({}),
        sanitizeProjects: () => [],
        refuseDirectory: refuseNodeDirectory,
      });
      const remoteApp = express();
      registerMarkdownImageGrantRoutes(remoteApp, {
        fsPromises: fs,
        path,
        crypto,
        validateDirectoryPath: directories.validateDirectoryPath,
        buildOpenCodeUrl: (route) => `${opencodeBase}${route}`,
        getOpenCodeAuthHeaders: () => ({}),
      });
      registerFsRoutes(remoteApp, {
        os,
        path,
        fsPromises: fs,
        spawn: () => { throw new Error('spawn unused'); },
        crypto,
        normalizeDirectoryPath: (value) => value,
        resolveProjectDirectory: directories.resolveProjectDirectory,
        buildAugmentedPath: () => process.env.PATH ?? '',
        resolveGitBinaryForSpawn: () => 'git',
        openchamberUserConfigRoot: configRoot,
      });
      remoteServer = await listen(remoteApp);
      const remotePort = remoteServer.address().port;
      const pairedDispatcher = createNodeDispatcher({
        nodes: {
          isKnown: async (nodeId) => nodeId === NODE,
          reachOf: () => 'online',
          capabilitiesOf: async () => ['node.hub.v1'],
          tokenOf: async () => TOKEN,
          want: () => undefined,
          requester: {
            request: (_nodeId, { method, path: targetPath, headers, body }) => new Promise((resolve, reject) => {
              const req = http.request({ host: '127.0.0.1', port: remotePort, method, path: targetPath, headers }, (res) => {
                resolve({ status: res.statusCode, headers: res.headers, body: res });
              });
              req.on('error', reject);
              if (body instanceof Readable) body.pipe(req);
              else req.end(body ?? undefined);
            }),
            hostFor: () => 'machine.test',
            close: () => undefined,
          },
        },
        sessions: {
          holderOf: () => null,
          confirmHolder: async () => null,
          isConflicting: () => false,
        },
        logger: { warn: () => undefined },
      });
      const pairedHubApp = express();
      pairedHubApp.use(pairedDispatcher.middleware);
      pairedHubServer = await listen(pairedHubApp);
      const base = `http://127.0.0.1:${pairedHubServer.address().port}`;
      const nodeWorkspace = key(realWorkspace);

      const pageGrantResponse = await fetch(`${base}/api/openchamber/sessions/ses_remote_img/markdown-image-grants`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-opencode-directory': encodeURIComponent(nodeWorkspace),
          'x-opencode-directory-encoding': 'uri',
        },
        body: JSON.stringify({
          directory: nodeWorkspace,
          messageId: 'msg_1',
          callId: 'call_render_1',
          sources: [outsidePng],
        }),
      });
      expect(pageGrantResponse.status).toBe(200);
      const pageGrants = await pageGrantResponse.json();
      expect(pageGrants.results).toEqual([
        expect.objectContaining({
          source: outsidePng,
          status: 'ready',
          path: realOutsidePng,
          outsideFileGrant: expect.any(String),
        }),
      ]);
      const [outsideEntry] = pageGrants.results;
      const outsideRaw = await fetch(
        `${base}/api/fs/raw?${new URLSearchParams({
          path: outsideEntry.path,
          directory: nodeWorkspace,
          allowOutsideWorkspace: 'true',
          outsideFileGrant: outsideEntry.outsideFileGrant,
        }).toString()}`,
      );
      expect(outsideRaw.status).toBe(200);
      expect(outsideRaw.headers.get('content-type')).toContain('image/png');
      expect(Buffer.from(await outsideRaw.arrayBuffer())).toEqual(png);

      const markdownGrantResponse = await fetch(`${base}/api/openchamber/sessions/ses_remote_img/markdown-image-grants`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-opencode-directory': encodeURIComponent(nodeWorkspace),
          'x-opencode-directory-encoding': 'uri',
        },
        body: JSON.stringify({
          directory: nodeWorkspace,
          messageId: 'msg_1',
          sources: ['docs/diagram.png', 'docs/missing.png'],
        }),
      });
      expect(markdownGrantResponse.status).toBe(200);
      const markdownGrants = await markdownGrantResponse.json();
      expect(markdownGrants.results).toEqual([
        { source: 'docs/diagram.png', status: 'ready', path: path.join(realWorkspace, 'docs', 'diagram.png') },
        { source: 'docs/missing.png', status: 'missing' },
      ]);
      const insideRaw = await fetch(
        `${base}/api/fs/raw?${new URLSearchParams({
          path: markdownGrants.results[0].path,
          directory: nodeWorkspace,
        }).toString()}`,
      );
      expect(insideRaw.status).toBe(200);
      expect(insideRaw.headers.get('content-type')).toContain('image/png');
      expect(Buffer.from(await insideRaw.arrayBuffer())).toEqual(png);
    } finally {
      if (pairedHubServer) await close(pairedHubServer);
      if (remoteServer) await close(remoteServer);
      if (opencodeServer) await close(opencodeServer);
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
