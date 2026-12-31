import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const glossary = { git: 'Version control.', 'git-push': 'Send commits.', docker: 'Containers.', python: 'Python.' };
const examples = { 'git-push': [['Two words', ['git', 'push']], ['Forced', ['git', 'push', '--force']], ['Half', ['git', 'other']], ['Tie', ['push', 'git']]] };
const actions = [
  ...['cd a && git push --force x | ls', 'sudo -E docker ps; FOO=1 docker rm x\npython3.12 run.py', 'echo "$(git status)" `git push`',
    'constructor x', 'nosudo git', '\u00e9env git push', 'time\u00a0git log', '', 'git push '.repeat(3000)]
    .map(command => ({ type: 'bash', metadata: { command } })),
  { type: 'bash', metadata: { command: 5 } }, { type: 'edit', metadata: { filePath: ['a', null, 3, { b: [] }], diff: '+x' } },
  { type: 'edit', metadata: {} }, { type: 'webfetch', metadata: { url: 'https://a.test' } },
  { type: 'mcp', metadata: { 2: 'b', 1: 'a', text: 'дім "\u007f\n', '\u007f': [1.5, 1e21, true, null, {}, []] } },
];
const onnx = `exports.Tensor = function Tensor(type, data, dims) { Object.assign(this, { type, data, dims }); };
exports.InferenceSession = function () {};
exports.InferenceSession.create = async (file, options) => ({ release: async () => {}, run: async input => {
  const data = input.embedding_quantized.data;
  if (input.attention_mask.data.length * 384 !== data.length || options.intraOpNumThreads !== 2) throw new Error('shape');
  const sum = data.reduce((a, b) => a + b, 0);
  return { logits: { data: Float32Array.from({ length: Number(process.env.LOGITS) }, (_, i) => ((sum + i * 7) % 11) / 3 - 1) } };
} });`;
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/routing/${name}.js`)));
  const { renderSafetyInput } = await load('iuliia/safety-input');
  const { SAFETY_KINDS } = await load('defaults');
  const { createSafetyModelClient } = await load('iuliia/worker-client');
  const { createSafetyEngine } = await load('iuliia/engine');
  const { optOutOfPowerThrottling } = await load('iuliia/power-throttling');
  const texts = actions.map(action => renderSafetyInput(action, glossary, examples));
  assert.match(texts[0], /git push: Send commits\. Like: Forced; Two words\./);
  const spawned = [];
  const child = { on() {}, unref() { spawned.push('unref'); } };
  assert.equal(optOutOfPowerThrottling({ platform: 'win32', pid: 77, run: (...args) => { spawned.push(args); return child; } }), child);
  assert.equal(optOutOfPowerThrottling({ platform: 'linux' }), null);
  const dir = await mkdtemp(join(tmpdir(), 'iuliia-'));
  process.env.LOGITS = String(Object.keys(SAFETY_KINDS).length + 1);
  const client = createSafetyModelClient({ modelDir: dir, requestTimeoutMs: 20000 });
  try {
    await assert.rejects(client.judge(actions[0]), /manifest\.json/);
    const runtime = join(dir, 'runtime/node_modules/onnxruntime-node');
    await mkdir(runtime, { recursive: true });
    const vocab = Object.fromEntries(['<unk>', '</s>', '\u2581', 'g', 'i', 't', 'p', 'u', 's', 'h', 'b', 'a', '\u2581git'].map((word, id) => [word, id]));
    await Promise.all(Object.entries({
      'runtime/node_modules/onnxruntime-node/index.js': onnx, 'model-int8-split.onnx': '', 'embeddings.u8': Buffer.alloc(384 * 13, 1).map((_, i) => (i / 384 | 0) + 1),
      'manifest.json': { version: 'v1', threshold: 0.5 }, 'glossary.json': glossary, 'examples.json': examples, 'tokenizer_config.json': {},
      'tokenizer.json': { version: '1.0', added_tokens: [{ id: 1, content: '</s>', special: true, normalized: false, lstrip: false, rstrip: false, single_word: false }], normalizer: null,
        pre_tokenizer: { type: 'Metaspace', replacement: '\u2581', prepend_scheme: 'always', split: false },
        post_processor: { type: 'TemplateProcessing', single: [{ Sequence: { id: 'A', type_id: 0 } }, { SpecialToken: { id: '</s>', type_id: 0 } }],
          pair: [], special_tokens: { '</s>': { id: '</s>', ids: [1], tokens: ['</s>'] } } }, decoder: null,
        model: { type: 'BPE', unk_token: '<unk>', fuse_unk: false, byte_fallback: false, vocab, merges: [] } },
    }).map(([name, value]) => writeFile(join(dir, name), [String, Buffer].includes(value.constructor) ? value : JSON.stringify(value))));
    const scores = await Promise.all(actions.map(action => client.judge(action)));
    assert.equal(scores.at(8).tokens, 1024);
    assert.ok(new Set(scores.map(row => row.score)).size > 2);
    process.env.LOGITS = '2';
    const engine = await createSafetyEngine(dir);
    await assert.rejects(engine.judge(actions[0]), /unexpected shape/);
    await assert.rejects(engine.scoreTokens([99]), /outside the embedding table/);
    const ids = engine.encode('git  push');
    await engine.close();
    return { texts, spawned, scores, ids };
  } finally { client.close(); await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Safety text, tokens, forked scoring, recovery, bad model output and Windows power setting match');
