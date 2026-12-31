import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/agent-tool/accepted-input.js');
const { acceptInput } = await import(pathToFileURL(file));
const cases = [
  ['squad.enqueue', { squadId: 's', key: 'a', brief: 'test', acceptance: ['a', 'b'], dependsOn: 'prior' }],
  ['squad.configure', { squad: '{"tasks":[{"acceptance":["check","run"]}]}', title: 'X' }],
  ['squad.message', { message: 'check', task: 'other', projectId: 'project', directionId: 1 }],
  ['squad.message', { body: 'check', to: ['one', 'two'] }],
  ['squad.accept', { task: 'done' }],
  ['squad.knowledge', { text: 'one', limit: '70' }],
  ['squad.answer', { text: 'reply' }],
  ['squad.enqueue', { squad: 'invalid' }],
  ['lead.digest', { tracks: [], questions: [{ closed: false, options: [{ recommended: true, description: 'best', label: 'A' }] }] }],
  ['lead.board', { ids: 'a,b  c,d' }],
  ['lead.board', { item: ['a'] }],
  ['lead.board', { runId: 'a' }],
  ['wait.start', { kind: 'pr', url: 'https://example.invalid', note: 'drop', args: '{"code":"test"}' }],
  ['wait.start', { source: 'timer', hours: 2, label: 'note' }],
  ['wait.start', { source: 'external/wait', label: 'drop', args: { code: 'check' } }],
  ['session.messages', { last: 7, lastAssistant: true }],
  ['session.create', { model: 'p/m#fast', directionId: 'old' }],
  ['session.send', { model: 'p/m#fast#invalid', variant: 'new' }],
  ['usage.read', { provider: 'openai' }],
  ['squad.status', { squadId: 'squad_1' }],
  ['squad.result', { squadId: 'squad_1', limit: 500 }],
  ['squad.message', { squad: { squadId: 'other', text: 'ping' } }],
  ['squad.enqueue', { wakeOnDone: false, key: 'a', brief: 'test' }],
  ['lead.digest', { tracks: [{ id: 'keep', title: 'Update' }], sessionId: 'ignored' }],
  ['lead.brief', { projectId: 'p', directory: '/here', directionId: 'd' }],
  ['wait.start', { when: [{ session: 'a' }], label: 'ready' }],
  ['terminal.read', { terminalId: 'terminal' }],
  ['session.list', { own: true }],
  ['memory.save', { id: 'm', content: 'hello', scope: 'user', type: 'feedback' }],
];
const results = cases.map(([action, given]) => {
  const before = structuredClone(given);
  const { input } = acceptInput(action, given);
  assert.deepEqual(given, before);
  return input;
});
const original = { id: 'one' };
assert.equal(acceptInput('squad.list', original).input, original);
assert.equal(results[0].squad.tasks[0].acceptance, 'a\nb');
assert.equal(results[8].questions[0].recommended, 'A');
assert.equal(results.at(-1).scope, 'global');
console.log(createHash('sha256').update(JSON.stringify(results)).digest('hex'));
