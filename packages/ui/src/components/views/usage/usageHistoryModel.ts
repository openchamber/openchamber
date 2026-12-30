import type { UsageHistory, UsageHistoryDay, UsageHistoryModel } from './usageHistoryStore';
import { localDateKey, rangeWindow, isPresetRange, type UsageRange } from './usageStatsModel';

export type HistoryDimension = 'provider' | 'model' | 'project';

export type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

export type PriceLookup = (providerID: string, modelID: string) => ModelPrice | null;

export type HistoryGroup = {
  key: string;
  providerID: string | null;
  modelID: string | null;
  projectKey: string | null;
  tokens: number;
  cost: number;
  estimate: number;
  unpriced: number;
  steps: number;
};

const MAX_DAILY_BARS = 92;
const CHART_GROUPS = 5;
export const OTHER_GROUP = '__other__';
export const UNATTRIBUTED_GROUP = '__unattributed__';

const modelTokenTotal = (model: UsageHistoryModel): number =>
  model.tokens.input + model.tokens.output + model.tokens.reasoning + model.tokens.cacheRead + model.tokens.cacheWrite;

function estimateModelCost(model: UsageHistoryModel, price: ModelPrice | null): number | null {
  if (!price) return null;
  return (
    model.tokens.input * price.input
    + (model.tokens.output + model.tokens.reasoning) * price.output
    + model.tokens.cacheRead * price.cacheRead
    + model.tokens.cacheWrite * price.cacheWrite
  ) / 1_000_000;
}

export function historyDayRange(range: UsageRange, firstDay: string | null, now: Date): { start: string; end: string } | null {
  if (!isPresetRange(range)) return { start: range.start, end: range.end };
  const today = localDateKey(now);
  const { from } = rangeWindow(range, now);
  const start = from === undefined ? firstDay : localDateKey(new Date(from));
  if (!start) return null;
  return { start: start <= today ? start : today, end: today };
}

export function selectHistoryDays(
  history: UsageHistory,
  days: { start: string; end: string },
  projectKey: string | null,
): UsageHistoryDay[] {
  return history.days.filter((day) => day.date >= days.start && day.date <= days.end && (projectKey === null || day.project === projectKey));
}

const usageEntries = (day: UsageHistoryDay): UsageHistoryModel[] => {
  const { tokens, cost } = day.unattributed;
  const total = tokens.input + tokens.output + tokens.reasoning + tokens.cacheRead + tokens.cacheWrite;
  if (total === 0 && cost === 0) return day.models;
  return [...day.models, { providerID: UNATTRIBUTED_GROUP, modelID: UNATTRIBUTED_GROUP, variant: null, steps: 0, tokens, cost }];
};

const groupKeyOf = (dimension: HistoryDimension, day: UsageHistoryDay, model: UsageHistoryModel): string => {
  if (dimension === 'project') return day.project;
  if (model.providerID === UNATTRIBUTED_GROUP) return UNATTRIBUTED_GROUP;
  if (dimension === 'provider') return model.providerID;
  return `${model.providerID}/${model.modelID}`;
};

const priceModel = (model: UsageHistoryModel, priceOf: PriceLookup) => {
  const tokens = modelTokenTotal(model);
  if (model.cost > 0 || tokens === 0 || model.providerID === UNATTRIBUTED_GROUP) {
    return { tokens, cost: model.cost, estimate: 0, unpriced: model.cost > 0 ? 0 : tokens };
  }
  const estimate = estimateModelCost(model, priceOf(model.providerID, model.modelID));
  return estimate !== null && estimate > 0
    ? { tokens, cost: 0, estimate, unpriced: 0 }
    : { tokens, cost: 0, estimate: 0, unpriced: tokens };
};

