import { isString } from '../shared/object-guards.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';

export interface ModelsMetadataOptions {
  url?: string;
  ttlMs?: number;
  timeoutMs?: number;
}

const MODELS_DEV_API_URL = 'https://models.dev/api.json';
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 8000;

let cachedJson: string | null = null;
let cachedAt = 0;
let inflight: Promise<string> | null = null;

const fetchCatalog = async (url: string, timeoutMs: number) => {
  const response = await fetchWithOutboundProxy(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`models.dev responded with status ${response.status}`);
  }
  const metadata: unknown = await response.json();
  if (!isCatalog(metadata)) {
    throw new Error('models.dev returned an unexpected payload');
  }
  return JSON.stringify(toClientModelsMetadata(metadata));
};

export async function getModelsMetadataJson({
  url = MODELS_DEV_API_URL,
  ttlMs = DEFAULT_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: ModelsMetadataOptions = {}) {
  const now = Date.now();
  if (cachedJson && now - cachedAt < ttlMs) {
    return { json: cachedJson, fromCache: true };
  }

  if (!inflight) {
    inflight = fetchCatalog(url, timeoutMs).finally(() => {
      inflight = null;
    });
  }

  try {
    const json = await inflight;
    cachedJson = json;
    cachedAt = Date.now();
    return { json, fromCache: false };
  } catch (error) {
    if (cachedJson) {
      return { json: cachedJson, fromCache: true, stale: true };
    }
    throw error;
  }
}

const PARTIAL_CATALOG_MARK = '*partial*';
const MAX_KEPT_SELECTIONS = 8;

export interface ModelsSelection {
  providers: string[];
  models: string[];
}

const providerName = (value: string) => value.trim().toLowerCase();

export function selectClientModels(catalog: ClientModelsMetadata, { providers, models }: ModelsSelection) {
  const wantedProviders = new Set(providers.map(providerName));
  const wantedModels = new Set(models);
  const selected: ClientModelsMetadata = {};
  for (const [providerKey, provider] of Object.entries(catalog)) {
    if (wantedProviders.has(providerName(providerKey)) || (provider.id !== undefined && wantedProviders.has(providerName(provider.id)))) {
      selected[providerKey] = provider;
      continue;
    }
    const matching = Object.entries(provider.models).filter(([modelKey]) => wantedModels.has(modelKey));
    if (matching.length > 0) selected[providerKey] = { ...provider, models: Object.fromEntries(matching) };
  }
  return { [PARTIAL_CATALOG_MARK]: true, ...selected };
}

let selections: { source: string; byRequest: Map<string, string> } | null = null;

export const selectModelsMetadataJson = (json: string, selection: ModelsSelection) => {
  if (selections?.source !== json) selections = { source: json, byRequest: new Map() };
  const { byRequest } = selections;
  const request = JSON.stringify([selection.providers, selection.models]);
  const kept = byRequest.get(request);
  if (kept !== undefined) return kept;
  const catalog: ClientModelsMetadata = JSON.parse(json);
  const selected = JSON.stringify(selectClientModels(catalog, selection));
  if (byRequest.size >= MAX_KEPT_SELECTIONS) byRequest.delete(byRequest.keys().next().value ?? '');
  byRequest.set(request, selected);
  return selected;
};

export async function getModelsMetadata(options: ModelsMetadataOptions = {}) {
  const { json, fromCache, stale } = await getModelsMetadataJson(options);
  const metadata: unknown = JSON.parse(json);
  return { metadata: isCatalog(metadata) ? metadata : {}, fromCache, stale };
}

const CLIENT_MODEL_FIELDS = [
  'id',
  'name',
  'tool_call',
  'reasoning',
  'temperature',
  'attachment',
  'structured_output',
  'modalities',
  'cost',
  'limit',
  'knowledge',
  'release_date',
  'last_updated',
] as const;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCatalog = (value: unknown): value is object => Boolean(value && typeof value === 'object');

export interface ClientModelMetadata {
  id?: unknown;
  name?: unknown;
  tool_call?: unknown;
  reasoning?: unknown;
  temperature?: unknown;
  attachment?: unknown;
  structured_output?: unknown;
  modalities?: unknown;
  cost?: unknown;
  limit?: unknown;
  knowledge?: unknown;
  release_date?: unknown;
  last_updated?: unknown;
}
export type ClientModelsMetadata = Record<string, { id?: string; models: Record<string, ClientModelMetadata> }>;

export function toClientModelsMetadata<Metadata>(metadata: Metadata) {
  if (!isObject(metadata)) return {};
  const result: ClientModelsMetadata = {};
  for (const [providerKey, provider] of Object.entries(metadata)) {
    if (!isObject(provider) || !isObject(provider.models)) continue;
    const models: Record<string, ClientModelMetadata> = {};
    for (const [modelKey, model] of Object.entries(provider.models)) {
      if (!isObject(model)) continue;
      const projected: ClientModelMetadata = {};
      for (const field of CLIENT_MODEL_FIELDS) {
        if (model[field] !== undefined) projected[field] = model[field];
      }
      models[modelKey] = projected;
    }
    result[providerKey] = isString(provider.id) ? { id: provider.id, models } : { models };
  }
  return result;
}
