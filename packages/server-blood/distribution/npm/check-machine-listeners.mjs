import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/nodes/${name}.js`)));
  const { createPreviewListeners, isOnHubComputer } = await load('preview-listeners');
  const { BUN_OUTDATED, NodeError } = await load('errors');
  const trace = [];
  const checks = { isLocalScope: () => true, isHubCaller: async () => false };
  const peer = { headers: { host: 'localhost:3000' }, socket: { remoteAddress: '::ffff:127.0.0.1' } };
  assert.equal(await isOnHubComputer(peer, checks), true);
  peer.headers.forwarded = 'local';
  assert.equal(await isOnHubComputer(peer, checks), false);
  const listeners = createPreviewListeners({
    want: id => trace.push(id), logger: { warn: () => {} },
    openSocket: async (id, target) => {
      trace.push([id, target]);
      throw new NodeError(BUN_OUTDATED, 'Upgrade required');
    },
  });
  try {
    const first = listeners.open('desk', 1234);
    assert.equal(first, listeners.open('desk', 1234));
    const response = await fetch(`http://127.0.0.1:${await first}/test`, { signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 502);
    assert.equal(await response.text(), 'Upgrade required');
    assert.equal(trace[1][1].pathWithQuery, '/api/dev-tunnel?port=1234');
    listeners.closeAll();
    const next = listeners.open('desk', 1234);
    assert.notEqual(first, next);
    listeners.closeAll();
    await next;
    return trace;
  } finally { listeners.closeAll(); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Real preview listener, shared promise, loopback scope, upstream error page and early close match');
