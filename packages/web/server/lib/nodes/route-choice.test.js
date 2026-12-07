import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { NodeError } from './errors.js';
import { createNodesHost } from './host.js';
import { createNodeRegistry } from './registry.js';
import { chooseRoute } from './route-choice.js';
import { autoCandidates } from './auto.js';
import { createDelegation } from './delegation.js';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const ssh = { kind: 'ssh', destination: 'island', port: 3002 };
const direct = { kind: 'direct', url: 'http://192.168.1.20:3002' };
const relay = { kind: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };

const controlled = (routes) => {
  const answers = new Map(routes.map((route) => [route.kind, deferred()]));
  const probed = [];
  const headstart = deferred();
  return {
    answers,
    probed,
    headstart,
    choose: (includeRelay = true) => chooseRoute({
      routes,
      includeRelay,
      headstart: () => headstart.promise,
      probe: (route) => {
        probed.push(route.kind);
        return answers.get(route.kind).promise;
      },
    }),
  };
};

describe('route choice', () => {
  it('takes the first route in stored order that answers, even when a later one answers sooner, and leaves the relay alone', async () => {
    const run = controlled([ssh, direct, relay]);
    const choice = run.choose();
    run.answers.get('direct').resolve('direct answer');
    run.answers.get('ssh').resolve('ssh answer');
    const { winner, failures } = await choice;
    expect(winner).toMatchObject({ route: ssh, index: 0, result: 'ssh answer' });
    expect(failures).toEqual([]);
    run.headstart.resolve();
    expect(run.probed).toEqual(['ssh', 'direct']);
  });

  it('skips a route that names another server and takes the next one', async () => {
    const run = controlled([ssh, direct, relay]);
    const choice = run.choose();
    run.answers.get('ssh').reject(new NodeError('server_mismatch', 'other server'));
    run.answers.get('direct').resolve('direct answer');
    const { winner, failures } = await choice;
    expect(winner.route).toBe(direct);
    expect(failures.map(({ error }) => error.code)).toEqual(['server_mismatch']);
  });

  it('tries the relay once the others had their head start, and the relay wins while they still wait', async () => {
    const run = controlled([ssh, relay]);
    const choice = run.choose();
    expect(run.probed).toEqual(['ssh']);
    run.headstart.resolve();
    run.answers.get('relay').resolve('relay answer');
    const { winner } = await choice;
    expect(winner).toMatchObject({ route: relay, index: 1 });
    expect(run.probed).toEqual(['ssh', 'relay']);
  });

  it('tries the relay without waiting out the head start when every other route failed', async () => {
    const run = controlled([ssh, relay]);
    run.answers.get('ssh').reject(new NodeError('node_unreachable', 'refused'));
    run.answers.get('relay').reject(new NodeError('node_unreachable', 'relay down'));
    const { winner, failures } = await run.choose();
    expect(winner).toBeNull();
    expect(failures.map(({ route }) => route.kind)).toEqual(['ssh', 'relay']);
  });

  it('never touches the relay when the round leaves it out', async () => {
    const run = controlled([ssh, relay]);
    const choice = run.choose(false);
    run.headstart.resolve();
    run.answers.get('ssh').reject(new NodeError('node_unreachable', 'refused'));
    expect((await choice).winner).toBeNull();
    expect(run.probed).toEqual(['ssh']);
  });
});

const statusOf = (serverId) => ({ v: 1, serverId, name: 'island', version: '9.9.9', platform: 'linux', capabilities: ['node.hub.v1'], slots: { total: 2, busy: 0, free: 2 } });

