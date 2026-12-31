import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/openchamber-control');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const { checkDispatchFlags } = await load('dispatch-flags');
const { assertSessionActionExistingBranch } = await load('existing-branch');
const { completeFormAnswer } = await load('form-answer');
const { OpenChamberControlError } = await load('error');
const { createTerminalReadAction } = await load('terminal-read');

const rejects = status => error => error instanceof OpenChamberControlError && error.statusCode === status;
assert.equal(checkDispatchFlags('session.create', { lead: true }), true);
assert.equal(checkDispatchFlags('session.send', { answerNow: true }), false);
assert.throws(() => checkDispatchFlags('session.create', { lead: true, ownWork: true }), rejects(400));
assert.throws(() => checkDispatchFlags('session.send', { wait: null }), rejects(400));
assert.throws(() => assertSessionActionExistingBranch('session.create', { existingBranch: 'b' }), rejects(400));
assertSessionActionExistingBranch('session.create', { existingBranch: 'b', pullRequest: 12 });
const opaque = Object.create(null);
const choices = [opaque];
const values = Object.create({ inherited: 3 });
values.file = opaque;
const fields = [
  { key: 'file', type: 'external' },
  { key: 'inherited', type: 'number', default: 10 },
  { key: 'multi', type: 'multiselect', default: choices },
  { key: 'on', type: 'boolean', when: [{ key: 'multi', op: 'eq', value: opaque }] },
  { key: 'off', type: 'boolean', when: [{ key: 'multi', op: 'neq', value: opaque }] },
];
const answer = completeFormAnswer(fields, values);
assert.deepEqual(answer, { file: opaque, inherited: 10, multi: choices, on: false });
assert.notEqual(answer.multi, choices);
assert.equal(answer.multi[0], opaque);
assert.equal(answer.file, opaque);

let enabled = false;
let accesses = 0;
const panel = {
  listTerminals({ directory }) {
    assert.equal(this, panel);
    assert.equal(directory, 'directory');
    return choices;
  },
  readTerminal(id, options) {
    assert.equal(this, panel);
    assert.deepEqual(options, {});
    return id === 't' ? opaque : null;
  },
};
const read = createTerminalReadAction({
  readSettings: async () => ({ agentTerminalToolEnabled: enabled }),
  getTerminalRuntime: () => { accesses++; return panel; },
});
await assert.rejects(read('terminal.list', {}), rejects(403));
assert.equal(accesses, 0);
enabled = true;
assert.equal((await read('terminal.list', {}, ' directory ')).terminals.length, choices.length);
assert.equal(await read('terminal.read', { sessionId: ' t ', maxBytes: NaN }), opaque);
await assert.rejects(read('terminal.read', { sessionId: 'absent' }), rejects(404));
const { readToolEnvelope } = await load('tool-envelope');
const envelope = { ok: false, action: 'session.send', data: null };
assert.deepEqual(readToolEnvelope(JSON.stringify(JSON.stringify({ ...envelope, extra: true }))), envelope);
assert.equal(readToolEnvelope('not json'), null);
const { assertEmptySessionModel, resolveRequestedModel } = await load('../openchamber-sessions/requested-model');
assert.deepEqual(resolveRequestedModel({ model: ' provider/group/model ' }), { providerID: 'provider', modelID: 'group/model' });
assert.deepEqual(resolveRequestedModel({ providerID: ' p ', modelID: ' x ' }), { providerID: 'p', modelID: 'x' });
assert.throws(() => assertEmptySessionModel({}, { providerID: 'openchamber', modelID: 'auto' }), rejects(400));
const { dispatchInitialPrompt, promptReceipt } = await load('../openchamber-sessions/initial-prompt');
const selection = { opaque };
const failure = new Error('Rejected');
const fail = async () => { throw failure; };
await assert.rejects(dispatchInitialPrompt(selection, undefined, fail), error => error === failure);
const result = await dispatchInitialPrompt(selection, fail, async () => assert.fail('Unexpected send'));
assert.equal(result.opaque, opaque);
assert.deepEqual(promptReceipt(result), { promptDispatched: false, dispatchedAsCommand: false });
const { readCommandPosition } = await load('../openchamber-sessions/command-position');
const calls = [];
const client = {
  session: { inbox: { list: async input => { calls.push(input); return [{ id: 'm' }]; } } },
  message: { list: async input => { calls.push(input); return { data: [] }; } },
};
assert.deepEqual(await readCommandPosition(client, 's'), { after: null, pending: ['m'] });
assert.deepEqual(calls, [{ sessionID: 's' }, { sessionID: 's', limit: 1, order: 'desc' }]);
const { readWorkSettings } = await load('../session-work/settings');
assert.deepEqual(readWorkSettings({ sessionWorkEnabled: false, sessionWorkIncludesPinned: true }),
  { enabled: false, pinnedInWork: true, doneHint: true });

const data = await mkdtemp(join(tmpdir(), 'npm-control-'));
const previous = process.env.OPENCHAMBER_DATA_DIR;
try {
  process.env.OPENCHAMBER_DATA_DIR = data;
  const { readAuditTimeoutMs } = await load('../session-goal/audit-timeout');
  const { writeObjective, readObjective, deleteObjective } = await load('../session-goal/objectives');
  assert.equal(readAuditTimeoutMs({ sessionGoalAuditTimeout: 'custom' }), 60000);
  assert.equal(readAuditTimeoutMs({ sessionGoalAuditTimeout: 'custom', sessionGoalAuditTimeoutSeconds: 0 }), undefined);
  await assert.rejects(writeObjective('../id', 'bad'), error => error.statusCode === 400);
  const text = '鳥'.repeat(5000);
  assert.deepEqual(await writeObjective('sess', ` ${text}overflow`), { content: text });
  assert.equal(await readObjective('sess'), text);
  await deleteObjective('sess');
  assert.equal(await readObjective('sess'), null);
} finally {
  if (previous === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = previous;
  await rm(data, { recursive: true, force: true });
}
console.log('Dispatch errors, form identity, terminal authorization, session callbacks and objectives passed.');
