import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import { CLASSIFIER_SOURCES, parseCustomEndpointUrl } from './classifier.js';
import * as defaults from './defaults.js';
import type * as API from '../../../contracts/lib/routing/store.js';
export type { CustomEndpoint, RoutingCategory, RoutingConfig, RoutingModel } from '../../../contracts/lib/routing/store.js';

const { BUILTIN_CATEGORIES, DEFAULT_PRESERVE_CACHE, GEMINI_DECISION_MODELS, GEMINI_DECISIONS_MODEL, THINKING_LEVELS, isAutoModel } = defaults;
const text = (max: number) => z.string().trim().min(1).max(max);
const secret = z.string().min(1).max(4000);
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const model = z.strictObject({ providerID: text(200), modelID: text(200) })
  .refine(value => !isAutoModel(value), { message: 'The Auto model cannot be a routing target' });
const setting = text(80).nullable();
const share = z.number().min(0).max(1);
const safetyNet = z.strictObject({ enabled: z.boolean(), threshold: share });
const choice = { model: model.nullable().optional(), variant: setting.optional(), agent: setting.optional() };
const category = z.discriminatedUnion('builtin', [
  z.strictObject({ builtin: z.literal(true), disabled: z.boolean().optional(), deleted: z.boolean().optional(),
    name: text(60).optional(), description: text(2000).optional(), ...choice }),
  z.strictObject({ builtin: z.literal(false), disabled: z.boolean().optional(), name: text(60), description: text(2000), ...choice }),
]);
const version = z.literal(1);
const file = z.strictObject({
  version, enabled: z.boolean().optional(),
  fallback: z.strictObject({ model, variant: setting.optional() }).nullable().optional(),
  minConfidence: share.optional(), preserveCache: z.boolean().optional(), safetyNet: safetyNet.optional(),
  categories: z.record(id, category).optional(),
});
const effective = z.strictObject({
  enabled: z.boolean(), fallback: z.strictObject({ model, variant: setting }).nullable(), minConfidence: share,
  preserveCache: z.boolean().default(DEFAULT_PRESERVE_CACHE), safetyNet,
  categories: z.array(z.strictObject({
    id, builtin: z.boolean(), enabled: z.boolean(), name: text(60), description: text(2000),
    model: model.nullable(), variant: setting, agent: setting,
  })).max(32),
});
export const geminiModelSchema = z.enum(GEMINI_DECISION_MODELS);
function canonical(url: string) {
  try { return parseCustomEndpointUrl(url) === url; } catch { return false; }
}
const endpoint = z.strictObject({
  url: z.string().max(2000).refine(canonical, { message: 'Invalid endpoint URL' }), model: text(200),
  key: secret.optional(), format: z.literal('decisions').optional(),
});
const token = z.strictObject({ token: secret });
const key = z.strictObject({ key: secret });
const gemini = z.strictObject({ model: geminiModelSchema });
const classifier = z.strictObject({ version, source: z.enum(CLASSIFIER_SOURCES) });
const custom = z.strictObject({ version, endpoint });

type Stored = z.output<typeof file>;
type Categories = typeof BUILTIN_CATEGORIES;
const resolve = binding<(stored: Stored | null, builtins: Categories, names: typeof defaults) => API.RoutingConfig>('routing.effective');
const stored = binding<(config: API.RoutingConfig, builtins: Categories) => ReturnType<typeof API.toStoredConfig>>('routing.stored');
const problem = binding<(rows: API.RoutingCategory[], levels: typeof THINKING_LEVELS) => string | undefined>('routing.issue');
export const resolveEffectiveConfig: typeof API.resolveEffectiveConfig = value => resolve(value, BUILTIN_CATEGORIES, defaults);
export const toStoredConfig: typeof API.toStoredConfig = config => stored(config, BUILTIN_CATEGORIES);
const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });
export const parseEffectiveConfig: typeof API.parseEffectiveConfig = input => {
  const { data, error } = effective.safeParse(input);
  if (!data) {
    const issue = error.issues[0];
    throw invalid(`Invalid routing config at ${issue?.path.join('.') || 'root'}: ${issue?.message ?? 'schema mismatch'}`);
  }
  const message = problem(data.categories, THINKING_LEVELS);
  if (message) throw invalid(message);
  return data;
};
async function read<T>(name: string, schema: z.ZodType<T>) {
  let raw;
  try { raw = await fs.readFile(name, 'utf8'); } catch (error) {
    if (hasProperties(error) && error.code === 'ENOENT') return null;
    throw error;
  }
  const content = raw.replace(/^\uFEFF/, '').trim();
  if (!content) return null;
  const { data, error, success } = schema.safeParse(JSON.parse(content));
  if (!success) throw new Error(`Invalid ${path.basename(name)}: ${error.issues[0]?.message ?? 'schema mismatch'}`);
  return data;
}
async function write<T>(name: string, value: T, mode?: number) {
  await fs.mkdir(path.dirname(name), { recursive: true });
  const temporary = `${name}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode });
  await fs.rename(temporary, name);
  if (mode) await fs.chmod(name, mode);
}
export const createRoutingStore: typeof API.createRoutingStore = ({ dataDir }) => {
  const locate = (name: string) => path.join(dataDir, name);
  const files = {
    config: locate('routing.json'), token: locate('routing-auth.json'), classifier: locate('classification.json'),
    custom: locate('classifier-endpoint.json'), key: locate('classifier-gemini-key.json'), model: locate('classifier-gemini-model.json'),
  };
  let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(run: () => Promise<T>) {
    const next = tail.catch(() => {}).then(run);
    tail = next;
    return next;
  }
  const save = <T>(name: string, value: T, mode?: number) => serial(() => write(name, value, mode));
  const remove = (name: string) => serial(() => fs.rm(name, { force: true }));
  async function guarded<T>(name: string, schema: z.ZodType<T>, secretive = false) {
    try { return await read(name, schema); } catch (error) {
      const reason = secretive && error instanceof SyntaxError ? 'malformed JSON' : (hasProperties(error) ? error.message : undefined) ?? error;
      console.warn(`[routing] ${path.basename(name)} is unreadable:`, reason);
      return null;
    }
  }
  return {
    readConfig: async () => resolveEffectiveConfig(await read(files.config, file)),
    writeConfig: config => serial(async () => {
      await write(files.config, toStoredConfig(config));
      return config;
    }),
    readToken: async () => (await guarded(files.token, token))?.token ?? null,
    writeToken: value => save(files.token, { token: value }, 0o600),
    clearToken: () => remove(files.token),
    readClassifierSource: async () => (await guarded(files.classifier, classifier))?.source ?? null,
    writeClassifierSource: source => save(files.classifier, { version: 1, source }),
    readCustomEndpoint: async () => (await guarded(files.custom, custom, true))?.endpoint ?? null,
    writeCustomEndpoint: value => save(files.custom, { version: 1, endpoint: value }, 0o600),
    clearCustomEndpoint: () => remove(files.custom),
    async readGeminiModel() {
      try { return (await read(files.model, gemini))?.model ?? GEMINI_DECISIONS_MODEL; } catch {
        console.warn('[routing] classifier-gemini-model.json is unreadable, using the default model');
        return GEMINI_DECISIONS_MODEL;
      }
    },
    writeGeminiModel: value => save(files.model, { model: value }),
    readGeminiKey: async () => (await guarded(files.key, key, true))?.key ?? null,
    writeGeminiKey: value => save(files.key, { key: value }, 0o600),
    clearGeminiKey: () => remove(files.key),
  };
};
