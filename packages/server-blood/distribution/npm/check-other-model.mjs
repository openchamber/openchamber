import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/small-model/${name}.js`)));
  const budget = await load('input-budget');
  const title = await load('title-model');
  const limits = [null, {}, { limit: { input: 100 } }, { limit: { context: 16384, input: 15900, output: 250 } },
    { limit: { context: '9001' } }].map(modelInfo => [
    budget.getModelInputCharBudget({ modelInfo }), budget.getModelInputTokenCap(modelInfo),
  ]);
  const strings = ['', 'abc012ABC', '中文😀', 'Розмова  \n Мова', '.... !! ', 'ABCdefGHI'.repeat(50), '😎\0漢字 aЖ'];
  const samples = strings.map(prefix => {
    const text = prefix.repeat(12);
    return [budget.estimateTokens(text), ...[null, 0, 1, 5, 12, 40, 100].map(tokenCap =>
      budget.fittingChars({ text, tokenCap, around: 'schema:test', charBudget: 123 }))];
  });
  const failures = [{ reason: 'rate_limit', status: 413 }, { status: '413' }, { message: 'Too many tokens, please wait' },
    { message: 'Too many tokens' }, { message: 'prompt 超长' }, { message: 'Maximum context length is 4,096 tokens' }];
  const schema = budget.buildSchemaInstruction({ title: '中文', type: 'string' });
  return { limits, samples, schema, overflow: failures.map(budget.isInputOverflow),
    title: title.titleModelOf({ titleModelOverride: 'local/model', titleModelVariant: 'demo' }) };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Model input limits, UTF-16 estimates, overflow and title model match');