export function groupHistory(days: readonly UsageHistoryDay[], dimension: HistoryDimension, priceOf: PriceLookup): HistoryGroup[] {
  const groups = new Map<string, HistoryGroup>();
  for (const day of days) {
    for (const model of usageEntries(day)) {
      const key = groupKeyOf(dimension, day, model);
      const unattributed = key === UNATTRIBUTED_GROUP;
      const group = groups.get(key) ?? {
        key,
        providerID: dimension === 'project' || unattributed ? null : model.providerID,
        modelID: dimension === 'model' && !unattributed ? model.modelID : null,
        projectKey: dimension === 'project' ? day.project : null,
        tokens: 0,
        cost: 0,
        estimate: 0,
        unpriced: 0,
        steps: 0,
      };
      const priced = priceModel(model, priceOf);
      group.tokens += priced.tokens;
      group.cost += priced.cost;
      group.estimate += priced.estimate;
      group.unpriced += priced.unpriced;
      group.steps += model.steps;
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => (b.cost + b.estimate) - (a.cost + a.estimate) || b.tokens - a.tokens);
}

export type HistoryTotals = { cost: number; estimate: number; tokens: number; prompts: number };

export function historyTotals(days: readonly UsageHistoryDay[], priceOf: PriceLookup): HistoryTotals {
  const totals: HistoryTotals = { cost: 0, estimate: 0, tokens: 0, prompts: 0 };
  for (const day of days) {
    totals.prompts += day.prompts;
    for (const model of usageEntries(day)) {
      const priced = priceModel(model, priceOf);
      totals.cost += priced.cost;
      totals.estimate += priced.estimate;
      totals.tokens += priced.tokens;
    }
  }
  return totals;
}

export type HistoryMetric = 'spend' | 'tokens';

export type HistoryBar = {
  start: string;
  end: string;
  total: number;
  segments: { key: string; value: number }[];
};

export type HistorySeries = { unit: 'day' | 'week'; bars: HistoryBar[]; max: number };

const dayKeys = (start: string, end: string): string[] => {
  const [year, month, day] = start.split('-').map(Number);
  const keys: string[] = [];
  for (let offset = 0; ; offset += 1) {
    const key = localDateKey(new Date(year, month - 1, day + offset));
    if (key > end) break;
    keys.push(key);
  }
  return keys;
};

export const chartGroupKeys = (groups: readonly HistoryGroup[]): string[] => groups.slice(0, CHART_GROUPS).map((group) => group.key);

export function buildHistorySeries(
  days: readonly UsageHistoryDay[],
  range: { start: string; end: string },
  dimension: HistoryDimension,
  chartKeys: readonly string[],
  metric: HistoryMetric,
  priceOf: PriceLookup,
): HistorySeries {
  const values = new Map<string, Map<string, number>>();
  for (const day of days) {
    const byGroup = values.get(day.date) ?? new Map<string, number>();
    for (const model of usageEntries(day)) {
      const priced = priceModel(model, priceOf);
      const value = metric === 'spend' ? priced.cost + priced.estimate : priced.tokens;
      const key = groupKeyOf(dimension, day, model);
      const segment = chartKeys.includes(key) ? key : OTHER_GROUP;
      byGroup.set(segment, (byGroup.get(segment) ?? 0) + value);
    }
    values.set(day.date, byGroup);
  }
  const segmentKeys = [...chartKeys, OTHER_GROUP];
  const bar = (keys: string[]): HistoryBar => {
    const segments = segmentKeys.map((key) => ({
      key,
      value: keys.reduce((sum, date) => sum + (values.get(date)?.get(key) ?? 0), 0),
    }));
    return { start: keys[0], end: keys[keys.length - 1], total: segments.reduce((sum, segment) => sum + segment.value, 0), segments };
  };
  const all = dayKeys(range.start, range.end);
  const bars: HistoryBar[] = [];
  const weekly = all.length > MAX_DAILY_BARS;
  for (let index = 0; index < all.length; index += weekly ? 7 : 1) {
    bars.push(bar(all.slice(index, index + (weekly ? 7 : 1))));
  }
  return { unit: weekly ? 'week' : 'day', bars, max: Math.max(0, ...bars.map((entry) => entry.total)) };
}

type CatalogPrice = { input?: number; output?: number; cache_read?: number; cache_write?: number } | undefined;

const toPrice = (cost: CatalogPrice): ModelPrice | null => {
  if (!cost || !((cost.input ?? 0) > 0 || (cost.output ?? 0) > 0)) return null;
  return { input: cost.input ?? 0, output: cost.output ?? 0, cacheRead: cost.cache_read ?? 0, cacheWrite: cost.cache_write ?? 0 };
};

const samePrice = (a: ModelPrice, b: ModelPrice) =>
  a.input === b.input && a.output === b.output && a.cacheRead === b.cacheRead && a.cacheWrite === b.cacheWrite;

const LOCAL_PROVIDER_IDS = new Set([
  'lmstudio',
  'lm-studio',
  'ollama',
  'llamacpp',
  'llama-cpp',
  'llama.cpp',
  'vllm',
  'localai',
  'jan',
  'koboldcpp',
]);

const isLocalProvider = (providerID: string): boolean =>
  LOCAL_PROVIDER_IDS.has(providerID.trim().toLowerCase());

export function createPriceLookup(
  ownPrice: (providerID: string, modelID: string) => CatalogPrice,
  catalog: ReadonlyMap<string, { cost?: CatalogPrice }>,
): PriceLookup {
  const cache = new Map<string, ModelPrice | null>();
  return (providerID, modelID) => {
    const cacheKey = `${providerID}/${modelID}`;
    const cached = cache.get(cacheKey);
    if (cached !== undefined) return cached;
    let price = toPrice(ownPrice(providerID, modelID));
    if (!price && !isLocalProvider(providerID)) {
      let agreed: ModelPrice | null = null;
      let conflict = false;
      for (const [key, entry] of catalog) {
        if (key.slice(key.indexOf('/') + 1) !== modelID) continue;
        const candidate = toPrice(entry.cost);
        if (!candidate) continue;
        if (agreed && !samePrice(agreed, candidate)) {
          conflict = true;
          break;
        }
        agreed = candidate;
      }
      price = conflict ? null : agreed;
    }
    cache.set(cacheKey, price);
    return price;
  };
}
