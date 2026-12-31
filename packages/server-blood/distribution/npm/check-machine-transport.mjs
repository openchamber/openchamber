import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const transport = await import(pathToFileURL(file));
  const { openRouteConnection, readAnswerBytes, sendToNode, openWindowConnection, withinDeadline } = transport;
  const trace = [];
  const server = createServer(async (req, res) => {
    const body = await readAnswerBytes(req);
    trace.push([req.method, req.url, req.headers.authorization, req.headers.cookie, req.headers.origin,
      req.headers['content-type'], req.headers['accept-encoding'], body.toString()]);
    res.setHeader('content-type', 'application/json');
    res.end(req.url === '/health' ? '{"serverId":"desk"}' : body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const headers = { authorization: 'local', cookie: 'fixture' };
  const window = openWindowConnection({ url, headers, serverId: 'desk' });
  const forward = openRouteConnection({ kind: 'forward', hostId: 'desk' }, { forward: async id => id === 'desk' ? port : null });
  const ssh = openRouteConnection({ kind: 'ssh', destination: '127.0.0.1:1', port }, { controlDirectory: null });
  try {
    const data = '{"item":"✓"}';
    const answer = await sendToNode(window, { method: 'PUT', path: '/first', body: data, timeoutMs: 2000 });
    assert.equal(answer.text, data);
    assert.equal(trace[0][1], '/health');
    assert.equal(trace[0][2], undefined);
    assert.equal(trace[1][2], 'local');
    const body = Readable.from(['one', Buffer.from('two')]);
    const echo = await forward.request({ path: '/echo', method: 'POST', body });
    assert(echo.body instanceof Readable);
    assert.equal(await transport.readAnswerText(echo.body), 'onetwo');
    await assert.rejects(readAnswerBytes(Readable.from(['✓']), 2), { code: 'node_answer_too_large' });
    await assert.rejects(ssh.request({ path: '/', timeoutMs: 2000 }), { code: 'node_unreachable' });
    assert.throws(() => openRouteConnection({ kind: 'direct', url: 'http://203.0.113.1' }, {}), { code: 'https_required' });
    const relay = { connection: route => route };
    const route = { kind: 'relay' };
    assert.equal(openRouteConnection(route, { relay }), route);
    const abort = new AbortController();
    assert.equal(transport.nodeRequestSignal(0, abort.signal), abort.signal);
    const pending = withinDeadline(abort.signal, () => new Promise(() => {}));
    abort.abort();
    await assert.rejects(pending, { code: 'node_unreachable' });
    await assert.rejects(withinDeadline(abort.signal, () => assert.fail()), { code: 'node_unreachable' });
    return [trace, transport.sshArgs('user@[::1]:222', null, ['-W', 'localhost:80'], null),
      ['-x', 'host:0', 'host:65536', 'desk', '[::1]'].map(transport.parseSshDestination),
      ['127.1.1.1', '172.32.0.1', '100.64.0.1', 'fd00::1', '::1'].map(transport.isPrivateAddress)];
  } finally {
    for (const client of [window, forward, ssh]) client.close();
    server.close();
  }
}
const path = 'lib/nodes/transport.js';
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Window identity, HTTP streams, SSH child failure, relay identity and deadlines match');
