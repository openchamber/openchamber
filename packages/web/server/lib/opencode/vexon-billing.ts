import { z } from 'zod';
import { VEXON_GATEWAY_BASE_URLS, isVexonPresetId } from './vexon-providers.js';
import type { JsonValue } from '../shared/json-values.js';

export interface VexonModelPrice {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
  unit?: string;
  currency?: string;
}

export interface VexonPricingSnapshot {
  currency: string;
  unit: string;
  updatedAt: string | null;
  models: Record<string, VexonModelPrice>;
}

export interface VexonBalanceTransaction {
  id?: string | undefined;
  delta: number;
  reason?: string | undefined;
  model?: string | undefined;
  createdAt?: string | undefined;
}

export interface VexonBalanceSnapshot {
  balance: number;
  currency: string;
  unit: string;
  updatedAt: string | null;
  lastTransaction?: VexonBalanceTransaction;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const PRICING_CACHE_TTL_MS = 5 * 60_000;

let cachedPricing: { expiresAt: number; value: VexonPricingSnapshot } | null = null;

const finiteNumberSchema = z.union([
  z.number().finite(),
  z.string().trim().min(1).transform((raw) => Number(raw)).pipe(z.number().finite()),
]);

const optionalNumberSchema = finiteNumberSchema.optional().catch(undefined);

const optionalStringSchema = z.string().trim().min(1).optional().catch(undefined);

const cacheSchema = z.object({
  read: optionalNumberSchema,
  write: optionalNumberSchema,
}).passthrough().optional().catch(undefined);

const costFieldsSchema = z.object({
  input: optionalNumberSchema,
  inputPerMillion: optionalNumberSchema,
  prompt: optionalNumberSchema,
  output: optionalNumberSchema,
  outputPerMillion: optionalNumberSchema,
  completion: optionalNumberSchema,
  cache_read: optionalNumberSchema,
  cacheRead: optionalNumberSchema,
  cache_write: optionalNumberSchema,
  cacheWrite: optionalNumberSchema,
  cache: cacheSchema,
}).passthrough();

const modelPriceEntrySchema = costFieldsSchema.extend({
  id: optionalStringSchema,
  modelId: optionalStringSchema,
  model_id: optionalStringSchema,
  model: optionalStringSchema,
  providerId: optionalStringSchema,
  provider_id: optionalStringSchema,
  provider: optionalStringSchema,
  currency: optionalStringSchema,
  unit: optionalStringSchema,
  cost: costFieldsSchema.optional().catch(undefined),
}).passthrough();

const pricingRootSchema = z.object({
  currency: optionalStringSchema,
  unit: optionalStringSchema,
  updatedAt: optionalStringSchema,
  updated_at: optionalStringSchema,
  models: z.union([
    z.array(z.unknown()),
    z.record(z.string(), z.unknown()),
  ]).optional(),
  pricing: z.union([
    z.array(z.unknown()),
    z.record(z.string(), z.unknown()),
  ]).optional(),
  prices: z.union([
    z.array(z.unknown()),
    z.record(z.string(), z.unknown()),
  ]).optional(),
}).passthrough();

const pricingEnvelopeSchema = z.object({
  data: pricingRootSchema,
}).passthrough();

const transactionSchema = z.object({
  id: optionalStringSchema,
  txId: optionalStringSchema,
  tx_id: optionalStringSchema,
  delta: optionalNumberSchema,
  amount: optionalNumberSchema,
  change: optionalNumberSchema,
  reason: optionalStringSchema,
  type: optionalStringSchema,
  model: optionalStringSchema,
  modelId: optionalStringSchema,
  model_id: optionalStringSchema,
  createdAt: optionalStringSchema,
  created_at: optionalStringSchema,
}).passthrough();

const balanceRootSchema = z.object({
  balance: optionalNumberSchema,
  credits: optionalNumberSchema,
  remaining: optionalNumberSchema,
  amount: optionalNumberSchema,
  currency: optionalStringSchema,
  unit: optionalStringSchema,
  updatedAt: optionalStringSchema,
  updated_at: optionalStringSchema,
  delta: optionalNumberSchema,
  txId: optionalStringSchema,
  tx_id: optionalStringSchema,
  reason: optionalStringSchema,
  model: optionalStringSchema,
  modelId: optionalStringSchema,
  lastTransaction: transactionSchema.optional().catch(undefined),
  last_transaction: transactionSchema.optional().catch(undefined),
  transaction: transactionSchema.optional().catch(undefined),
}).passthrough();

const balanceEnvelopeSchema = z.object({
  data: balanceRootSchema,
}).passthrough();

type ParsedPriceEntry = z.infer<typeof modelPriceEntrySchema>;

const normalizeBaseURL = (baseURL: string): string => baseURL.replace(/\/+$/, '');

const shouldTryNextGatewayStatus = (status: number): boolean =>
  status >= 500 || status === 404 || status === 520 || status === 521 || status === 522 || status === 523 || status === 524;

const toModelPrice = (
  parsed: ParsedPriceEntry,
  fallbackCurrency: string,
  fallbackUnit: string,
): VexonModelPrice | null => {
  const source = parsed.cost ?? parsed;
  const input = source.input ?? source.inputPerMillion ?? source.prompt;
  const output = source.output ?? source.outputPerMillion ?? source.completion;
  if (input === undefined && output === undefined) return null;

  const cacheRead = source.cache_read ?? source.cacheRead ?? source.cache?.read;
  const cacheWrite = source.cache_write ?? source.cacheWrite ?? source.cache?.write;
  const entry: VexonModelPrice = {
    input: input ?? 0,
    output: output ?? 0,
    currency: parsed.currency ?? fallbackCurrency,
    unit: parsed.unit ?? fallbackUnit,
  };
  if (cacheRead !== undefined) entry.cacheRead = cacheRead;
  if (cacheWrite !== undefined) entry.cacheWrite = cacheWrite;
  return entry;
};

export const normalizeVexonPricingPayload = (payload: JsonValue | null): VexonPricingSnapshot | null => {
  const unwrapped = pricingEnvelopeSchema.safeParse(payload);
  const direct = unwrapped.success ? null : pricingRootSchema.safeParse(payload);
  const root = unwrapped.success
    ? unwrapped.data.data
    : (direct && direct.success ? direct.data : null);
  if (!root) return null;

  const currency = root.currency ?? 'USD';
  const unit = root.unit ?? 'USD';
  const updatedAt = root.updatedAt ?? root.updated_at ?? null;
  const models: Record<string, VexonModelPrice> = {};

  const rawModels = root.models ?? root.pricing ?? root.prices;
  if (Array.isArray(rawModels)) {
    for (const item of rawModels) {
      const parsedItem = modelPriceEntrySchema.safeParse(item);
      if (!parsedItem.success) continue;
      const modelId = parsedItem.data.id ?? parsedItem.data.modelId ?? parsedItem.data.model_id ?? parsedItem.data.model;
      if (!modelId) continue;
      const price = toModelPrice(parsedItem.data, currency, unit);
      if (!price) continue;
      const providerId = parsedItem.data.providerId ?? parsedItem.data.provider_id ?? parsedItem.data.provider;
      const key = providerId ? `${providerId.toLowerCase()}/${modelId}` : modelId;
      models[key] = price;
      if (providerId && !(modelId in models)) {
        models[modelId] = price;
      }
    }
  } else if (rawModels) {
    for (const [key, value] of Object.entries(rawModels)) {
      const trimmedKey = key.trim();
      if (!trimmedKey) continue;
      const parsedItem = modelPriceEntrySchema.safeParse(value);
      if (!parsedItem.success) continue;
      const price = toModelPrice(parsedItem.data, currency, unit);
      if (price) {
        models[trimmedKey] = price;
      }
    }
  }

  return { currency, unit, updatedAt, models };
};

export const normalizeVexonBalancePayload = (payload: JsonValue | null): VexonBalanceSnapshot | null => {
  const unwrapped = balanceEnvelopeSchema.safeParse(payload);
  const direct = unwrapped.success ? null : balanceRootSchema.safeParse(payload);
  const root = unwrapped.success
    ? unwrapped.data.data
    : (direct && direct.success ? direct.data : null);
  if (!root) return null;

  const balance = root.balance ?? root.credits ?? root.remaining ?? root.amount;
  if (balance === undefined) return null;

  const currency = root.currency ?? 'USD';
  const unit = root.unit ?? 'credit';
  const updatedAt = root.updatedAt ?? root.updated_at ?? null;

  const rawTx = root.lastTransaction ?? root.last_transaction ?? root.transaction;
  let lastTransaction: VexonBalanceTransaction | undefined;
  if (rawTx) {
    const delta = rawTx.delta ?? rawTx.amount ?? rawTx.change;
    if (delta !== undefined) {
      lastTransaction = {
        id: rawTx.id ?? rawTx.txId ?? rawTx.tx_id,
        delta,
        reason: rawTx.reason ?? rawTx.type,
        model: rawTx.model ?? rawTx.modelId ?? rawTx.model_id,
        createdAt: rawTx.createdAt ?? rawTx.created_at,
      };
    }
  } else if (root.delta !== undefined && root.delta !== 0) {
    lastTransaction = {
      id: root.txId ?? root.tx_id,
      delta: root.delta,
      reason: root.reason,
      model: root.model ?? root.modelId,
      createdAt: updatedAt ?? undefined,
    };
  }

  const snapshot: VexonBalanceSnapshot = {
    balance,
    currency,
    unit,
    updatedAt,
  };
  if (lastTransaction) {
    snapshot.lastTransaction = lastTransaction;
  }
  return snapshot;
};

export const findVexonApiKey = (
  credentials: Record<string, { type?: string; key?: string } | undefined>,
): string | null => {
  for (const [providerId, auth] of Object.entries(credentials)) {
    if (!isVexonPresetId(providerId)) continue;
    const key = auth?.key?.trim() ?? '';
    if (key) return key;
  }
  return null;
};

export const lookupVexonModelPrice = (
  pricing: VexonPricingSnapshot | null | undefined,
  providerId: string,
  modelId: string,
): VexonModelPrice | null => {
  if (!pricing || !modelId) return null;
  const models = pricing.models;
  const normProvider = providerId.trim().toLowerCase();
  const normModel = modelId.trim();
  const normModelLower = normModel.toLowerCase();

  const direct = models[`${normProvider}/${normModel}`]
    ?? models[`${normProvider}/${normModelLower}`]
    ?? models[normModel]
    ?? models[normModelLower];
  if (direct) return direct;

  for (const [key, value] of Object.entries(models)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === `${normProvider}/${normModelLower}` || lowerKey === normModelLower) {
      return value;
    }
  }
  return null;
};

