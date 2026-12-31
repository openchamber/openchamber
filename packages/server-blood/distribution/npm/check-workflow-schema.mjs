import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/workflows/json-schema.js';
async function exercise(source) {
  const { validateJsonSchema, findSchemaContradiction, parseJsonAnswer } = await import(pathToFileURL(source).href);
  const item = { type: 'object', additionalProperties: false, required: ['answer'],
    properties: { answer: { type: ['integer', 'null'], enum: [1, null] } } };
  const schema = { type: 'array', items: item };
  const results = [[], [{ answer: null }], [{ answer: 1 }, { answer: 2 }], [{ answer: '1' }], [{}],
    [{ answer: 1, hidden: true }]].map(input => validateJsonSchema(schema, input, ['output']));
  assert.equal(results[0], null);
  assert.equal(results[1], null);
  assert.match(results[2], /^output\.1\.answer/);
  assert.equal(findSchemaContradiction(schema), null);
  item.required.push('extra');
  const conflict = findSchemaContradiction(schema);
  assert.match(conflict, /^\[\]\.extra/);
  const answer = parseJsonAnswer('```json\n1\n```\n```\nfalse\n```\n```json\nbad\n```');
  assert.deepEqual(answer, { value: false });
  return { results, conflict, answer };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Nested answer paths, conflicting schema requirements and fenced JSON selection match');
