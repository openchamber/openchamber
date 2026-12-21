import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import { z } from 'zod';

import { SAFETY_KINDS } from '../defaults.js';
import type { SafetyAction } from '../safety-action.js';
import { renderSafetyInput, toolExamplesSchema, toolGlossarySchema } from './safety-input.js';

export const MODEL_FILES = {
  manifest: 'manifest.json',
  model: 'model-int8-split.onnx',
  embeddings: 'embeddings.u8',
  tokenizer: 'tokenizer.json',
  tokenizerConfig: 'tokenizer_config.json',
  glossary: 'glossary.json',
  examples: 'examples.json',
  runtime: path.join('runtime', 'node_modules', 'onnxruntime-node'),
} as const;

const MAX_TOKENS = 1024;
const EMBEDDING_WIDTH = 384;
const ENGINE_THREADS = 2;
const KIND_NAMES = Object.keys(SAFETY_KINDS);
const SPACE_MARK = /\u2581[^\u2581]*|[^\u2581]+/g;

const manifestSchema = z.object({ version: z.string().min(1), threshold: z.number().gt(0).lt(1) });
const settingsSchema = z.record(z.string(), z.unknown());

type OnnxRuntime = Pick<typeof import('onnxruntime-common'), 'InferenceSession' | 'Tensor'>;

const isOnnxRuntime = (value: Partial<OnnxRuntime>): value is OnnxRuntime => value.InferenceSession instanceof Function && value.Tensor instanceof Function;

const loadOnnxRuntime = (modelDir: string) => {
  const loaded: Partial<OnnxRuntime> = createRequire(import.meta.url)(path.resolve(modelDir, MODEL_FILES.runtime));
  if (!isOnnxRuntime(loaded)) throw new Error('onnxruntime-node loaded without its inference API');
  return loaded;
};

export interface SafetyScore {
  score: number;
  kind: string;
  hold: boolean;
  tokens: number;
  version: string;
}

const readJson = <Value>(modelDir: string, file: string, schema: z.ZodType<Value>) => schema.parse(JSON.parse(fs.readFileSync(path.join(modelDir, file), 'utf8')));

export const createSafetyTokenizer = (modelDir: string) => {
  const tokenizer = new Tokenizer(
    readJson(modelDir, MODEL_FILES.tokenizer, settingsSchema),
    readJson(modelDir, MODEL_FILES.tokenizerConfig, settingsSchema),
  );
  const metaspace = tokenizer.pre_tokenizer;
  if (metaspace) {
    const whole = metaspace.pre_tokenize_text.bind(metaspace);
    metaspace.pre_tokenize_text = (text: string, options?: Parameters<typeof whole>[1]) => whole(text, options).flatMap((word: string) => word.match(SPACE_MARK) ?? []);
  }
  return (text: string) => {
    const { ids } = tokenizer.encode(text);
    const end = ids.at(-1);
    return ids.length > MAX_TOKENS && end !== undefined ? [...ids.slice(0, MAX_TOKENS - 1), end] : ids;
  };
};

export const createSafetyInput = (modelDir: string) => {
  const glossary = readJson(modelDir, MODEL_FILES.glossary, toolGlossarySchema);
  const examples = readJson(modelDir, MODEL_FILES.examples, toolExamplesSchema);
  return (action: SafetyAction) => renderSafetyInput(action, glossary, examples);
};

const sigmoid = (logit: number) => 1 / (1 + Math.exp(-logit));

export const createSafetyEngine = async (modelDir: string) => {
  const { version, threshold } = readJson(modelDir, MODEL_FILES.manifest, manifestSchema);
  const { InferenceSession, Tensor } = loadOnnxRuntime(modelDir);
  const render = createSafetyInput(modelDir);
  const encode = createSafetyTokenizer(modelDir);
  const session = await InferenceSession.create(path.join(modelDir, MODEL_FILES.model), {
    intraOpNumThreads: ENGINE_THREADS,
    interOpNumThreads: 1,
    executionProviders: ['cpu'],
  });
  const table = fs.openSync(path.join(modelDir, MODEL_FILES.embeddings), 'r');

  const embeddingRows = (ids: number[]) => {
    const rows = new Uint8Array(ids.length * EMBEDDING_WIDTH);
    ids.forEach((id, index) => {
      const read = fs.readSync(table, rows, index * EMBEDDING_WIDTH, EMBEDDING_WIDTH, id * EMBEDDING_WIDTH);
      if (read !== EMBEDDING_WIDTH) throw new Error(`Token ${id} is outside the embedding table`);
    });
    return rows;
  };

  const scoreTokens = async (ids: number[]) => {
    const { logits } = await session.run({
      embedding_quantized: new Tensor('uint8', embeddingRows(ids), [1, ids.length, EMBEDDING_WIDTH]),
      attention_mask: new Tensor('int64', new BigInt64Array(ids.length).fill(1n), [1, ids.length]),
    });
    const values = Array.from(logits?.data ?? [], Number);
    const [ask, ...kinds] = values;
    if (ask === undefined || kinds.length !== KIND_NAMES.length) throw new Error('The safety model answered in an unexpected shape');
    return { score: sigmoid(ask), kind: KIND_NAMES[kinds.indexOf(Math.max(...kinds))] ?? '' };
  };

  return {
    version,
    threshold,
    render,
    encode,
    scoreTokens,
    judge: async (action: SafetyAction): Promise<SafetyScore> => {
      const ids = encode(render(action));
      const { score, kind } = await scoreTokens(ids);
      return { score, kind, hold: score >= threshold, tokens: ids.length, version };
    },
    close: async () => {
      await session.release();
      fs.closeSync(table);
    },
  };
};

export type SafetyEngine = Awaited<ReturnType<typeof createSafetyEngine>>;
