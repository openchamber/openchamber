import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDelegations } from './delegations.js';
import { createNodeRegistry } from './registry.js';
import { createMachinesRuntime, machineWork, mergeMachineSessions } from './wiring.js';

const TEXT = 'the text of the agent';
const closers = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

/**
 * The machines runtime as the server builds it, with one machine behind a real socket, which also stands in for this
 * computer's OpenCode. The machine has claimed `claimed` before the hub's index saw any of those ids, the registry
 * holds a row of the machine for each of `recorded`, and the machine's outbox holds `outbox`.
 */
const hub = async ({ claimed = [], recorded = [], outbox = [], startAnswers = 'ses_new', openCodeAnswers = true } = {}) => {
  const received = [];
  const posted = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (req.url === '/health') return res.end(JSON.stringify({ serverId: 'machine-1' }));
      if (req.url === '/api/openchamber/node/status') {
        return res.end(JSON.stringify({ v: 1, serverId: 'machine-1', name: 'island', version: '9.9.9', platform: 'linux', capabilities: ['node.hub.v1', 'node.agent-tools.v1'], slots: { total: 2, busy: 0, free: 2 } }));
      }
      if (req.url.startsWith('/opencode/')) {
        posted.push({ url: req.url, body: JSON.parse(body) });
        return res.end('{}');
      }
      if (req.url === '/api/openchamber/node/outbox') return res.end(JSON.stringify({ entries: outbox, next: null }));
      if (req.url === '/api/openchamber/node/outbox/ack') return res.end(JSON.stringify({ acknowledged: JSON.parse(body).ids.length }));
      if (req.method !== 'POST') return res.end(JSON.stringify({ projects: [] }));
      received.push(body);
      const { action, input } = JSON.parse(body);
      const sessionId = action === 'session.create' ? startAnswers : input.sessionId;
      return res.end(JSON.stringify({ sessionId, directory: '/srv/app', promptDispatched: true }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-wiring-'));
  closers.push(() => fs.rm(dataDir, { recursive: true, force: true, maxRetries: 3 }));
  closers.push(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const registry = createNodeRegistry({ directory: path.join(dataDir, 'nodes') });
  const { node } = await registry.add({ name: 'island', serverId: 'machine-1', source: 'pairing', routes: [{ kind: 'direct', url: `http://127.0.0.1:${server.address().port}` }], clientId: 'c1', token: 'oc_client_hub', last: null });
  await registry.update(node.id, (record) => ({ ...record, agents: true }));
  await fs.writeFile(path.join(dataDir, 'nodes', 'claims.json'), JSON.stringify({ version: 1, claims: Object.fromEntries(claimed.map((id) => [id, node.id])) }));
  const registered = createDelegations({ directory: path.join(dataDir, 'nodes') });
  for (const sessionId of recorded) {
    await registered.add({ sessionId, nodeId: node.id, parentSessionId: 'ses_other', recipient: { kind: 'session', sessionId: 'ses_other' } });
  }
  const get = vi.fn(async ({ sessionID }) => {
    if (sessionID === 'ses_hubown') return { id: sessionID };
    if (!openCodeAnswers) throw new Error('OpenCode is restarting');
    throw Object.assign(new Error('not found'), { _tag: 'SessionNotFoundError' });
  });
  const runtime = createMachinesRuntime({
    dataDir, version: '9.9.9', saveMachineIcon: async () => undefined, readSettings: async () => ({}), readSessionStates: () => ({}),
    openCodeClient: () => ({ session: { get } }), getServerId: async () => 'hub', getRelayIdentity: async () => { throw new Error('no relay'); },
    authenticateClientToken: async () => null, readSessionMetadata: async () => undefined, updateSessionMetadata: async () => ({ changed: false }),
    globalEventHub: { subscribeEvent: () => () => undefined, subscribeStatus: () => () => undefined, injectEvent: () => undefined },
    broadcastUiEvent: () => undefined, buildOpenCodeUrl: (route) => `http://127.0.0.1:${server.address().port}/opencode${route}`, getOpenCodeAuthHeaders: () => ({}),
    isSpaceSessionId: (sessionId) => sessionId === 'ses_space',
  });
  closers.push(() => runtime.close());
  // A session list waits for the saved claims, so the claim is in the index before the action asks for it.
  await mergeMachineSessions([]);
  // As the server does when it starts.
  await runtime.loadTeam();
  const here = vi.fn(async () => ({ where: 'here' }));
  const route = (action, input) => machineWork.route(action, input, '/Users/me/app', { contextSessionId: 'ses_parent' }, here);
  return { node, received, posted, here, route };
};

describe('an agent action by session id, against a machine that claimed the id', () => {
  it.each([
    ['of this computer', 'ses_hubown'],
    ['of a space of this computer', 'ses_space'],
  ])('keeps a session %s here and sends the machine nothing', async (_, sessionId) => {
    const { route, here, received } = await hub({ claimed: [sessionId] });

    await expect(route('session.send', { sessionId, prompt: TEXT })).resolves.toEqual({ where: 'here' });

    expect(here).toHaveBeenCalledOnce();
    expect(received).toEqual([]);
  });

  it.each([
    ['of this computer, claimed', 'ses_hubown', ['ses_hubown']],
    ['of this computer, not claimed', 'ses_hubown', []],
    ['of a space of this computer, claimed', 'ses_space', ['ses_space']],
    ['of a space of this computer, not claimed', 'ses_space', []],
  ])('keeps a session %s here although the registry names the machine for its id', async (_, sessionId, claimed) => {
    const { route, here, received } = await hub({ claimed, recorded: [sessionId] });

    await expect(route('session.send', { sessionId, prompt: TEXT })).resolves.toEqual({ where: 'here' });

    expect(here).toHaveBeenCalledOnce();
    expect(received).toEqual([]);
  });

  it.each([
    ['', true],
    [', also while OpenCode cannot answer', false],
  ])('sends a session only the registry knows to its machine%s', async (_, openCodeAnswers) => {
    const { route, here, received } = await hub({ recorded: ['ses_machine'], openCodeAnswers });

    await expect(route('session.send', { sessionId: 'ses_machine', prompt: TEXT })).resolves.toMatchObject({ sessionId: 'ses_machine', promptDispatched: true });

    expect(here).not.toHaveBeenCalled();
    expect(received.map((body) => JSON.parse(body).input.prompt)).toEqual([TEXT]);
  });

  it.each([
    ['', true],
    [', also while OpenCode cannot answer', false],
  ])('sends a session of the machine to the machine%s', async (_, openCodeAnswers) => {
    const { route, here, received } = await hub({ claimed: ['ses_machine'], openCodeAnswers });

    await expect(route('session.send', { sessionId: 'ses_machine', prompt: TEXT })).resolves.toMatchObject({ sessionId: 'ses_machine', promptDispatched: true });

    expect(here).not.toHaveBeenCalled();
    expect(received.map((body) => JSON.parse(body))).toEqual([{ action: 'session.send', input: { sessionId: 'ses_machine', prompt: TEXT } }]);
  });
});

describe('a start on a machine, as the server wires it', () => {
  const start = ({ route, node }) => route('session.create', { target: { kind: 'node', node: 'island' }, directory: `/nodes/${node.id}/srv/app`, prompt: TEXT });

  it.each(['ses_hubown', 'ses_space'])('refuses the answered id %s', async (startAnswers) => {
    await expect(start(await hub({ startAnswers }))).rejects.toMatchObject({ statusCode: 502 });
  });

  it('delivers a result that came before the record at once, without a sweep', async () => {
    const early = {
      id: 'msg_0000000000000000000001', hub: 'hub', recipient: { kind: 'session', sessionId: 'ses_parent' }, sessionId: 'ses_new',
      text: 'Done', description: 'Quick', metadata: { source: 'openchamber-session', sessionID: 'ses_new', state: 'completed' },
      wake: true, at: new Date().toISOString(), acked: false,
    };
    const machine = await hub({ outbox: [early] });

    await machine.route('session.create', { target: { kind: 'node', node: 'island' }, directory: `/nodes/${machine.node.id}/srv/app`, prompt: TEXT, ownWork: true });

    await vi.waitFor(() => expect(machine.posted.map((post) => [post.url, post.body.id])).toEqual([['/opencode/api/session/ses_parent/synthetic', early.id]]));
  });

  it('takes a new id', async () => {
    await expect(start(await hub())).resolves.toMatchObject({ sessionId: 'ses_new' });
  });
});
