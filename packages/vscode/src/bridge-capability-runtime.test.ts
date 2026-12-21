import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { handleCapabilityBridgeMessage } from './bridge-capability-runtime';

const REWIND = 'api.session-revert-conversation-only.v1';
const REWIND_PATH = '/api/session/{sessionID}/revert/conversation-only';

const capabilitiesFor = async (getApiUrl: () => string | null) => {
  const manager = { getApiUrl, getOpenCodeAuthHeaders: () => ({}) };
  return (await handleCapabilityBridgeMessage({ id: '1', type: 'api:opencode/capabilities' }, { manager }))?.data;
};

for (const { upstream, paths, capabilities } of [
  { upstream: 'stock', paths: {}, capabilities: [] },
  { upstream: 'capable', paths: { [REWIND_PATH]: { post: {} } }, capabilities: [REWIND] },
]) {
  test(`the extension host reads the rewind support of a ${upstream} upstream`, async () => {
    const methods: (string | undefined)[] = [];
    const server = createServer((request, response) => {
      methods.push(request.method);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(request.url === '/api/info' ? { version: '2.6.4', pid: 1 } : { paths }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The test server has no port');
    try {
      assert.deepEqual(await capabilitiesFor(() => `http://127.0.0.1:${address.port}`), { capabilities, pendingCapabilities: [] });
      assert.deepEqual(methods, ['GET', 'GET']);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
}

test('the extension host keeps rewind pending until OpenCode has an address', async () => {
  assert.deepEqual(await capabilitiesFor(() => null), { capabilities: [], pendingCapabilities: [REWIND] });
});
