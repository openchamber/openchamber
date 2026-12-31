import { binding } from '../../native.js';
import { getRepositoryRoot } from '../git/service.js';
import { asNonEmptyString, hasProperties, isRecord } from '../shared/object-guards.js';
import { getTrustRefusal } from '../small-model/client.js';
import { describeSmallModel, generateSmallModelText } from '../small-model/index.js';
import { buildSchemaInstruction, fittingChars } from '../small-model/input-budget.js';
import { buildDigest } from './digest.js';
import { indexHunks } from './hunks.js';
import { normalizeLanguage } from './languages.js';
import { readWalkthroughModelOverride, readWalkthroughModelVariant } from './model-settings.js';
import { buildPrompt, JSON_RESPONSE_INSTRUCTION } from './prompt.js';
import { supportsChangeRequestPatch } from './pull-request.js';
import { normalizeWalkthrough, parseModelJson, responseSchema } from './schema.js';
import { loadSourceSections, parseSource, sourceKey } from './sources.js';
import { buildCacheKey, pruneMissingRepositories, readCachedWalkthrough, readPointer, writeCachedWalkthrough, writePointer } from './store.js';
import type * as API from '../../../contracts/lib/walkthrough/index.js';
import type { Walkthrough } from '../../../contracts/lib/walkthrough/schema.js';
import type { ReadContext, WalkthroughSource } from './contracts.js';
import type { Language } from './languages.js';
export type { WalkthroughDependencies, WalkthroughInput } from '../../../contracts/lib/walkthrough/index.js';

type Loaded = Awaited<ReturnType<typeof API.getWalkthrough>>;
type Generated = Awaited<ReturnType<typeof API.generateWalkthrough>>;
type Drift = Pick<Generated, 'isStale' | 'missingHunkIds' | 'staleStopIds' | 'uncoveredHunkIds'>;
type Built = ReturnType<typeof buildDigest>;
type Index = ReturnType<typeof indexHunks>;
type Model = NonNullable<Awaited<ReturnType<typeof describeSmallModel>>>;
type Stage = NonNullable<ReturnType<typeof API.getGenerationStage>>;
type SetStage = (stage: Stage) => void;
type Prompt = ReturnType<typeof buildPrompt>;
type Stored = NonNullable<ReturnType<typeof readCachedWalkthrough>>['walkthrough'];
type Known = { message: string; statusCode: number; fields: { code: string; model: Model } };
type Scope = { directory: string; source: WalkthroughSource; repoRoot: string; key: string; language: Language; context: ReadContext | undefined };
type Failure = Parameters<typeof getTrustRefusal>[0];
type Job = { controller: AbortController; promise: Promise<Generated>; stage: Stage };

const jobKey = binding<(repoRoot: string, key: string, context?: ReadContext) => string>('walkthrough.job');
const trusted = binding<(context: ReadContext | undefined, supports: typeof supportsChangeRequestPatch) => Readonly<ReadContext> | null>('walkthrough.trusted');
const resolveAgainst = binding<(walkthrough: Stored | Walkthrough, index: Index) => Drift>('walkthrough.resolve');
const serializeHunks = binding<(files: Built['files']) => Loaded['hunks']>('walkthrough.hunks');
const readinessOf = binding<(input: Built & { model: Model | null; trustDirectory: string | undefined }, prompt: () => Prompt,
  fit: (text: string) => number) => Loaded['readiness']>('walkthrough.readiness');
const requestFailure = binding<(cause: unknown, model: Model) => Known | null>('walkthrough.requestFailure');
const refusesSchema = binding<(cause: unknown) => boolean>('walkthrough.refusesSchema');
const generationTimeoutMs = binding<typeof API.__testing.generationTimeoutMs>('walkthrough.timeout');
const walkthroughOutputTokens = binding<typeof API.__testing.walkthroughOutputTokens>('walkthrough.outputTokens');
export const __testing: typeof API.__testing = { generationTimeoutMs, walkthroughOutputTokens };

