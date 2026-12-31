import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const security = await load('security/request-security');
  const guard = await load('security/host-guard');
  const addresses = await load('security/client-address');
  const relay = await load('relay/provenance');
  const runtime = security.createRequestSecurityRuntime({
    readSettingsFromDiskMigrated: async () => ({ publicOrigin: 'https://example.test' }),
  });
  const originResults = [];
  for (const origin of ['null', '', 'https://example.test', 'http://localhost:9000', 'http://127.0.0.1:9000',
    'https://openchamber-preview.localhost:4000', 'openchamber-ui://app', 'capacitor://localhost', 'https://localhost']) {
    const request = { headers: { origin, host: 'localhost:9000', 'access-control-request-headers': 'Accept, X-Test' } };
    const socket = await security.isPasswordlessSocketOriginAllowed(request, runtime.isRequestOriginAllowed);
    originResults.push([socket, security.isOpaqueOriginRequest(request), security.isLocalDevClientOrigin(origin),
      security.resolveClientCorsHeaders(request, { allowLocalDevOrigins: true }), await runtime.isRequestOriginAllowed(request)]);
  }
  const policy = security.buildFrameAncestorsPolicy({ allowLocalDevOrigins: true, extra: 'https://example.test, https://test.local:123' });
  const req = { socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { host: 'localhost', ...relay.relayProofHeaders() } };
  assert.equal(security.needsSocketAuth(false, req), false);
  relay.consumeRelayProof(req);
  assert.equal(security.needsSocketAuth(false, req), true);
  assert.equal(addresses.rateLimitKey(req, 'none'), 'relay');
  const forwarded = ['proto=https', 'for="a,b";proto="https"', 'proto=https, proto=http', 'proto=http', 'for=a'].map(value => {
    const client = { headers: { forwarded: value, 'x-forwarded-for': '192.0.2.1', host: 'localhost' }, socket: req.socket };
    return [addresses.isSameMachineRequest(client), addresses.isSecureOrLocalConnection(client), addresses.rateLimitKey(client, 'none')];
  });
  const hosts = ['localhost', '127.0.0.1', '[::1]:8000', 'example.test', 'example.lan'].map(value => guard.isRebindSafeHost(value));
  const server = createServer((_req, res) => res.end('ok'));
  assert.equal(runtime.guardPasswordlessHosts(server, () => false), server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    for (const [host, expected] of [['localhost', 200], ['example.test', 403]]) {
      const request = get({ hostname: '127.0.0.1', port: server.address().port, headers: { host } });
      const [response] = await once(request, 'response');
      assert.equal(response.statusCode, expected);
      response.resume();
      await once(response, 'end');
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
  return { originResults, hosts, policy, forwarded };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('HTTP host guard, relay identity, origin policy and forwarding match');
