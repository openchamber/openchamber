import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { once } from 'node:events';
import * as fsPromises from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const { createRelayService } = await load('service');
const { createRelayKeyStore } = await load('key-store');
const { relayProofHeaders, hasRelayProvenance } = await load('provenance');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'relay-service-'));
const app = express();
const server = createServer(app);
const events = [];
let settings = { privateRelay: { enabled: true, relayUrl: 'ws://127.0.0.1:9901' } };
const readSettings = async () => settings;
const relayKeyStore = createRelayKeyStore({ fsPromises, path, dataDir, readSettingsStrict: readSettings,
  async removeLegacySettings(keys) { for (const key of keys) delete settings[key]; } });
const service = createRelayService({
  crypto, readSettings, updateSettingsFromDisk: async change => { settings = change(settings); },
  relayKeyStore, getLocalPort: () => server.address().port,
  hostLock: {
    tryClaim() { events.push('try'); return false; },
    forceClaim() { events.push('force'); return false; },
    otherLiveClaimant: () => ({ pid: 42, host: 'local' }), release: () => events.push('release'),
  },
});
try {
  const off = service.subscribeState(state => events.push(state));
  service.registerRoutes(app, server);
  app.get('/proof', (req, res) => res.json(hasRelayProvenance(req)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await (await fetch(`${base}/proof`, { headers: relayProofHeaders() })).json(), true);
  const route = async (action, body) => (await fetch(`${base}/api/openchamber/relay/${action}`, {
    method: action === 'status' ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();
  await service.startIfEnabled();
  const status = await route('status');
  assert.equal(status.state, 'standby');
  assert.match(status.lastError, /pid 42 on local/);
  assert.equal((await service.getPairingCandidate()).serverId, status.serverId);
  assert.equal((await route('disable')).enabled, false);
  assert.equal(await service.getPairingCandidate(), null);
  assert.equal((await route('enable', { relayUrl: 'ws://127.0.0.1:9902' })).relayUrl, 'ws://127.0.0.1:9902');
  assert.notEqual((await route('reset-identity')).serverId, status.serverId);
  assert.equal(off(), true);
  await service.stop();
  console.log(JSON.stringify(events));
} finally {
  await service.stop();
  server.close();
  server.closeAllConnections();
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
