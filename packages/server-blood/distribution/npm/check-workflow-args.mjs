import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const file = 'lib/workflows/args.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
async function exercise(source) {
  const { readArgsMeta, applyWorkflowArgs, WorkflowArgsError } = await import(pathToFileURL(source).href);
  const spec = readArgsMeta({
    count: { type: 'integer', required: true, description: ' how many ' },
    list: { type: 'array', items: 'number', default: [1], enum: [1, 2] },
  });
  const result = applyWorkflowArgs(spec, { count: 0 }, 'check');
  assert.notEqual(result.list, spec.list.default);
  const cases = [
    () => readArgsMeta({ option: { type: 'boolean', enum: [1] } }),
    () => readArgsMeta({ option: { type: 'number', default: '2' } }),
    () => readArgsMeta({ option: { type: 'array', items: 'boolean' } }),
    () => applyWorkflowArgs(spec, {}, 'check'),
    () => applyWorkflowArgs(spec, { count: 1, list: [3] }, 'check'),
    () => applyWorkflowArgs(spec, { count: 1, extra: true }, 'check'),
    () => applyWorkflowArgs(spec, { count: 1.5 }, 'check'),
  ];
  const errors = cases.map(run => {
    try { run(); } catch (error) {
      assert(error instanceof WorkflowArgsError);
      return error.message;
    }
    assert.fail('Expected WorkflowArgsError');
  });
  return { spec, result, errors, defaults: applyWorkflowArgs(spec, { count: null, extra: true }, 'defaults') };
}
assert.deepEqual(await exercise(installed), await exercise(resolve(reference, file)));
console.log('Argument schema errors, class identity and cloned workflow defaults match');