const startMachine = async (serverId) => {
  const machine = { serverId, hang: false, heard: deferred() };
  const server = http.createServer((req, res) => {
    machine.heard.resolve(req.url);
    if (machine.hang) return;
    if (req.url === '/api/openchamber/control' && machine.control) return machine.control(res);
    if (req.url === '/health') res.end(JSON.stringify({ serverId: machine.serverId }));
    else if (req.url === '/api/openchamber/node/status') res.end(JSON.stringify(statusOf(machine.serverId)));
    else res.end(JSON.stringify({ projects: [] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  machine.url = `http://127.0.0.1:${server.address().port}`;
  machine.stop = () => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  });
  return machine;
};

const fakeRelay = (answerAs) => {
  const requests = [];
  const answer = (body, status = 200) => ({ status, headers: {}, body: Readable.from([Buffer.from(JSON.stringify(body))]) });
  return {
    requests,
    connection: (route) => ({
      host: 'relay.example',
      close: () => undefined,
      request: async ({ path: requestPath }) => {
        requests.push(requestPath);
        if (answerAs.serverId === null) throw new NodeError('node_unreachable', 'relay down');
        if (requestPath === '/health') return answer({ serverId: answerAs.serverId ?? route.serverId });
        if (requestPath === '/api/openchamber/node/status') return answer({ ...statusOf('machine-1'), models: ['a/b'] }, answerAs.status ?? 200);
        if (requestPath === '/api/openchamber/control') return answer({ sessionId: 'ses_remote', directory: '/srv/app', promptDispatched: true });
        await answerAs.projectsReady;
        return answer({ projects: answerAs.projects ?? [] });
      },
    }),
    wake: () => undefined,
    retire: () => undefined,
    allows: () => true,
    close: () => undefined,
  };
};

const opened = [];
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
});

const hostWith = async (routes, relayAnswer, headstart = () => new Promise(() => undefined)) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
  const registry = createNodeRegistry({ directory });
  const relayFake = fakeRelay(relayAnswer);
  const host = createNodesHost({
    registry,
    hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '9.9.9' }),
    controlDirectory: null,
    installSpec: () => '@openchamber/web',
    relayClient: { appVersion: '9.9.9', platform: 'test' },
    relay: relayFake,
    headstart,
    isBlocked: () => false,
    logger: { warn: () => undefined },
  });
  opened.push(async () => {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const { node } = await registry.add({ name: 'island', serverId: 'machine-1', source: 'pairing', routes, clientId: 'c1', token: 'oc_client_test', last: null });
  return { host, node, relayFake };
};

describe('machine probing across routes', () => {
  it('stays on a direct route that answers and opens no relay tunnel', async () => {
    const machine = await startMachine('machine-1');
    opened.push(machine.stop);
    const { host, node, relayFake } = await hostWith([{ kind: 'direct', url: machine.url }, { ...relay, serverId: 'machine-1' }], {});
    const view = await host.retry(node.id);
    expect(view).toMatchObject({ reach: 'online', route: 'direct' });
    expect(relayFake.requests).toEqual([]);
  });

  it('moves to the relay when the direct route answers for another server, and back once it answers for this one', async () => {
    const machine = await startMachine('someone-else');
    opened.push(machine.stop);
    const { host, node, relayFake } = await hostWith([{ kind: 'direct', url: machine.url }, { ...relay, serverId: 'machine-1' }], {});
    expect(await host.retry(node.id)).toMatchObject({ reach: 'online', route: 'relay', error: null });
    expect(relayFake.requests.slice(0, 2)).toEqual(['/health', '/api/openchamber/node/status']);
    machine.serverId = 'machine-1';
    const relayRequests = relayFake.requests.length;
    expect(await host.retry(node.id)).toMatchObject({ reach: 'online', route: 'direct' });
    expect(relayFake.requests.length).toBe(relayRequests);
  });

  it('reports refused when a route names another server and nothing else answers', async () => {
    const machine = await startMachine('someone-else');
    opened.push(machine.stop);
    const { host, node } = await hostWith([{ kind: 'direct', url: machine.url }, { ...relay, serverId: 'machine-1' }], { serverId: null });
    expect(await host.retry(node.id)).toMatchObject({ reach: 'refused', route: null });
  });

  it('reaches a relay-only machine on demand and reports it unreachable only after a probe failed', async () => {
    const relayAnswer = {};
    const { host, node, relayFake } = await hostWith([{ ...relay, serverId: 'machine-1' }], relayAnswer);
    expect(await host.retry(node.id)).toMatchObject({ reach: 'online', route: 'relay' });
    relayAnswer.serverId = null;
    expect(await host.retry(node.id)).toMatchObject({ reach: 'unreachable', route: null, errorCode: 'node_unreachable' });
    expect(relayFake.requests.at(-1)).toBe('/health');
  });

  it('chooses a relay-only machine for Auto before any Machines page asks for it', async () => {
    const identity = 'github.com/acme/app';
    const projects = [{ directory: '/srv/app', name: 'app', identity, defaultBranch: 'main', worktrees: [] }];
    const { host, node, relayFake } = await hostWith([{ ...relay, serverId: 'machine-1' }], { projects });
    expect(host.liveOf(node.id).reach).toBe('checking');
    expect(relayFake.requests).toEqual([]);
    const { candidates } = await autoCandidates({
      nodes: host.known, liveOf: host.liveOf, askStatus: host.demandStatus,
      local: async () => ({ included: false, free: 0, total: 1, models: [] }),
    }, { identity, model: 'a/b', localName: 'laptop' });
    expect(candidates).toEqual([{ kind: 'node', node, route: 'relay', free: 2 }]);
    expect(relayFake.requests).toEqual(['/health', '/api/openchamber/node/status', '/api/openchamber/node/projects']);
  });

  it('waits for the cold relay before sending the first explicit delegation', async () => {
    const projects = deferred();
    const { host, node, relayFake } = await hostWith([{ ...relay, serverId: 'machine-1' }], { projectsReady: projects.promise });
    const delegation = createDelegation({ host, delegations: {}, readIdentity: async () => null });
    expect(host.liveOf(node.id).reach).toBe('checking');
    try {
      await expect(delegation.start({
        node, chosenBy: 'caller', parentSessionId: null, input: { directory: `/nodes/${node.id}/srv/app`, prompt: 'Look around' },
        contextDirectory: null, owned: false, requireSlot: false,
      })).resolves.toMatchObject({ sessionId: 'ses_remote' });
      expect(relayFake.requests.at(-1)).toBe('/api/openchamber/control');
    } finally {
      projects.resolve();
      await host.demandStatus(node.id, 1_000);
    }
  });

  it('aborts the response at the request deadline even while a direct machine keeps sending bytes', async () => {
    const machine = await startMachine('machine-1');
    opened.push(machine.stop);
    const closed = deferred();
    const responding = deferred();
    machine.control = (res) => {
      res.write('{"answer":"');
      res.once('close', closed.resolve);
      responding.resolve(res);
    };
    const { host, node } = await hostWith([{ kind: 'direct', url: machine.url }], {});
    await host.retry(node.id);
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    try {
      const answer = await host.request(node.id, { path: '/api/openchamber/control', timeoutMs: 170 });
      const response = await responding.promise;
      const chunks = answer.body[Symbol.asyncIterator]();
      expect((await chunks.next()).done).toBe(false);
      response.write('more');
      expect((await chunks.next()).value.toString()).toBe('more');
      expect(timeout).toHaveBeenCalledWith(170);
      deadline.abort();
      await expect(chunks.next()).rejects.toThrow();
      await closed.promise;
    } finally {
      timeout.mockRestore();
    }
  });

  it('keeps a cold relay token refusal distinct from a disconnected machine', async () => {
    const { host, node } = await hostWith([{ ...relay, serverId: 'machine-1' }], { status: 401 });
    const delegation = createDelegation({ host, delegations: {}, readIdentity: async () => null });
    await expect(delegation.control(node.id, 'session.status', {}, 1_000))
      .rejects.toMatchObject({ code: 'node_refused', transportFailure: false, message: expect.stringContaining('no longer accepts') });
  });

  it('classifies a direct response that disconnects after its headers as a transport failure', async () => {
    const machine = await startMachine('machine-1');
    opened.push(machine.stop);
    const responding = deferred();
    machine.control = (res) => {
      res.write('{"answer":');
      responding.resolve(res);
    };
    const { host, node } = await hostWith([{ kind: 'direct', url: machine.url }], {});
    await host.retry(node.id);
    const request = async (...args) => {
      const answer = await host.request(...args);
      (await responding.promise).destroy();
      return answer;
    };
    const delegation = createDelegation({ host: { ...host, request }, delegations: {}, readIdentity: async () => null });
    await expect(delegation.control(node.id, 'session.status', {}, 1_000))
      .rejects.toMatchObject({ code: 'node_unreachable', statusCode: 503, transportFailure: true });
  });

  it('does not dial the relay for a machine removed while its probe waited out the head start', async () => {
    const machine = await startMachine('machine-1');
    opened.push(machine.stop);
    machine.hang = true;
    const headstart = deferred();
    const { host, node, relayFake } = await hostWith([{ kind: 'direct', url: machine.url }, { ...relay, serverId: 'machine-1' }], {}, () => headstart.promise);
    const retrying = host.retry(node.id);
    await machine.heard.promise;
    machine.hang = false;
    expect(await host.remove(node.id)).toMatchObject({ removed: true, revoked: true });
    headstart.resolve();
    await machine.stop();
    await retrying;
    expect(relayFake.requests).toEqual([]);
  });
});

