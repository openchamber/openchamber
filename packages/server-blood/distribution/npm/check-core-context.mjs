import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`)));
const { callContext } = await load('agent-tool/call-context');
const { createCallbackAddress } = await load('agent-tool/callback-address');
const { briefDirection, briefFill } = await load('session-lead/brief-document');
const { withUnreadBaseline, createUnreadBaseline } = await load('openchamber-sessions/unread-baseline');
const opaque = {};
const payload = { callID: ' c ', messageID: ' m ' };
const context = callContext('report.send', payload, 's', { opaque });
assert.deepEqual(context, { opaque, contextSessionId: 's', contextCallId: 'c' });
assert.equal(context.opaque, opaque);
assert.equal(callContext('report.send', { ...payload, poolFence: true }, 's', {}).contextMessageId, 'm');
let host = '::';
const address = createCallbackAddress(() => host);
assert(Object.isFrozen(address));
assert(address.isSameMachineAddress(' ::FFFF:127.0.0.1 '));
assert(!address.isSameMachineAddress('::'));
host = 'FD00::1';
assert.equal(address.callbackHost(), '[fd00::1]');
assert(address.isSameMachineAddress('fd00::1'));
const marker = '<!-- lead strands: set and closed with lead.brief strands -->';
assert.equal(briefDirection(['before', marker, '## Strands', '### first', 'hidden', '# Visible'].join('\r\n')), 'before\n# Visible');
assert.deepEqual(briefFill('🐱'.repeat(12001)), {
  length: 12001, limit: 12000, excess: 1,
  warning: 'Brief: 12001 characters, 1 over the recommended 12000. Keep work status on lead.board.',
});
const row = { opaque, time: { idle: 5, viewed: 2 } };
assert.equal(withUnreadBaseline(row, 4), row);
const viewed = withUnreadBaseline(row, 5);
assert.equal(viewed.opaque, opaque);
assert.equal(viewed.time.viewed, 5);
assert.equal(row.time.viewed, 2);
const dataDir = await mkdtemp(resolve(tmpdir(), 'unread-fixture-'));
try {
  const baseline = createUnreadBaseline({ dataDir, now: () => 42 });
  assert.equal(baseline.get(), baseline.get());
  assert.equal(await baseline.get(), 42);
  assert.equal(await createUnreadBaseline({ dataDir, now: () => 99 }).get(), 42);
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
console.log('Agent context, callback addresses, brief Unicode counts and unread baseline identity passed.');