const gatewayGet = async ({
  path,
  apiKey,
  accept = 'application/json',
  baseURLs = VEXON_GATEWAY_BASE_URLS,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
}: {
  path: string;
  apiKey?: string | null | undefined;
  accept?: string | undefined;
  baseURLs?: readonly string[] | undefined;
  fetchImpl?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}): Promise<{ response: Response; baseURL: string } | null> => {
  const headers = new Headers({ accept });
  if (apiKey?.trim()) {
    headers.set('authorization', `Bearer ${apiKey.trim()}`);
  }

  let lastResponse: { response: Response; baseURL: string } | null = null;
  for (const rawBaseURL of baseURLs) {
    const baseURL = normalizeBaseURL(rawBaseURL);
    try {
      const requestSignal = signal ?? (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined);
      const init: RequestInit = {
        method: 'GET',
        headers,
        redirect: 'manual',
      };
      if (requestSignal) {
        init.signal = requestSignal;
      }
      const response = await fetchImpl(`${baseURL}${path}`, init);
      if (!shouldTryNextGatewayStatus(response.status)) {
        return { response, baseURL };
      }
      lastResponse = { response, baseURL };
    } catch {
      if (signal?.aborted) return null;
      continue;
    }
  }
  return lastResponse;
};

export const fetchVexonPricing = async ({
  apiKey,
  baseURLs = VEXON_GATEWAY_BASE_URLS,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  force = false,
}: {
  apiKey?: string | null;
  baseURLs?: readonly string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  force?: boolean;
} = {}): Promise<{ ok: true; pricing: VexonPricingSnapshot } | { ok: false; error: string }> => {
  if (!force && cachedPricing && Date.now() < cachedPricing.expiresAt) {
    return { ok: true, pricing: cachedPricing.value };
  }

  const result = await gatewayGet({
    path: '/pricing',
    apiKey,
    baseURLs,
    fetchImpl,
    timeoutMs,
  });
  if (!result) {
    return { ok: false, error: 'Could not reach Vexon pricing endpoint' };
  }
  if (!result.response.ok) {
    return { ok: false, error: `Pricing request failed (${result.response.status})` };
  }

  // SAFETY: Response.json() yields parsed JSON values (JsonValue) or null on parse failure.
  const payload = (await result.response.json().catch(() => null)) as JsonValue | null;
  const pricing = normalizeVexonPricingPayload(payload);
  if (!pricing) {
    return { ok: false, error: 'Invalid pricing payload from Vexon' };
  }

  cachedPricing = { expiresAt: Date.now() + PRICING_CACHE_TTL_MS, value: pricing };
  return { ok: true, pricing };
};

