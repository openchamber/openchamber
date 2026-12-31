import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const hub = { serverId: 'hub', label: 'Desk', version: '2.0.0' };
const jwk = { kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) };
const text = async stream => { let all = ''; for await (const chunk of stream) all += chunk; return all; };

async function exercise(file) {
  const { createNodeEnrollment, readRelayCandidate, revokeOnNode, assertSafeToSendSecret } = await import(pathToFileURL(file));
  const trace = [];
  let answers = {};
  const machine = {
    'GET /health': [200, { serverId: 'machine', openchamberVersion: '2.0.0' }],
    'POST /auth/session': [200, {}, { 'set-cookie': 'sid=1; Path=/' }],
    'POST /api/client-auth/clients': [201, { client: { id: 'c1', clientKind: 'hub' }, token: 'oc_client_a' }],
    'POST /api/client-auth/clients/hub-exchange': [201, { client: { id: 'c2', clientKind: 'hub' }, token: 'oc_client_b' }],
    'POST /api/client-auth/pairing/redeem': [200, { client: { id: 'c3', clientKind: 'hub' }, clientToken: 'oc_client_c' }],
    'GET /api/openchamber/node/status': [200, { v: 1, serverId: 'machine', name: 'Box', version: '2', platform: 'linux', capabilities: ['a'], extra: 1 }],
    'GET /api/client-auth/connection/candidates': [200, { candidates: [{ type: 'lan' }, { type: 'relay', relayUrl: 'wss://relay.test/ws', serverId: 'other', hostEncPubJwk: jwk },
      { type: 'relay', relayUrl: 'wss://relay.test/ws', serverId: 'machine', hostEncPubJwk: jwk }] }],
    'DELETE /api/client-auth/clients/c%201': [404, {}],
  };
  const reply = (key, body, headers, via) => {
    trace.push([via, key, body, headers.authorization ?? headers.cookie ?? null]);
    return answers[key] ?? machine[key] ?? [404, {}];
  };
  const server = http.createServer(async (req, res) => {
    const [status, body, headers] = reply(`${req.method} ${req.url}`, await text(req), req.headers, 'direct');
    res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  let allows = true, relayUp = true;
  const relay = {
    allows: () => allows, close: () => undefined, wake: () => undefined, retire: () => undefined,
    connection: route => ({
      host: 'relay.test', close: () => trace.push(['relay closed']), openSocket: () => assert.fail('unused'),
      async request({ method = 'GET', path, body, headers = {} }) {
        if (!relayUp) throw new Error('relay offline');
        const [status, data, extra = {}] = reply(`${method} ${path}`, body ? String(body) : '', headers, route.kind);
        return { status, headers: extra, body: Readable.from([JSON.stringify(data)]) };
      },
    }),
  };
  const home = await mkdtemp(join(tmpdir(), 'oc-enroll-'));
  const path = process.env.PATH;
  const enrollment = createNodeEnrollment({ hubIdentity: async () => hub, installSpec: () => 'unused', context: { controlDirectory: home, relay } });
  const plain = value => JSON.parse(JSON.stringify(value).replaceAll(url, 'http://machine').replaceAll(home, '/home'));
  const attempt = async (name, run) => {
    const value = await run().then(result => {
      result.connection?.close();
      return 'joins' in result ? result : { enrollment: result.enrollment, route: result.route, status: result.status };
    }, error => ({ code: error.code, message: error.message }));
    trace.push([name, value]);
    answers = {};
    return value;
  };
  const link = (candidates, extra) => `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({
    v: 2, pairingId: 'pair', secret: 'local', label: 'Link', candidates, ...extra })).toString('base64url')}`;
  const direct = { type: 'lan', url, priority: 1 };
  const relayed = { type: 'relay', relayUrl: 'wss://relay.test/ws', serverId: 'machine', hostEncPubJwk: jwk, priority: 9 };
  try {
    const password = (value = 'pw', at = url) => () => enrollment.enroll({ method: 'password', url: at, password: value });
    assert.equal((await attempt('password', password())).enrollment.clientId, 'c1');
    await attempt('no password', password(null));
    await attempt('address', password('pw', 'ftp://x'));
    assert.equal((await attempt('public', password('pw', 'http://8.8.8.8'))).code, 'https_required');
    for (const [key, status, body] of [
      ['POST /auth/session', 403, {}], ['POST /auth/session', 401, {}], ['POST /auth/session', 200, {}],
      ['POST /api/client-auth/clients', 401, {}], ['POST /api/client-auth/clients', 403, {}], ['POST /api/client-auth/clients', 500, {}],
      ['POST /api/client-auth/clients', 201, { client: { id: 'x', clientKind: 'desktop' }, token: 'oc_client_x' }],
      ['GET /health', 200, {}], ['GET /health', 200, { openchamberVersion: '1' }], ['GET /health', 200, { serverId: 'hub' }],
      ['GET /api/openchamber/node/status', 404, {}], ['GET /api/openchamber/node/status', 500, {}],
      ['GET /api/openchamber/node/status', 200, { ...machine['GET /api/openchamber/node/status'][1], serverId: 'other' }],
    ]) {
      answers = { [key]: [status, body] };
      await attempt(`${key} ${status}`, password());
    }
    const pair = (candidates, extra) => () => enrollment.enroll({ method: 'pairing', link: link(candidates, extra) });
    const paired = await attempt('pairing', pair([direct, relayed]));
    assert.deepEqual(paired.enrollment.routes.map(route => route.kind), ['direct', 'relay']);
    await attempt('other server', pair([direct], { serverId: 'Z'.repeat(43) }));
    for (const status of [429, 410]) {
      answers = { 'POST /api/client-auth/pairing/redeem': [status, {}] };
      await attempt(`redeem ${status}`, pair([direct]));
    }
    const dead = { type: 'lan', url: 'http://127.0.0.1:1', priority: 0 };
    assert.deepEqual((await attempt('fallback', pair([dead, relayed]))).enrollment.routes.map(route => route.kind), ['relay']);
    relayUp = false;
    await attempt('unreachable', pair([dead, relayed]));
    relayUp = true;
    allows = false;
    assert.equal((await attempt('relay denied', pair([relayed]))).code, 'relay_not_allowed');
    allows = true;
    await attempt('no routes', pair([]));
    await attempt('broken link', () => enrollment.enroll({ method: 'pairing', link: 'x' }));
    const external = (obtain, routes) => () => enrollment.enroll({ method: 'external', source: 'account', serverId: 'machine', label: null, obtain, routes });
    const client = { clientId: 'e', clientKind: 'hub', token: 'oc_client_e' };
    const relayRoute = { kind: 'relay', relayUrl: relayed.relayUrl, serverId: 'machine', hostEncPubJwk: jwk };
    await attempt('external', external(async () => client, [{ kind: 'direct', url }, relayRoute, { ...relayRoute, serverId: 'other' }]));
    await attempt('external refused', external(async () => { throw Object.assign(new Error('added'), { code: 'already_added' }); }, [{ kind: 'direct', url }, relayRoute]));
    let calls = 0;
    await attempt('external retry', external(async () => { if (!calls++) throw new Error('first'); return client; }, [{ kind: 'direct', url }, relayRoute]));
    assert.equal(calls, 2);

    const window = { id: 'w', label: 'W', kind: 'direct', url, apiUrl: url };
    const saved = { name: 'Saved', serverId: 'machine', windows: [{ window, secrets: { clientToken: 'device' } }] };
    await attempt('link', () => enrollment.link(saved));
    await attempt('joins', () => enrollment.link(saved, id => id === 'machine'));
    for (const [status, body] of [[401, {}], [403, { code: 'account_access_revoked' }], [403, { code: 'hub_held_by_another_device' }], [403, {}], [404, {}]]) {
      answers = { 'POST /api/client-auth/clients/hub-exchange': [status, body] };
      await attempt(`exchange ${status}`, () => enrollment.link(saved));
    }
    await attempt('no windows', () => enrollment.link({ ...saved, windows: [] }));

    if (process.platform !== 'win32') {
      const program = join(home, 'ssh');
      const act = async body => { await writeFile(program, `#!/bin/sh\n${body}\n`); await chmod(program, 0o755); };
      process.env.PATH = `${home}${delimiter}${path}`;
      const ssh = (command = null) => () => enrollment.enroll({ method: 'ssh', destination: 'box', port: 3000, command, install: false });
      await attempt('command', ssh('a; b'));
      for (const detail of ['error: unknown option --kind', 'sh: openchamber: not found', 'Permission denied']) {
        await act(`echo '${detail}' >&2; exit 1`);
        await attempt(`ssh ${detail}`, ssh());
      }
      for (const output of ['nothing', '{"connectUrl":"x"}']) {
        await act(`echo '${output}'`);
        await attempt(`ssh ${output}`, ssh());
      }
    }
    const link1 = relay.connection({ kind: 'relay' });
    trace.push(['candidate', await readRelayCandidate(link1, 'oc_client_a', 'machine')]);
    assert.equal(await revokeOnNode({ clientId: 'c 1' }, link1, 'oc_client_a'), true);
    await assert.rejects(assertSafeToSendSecret('ftp://box'), { code: 'invalid_url' });
    return plain(trace);
  } finally {
    process.env.PATH = path;
    server.close(); server.closeAllConnections();
    await rm(home, { recursive: true, force: true });
  }
}
const own = await exercise(require.resolve('@openchamber/web/server/lib/nodes/enroll.js'));
const old = await exercise(resolve(reference, 'lib/nodes/enroll.js'));
assert.deepEqual(own, old);
console.log('Enrollment by password, pairing, relay, account, desktop and SSH matches, including refusals and route fallback');