const MIN_OUTPUT_TOKENS = 24_000;
const jobs = new Map<string, Job>();
const schemaRefusedBy = new Set<string>();
setTimeout(() => void pruneMissingRepositories().catch(() => {}), 0).unref?.();

const fail = <Fields extends object>(message: string | undefined, statusCode: number, fields: Fields) =>
  Object.assign(new Error(message), { statusCode, ...fields });
const nameOf = (model: Model) => `${model.providerID}/${model.modelID}`;
const scoped = <Result extends object>(result: Result, readContext: ReadContext | undefined): Result & { readContext?: ReadContext } =>
  readContext ? { ...result, readContext } : result;

function contextFor(source: WalkthroughSource, input: ReadContext | undefined) {
  if (source.kind !== 'pr') return undefined;
  const context = trusted(input, supportsChangeRequestPatch);
  if (context) return context;
  throw fail('A trusted source control read context is required for pull request walkthroughs', 400, { code: 'INVALID_SOURCE_CONTROL_READ_CONTEXT' });
}

function trustDirectoryOf(error: Failure, directory: string) {
  const refusal = getTrustRefusal(error);
  return refusal ? asNonEmptyString(refusal.directory) ?? directory : undefined;
}

async function readInstructions(directory: string, { readWalkthroughInstructions }: API.WalkthroughDependencies) {
  if (!readWalkthroughInstructions) return '';
  try {
    return String(await readWalkthroughInstructions(directory) ?? '').trim();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw fail(`Walkthrough instructions could not be read: ${reason}`, 500, { code: 'instructions-unreadable' });
  }
}

async function resolveModel({ directory, model, providerID, modelID }: API.WalkthroughInput) {
  const saved = readWalkthroughModelOverride();
  const overrideModel = model || saved;
  return describeSmallModel({
    directory, outputReserveTokens: walkthroughOutputTokens, overrideModel,
    overrideVariant: overrideModel && overrideModel === saved ? readWalkthroughModelVariant() : undefined,
    preferredProviderID: providerID || undefined, preferredModelID: modelID || undefined,
  });
}

async function loadDiff({ directory, source, context }: Scope, deps: API.WalkthroughDependencies) {
  const readContext = context && source.kind === 'pr' && source.linked ? { ...context, linked: true } : context;
  const { sections } = await loadSourceSections(directory, source, { ...deps, readContext });
  return buildDigest(sections);
}

const cacheKeyFor = ({ repoRoot, key, language, context }: Scope, { providerID, modelID }: Model, files: Built['files']) =>
  buildCacheKey({ repoRoot, sourceKey: key, providerID, modelID, language, files, readContext: context });

async function scopeFor({ directory, source: raw, language, readContext }: API.WalkthroughInput): Promise<Scope> {
  const source = parseSource(raw);
  const context = contextFor(source, readContext);
  return { directory, source, context, repoRoot: await getRepositoryRoot(directory), key: sourceKey(source), language: normalizeLanguage(language) };
}

export const getGenerationStage: typeof API.getGenerationStage = (repoRoot, key, context) => jobs.get(jobKey(repoRoot, key, context))?.stage ?? null;
export const isGenerating: typeof API.isGenerating = (repoRoot, key, context) => jobs.has(jobKey(repoRoot, key, context));
export const getRepositoryRootFor: typeof API.getRepositoryRootFor = async (directory, source, input) => {
  const { repoRoot, key, context: readContext } = await scopeFor({ directory, source, readContext: input });
  return { repoRoot, sourceKey: key, readContext };
};
export const cancelWalkthroughGeneration: typeof API.cancelWalkthroughGeneration = async input => {
  const { repoRoot, key, context } = await scopeFor(input);
  const job = jobs.get(jobKey(repoRoot, key, context));
  job?.controller.abort();
  return scoped({ cancelled: job !== undefined }, context);
};

