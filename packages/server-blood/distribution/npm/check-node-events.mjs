import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = file => require.resolve(`@openchamber/web/server/lib/${file}.js`);
const oracle = file => resolve(reference, 'lib', `${file}.js`);
async function exercise(root) {
  const load = name => import(pathToFileURL(root(name)).href);
  const { projectDelegatedEvent } = await load('nodes/projection');
  const owner = { machine: 'test' };
  const metadata = { openchamber: { remoteOwner: owner, extra: true } };
  const data = { sessionID: 'sid', metadata, info: { id: 'info', metadata } };
  const event = { type: 'session.updated', data };
  const calls = [];
  assert.equal(projectDelegatedEvent(event, () => null), event);
  const projected = projectDelegatedEvent(event, id => {
    calls.push(id);
    return `parent-${id}`;
  });
  assert.equal(event.data.info.metadata.openchamber.remoteOwner, owner);
  assert.equal(projected.data.info.metadata.openchamber.remoteOwner, undefined);
  const { deviceIcon, seedMachineIcon } = await load('node-self/machine-icon');
  const icons = ['Macmini', 'MacBookAir', 'Raspberry Pi', 'Google Compute Engine', 'KVM', 'unknown']
    .flatMap(model => ['8', '36', '13', '0', '6'].map(chassis => deviceIcon(model, chassis)));
  await seedMachineIcon(async change => {
    icons.push(change({ nodeIcon: 'laptop' }), change({}));
  }, async () => { throw new Error('detection failed'); });
  const { showInPreview, showInTerminal } = await load('nodes/shown-refusals');
  const { createTerminalWsControlFrame } = await load('terminal/terminal-ws-protocol');
  const frames = [];
  class Client extends EventEmitter {
    close(code, reason) { frames.push([code, reason]); this.emit('close'); }
    send(bytes) { frames.push(bytes); }
  }
  const terminal = new Client();
  const preview = new Client();
  const failure = { code: 'offline', message: 'déconnecté' };
  let over = false;
  showInTerminal(terminal, failure, () => over);
  terminal.emit('message', createTerminalWsControlFrame({ t: 'ping' }));
  terminal.emit('message', createTerminalWsControlFrame({ t: 'attach', s: 'x' }));
  over = true;
  terminal.emit('message', Buffer.alloc(0));
  showInPreview(preview, failure);
  preview.emit('message', Buffer.from('GET / HTTP/1.1\r\n\r\n'));
  return { calls, projected, frames, icons };
}
assert.deepEqual(await exercise(installed), await exercise(oracle));
console.log('Delegation metadata, icon defaults, terminal control frames and HTTP refusal bytes match');
