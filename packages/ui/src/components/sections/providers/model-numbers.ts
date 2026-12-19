import type { I18nKey } from '@/lib/i18n';
import type { StoredCost, StoredPrice } from './stored-provider-entry';

export type ModelPriceField = 'inputPrice' | 'outputPrice' | 'cacheReadPrice' | 'cacheWritePrice';
type ModelLimitField = 'contextWindow' | 'maxOutputTokens';
type PriceFields = Record<ModelPriceField, string>;
export type ModelPrices = PriceFields & { savedPrices: (PriceFields & { modelID: string }) | null };
export type ModelNumberErrors = Partial<ReturnType<typeof modelNumberErrors>>;
export type ModelPrice = { input: number; output: number; cache?: { read?: number; write?: number } };
type ModelLimit = { context?: number | null; output?: number | null };
type ModelNumberConfig = { limit?: ModelLimit; cost?: ModelPrice | null };
type ModelNumbers = Record<ModelLimitField, string> & ModelPrices & { id: string; savedLimit?: ModelLimit };

const PRICE_FIELDS: readonly ModelPriceField[] = ['inputPrice', 'outputPrice', 'cacheReadPrice', 'cacheWritePrice'];
const PRICE_PATTERN = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const DECIMAL_COMMA = /^(\d*),(\d+)$/;

export const NO_PRICES: ModelPrices = { inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '', savedPrices: null };

const priceText = (value: number | undefined): string => (value === undefined ? '' : String(value));

const basePrice = (cost: StoredCost | undefined) => (
  Array.isArray(cost) ? cost.find((entry) => !entry.tier) : (cost?.tier ? undefined : cost)
);

const priceFields = (price: StoredPrice | undefined) => ({
  inputPrice: priceText(price?.input),
  outputPrice: priceText(price?.output),
  cacheReadPrice: priceText(price?.cache?.read),
  cacheWritePrice: priceText(price?.cache?.write),
});

export function declaredPriceFields(price: ModelPrice | undefined): ModelPrices {
  return { ...priceFields(price), savedPrices: null };
}

export function readStoredPrices(cost: StoredCost | undefined, modelID: string): ModelPrices {
  const base = basePrice(cost);
  if (!base) return NO_PRICES;
  const fields = priceFields(base);
  return { ...fields, savedPrices: { ...fields, modelID } };
}

const pricesUntouched = (model: ModelNumbers): boolean => (
  model.savedPrices !== null
    && model.savedPrices.modelID === model.id.trim()
    && PRICE_FIELDS.every((field) => model[field] === model.savedPrices?.[field])
);

function parsePositiveInteger(value: string): number | undefined {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parsePrice(value: string): number | undefined {
  const trimmed = value.trim().replace(DECIMAL_COMMA, '$1.$2');
  if (!PRICE_PATTERN.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function modelNumberErrors(model: ModelNumbers, t: (key: I18nKey) => string) {
  const limitError = (field: ModelLimitField) => (
    model[field].trim() && !parsePositiveInteger(model[field]) ? t('settings.providers.page.custom.error.positiveInteger') : undefined
  );
  const pricesSet = PRICE_FIELDS.some((field) => model[field].trim());
  const untouched = pricesUntouched(model);
  const priceError = (field: ModelPriceField, required: boolean) => {
    if (untouched) return undefined;
    if (model[field].trim()) return parsePrice(model[field]) === undefined ? t('settings.providers.page.custom.error.price') : undefined;
    return required && pricesSet ? t('settings.providers.page.custom.error.required') : undefined;
  };
  return {
    contextWindow: limitError('contextWindow'),
    maxOutputTokens: limitError('maxOutputTokens'),
    inputPrice: priceError('inputPrice', true),
    outputPrice: priceError('outputPrice', true),
    cacheReadPrice: priceError('cacheReadPrice', false),
    cacheWritePrice: priceError('cacheWritePrice', false),
  };
}

function modelPrice(model: PriceFields): ModelPrice | undefined {
  const input = parsePrice(model.inputPrice);
  const output = parsePrice(model.outputPrice);
  if (input === undefined || output === undefined) return undefined;
  const cache: NonNullable<ModelPrice['cache']> = {};
  const read = parsePrice(model.cacheReadPrice);
  const write = parsePrice(model.cacheWritePrice);
  if (read !== undefined) cache.read = read;
  if (write !== undefined) cache.write = write;
  return Object.keys(cache).length > 0 ? { input, output, cache } : { input, output };
}

export function modelNumberConfig(model: ModelNumbers): ModelNumberConfig {
  const config: ModelNumberConfig = {};
  const limit: ModelLimit = {};
  const context = parsePositiveInteger(model.contextWindow);
  const output = parsePositiveInteger(model.maxOutputTokens);
  if (context) limit.context = context;
  else if (model.savedLimit?.context) limit.context = null;
  if (output) limit.output = output;
  else if (model.savedLimit?.output) limit.output = null;
  if (Object.keys(limit).length > 0) config.limit = limit;
  if (pricesUntouched(model)) return config;
  const price = modelPrice(model);
  if (price) config.cost = price;
  else if (model.savedPrices) config.cost = null;
  return config;
}
