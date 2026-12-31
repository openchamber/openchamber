import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { markOwnOriginClient } = await load('upstreams/own-origin');
const { registerToolView } = await load('nodes/tool-view');
const { createNotificationEmitterRuntime } = await load('notifications/emitter-runtime');
const stdout = new PassThrough();
const ui = new PassThrough();
const hub = new PassThrough();
const payload = { title: 'Ready' };
const globals = [];
markOwnOriginClient(hub);
const api = createNotificationEmitterRuntime({
  process: { stdout }, desktopNotifyPrefix: 'notify:', getDesktopNotifyEnabled: () => true,
  getOpenChamberEventClients: () => new Set([{ write() { throw new Error('gone'); } }, ui, hub]),
  getBroadcastGlobalUiEvent: () => event => globals.push(event),
});
assert.equal(api.emitDesktopNotification(payload), true);
assert.equal(stdout.read().toString(), 'notify:{"title":"Ready"}\n');
let input;
api.setOnDesktopNotification(value => { input = value; });
assert.equal(api.emitDesktopNotification(payload), true);
assert.equal(input, payload);
api.setOnDesktopNotification(() => { throw new Error('closed'); });
assert.equal(api.emitDesktopNotification(payload), false);
assert.equal(stdout.read(), null);
api.broadcastUiNotification(payload, { desktopNotificationDelivered: true });
assert.equal(ui.read().toString(), `data: ${JSON.stringify(globals[0])}\n\n`);
assert.equal(hub.read().toString(), `data: ${JSON.stringify(globals[0])}\n\n`);
const plan = { type: 'openchamber:plan-open-request', properties: { title: 'Plan', projectId: 'p', planId: 'one', sessionId: 's', directory: '/test' } };
const stop = registerToolView(hub, 's', 'remote');
assert.equal(api.writeSseEvent(hub, globals[0]), false);
assert.equal(api.writeSseEvent(hub, plan, 'stale'), true);
const issued = JSON.parse(hub.read().toString().slice(6));
assert.match(issued.properties.grant, /^[0-9a-f-]{36}$/);
assert.equal(plan.properties.grant, undefined);
stop();
assert.equal(api.writeSseEvent(hub, plan), false);
console.log(JSON.stringify(globals));
