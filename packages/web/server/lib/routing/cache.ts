import { z } from 'zod';
import { BUILTIN_CATEGORIES } from './defaults.js';
import type { RoutingCategory, RoutingConfig, RoutingModel } from './store.js';
import type { CacheHoldInput, RoutingRuntimeOptions } from './contracts.js';

export interface CacheHoldCategoryInput extends Pick<CacheHoldInput, 'chosen' | 'composerAgent'> {
  categories: RoutingCategory[];
  fallback: NonNullable<RoutingConfig['fallback']>;
  current: RoutingModel | null;
}

type ConfigEntries = Awaited<ReturnType<NonNullable<RoutingRuntimeOptions['readConfigEntries']>>>;

export const PROMPT_CACHE_TTL_MS = 5 * 60 * 1000;

const DEFAULT_WARMING_DURATION_MS = 30 * 60 * 1000;

const RANK = new Map(BUILTIN_CATEGORIES.map((category, index) => [category.id, index]));

const rankOf = (category: RoutingCategory) => (category.builtin ? RANK.get(category.id) ?? null : null);

const sameModel = (a: RoutingModel, b: RoutingModel) => a.providerID === b.providerID && a.modelID === b.modelID;

export const highestCategoryForModel = ({ categories, fallback, model }: { categories: RoutingCategory[]; fallback: NonNullable<RoutingConfig['fallback']>; model: RoutingModel }) => {
  let held: RoutingCategory | null = null;
  for (const category of categories) {
    const rank = rankOf(category);
    if (rank === null || !sameModel(category.model ?? fallback.model, model)) continue;
    if (!held || rank > Number(rankOf(held))) held = category;
  }
  return held;
};

export const cacheHoldCategory = ({ categories, fallback, composerAgent, chosen, current }: CacheHoldCategoryInput) => {
  const chosenRank = chosen ? rankOf(chosen) : null;
  if (!chosen || chosenRank === null || !current) return null;
  const agentOf = (category: RoutingCategory) => category.agent || composerAgent || null;
  if (sameModel(chosen.model ?? fallback.model, current)) return null;
  const held = highestCategoryForModel({
    categories: categories.filter((category) => agentOf(category) === agentOf(chosen)),
    fallback,
    model: current,
  });
  return held && Number(rankOf(held)) > chosenRank ? held : null;
};

export const modelTier = ({ categories, fallback, model }: { categories: RoutingCategory[]; fallback: NonNullable<RoutingConfig['fallback']>; model: RoutingModel }) => {
  const category = highestCategoryForModel({ categories, fallback, model });
  return category ? rankOf(category) : null;
};

export const cacheGateHolds = ({ categories, fallback, selected, current }: { categories: RoutingCategory[]; fallback: NonNullable<RoutingConfig['fallback']>; selected: RoutingModel; current: RoutingModel }) => {
  if (sameModel(selected, current)) return false;
  const selectedTier = modelTier({ categories, fallback, model: selected });
  const currentTier = modelTier({ categories, fallback, model: current });
  return selectedTier !== null && currentTier !== null && selectedTier < currentTier;
};

const DURATION = /^(\d+(?:\.\d+)?)\s*([a-z]+)$/i;
const UNIT_MS = {
  ms: 1, millis: 1, millisecond: 1, milliseconds: 1,
  s: 1000, second: 1000, seconds: 1000,
  m: 60_000, minute: 60_000, minutes: 60_000,
  h: 3_600_000, hour: 3_600_000, hours: 3_600_000,
};

const isDurationUnit = (unit: string): unit is keyof typeof UNIT_MS => Object.hasOwn(UNIT_MS, unit);

const durationMs = (text: string) => {
  const match = DURATION.exec(text.trim());
  const unitName = (match?.[2] ?? '').toLowerCase();
  const unit = isDurationUnit(unitName) ? UNIT_MS[unitName] : undefined;
  const ms = unit ? Number(match?.[1]) * unit : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

const warmingSchema = z.union([z.boolean(), z.object({ duration: z.string().optional() })]);
const configEntriesSchema = z.array(z.object({ info: z.object({ warming: warmingSchema.optional() }).nullish() }));

export const warmWindowMs = (configEntries: ConfigEntries) => {
  const parsed = configEntriesSchema.safeParse(configEntries);
  if (!parsed.success) return PROMPT_CACHE_TTL_MS;
  const warming = parsed.data.findLast((entry) => entry.info?.warming !== undefined)?.info?.warming;
  if (!warming) return PROMPT_CACHE_TTL_MS;
  const duration = warming === true || !warming.duration ? null : durationMs(warming.duration);
  return (duration ?? DEFAULT_WARMING_DURATION_MS) + PROMPT_CACHE_TTL_MS;
};
