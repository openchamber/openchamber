import fs from 'node:fs';
import path from 'node:path';
import { BlockList, isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { ModelInfo, OpenCodeClient } from '@opencode/client';
import type { ForwardedGenerationInput } from './contracts.js';
import type * as API from '../../../contracts/lib/small-model/index.js';
import { binding } from '../../native.js';
import { readMergedSettingsSync } from '../settings/settings-files.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { asNonEmptyString } from '../shared/guards.js';
import {
  getSmallModelClient, getTrustRefusal, listModelInfos, listProviderInfos, getConfiguredSmallModelRef,
  getDefaultModelInfo, findModelInfo, isModelMissingFromGlobalCatalog,
} from './client.js';
import {
  fittingChars, getModelInputCharBudget, getModelInputTokenCap, isInputOverflow, isProviderFailure, buildSchemaInstruction,
} from './input-budget.js';

export type { GenerationOptions, GeneratedTextResult, DescribeOptions, ModelLimits } from '../../../contracts/lib/small-model/index.js';
type Choice = Pick<API.GeneratedTextResult, 'providerID' | 'modelID' | 'source'> & { variant?: string };
type Resolution = Omit<API.GenerationOptions, 'prompt' | 'directory'> & { directory?: string };
type Client = NonNullable<ReturnType<typeof getSmallModelClient>>;
const file = path.join(openChamberDataDir(), 'settings.json');
const defaults = [500, 1000, 2000, 4000, 8000, 16000];
let retries = defaults;
export const SMALL_MODEL_TIER_PRIORITY = ['flash-lite', 'flash', 'luna', 'haiku'];
export const generationBudgetMs = binding<typeof API.generationBudgetMs>('small.time');
export const parseModelRef = binding<typeof API.parseModelRef>('small.reference');
const tier = binding<(model: unknown, order: string[]) => string | null>('small.tier');
const pick = binding<(models: ModelInfo[], provider: unknown, order: string[]) => ReturnType<typeof API.pickSmallModelInProvider>>('small.pick');
const anonymous = binding<(model: unknown) => boolean>('small.anonymous');
const usable = binding<(model: unknown) => boolean>('small.usable');
const variantOf = binding<(model: ModelInfo | null, variant: string | null) => string | undefined>('small.variant');
const shouldRetry = binding<(error: unknown, choice: Choice) => boolean>('small.retry');
const clip = binding<(prompt: string, attempts: number) => string | null>('small.clip');
const authenticated = binding<(providers: object[], models: ModelInfo[]) => string[]>('small.authenticated');
export const smallModelTierOf: typeof API.smallModelTierOf = model => tier(model, SMALL_MODEL_TIER_PRIORITY);
export const pickSmallModelInProvider: typeof API.pickSmallModelInProvider = (models, provider) =>
  pick(models, provider, SMALL_MODEL_TIER_PRIORITY);

export function setUnavailableRetryDelaysForTest(delays = defaults) { retries = delays; }

export class ConfiguredSmallModelError extends Error {
  readonly reason: 'not-configured' | 'no-response';
  constructor(reason: ConfiguredSmallModelError['reason'], cause?: unknown) {
    super(reason === 'not-configured' ? 'No Small Model configured' : 'The selected Small Model did not respond', { cause });
    this.reason = reason;
  }
}

function reference(value: unknown, variant: unknown) {
  const ref = parseModelRef(typeof value === 'string' ? value : null);
  const suffix = asNonEmptyString(variant);
  if (ref && suffix) ref.variant = suffix;
  return ref;
}

function override() {
  const doc = readMergedSettingsSync({ fs, path, settingsFilePath: file });
  return doc.smallModelUseDefault === false ? reference(doc.smallModelOverride, doc.smallModelVariant) : null;
}

async function configured(client: OpenCodeClient): Promise<Choice | null> {
  const settings = override();
  if (settings) return { ...settings, source: 'settings' };
  const ref = await getConfiguredSmallModelRef(client, 'configured-only');
  return ref ? { ...ref, source: 'config' } : null;
}

const choiceKey = (choice: Choice | null) =>
  JSON.stringify(choice && [choice.source, choice.providerID, choice.modelID, choice.variant]);

export async function configuredModelChanged(directory: string, previous: string, signal: AbortSignal) {
  const client = getSmallModelClient(directory, { signal, timeoutMs: 45000 });
  return client ? choiceKey(await configured(client)) !== previous : false;
}

async function choose(client: Client, request: Resolution): Promise<Choice | null> {
  const { directory, selection, preferredProviderID: providerID, preferredModelID: modelID } = request;
  if (selection === 'configured-only') return configured(client);
  const models = await listModelInfos(client, directory);
  const lookup = (ref: { providerID: unknown; modelID: unknown }) => findModelInfo(models, ref.providerID, ref.modelID);
  const explicit = reference(request.model, request.variant);
  if (explicit && !anonymous(lookup(explicit))) return { ...explicit, source: 'request' };
  if (selection === 'explicit-only') return null;
  const settings = override();
  if (settings && !anonymous(lookup(settings))) return { ...settings, source: 'settings' };
  const config = await getConfiguredSmallModelRef(client);
  if (config) {
    const info = lookup(config);
    if (info?.enabled !== false && !anonymous(info)) return { ...config, source: 'config' };
  }
  if (providerID) {
    const existing = modelID ? findModelInfo(models, providerID, modelID) : null;
    const candidate = existing ?? { id: modelID };
    if (modelID && smallModelTierOf(candidate) && usable(candidate)) return { providerID, modelID, source: 'session-model' };
    const small = pickSmallModelInProvider(models, providerID);
    if (small) return { ...small, source: 'session-provider-small' };
    if (modelID && !anonymous(existing)) return { providerID, modelID, source: 'session-model' };
  }
  const fallback = await getDefaultModelInfo(client);
  if (!fallback || anonymous(fallback)) return null;
  const provider = 'providerID' in fallback ? fallback.providerID : undefined;
  if (providerID && providerID !== provider) return null;
  return { providerID: provider, modelID: fallback.id, source: 'default' };
}

const local = new BlockList();
for (const range of ['0.0.0.0/32', '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16',
  '169.254.0.0/16', '100.64.0.0/10', '::/128', '::1/128', 'fc00::/7', 'fe80::/10']) {
  const [addr, bits] = range.split('/');
  if (addr) local.addSubnet(addr, Number(bits), isIP(addr) === 6 ? 'ipv6' : 'ipv4');
}

function localEndpoint(info: ModelInfo | null) {
  const endpoint = info?.settings?.baseURL ?? info?.settings?.endpoint;
  if (typeof endpoint !== 'string') return false;
  try {
    const host = new URL(endpoint).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const family = isIP(host);
    if (family) return local.check(host, family === 6 ? 'ipv6' : 'ipv4');
    return !host.includes('.') || ['.localhost', '.local', '.lan', '.internal', '.home.arpa'].some(s => host.endsWith(s));
  } catch {
    return false;
  }
}

export async function listAuthenticatedProviders(directory?: string | null) {
  const client = getSmallModelClient(directory);
  if (!client) return [];
  try {
    const [providers, models] = await Promise.all([listProviderInfos(client), listModelInfos(client, directory)]);
    return authenticated(providers, models);
  } catch (error) {
    const refusal = getTrustRefusal(error);
    if (refusal) throw refusal;
    return [];
  }
}

export async function describeSmallModel(options: API.DescribeOptions = {}) {
  const directory = typeof options.directory === 'string' ? options.directory : undefined;
  const client = getSmallModelClient(directory);
  if (!client) return null;
  const choice = await choose(client, { ...options, directory, model: options.overrideModel, variant: options.overrideVariant });
  if (!choice) return null;
  const info = findModelInfo(await listModelInfos(client, directory), choice.providerID, choice.modelID);
  const { contextTokens, contextKnown } = getModelInputCharBudget({ modelInfo: info });
  const outputTokenLimit = Number(info?.limit?.output) > 0 ? Number(info?.limit?.output) : null;
  const { outputReserveTokens } = options;
  const reserve = typeof outputReserveTokens === 'function' ? outputReserveTokens({ contextTokens, outputTokenLimit }) : outputReserveTokens;
  return {
    ...choice, variant: variantOf(info, asNonEmptyString(choice.variant)), hasLogin: info?.enabled !== false,
    localEndpoint: localEndpoint(info), inputCharBudget: getModelInputCharBudget({ modelInfo: info, outputReserveTokens: reserve }).maxChars,
    inputTokenCap: getModelInputTokenCap(info), contextTokens, contextKnown, outputTokens: Number(reserve) > 0 ? Number(reserve) : null,
    structuredOutput: null, outputTokenLimit,
  };
}

function jsonResponse(text: string) {
  const trimmed = text.trim();
  const value = (/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/.exec(trimmed)?.[1] ?? trimmed).trim();
  try {
    JSON.parse(value);
    return value;
  } catch {
    return null;
  }
}

const httpError = (statusCode: number, message: string, extra = {}) => Object.assign(new Error(message), { statusCode }, extra);
const tooLarge = (error: unknown) => error instanceof Error && 'code' in error && error.code === 'context-too-small';

export async function generateSmallModelText(options: API.GenerationOptions): Promise<API.GeneratedTextResult> {
  const { selection, signal, onConfiguredModel, onRequest, responseSchema, onOverflow = 'truncate' } = options;
  if (typeof options.prompt !== 'string' || !options.prompt.trim()) throw httpError(400, 'prompt is required');
  const directory = typeof options.directory === 'string' ? options.directory : undefined;
  const timeout = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : undefined;
  const client = getSmallModelClient(directory, { signal, timeoutMs: signal ? timeout : undefined });
  if (!client) throw httpError(404, 'No small model available — OpenCode is not reachable');
  signal?.throwIfAborted();
  const resolved = await choose(client, { ...options, directory });
  signal?.throwIfAborted();
  if (selection === 'configured-only') onConfiguredModel?.(choiceKey(resolved));
  if (!resolved) {
    if (selection === 'configured-only') throw new ConfiguredSmallModelError('not-configured');
    throw httpError(404, options.preferredProviderID ? 'No small model available within the session provider'
      : 'No small model available — OpenCode reports no default model');
  }
  const { modelID, providerID, source } = resolved;
  const ids = { modelID, providerID };
  const label = `${providerID}/${modelID}`;
  const models = await listModelInfos(client, directory, selection);
  signal?.throwIfAborted();
  const info = findModelInfo(models, providerID, modelID);
  const variant = variantOf(info, asNonEmptyString(resolved.variant));
  if (selection && (!info || !usable(info) || variant !== resolved.variant)) {
    if (selection === 'configured-only') throw new ConfiguredSmallModelError('no-response');
    throw httpError(404, 'The selected model or variant is unavailable');
  }
  const requested = Number(options.maxOutputTokens);
  const output = Number(info?.limit?.output);
  const reserve = requested > 0 ? Math.min(requested, output > 0 ? output : Infinity) : undefined;
  const system = typeof options.system === 'string' ? options.system.trim() : '';
  const schema = responseSchema ? buildSchemaInstruction(responseSchema) : '';
  let prompt = options.prompt.trim();
  const charBudget = getModelInputCharBudget({ modelInfo: info, outputReserveTokens: reserve }).maxChars;
  const max = fittingChars({ text: prompt, around: system + schema, charBudget, tokenCap: getModelInputTokenCap(info) });
  let truncated = prompt.length > max;
  if (truncated && (onOverflow === 'error' || !max)) {
    throw httpError(413, `Input is too large for ${label}: ${prompt.length} characters exceeds the ${max} the model's context allows`,
      { ...ids, requiredChars: prompt.length, availableChars: max, code: 'context-too-small' });
  }
  if (truncated) prompt = `${prompt.slice(0, max)}…`;
  const full = () => [system, prompt, schema].filter(Boolean).join('\n\n');
  const budgetMs = timeout ?? generationBudgetMs(full().length);
  const deadline = AbortSignal.timeout(budgetMs);
  const bounded = signal ? AbortSignal.any([deadline, signal]) : deadline;
  const timedOut = (cause: unknown) => Object.assign(
    new Error(`${label} did not finish within the ${Math.round(budgetMs / 1000)}s budget for this prompt size`, { cause }),
    { ...ids, statusCode: 504, code: 'generation-timeout' });
  const send = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        bounded.throwIfAborted();
        const model = { providerID, id: modelID, ...(variant ? { variant } : {}) };
        onRequest?.();
        const request = { deadline, budgetMs, signal: bounded };
        const generate: {
          text(input: ForwardedGenerationInput, options: typeof request): ReturnType<Client['experimental']['generate']['text']>;
        } = client.experimental.generate;
        const result = await generate.text({ prompt: full(), model }, request);
        bounded.throwIfAborted();
        return typeof result?.text === 'string' ? result.text : '';
      } catch (error) {
        if (deadline.aborted) throw timedOut(error);
        signal?.throwIfAborted();
        const refusal = getTrustRefusal(error);
        if (refusal) throw refusal;
        if (isProviderFailure(error) && isInputOverflow(error)) {
          throw httpError(413, `${label} refused the input because it is too long`, { ...ids, code: 'context-too-small' });
        }
        if (!shouldRetry(error, resolved)) throw error;
        const unavailable = `Model unavailable: ${label}`;
        if (attempt === 1 && directory && info && error && typeof error === 'object' && '_tag' in error
          && error._tag === 'ModelNotFoundError' && await isModelMissingFromGlobalCatalog(directory, providerID, modelID, bounded)) {
          throw httpError(503, `${unavailable} is only configured in this project. Move the "${providerID}" provider to your global OpenCode config (~/.config/opencode/opencode.json) or switch to the bundled OpenCode server.`,
            { code: 'small-model-unavailable' });
        }
        if (deadline.aborted) throw timedOut(error);
        if (attempt >= retries.length) throw httpError(503, unavailable, { code: 'small-model-unavailable' });
        await delay(retries[attempt], undefined, { signal: bounded }).catch(cause => { throw deadline.aborted ? timedOut(cause) : cause; });
      }
    }
  };
  let text: string;
  for (let attempt = 0; ; attempt++) {
    try {
      text = await send();
      break;
    } catch (cause) {
      const next = onOverflow === 'truncate' && tooLarge(cause) ? clip(prompt, attempt) : null;
      if (!next) {
        if (selection !== 'configured-only' || signal?.aborted || getTrustRefusal(cause) || tooLarge(cause)) throw cause;
        throw new ConfiguredSmallModelError('no-response', cause);
      }
      prompt = next;
      truncated = true;
    }
  }
  if (selection === 'configured-only' && !text.trim()) throw new ConfiguredSmallModelError('no-response');
  if (responseSchema) {
    const json = jsonResponse(text) ?? jsonResponse(await send());
    if (json === null) throw httpError(422, `${label} did not return JSON matching the requested schema`,
      { ...ids, code: 'structured-output-unsupported' });
    text = json;
  }
  return { text: text.trim(), providerID, modelID, source, ...(truncated ? { inputTruncated: true } : {}) };
}