export const getWalkthrough: typeof API.getWalkthrough = async (input, deps = {}) => {
  const scope = await scopeFor(input);
  const { directory, source, repoRoot, key, language, context } = scope;
  const pointer = readPointer(repoRoot, key, context);
  let trustDirectory: string | undefined;
  const [built, model, instructions] = await Promise.all([
    loadDiff(scope, deps),
    resolveModel(input).catch(error => {
      trustDirectory = trustDirectoryOf(error, directory);
      return null;
    }),
    readInstructions(directory, deps).catch(() => ''),
  ]);
  const { files } = built;
  const index = indexHunks(files);
  const readiness = readinessOf({ ...built, model, trustDirectory }, () => buildPrompt({ ...built, source, language, instructions }), text => fittingChars({
    text, around: model && schemaRefusedBy.has(nameOf(model)) ? JSON_RESPONSE_INSTRUCTION : buildSchemaInstruction(responseSchema),
    charBudget: model?.inputCharBudget ?? 0, tokenCap: model?.inputTokenCap ?? null,
  }));
  const base = scoped({ source, hunks: serializeHunks(files), hunkCount: index.size, readiness, generating: isGenerating(repoRoot, key, context) }, context);
  const cacheKey = model && cacheKeyFor(scope, model, files);
  const requested = cacheKey && readCachedWalkthrough(cacheKey);
  const entry = requested || (pointer && readCachedWalkthrough(pointer.cacheKey));
  if (!entry) return { ...base, walkthrough: null };
  if (cacheKey && requested && pointer?.cacheKey !== cacheKey) {
    writePointer(repoRoot, key, { repoRoot, sourceKey: key, cacheKey, generatedAt: requested.generatedAt }, context);
  }
  const { walkthrough, model: author, language: written = null, generatedAt } = entry;
  return { ...base, walkthrough, model: author, language: written, generatedAt, ...resolveAgainst(walkthrough, index) };
};

export const generateWalkthrough: typeof API.generateWalkthrough = async (input, deps = {}) => {
  const scope = await scopeFor(input);
  const id = jobKey(scope.repoRoot, scope.key, scope.context);
  const existing = jobs.get(id);
  if (existing) return existing.promise;
  const controller = new AbortController();
  const setStage: SetStage = stage => {
    const job = jobs.get(id);
    if (job) job.stage = stage;
  };
  const promise = run(input, scope, deps, controller.signal, setStage).catch(error => {
    const directory = trustDirectoryOf(error, scope.directory);
    throw directory ? fail(error.message, 403, { code: 'trust-required', directory }) : error;
  }).finally(() => {
    if (jobs.get(id)?.controller === controller) jobs.delete(id);
  });
  jobs.set(id, { controller, promise, stage: 'collecting' });
  return promise;
};

function previousOf({ repoRoot, key, language, context }: Scope, model: Model, cacheKey: string) {
  const pointer = readPointer(repoRoot, key, context);
  const entry = pointer && readCachedWalkthrough(pointer.cacheKey);
  if (!entry || entry.cacheKey === cacheKey || !isRecord(entry.model)) return null;
  const { providerID, modelID } = entry.model;
  const same = providerID === model.providerID && modelID === model.modelID && normalizeLanguage(entry.language) === language;
  return same ? entry.walkthrough : null;
}

