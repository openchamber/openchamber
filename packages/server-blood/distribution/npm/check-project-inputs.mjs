import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/project-context/stored-inputs.js';
async function exercise(source) {
  const context = await import(pathToFileURL(source).href);
  const notes = context.notesInput.parse([[
    { id: 'a', body: ' Test ', createdAt: 1, source: 'agent', origin: { sessionId: ' S ' } },
    { id: 'b', body: 'other', planId: 'p' }, { id: 'b', body: 'duplicate' },
  ], 50]);
  const todos = context.todosInput.parse([[
    { id: '1', text: 'one', dependsOn: ['2', '2', ' 3 ', null], planId: 'p' },
    { id: '2', text: 'two' }, { id: '3', text: 'three' },
  ], 50]);
  const original = { notes, todos };
  assert.equal(context.withPlanUnlinked(original, 'missing'), original);
  const after = context.withPlanUnlinked(original, 'p');
  assert.equal(after.notes[1], notes[1]);
  assert.equal(after.todos[1], todos[1]);
  assert.equal(context.withoutRemovedDependencies(todos, todos), todos);
  const next = context.withoutRemovedDependencies(todos, [todos[0], todos[2]]);
  assert.deepEqual(next[0].dependsOn, ['3']);
  assert.equal(next[1], todos[2]);
  const plans = context.planLinksInput.parse([[
    { id: 'a', file: 'p.md' }, { id: 'b', file: 'p.md' }, { id: 'c', file: 'p.md', shared: true },
  ], 50]);
  const sessions = context.planSessionsInput.parse({ a: { sessionId: 'session', linkedAt: -1 }, empty: {} });
  const legacy = context.notesInput.parse(['  hello   ', 0]);
  const markdown = context.parsePlanMarkdown('# Example!\r\n\r\nBody');
  const slugs = ['A_B! [C]', 'Привіт', ' hi/there '].map(context.slugifyPlanTitle);
  return { after, original, plans, sessions, legacy, markdown, slugs };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Stored context identity, unlinking, removed dependencies and scoped plan deduplication match');