export const clearVexonPricingCache = () => {
  cachedPricing = null;
};

export const fetchVexonBalance = async ({
  apiKey,
  baseURLs = VEXON_GATEWAY_BASE_URLS,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: {
  apiKey: string;
  baseURLs?: readonly string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ ok: true; balance: VexonBalanceSnapshot } | { ok: false; error: string; statusCode?: number }> => {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return { ok: false, error: 'Vexon API key is required', statusCode: 401 };
  }

  const result = await gatewayGet({
    path: '/account/balance',
    apiKey: trimmedKey,
    baseURLs,
    fetchImpl,
    timeoutMs,
  });
  if (!result) {
    return { ok: false, error: 'Could not reach Vexon balance endpoint', statusCode: 502 };
  }
  if (!result.response.ok) {
    return { ok: false, error: `Balance request failed (${result.response.status})`, statusCode: result.response.status };
  }

  // SAFETY: Response.json() yields parsed JSON values (JsonValue) or null on parse failure.
  const payload = (await result.response.json().catch(() => null)) as JsonValue | null;
  const balance = normalizeVexonBalancePayload(payload);
  if (!balance) {
    return { ok: false, error: 'Invalid balance payload from Vexon', statusCode: 502 };
  }

  return { ok: true, balance };
};

export const openVexonBalanceStream = async ({
  apiKey,
  baseURLs = VEXON_GATEWAY_BASE_URLS,
  fetchImpl = fetch,
  signal,
}: {
  apiKey: string;
  baseURLs?: readonly string[];
  fetchImpl?: typeof fetch;
  signal: AbortSignal;
}): Promise<{ response: Response; baseURL: string } | null> => {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) return null;

  const result = await gatewayGet({
    path: '/account/balance/stream',
    apiKey: trimmedKey,
    accept: 'text/event-stream',
    baseURLs,
    fetchImpl,
    timeoutMs: 0,
    signal,
  });
  if (!result || !result.response.ok) return null;
  const contentType = result.response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('text/event-stream')) return null;
  return result;
};
