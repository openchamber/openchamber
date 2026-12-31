import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { SAFETY_KINDS } from '../defaults.js';
import { renderSafetyInput, toolExamplesSchema, toolGlossarySchema } from './safety-input.js';
import type * as API from '../../../../contracts/lib/routing/iuliia/engine.js';
export type { SafetyEngine, SafetyScore } from '../../../../contracts/lib/routing/iuliia/engine.js';

export const MODEL_FILES: typeof API.MODEL_FILES = {
  manifest: 'manifest.json', model: 'model-int8-split.onnx', embeddings: 'embeddings.u8',
  tokenizer: 'tokenizer.json', tokenizerConfig: 'tokenizer_config.json', glossary: 'glossary.json', examples: 'examples.json',
  runtime: path.join('runtime', 'node_modules', 'onnxruntime-node'),
};
interface Tensor { data: Iterable<number | bigint> }
interface Session {
  run(input: { embedding_quantized: Tensor; attention_mask: Tensor }): Promise<{ logits?: Tensor }>;
  release(): Promise<void>;
}
interface SessionOptions { intraOpNumThreads: number; interOpNumThreads: number; executionProviders: string[] }
interface Onnx {
  InferenceSession: { create(file: string, options: SessionOptions): Promise<Session> };
  Tensor: new (type: 'uint8' | 'int64', data: Uint8Array | BigInt64Array, dims: number[]) => Tensor;
}
const limit = 1024;
const width = 384;
const kinds = Object.keys(SAFETY_KINDS);
const manifest = z.object({ version: z.string().min(1), threshold: z.number().gt(0).lt(1) });
const settings = z.record(z.string(), z.unknown());
const verdict = binding<(logits: number[], names: string[]) => { score: number; kind: string } | null>('safety.score');
const readJson = <T>(dir: string, file: string, schema: z.ZodType<T>) => schema.parse(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
function loadOnnx(dir: string): Onnx {
  const { InferenceSession, Tensor }: Partial<Onnx> = createRequire(import.meta.url)(path.resolve(dir, MODEL_FILES.runtime));
  if (!(InferenceSession instanceof Function) || !(Tensor instanceof Function)) throw new Error('onnxruntime-node loaded without its inference API');
  return { InferenceSession, Tensor };
}
export const createSafetyTokenizer: typeof API.createSafetyTokenizer = dir => {
  const tokenizer = new Tokenizer(readJson(dir, MODEL_FILES.tokenizer, settings), readJson(dir, MODEL_FILES.tokenizerConfig, settings));
  const split = tokenizer.pre_tokenizer;
  if (split) {
    const whole = split.pre_tokenize_text.bind(split);
    split.pre_tokenize_text = (text: string, options?: Parameters<typeof whole>[1]) =>
      whole(text, options).flatMap((word: string) => word.match(/\u2581[^\u2581]*|[^\u2581]+/g) ?? []);
  }
  return text => {
    const ids: number[] = tokenizer.encode(text).ids;
    const end = ids.at(-1);
    return ids.length > limit && end !== undefined ? [...ids.slice(0, limit - 1), end] : ids;
  };
};
export const createSafetyInput: typeof API.createSafetyInput = dir => {
  const glossary = readJson(dir, MODEL_FILES.glossary, toolGlossarySchema);
  const examples = readJson(dir, MODEL_FILES.examples, toolExamplesSchema);
  return action => renderSafetyInput(action, glossary, examples);
};
export const createSafetyEngine: typeof API.createSafetyEngine = async dir => {
  const { version, threshold } = readJson(dir, MODEL_FILES.manifest, manifest);
  const { InferenceSession, Tensor } = loadOnnx(dir);
  const render = createSafetyInput(dir);
  const encode = createSafetyTokenizer(dir);
  const session = await InferenceSession.create(path.join(dir, MODEL_FILES.model),
    { intraOpNumThreads: 2, interOpNumThreads: 1, executionProviders: ['cpu'] });
  const table = fs.openSync(path.join(dir, MODEL_FILES.embeddings), 'r');
  function embed(ids: number[]) {
    const rows = new Uint8Array(ids.length * width);
    for (const [index, id] of ids.entries()) {
      if (fs.readSync(table, rows, index * width, width, id * width) !== width) throw new Error(`Token ${id} is outside the embedding table`);
    }
    return rows;
  }
  async function scoreTokens(ids: number[]) {
    const { logits } = await session.run({
      embedding_quantized: new Tensor('uint8', embed(ids), [1, ids.length, width]),
      attention_mask: new Tensor('int64', new BigInt64Array(ids.length).fill(1n), [1, ids.length]),
    });
    const result = verdict(Array.from(logits?.data ?? [], Number), kinds);
    if (!result) throw new Error('The safety model answered in an unexpected shape');
    return result;
  }
  return {
    version, threshold, render, encode, scoreTokens,
    async judge(action) {
      const ids = encode(render(action));
      const { score, kind } = await scoreTokens(ids);
      return { score, kind, hold: score >= threshold, tokens: ids.length, version };
    },
    async close() {
      await session.release();
      fs.closeSync(table);
    },
  };
};
