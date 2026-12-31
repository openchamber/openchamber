import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const file = 'lib/terminal/socket-upgrade.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
async function exercise(source) {
  const { createTerminalAdmission, createTerminalSocketUpgradeHandler } = await import(pathToFileURL(source).href);
  const events = [];
  const req = { url: '/api/terminal/ws', headers: { origin: 'https://example.invalid' } };
  const local = { isRequestOriginAllowed: async () => true };
  const denied = await createTerminalAdmission({ ...local, uiAuthController: {
    enabled: true, socketCredentialOf: async () => null,
  } })(req);
  assert.equal(denied.status, 401);
  const opaque = await createTerminalAdmission(local)({ headers: { origin: 'null' } });
  assert.equal(opaque.status, 403);
  const controller = {
    classifyRequestScope: () => 'tunnel',
    hubClientOf: async () => null,
    getActiveTunnelOrigin: () => req.headers.origin,
    getTunnelSessionFromRequest: () => ({}),
    bindTunnelSession(request, close) {
      assert.equal(request, req);
      events.push('bound');
      close();
      return () => events.push('release');
    },
  };
  const admitted = await createTerminalAdmission({ ...local, tunnelAuthController: controller })(req);
  const client = Object.assign(new EventEmitter(), { terminate: () => events.push('terminate') });
  assert.equal(admitted.bind(client), true);
  client.emit('close');
  const changed = await createTerminalAdmission({
    tunnelAuthController: controller,
    isRequestOriginAllowed: async () => { controller.classifyRequestScope = () => 'local'; return true; },
  })(req);
  assert.equal(changed.status, 401);
  const upgrade = createTerminalSocketUpgradeHandler({
    ...local,
    getWebSocketServer: () => null,
    rejectWebSocketUpgrade: (_socket, status, message) => events.push([status, message]),
  });
  const socket = new PassThrough();
  upgrade(req, socket, Buffer.alloc(0));
  await setImmediate();
  socket.destroy();
  assert.equal(events.at(-1)[0], 500);
  return { denied, opaque, changed, events };
}
assert.deepEqual(await exercise(installed), await exercise(resolve(reference, file)));
console.log('Terminal admission checks, changed scope, connection release and unavailable upgrade match');
