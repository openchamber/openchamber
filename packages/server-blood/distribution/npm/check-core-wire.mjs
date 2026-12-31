import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2], 'build/server/lib/event-stream');
const { forwardTranslatedWireEvent, translateWireEvent, wireEventDirectory } = await import(pathToFileURL(resolve(root, 'translate-v2.js')));
const kinds = [
  'server.connected', 'installation.update-available', 'session.created', 'session.forked', 'session.renamed',
  'session.metadata.updated', 'session.moved', 'session.usage.updated', 'session.deleted', 'session.archived',
  'session.unarchived', 'session.status', 'session.idle', 'session.execution.started', 'session.retry.scheduled',
  'session.execution.succeeded', 'session.execution.interrupted', 'session.execution.failed', 'session.inbox.enqueued',
  'session.shell.started', 'session.step.started', 'session.step.ended', 'session.step.failed', 'session.compaction.ended',
  'permission.asked', 'permission.replied', 'form.created', 'form.replied', 'form.cancelled', 'vcs.branch.updated',
  'mcp.status.changed', 'unknown',
];
const data = {
  id: 'a', sessionID: ' s ', version: ' v ', parentID: 'p', status: { type: 'idle' }, title: ' x ', metadata: {},
  model: { id: 'm', providerID: 'p' }, projectID: 'p', agent: 'agent', location: { directory: '/else' },
  turnMessage: 'x', openchamberTurn: {}, tokens: {}, cost: 0, attempt: 2, at: 1, inboxID: 'i',
  error: { type: 'Error', status: 501, message: ' failure ' }, item: { type: 'user', payload: { text: 't' } },
  assistantMessageID: 'msg', form: { sessionID: 's', id: 'f' }, resources: [], requestID: 'r', action: 'edit',
};
const hashes = createHash('sha256');
for (const type of kinds) {
  for (const fields of [data, {}, { sessionID: 's' }, { ...data, reason: 'shutdown', error: 'failed' }]) {
    const payload = { type, id: 'id', created: 3, data: fields, location: { directory: ' /dir ' } };
    const events = translateWireEvent(payload);
    const forwarded = [];
    forwardTranslatedWireEvent(payload, event => forwarded.push(event));
    assert.deepEqual(forwarded, events);
    assert.equal(wireEventDirectory(payload), '/dir');
    hashes.update(JSON.stringify(events, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value));
  }
}
assert.equal(translateWireEvent({ type: 'session.status', data })[0].properties.status, data.status);
assert.equal(translateWireEvent({ type: 'form.created', data })[0].properties.form, data.form);
assert.throws(() => forwardTranslatedWireEvent({ type: 'session.idle', data }, () => { throw new Error('propagate'); }), /propagate/);
console.log(hashes.digest('hex'));
