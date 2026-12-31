import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/nodes/answer-rewriter.js';
async function exercise(file) {
  const { createAnswerRewriter, createLineRewriter } = await import(pathToFileURL(file));
  const paths = [['directory'], ['list', '*', 'directory']];
  const trace = [];
  const rewrite = value => { trace.push(value); return `desk:${value}`; };
  const text = '{"list":[{"dir\\u0065ctory":"ї🙂\\""}],"skip":{"directory":"a"},"scalar":-1.5e3}';
  const malformed = ['{"directory":"b",}', '{"directory":"c","x":tru}', '{"directory":"unfinished'];
  async function run(stream, input, step) {
    let output = '';
    stream.setEncoding('utf8').on('data', chunk => { output += chunk; });
    const bytes = Buffer.from(input);
    for (let i = 0; i < bytes.length; i += step) stream.write(bytes.subarray(i, i + step));
    const end = once(stream, 'end');
    stream.end();
    await end;
    return output;
  }
  const single = await run(createAnswerRewriter(paths, rewrite), text, 1);
  assert.equal(JSON.parse(single).list[0].directory, 'desk:ї🙂"');
  let warnings = 0;
  const input = [text, '{"directory":"🙂🙂🙂🙂"}', '{"directory":"🙂🙂🙂🙂x"}', ...malformed].join('\n');
  const result = await run(createLineRewriter(paths, rewrite, () => { warnings++; }, 8), input, 3);
  assert.equal(warnings, 1);
  assert.equal(result.match(/node_answer_unreadable/g)?.length, 2);
  assert.deepEqual(trace, ['ї🙂"', 'ї🙂"', '🙂🙂🙂🙂', 'b', 'c']);
  return { single, result };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Split UTF-8, nested wildcard keys, escaped JSON, UTF-16 limits and malformed record recovery match');