async function ask({ prompt, system }: Prompt, { directory }: Scope, model: Model, hunkCount: number, signal: AbortSignal, setStage: SetStage) {
  const send = async (instructions: string, schema?: typeof responseSchema) => {
    try {
      return await generateSmallModelText({
        prompt, system: instructions, directory, model: nameOf(model), variant: model.variant, responseSchema: schema, onOverflow: 'error',
        timeoutMs: generationTimeoutMs(hunkCount), maxOutputTokens: model.outputTokens ?? MIN_OUTPUT_TOKENS, signal,
      });
    } catch (error) {
      const known = requestFailure(error, model);
      throw known ? fail(known.message, known.statusCode, known.fields) : error;
    }
  };
  if (!schemaRefusedBy.has(nameOf(model))) {
    try {
      const { text } = await send(system, responseSchema);
      return { text, usedSchema: true };
    } catch (error) {
      if (!refusesSchema(error)) throw error;
    }
  }
  setStage('retrying');
  const { text } = await send(`${system}\n${JSON_RESPONSE_INSTRUCTION}`);
  return { text, usedSchema: false };
}

async function run(input: API.WalkthroughInput, scope: Scope, deps: API.WalkthroughDependencies, signal: AbortSignal, setStage: SetStage): Promise<Generated> {
  const { directory, source, repoRoot, key, language, context } = scope;
  const model = await resolveModel(input);
  if (!model) throw fail('No model is available — sign in to a provider first', 404, { code: 'no-model' });
  if (model.hasLogin === false) {
    throw fail(`No OpenCode login found for provider "${model.providerID}" — sign in or choose a different model`, 401, { code: 'no-provider-login', model });
  }
  const built = await loadDiff(scope, deps);
  const { digest, files, idByAlias, hunkCount, generatedFileCount } = built;
  setStage('asking');
  if (hunkCount === 0) {
    throw files.length > 0 && generatedFileCount === files.length
      ? fail('Only generated files changed — there is nothing to review', 400, { code: 'only-generated' })
      : fail('There are no changes to review', 400, { code: 'empty-diff' });
  }
  const cacheKey = cacheKeyFor(scope, model, files);
  const index = indexHunks(files);
  const pointer = { repoRoot, sourceKey: key, cacheKey };
  const cached = input.force ? null : readCachedWalkthrough(cacheKey);
  if (cached) {
    const { walkthrough, model: author, language: written = null, generatedAt } = cached;
    writePointer(repoRoot, key, { ...pointer, generatedAt }, context);
    return scoped({
      source, walkthrough, model: author, language: written, generatedAt, fromCache: true, hunks: serializeHunks(files), hunkCount,
      ...resolveAgainst(walkthrough, index),
    }, context);
  }
  const previousWalkthrough = previousOf(scope, model, cacheKey);
  const instructions = await readInstructions(directory, deps);
  const prompt = buildPrompt({ ...built, source, previousWalkthrough, language, instructions });
  if (Object.is(model.structuredOutput, false)) {
    throw fail(`${nameOf(model)} cannot produce structured output — choose a different small model`, 409, { code: 'structured-output-unsupported', model });
  }
  const { text, usedSchema } = await ask(prompt, scope, model, hunkCount, signal, setStage);
  setStage('assembling');
  let walkthrough;
  try {
    walkthrough = normalizeWalkthrough(parseModelJson(text), idByAlias, digest.files);
  } catch (error) {
    throw usedSchema
      ? fail(`${nameOf(model)} did not return a usable walkthrough — try a different small model`, 502, { code: 'invalid-walkthrough', model, cause: hasProperties(error) ? error.message : undefined })
      : fail(`${nameOf(model)} could not return the structured response a walkthrough needs`, 409, { code: 'structured-output-unsupported', model });
  }
  if (!usedSchema) schemaRefusedBy.add(nameOf(model));
  const generatedAt = new Date().toISOString();
  const author = { providerID: model.providerID, modelID: model.modelID, source: model.source };
  writeCachedWalkthrough(cacheKey, scoped({ cacheKey, generatedAt, repoRoot, sourceKey: key, model: author, language, walkthrough }, context));
  writePointer(repoRoot, key, { ...pointer, generatedAt }, context);
  return scoped({
    source, walkthrough, model: author, language, generatedAt, fromCache: false, hunks: serializeHunks(files), hunkCount,
    ...resolveAgainst(walkthrough, index),
  }, context);
}
